import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { PLOTS, type BattleResult, type Zone } from '../../shared/world'
import type { View, Player } from '../../shared/model'
import { World } from './world'
import { auth as walletAuth, isAdmin, testMode, chainId } from './auth'
import type { Database } from './store'
import { DocumentStore } from './store'
import {
  DAY,
  WEEK,
  accrued,
  activePlayers,
  check,
  createPlayer,
  credit,
  demoRates,
  GameError,
  member,
  newState,
  notify,
  profile,
  rankings,
  refresh,
  rollover,
  time,
  updateDay,
  wallet,
  type State,
} from './domain'
import { inventory, license, marketCycle } from './market'
import { action, joinGuild } from './actions'
import { bountyHunt, resolve } from './rewards'
import { land, landArgs, prepareLand } from './land'
import { expireLeases } from './domain'
import type { ChainBridge } from '../../shared/chain'
import { square, settlePool, socialAction, trialTeam } from './social'

const req = z.object({
  requestId: z.string().uuid(),
  type: z.string().min(1).max(32),
  params: z.record(z.string(), z.unknown()).default({}),
})
const choose = z.object({
  zone: z.enum(['green', 'yellow', 'red', 'black', 'tower', 'vault', 'siege']),
  level: z.number().int().min(1).max(3).optional(),
})
const count = () => Math.min(40, Math.max(0, Number.parseInt(process.env.BOT_COUNT || '32') || 0))
export async function openRealm(db: Database, official: boolean) {
  const domain = official ? 'wallet-' + chainId : 'demo'
  const initial = await db.load(domain, () => newState(official, count()))
  const doc = new DocumentStore(db, domain, initial)
  await doc.write((s) => {
    rollover(s)
    marketCycle(s)
    settlePool(s, undefined, true)
    for (const p of Object.values(s.players)) {
      if (p.welcome === 'rift') p.welcome = 'ready'
      if (p.active && p.active !== 'city' && ['red', 'black'].includes(p.active))
        p.repairUntil = Math.max(p.repairUntil, time() + 600000)
      p.active = 'city'
    }
  })
  return new Realm(doc)
}
type Effect = () => void
export class Realm {
  world: World
  online = new Set<string>()
  rates = { ...demoRates }
  balances: Record<string, number> = {}
  pricesLive = false
  constructor(public store: DocumentStore<State>) {
    if (this.state.official) this.rates = { ...wallet(), USDT: 1 }
    this.world = new World({
      bots: this.botProfiles(),
      test: testMode && !this.state.official,
      seed: testMode ? 321 : undefined,
    })
    this.targets()
  }
  get state() {
    return this.store.current
  }
  get official() {
    return this.state.official
  }
  private botProfiles() {
    return activePlayers(this.state)
      .filter((p) => p.bot)
      .map((p) => profile(p))
  }
  private targets() {
    this.world.setWanted(this.state.bounties.filter((b) => !b.paidTo).map((b) => b.target))
  }
  private ranks(s = this.state) {
    return rankings(s, this.rates, this.balances)
  }
  private join(p: Player) {
    const r = this.ranks().power.findIndex((r) => r.id === p.id) + 1
    this.world.join(profile(p, r || undefined))
  }
  async account(address?: string) {
    const id = address || randomUUID()
    check(!!address === this.official)
    await this.store.write((s) => {
      const p = (s.players[id] ??= createPlayer(id, s.official))
      updateDay(p)
      const rank = this.ranks(s).power.findIndex((t) => t.id === p.id)
      if (rank >= 0 && rank < 10) notify(s, '霓虹入城 · ' + p.name, 'Neon arrival · ' + p.name, 'entry')
      s.version++
    })
    return id
  }
  connect(id: string) {
    const p = member(this.state, id)
    check(!p.bot)
    this.join(p)
    this.online.add(id)
  }
  disconnect(id: string) {
    this.online.delete(id)
    this.world.leave(id)
  }
  view(id: string) {
    const s = this.state,
      now = time(),
      p = member(s, id)
    const me = { ...p, base: accrued(p, now) }
    const ranks = this.ranks(s)
    const visitors = activePlayers(s)
      .filter((x) => x.id !== id)
      .map((x) => ({
        id: x.id,
        name: x.name,
        bot: x.bot,
        guild: x.guild,
        art: x.monkeys.find((y) => y.id === x.team[0])!.art,
        zone: this.world.locate(x.id) || ('city' as Zone),
        base: accrued(x, now),
      }))
    const champions = [ranks.power[0], ranks.profit[0]]
      .filter(Boolean)
      .flatMap((r) => profile(member(s, r.id)).team.map((m) => m.art!))
    const data: View = {
      me,
      now,
      social: square(s, p, this.world),
      showcase: [...new Set([...(s.showcase || []), ...champions])],
      admin: s.official && isAdmin(id),
      season: s.season,
      seasonEnds: (s.season + 1) * WEEK,
      visitors,
      plots: s.plots,
      orders: s.orders,
      guilds: s.guilds,
      bounties: s.bounties.slice(0, 150),
      ranks,
      champion: s.champion,
      firsts: s.firsts,
      feed: s.feed,
      vault: s.vault,
      rates: this.rates,
      simulation: !s.official,
      online: this.online.size,
      botCount: s.bots,
      siegeUntil: this.world.siegeUntil,
      event: this.world.event,
      pricesLive: this.pricesLive,
    }
    return { data, version: s.version }
  }
  async execute(id: string, input: unknown) {
    const parsed = req.safeParse(input)
    check(parsed.success, '请求格式无效 / Invalid request')
    const { type, params, requestId } = parsed.data
    const la = type === 'land' ? landArgs(params) : undefined
    const proof = la ? await prepareLand(la, member(this.state, id)) : undefined
    const effects: Effect[] = []
    const result = await this.store.write((s) => {
      const p = member(s, id),
        now = time()
      check(!p.bot && this.online.has(id), '等待连接 / Connect first')
      check(!s.requests[requestId], '重复操作 / Duplicate intent')
      s.requests[requestId] = now
      updateDay(p, now)
      const zone = this.world.locate(id)
      const city = zone === 'city' && (!p.active || p.active === 'city')
      let out: unknown = {}
      if (type === 'intro') {
        check(p.welcome === 'ready' && city)
        p.welcome = 'rift'
        p.active = 'green'
        const loan = trialTeam(p)
        effects.push(() => this.world.prologue(id, loan))
      } else if (type === 'social') {
        out = socialAction(s, p, this.world, params)
      } else if (la) {
        out = land(s, p, la, this.world.snapshot(id), proof)
        if (la.op === 'use' && la.kind === 24) effects.push(() => this.world.vipGate(id, PLOTS[la.id - 1]))
      } else if (type === 'return') {
        check(zone !== 'city')
        effects.push(() => this.world.retreat(id))
        if (zone === 'siege') p.active = 'city'
      } else if (type === 'enter' || type === 'simulateSiege') {
        check(city, '已在远征 / Already deployed')
        const sim = type === 'simulateSiege'
        const choice = choose.safeParse(sim ? { zone: 'siege' } : params)
        check(choice.success)
        const z = choice.data.zone
        if (z === 'siege')
          check(
            !s.social?.stakes.some((e) => e.siege && e.player === id),
            '助威期间不可参战 / Spectators cannot join this siege',
          )
        const level = z === 'tower' ? p.tower + 1 : choice.data.level || 1
        if (sim) {
          check(!s.official && !this.world.siegeUntil, '国战已开启 / Siege already active')
          if (!p.guild) joinGuild(s, p, '⚡ ' + p.name)
          s.guilds.find((g) => g.id === p.guild)!.registered = true
        }
        if (z === 'siege')
          check(
            (sim || this.world.siegeUntil > now) && s.guilds.some((g) => g.id === p.guild && g.registered),
            '请先报名国战 / Register before siege',
          )
        check(level <= 100, '百层已通关 / Spire complete')
        check(
          !p.broken &&
            p.durability > 0 &&
            p.repairUntil <= now &&
            !p.chips.some((c) => p.equipped.includes(c.id) && c.broken),
          '请先维修 / Repairs needed',
        )
        if (z === 'vault') inventory(p, 'key', -3)
        if (z !== 'siege') inventory(p, 'battery', -1)
        p.active = z
        effects.push(() => {
          this.join(member(this.state, id))
          if (sim) this.world.siege(true, true)
          this.world.enter(id, z, level)
        })
      } else {
        check(city || ['read', 'hunt'].includes(type), '请先返回主城 / Return to city')
        const r = this.ranks(s)
        out = action(s, p, type, params, [r.power[0].id, r.profit[0].id], this.world.event)
        if (
          [
            'team',
            'equip',
            'fuse',
            'enhance',
            'guildJoin',
            'guildLeave',
            'guildCreate',
            'title',
            'repair',
          ].includes(type)
        )
          effects.push(() => this.join(member(this.state, id)))
      }
      refresh(p)
      s.version++
      return out
    })
    try {
      for (const effect of effects) effect()
    } catch (e) {
      if (type === 'intro')
        await this.store.write((s) => {
          const p = member(s, id)
          if (p.welcome === 'rift') {
            p.welcome = 'ready'
            p.active = 'city'
            s.version++
          }
        })
      if (type === 'enter' && this.world.locate(id) === 'city')
        await this.store.write((s) => {
          const p = member(s, id)
          if (p.active === 'vault') inventory(p, 'key', 3)
          if (p.active !== 'siege') inventory(p, 'battery', 1)
          p.active = 'city'
          s.version++
        })
      throw new GameError((e as Error).message)
    }
    this.targets()
    return { ...this.view(id), result }
  }
  private pending: { id: string; results: BattleResult[] }[] = []
  private busy = false
  tick() {
    const results = this.world.tick()
    if (results.length) this.pending.push({ id: randomUUID(), results })
    if (this.pending.length && !this.busy) {
      this.busy = true
      const batch = this.pending.slice()
      void this.store
        .write((s) => {
          for (const { id, results } of batch) {
            if (s.events.includes(id)) continue
            for (const r of results) {
              settlePool(s, r)
              resolve(s, r)
            }
            s.events.push(id)
          }
          s.events = s.events.slice(-2000)
          s.version++
        })
        .then(() => {
          this.pending.splice(0, batch.length)
          this.targets()
        })
        .catch((e) => console.error('Settlement retry', e.message))
        .finally(() => {
          this.busy = false
        })
    }
  }
  async schedule() {
    const effects: Effect[] = []
    await this.store.write((s) => {
      const now = time()
      if (rollover(s, now)) effects.push(() => this.world.resetSeason())
      // Saturday 16:00 UTC, during the first 15 minutes after the scheduled start.
      const offset = (now % WEEK) - (2 * DAY + 16 * 3600000)
      if (s.siegeWeek !== s.season && offset >= 0 && offset < 900000) {
        s.siegeWeek = s.season
        effects.push(() => this.world.siege(true))
      }
      expireLeases(s, now)
      marketCycle(s, now)
      bountyHunt(s, now)
      settlePool(s)
      for (const key of Object.keys(s.requests)) if (now - s.requests[key] > DAY) delete s.requests[key]
      if (now - s.lastRanks > 60000) {
        const ranks = this.ranks(s)
        for (const [k, rows] of Object.entries(ranks))
          s.previous[k] = Object.fromEntries(rows.map((r, i) => [r.id, i]))
        s.lastRanks = now
      }
      s.version++
    })
    for (const effect of effects) effect()
    this.targets()
  }
  async control(command: string, n?: number) {
    check(['bossOn', 'bossOff', 'siegeOn', 'siegeOff', 'bots'].includes(command))
    if (command === 'bots') {
      check(n !== undefined && Number.isInteger(n) && n >= 0 && n <= 40)
      await this.store.write((s) => {
        s.bots = n
        s.version++
      })
      this.world.setBots(this.botProfiles())
    } else if (command.startsWith('boss')) this.world.boss(command === 'bossOn')
    else this.world.siege(command === 'siegeOn')
  }
  bridge(): ChainBridge {
    const tx = <R>(fn: (s: State) => R) =>
      this.store.write((s) => {
        check(s.official)
        s.version++
        return fn(s)
      })
    return {
      lock: (address, lotId, amount) =>
        tx((s) => {
          check(/^0x[0-9a-f]{64}$/.test(lotId) && Number.isSafeInteger(amount) && amount >= 1 && amount <= 1e6)
          const old = s.lots[lotId]
          if (old) {
            check(old.owner === address && old.amount === amount && !old.receipt)
            return
          }
          const p = member(s, address)
          credit(p, 'crystal', -amount)
          s.lots[lotId] = { owner: address, amount }
        }),
      list: async (address) =>
        Object.entries(this.state.lots)
          .filter(([, l]) => l.owner === address && !l.receipt)
          .map(([lotId, l]) => ({ lotId, amount: l.amount })),
      deliver: (address, amount, receipt) =>
        tx((s) => {
          const [network, contract, id] = receipt.split(':'),
            lot = s.lots[id]
          check(
            +network === chainId &&
              /^0x[0-9a-f]{40}$/.test(contract) &&
              lot &&
              lot.amount === amount &&
              !lot.receipt &&
              !s.settled[receipt],
          )
          lot.receipt = receipt
          s.settled[receipt] = true
          credit(member(s, address), 'crystal', amount)
        }),
      license: (renter, author, hash, expires) =>
        tx((s) => {
          const designer = member(s, author),
            p = member(s, renter),
            c = designer.chips.find((c) => c.author === author && c.hash === hash && !c.expires)
          check(c && expires > time())
          license(p, c, expires)
        }),
    }
  }
}
