import 'dotenv/config'
import { createServer } from 'node:http'
import { WebSocketServer, WebSocket } from 'ws'
import express, { type Request, type Response, type NextFunction } from 'express'
import { z } from 'zod'
import { auth, identity, nonce, origin, production, sign, testMode, verify, isAdmin } from './auth'
import { openStore } from './store'
import { openRealm, type Realm } from './realm'
import { GameError, check, time } from './domain'
import { mountChain } from './chain'
import { quoteWallets } from './quotes'
import { readFileSync, existsSync } from 'node:fs'
import { Contract, JsonRpcProvider, formatUnits } from 'ethers'
import { type Deployment, NETWORKS, networkFrom, DEPLOYMENT_FILENAME } from '../../shared/chain'

const input = z
  .object({
    dx: z.number().optional(),
    dy: z.number().optional(),
    aim: z.object({ x: z.number(), y: z.number() }).optional(),
    attack: z.boolean().optional(),
    skill: z.enum(['attack', 'roll', 'q', 'e', 'r']).optional(),
    navigate: z
      .union([
        z.enum(['gate', 'airdrop', 'ore', 'enemy', 'throne']),
        z.object({ x: z.number(), y: z.number() }),
      ])
      .optional(),
    interact: z.boolean().optional(),
    cancel: z.boolean().optional(),
  })
  .strict()
const host = process.env.HOST || '127.0.0.1'
const port = Number(process.env.PORT || 8787)
const guestOnly = process.env.GAME_GUEST_ONLY === '1'
if (testMode && host !== '127.0.0.1') throw Error('Test mode is loopback only')
async function start() {
  const db = await openStore()
  const demo = await openRealm(db, false),
    live = guestOnly ? undefined : await openRealm(db, true)
  const app = express(),
    http = createServer(app),
    ws = new WebSocketServer({ server: http, path: '/ws', maxPayload: 4096, perMessageDeflate: false })
  const realms = live ? [demo, live] : [demo]
  app.disable('x-powered-by')
  if (production) app.set('trust proxy', 1)
  const limits = new Map<string, { at: number; n: number }>()
  const permit = (id: string, max: number, ms: number) => {
    let record = limits.get(id)
    if (!record || record.at < time()) {
      record = { at: time() + ms, n: 0 }
      limits.set(id, record)
    }
    return ++record.n <= max
  }
  app.use((req, res, next) => {
    res.set('Cache-Control', 'no-store')
    if (req.get('Origin') && req.get('Origin') !== origin)
      return void res.status(403).json({ error: 'Wrong origin' })
    if (!permit('http:' + req.ip, 200, 10000))
      return void res.status(429).json({ error: '请稍后再试 / Rate limit' })
    next()
  })
  app.use(express.json({ limit: '32kb' }))
  class ExpiredAccount extends GameError {}
  const context = async (r: Request) => {
    const t = await auth(r).catch(() => null)
    if (!t) throw new ExpiredAccount('请重新登录 / Sign in again')
    const realm = t.official ? live : demo
    if (!realm || !Object.hasOwn(realm.state.players, t.id))
      throw new ExpiredAccount('存档不在当前服务器 / Profile unavailable on this server')
    return { id: t.id, realm }
  }
  app.get('/health', (_req, res) =>
    res.json({
      healthy: true,
      hz: 20,
      guestOnly,
      network: guestOnly ? null : networkFrom(process.env.XLAYER_NETWORK),
    }),
  )
  app.post('/api/guest', async (req, res) => {
    check(permit('guest:' + req.ip, 15, 3600000), '试玩登录过于频繁 / Too many guest sessions')
    const id = await demo.account()
    res.json({ token: await sign(id, false), ...demo.view(id) })
  })
  if (live) {
    app.post('/api/siwe/nonce', (req, res) => {
      check(permit('siwe:' + req.ip, 25, 60000))
      res.json({ message: nonce(req.body.address) })
    })
    app.post('/api/siwe/verify', async (req, res) => {
      const address = await verify(req.body.message, req.body.signature).catch(() => {
        throw new GameError('签名已过期或不匹配 / Invalid or expired signature')
      })
      const id = await live.account(address)
      res.json({ token: await sign(id, true) })
    })
  }
  app.post('/api/view', async (r, res) => {
    const { id, realm } = await context(r)
    res.json(realm.view(id))
  })
  app.post('/api/action', async (r, res) => {
    const { id, realm } = await context(r)
    check(permit('command:' + id, 12, 1000), '操作过快 / Slow down')
    res.json(await realm.execute(id, r.body))
  })
  const network = networkFrom(process.env.XLAYER_NETWORK),
    file = 'deployments/' + DEPLOYMENT_FILENAME(network)
  const manifest: Deployment | undefined =
    live && existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined
  const rpc = manifest
    ? new JsonRpcProvider(process.env['XLAYER_' + network.toUpperCase() + '_RPC'] || NETWORKS[network].rpc)
    : null
  async function chainVault() {
    if (!rpc || !manifest) return null
    const vault = manifest.contracts.SeasonPrizeVault.address
    const at = await rpc.getBlockNumber()
    return Object.fromEntries(
      await Promise.all(
        manifest.currencies.map(async (c) => {
          const balance =
            c.symbol === 'OKB'
              ? await rpc.getBalance(vault, at)
              : await new Contract(
                  c.address,
                  ['function balanceOf(address) view returns(uint256)'],
                  rpc,
                ).balanceOf(vault, { blockTag: at })
          return [c.symbol, formatUnits(balance, c.decimals)]
        }),
      ),
    )
  }
  if (live) {
    app.post('/api/admin', async (r, res) => {
      const { id, realm } = await context(r)
      check(realm.official && isAdmin(id), '仅限管理员钱包 / Admin wallet required')
      const { command, amount, mode } = r.body,
        target = mode === 'demo' ? demo : live
      if (command !== 'read') {
        await target.control(command, amount)
        console.info(JSON.stringify({ at: new Date(), admin: id, command, amount, mode }))
      }
      const s = target.state
      res.json({
        online: target.online.size,
        bots: s.bots,
        treasury: s.treasury,
        tax: s.tax,
        season: s.season,
        vault: s.vault,
        chainVault: target.official ? await chainVault().catch(() => null) : null,
        dividends: s.dividends,
        siege: target.world.siegeUntil,
      })
    })
    mountChain(
      app,
      async (r) => {
        const { id, realm } = await context(r)
        return realm.official ? id : undefined
      },
      (address) => live.state.players[address],
      (season) => live.state.history[season],
      live.bridge(),
    )
  }
  app.use((e: Error, _r: Request, res: Response, _next: NextFunction) => {
    if (e instanceof ExpiredAccount) return void res.status(401).json({ error: e.message, reason: 'session' })
    if (!(e instanceof GameError)) console.error('Request failed:', e.name)
    res.status(400).json({ error: e instanceof GameError ? e.message : '请求未通过验证 / Request rejected' })
  })
  type Client = {
    realm: Realm
    id: string
    expires: number
    ws: WebSocket
    alive: boolean
    watch?: string
    message?: string
  }
  const connections = new Map<string, Client>()
  ws.on('connection', (socket, request) => {
    if (request.headers.origin !== origin || !permit('socket:' + request.socket.remoteAddress, 300, 60000)) {
      socket.close(4001, 'Origin rejected')
      return
    }
    let client: Client | undefined,
      checking = false
    const timer = setTimeout(() => {
      if (!client) socket.close(4001, 'Auth timeout')
    }, 5000)
    socket.on('error', () => socket.terminate())
    socket.on('pong', () => {
      if (client) client.alive = true
    })
    socket.on('close', () => {
      clearTimeout(timer)
      if (client && connections.get(client.id) === client) {
        connections.delete(client.id)
        client.realm.disconnect(client.id)
      }
    })
    socket.on('message', async (msg) => {
      try {
        const body = JSON.parse(msg.toString())
        if (!client) {
          if (checking) return
          checking = true
          const t = await identity(body.token),
            realm = t.official ? live : demo
          if (socket.readyState !== WebSocket.OPEN) return
          if (!realm || !Object.hasOwn(realm.state.players, t.id))
            return socket.close(4001, 'Profile unavailable')
          clearTimeout(timer)
          connections.get(t.id)?.ws.close(4009, 'Opened in another tab')
          realm.connect(t.id)
          client = { ...t, realm, ws: socket, alive: true }
          connections.set(t.id, client)
          socket.send(JSON.stringify(realm.view(t.id)))
          return
        }
        if (connections.get(client.id) !== client || !permit('input:' + client.id, 125, 1000)) return
        if (typeof body.watch === 'string' && body.watch.length < 96) {
          client.watch = body.watch
          return
        }
        const intent = input.safeParse(body)
        if (intent.success) client.realm.world.input(client.id, intent.data)
      } catch {
        socket.close(4001, 'Login expired')
      }
    })
  })
  let tick = 0
  const broadcast = setInterval(() => {
    tick++
    for (const realm of realms) realm.tick()
    for (const c of connections.values()) {
      if (c.ws.readyState !== 1) continue
      if (c.expires < time()) {
        c.ws.close(4001, 'Login expired')
        continue
      }
      if (tick % 400 === 0) {
        if (!c.alive) {
          c.ws.terminate()
          continue
        }
        c.alive = false
        c.ws.ping()
      }
      if (c.ws.bufferedAmount > 150000) continue
      const frame = c.realm.world.snapshot(c.id)
      let broadcast
      if (c.watch && frame.zone === 'city' && tick % 2 === 0) {
        const z = c.realm.world.locate(c.watch)
        if (z === 'siege' || z === 'red' || z === 'black') broadcast = c.realm.world.snapshot(c.watch)
        else {
          broadcast = null
          c.watch = undefined
        }
      }
      c.ws.send(JSON.stringify({ frame, broadcast }))
      const latest = c.realm.state.social?.messages[0]?.id
      if (tick % 30 === 0 || (tick % 5 === 0 && latest !== c.message)) {
        c.message = latest
        c.ws.send(JSON.stringify(c.realm.view(c.id)))
      }
    }
  }, 50)
  let refreshing = false
  async function prices() {
    if (refreshing || !manifest || !live) return
    refreshing = true
    try {
      const { rates, balances } = await quoteWallets(
        Object.keys(live.state.players).filter((id) => id.startsWith('0x')),
      )
      live.balances = balances
      live.rates = rates
      live.pricesLive = rates.BEM > 0 && rates.crystal > 0
    } catch {
      live.pricesLive = false
      live.balances = {}
      live.rates = { BEM: 0, USDT: 1, crystal: 0, OKB: 0 }
    } finally {
      refreshing = false
    }
  }
  const update = setInterval(() => {
    for (const realm of realms) void realm.schedule().catch((e) => console.error('Schedule:', e.message))
  }, 5000)
  const market = setInterval(() => {
    for (const [k, v] of limits) if (v.at < time()) limits.delete(k)
    void prices()
  }, 60000)
  void prices()
  http.listen(port, host, () =>
    console.log(
      'Signal Realm ready · http://' + host + ':' + port + ' / ' + origin + (testMode ? ' · QA clock' : ''),
    ),
  )
  async function stop() {
    clearInterval(market)
    clearInterval(update)
    clearInterval(broadcast)
    for (const c of connections.values()) c.ws.terminate()
    http.close()
    ws.close()
    await Promise.all(realms.map((r) => r.store.flush()))
    await db.close()
    rpc?.destroy()
    process.exit(0)
  }
  process.once('SIGTERM', stop)
  process.once('SIGINT', stop)
}
start().catch((e) => {
  console.error('Startup failed:', e.message)
  process.exit(1)
})
