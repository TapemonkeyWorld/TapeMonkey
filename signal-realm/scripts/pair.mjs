// Local-only multiplayer check. Run after build:all, with CADDY_CLI pointing to Caddy.
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync, rmSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { randomBytes } from 'node:crypto'
import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import { chromium } from 'playwright'

const dir = mkdtempSync(join(tmpdir(), 'realm-pair-'))
const out = 'evidence/validation'
mkdirSync(out, { recursive: true })
const url = 'https://127.0.0.1:16763'
const cfg = readFileSync('Caddyfile', 'utf8')
  .replace(
    '{$GAME_DOMAIN} {',
    '{\n admin off\n auto_https disable_redirects\n skip_install_trust\n}\n' +
      url +
      ' {\n  bind 127.0.0.1\n  tls internal',
  )
  .replaceAll('/srv/realm', JSON.stringify(resolve('game-client/dist').replaceAll('\\', '/')))
  .replace('game-server:8787', '127.0.0.1:16762')
writeFileSync(join(dir, 'Caddyfile'), cfg)
const children = []
let browser
const errors = []
const start = (exe, args, options) => {
  const p = spawn(exe, args, { windowsHide: true, ...options })
  p.on('error', (e) => errors.push(e.message))
  p.stderr.on('data', (chunk) => {
    if (process.env.REALM_PAIR_DEBUG) process.stderr.write(chunk)
  })
  children.push(p)
}
async function until(fn, label, timeout = 12500) {
  const end = Date.now() + timeout
  while (Date.now() < end) {
    assert.deepEqual(errors, [])
    if (await fn()) return
    await wait(40)
  }
  throw new Error('Timeout: ' + label)
}
try {
  start(process.execPath, ['game-server/dist/index.mjs'], {
    env: {
      ...process.env,
      NODE_ENV: 'production',
      GAME_URL: url,
      REALM_TEST: '0',
      HOST: '127.0.0.1',
      PORT: '16762',
      BOT_COUNT: '4',
      GAME_DB: ':memory:',
      DATABASE_URL: '',
      JWT_SECRET: randomBytes(48).toString('hex'),
      XLAYER_NETWORK: 'testnet',
    },
  })
  start(process.env.CADDY_CLI || 'caddy', ['run', '--config', 'Caddyfile'], {
    cwd: dir,
    env: { ...process.env, APPDATA: dir, HOME: dir, XDG_CONFIG_HOME: dir, XDG_DATA_HOME: dir },
  })
  browser = await chromium.launch({
    headless: true,
    ...(process.platform === 'win32' ? { channel: 'msedge' } : {}),
    args: [
      '--disable-renderer-backgrounding',
      '--disable-background-timer-throttling',
      '--enable-unsafe-swiftshader',
    ],
  })
  const session = async () => {
    // The loopback CA exists only in dir. No global certificate is installed.
    const p = await browser.newPage({ ignoreHTTPSErrors: true, viewport: { width: 1366, height: 768 } })
    const client = { p, frames: new Map(), socket: '' }
    p.on('pageerror', (e) => errors.push(e.message))
    p.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text().slice(0, 140))
    })
    p.on('websocket', (ws) => {
      client.socket = ws.url()
      ws.on('framereceived', ({ payload }) => {
        const f = JSON.parse(payload.toString()).frame
        if (f?.zone === 'city') {
          client.latest = f
          client.frames.set(f.tick, f)
        }
      })
    })
    await until(async () => {
      try {
        return (await p.request.get(url + '/health', { timeout: 1200 })).ok()
      } catch {
        return false
      }
    }, 'loopback TLS')
    await p.goto(url + '/?lang=zh')
    await p.locator('.surface canvas').waitFor()
    await p.getByTestId('guest').click()
    await p.getByTestId('skip-intro').click()
    await until(() => client.latest, 'city')
    await p.getByTestId('welcome').waitFor()
    assert.equal(client.socket, 'wss://127.0.0.1:16763/ws')
    return client
  }
  const [a, b] = await Promise.all([session(), session()])
  const ids = [a.latest.self, b.latest.self]
  assert.notEqual(...ids)
  function at(c, id) {
    return c.latest.entities.find((e) => e.id === id)
  }
  await until(() => at(a, ids[1]) && at(b, ids[0]), 'mutual visibility')
  const walk = async (c, observer, key, axis) => {
    const id = c.latest.self
    const start = at(observer, id)[axis]
    await c.p.keyboard.down(key)
    try {
      await until(() => Math.abs(at(observer, id)[axis] - start) > 3, 'remote movement')
    } finally {
      await c.p.keyboard.up(key)
    }
  }
  await Promise.all([walk(a, b, 'd', 'x'), walk(b, a, 'a', 'x')])
  await wait(480)
  await Promise.all(
    [a, b].map((c, i) => c.p.screenshot({ path: out + '/pair-' + (i + 1) + '.jpg', quality: 92 })),
  )
  // Walk both accounts through the same previously inaccessible reach.
  if (a.latest.radius > 34) {
    await Promise.all([a, b].map((c) => c.p.keyboard.down('s')))
    try {
      await until(() => ids.every((id) => [a, b].every((c) => at(c, id).y > 34.1)), 'outer city', 17000)
    } finally {
      await Promise.all([a, b].map((c) => c.p.keyboard.up('s')))
    }
    await wait(420)
    await a.p.screenshot({ path: out + '/beyond.jpg', quality: 92 })
  }
  let common = 0,
    maxDivergence = 0
  for (const [tick, f] of a.frames) {
    const peer = b.frames.get(tick)
    if (!peer) continue
    const pairs = ids.map((id) => [f, peer].map((s) => s.entities.find((e) => e.id === id)))
    if (pairs.some((pair) => pair.some((e) => !e))) continue
    for (const [one, two] of pairs)
      maxDivergence = Math.max(maxDivergence, Math.hypot(one.x - two.x, one.y - two.y))
    common++
  }
  assert.ok(common > 12)
  assert.equal(maxDivergence, 0)
  assert.deepEqual(errors, [])
  const result = {
    time: new Date(),
    protocol: 'local HTTPS / WSS, internal CA, browser trust check skipped',
    backend: 'production bundle, in-memory SQLite',
    guests: 2,
    realm: 'demo',
    distinct: true,
    common,
    maxDivergence,
    cityRadius: a.latest.radius,
    positions: ids.map((id) => {
      const { x, y } = at(a, id)
      return [x, y]
    }),
    errors,
  }
  console.log(result)
  writeFileSync(out + '/pair.json', JSON.stringify(result, null, 2) + '\n')
} finally {
  await browser?.close()
  for (const p of children) if (p.exitCode === null) p.kill()
  await Promise.all(
    children.map((p) =>
      p.exitCode !== null || p.signalCode || !p.pid ? undefined : new Promise((r) => p.once('close', r)),
    ),
  )
  rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
}
