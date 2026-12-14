import { randomInt, randomUUID as uid } from 'node:crypto'
import { catalog, collections, rarity } from '../../shared/catalog'
import { compileChip } from '../../shared/brain'
import { BOTS, botProfile, stats } from '../../shared/combat'
import { FAMILIES, type BattleProfile, type Zone } from '../../shared/battle-types'
import { money } from '../../shared/rules'
import type {
  Bounty,
  Board,
  Chip,
  Currency,
  First,
  Guild,
  Monkey,
  Notice,
  Order,
  Player,
  Quest,
  Rank,
} from '../../shared/model'
import type { Plot } from '../../shared/land'
export const DAY = 86400000,
  WEEK = 7 * DAY
export const time = () => Date.now()
export const currencies = ['crystal', 'BEM', 'USDT', 'OKB'] as const
export const wallet = () => ({ crystal: 0, BEM: 0, USDT: 0, OKB: 0 })
type Wallet = ReturnType<typeof wallet>
export const demoRates = { crystal: 0.002, BEM: 0.5, USDT: 1, OKB: 50 }
export type Weight = { address: string; weight: number }
export type State = {
  social?: import('../../shared/social').SocialState
  showcase?: number[]
  layouts: Record<string, Plot['layout']>
  beforeLease: Record<number, Pick<Plot, 'layout' | 'hash' | 'fee'>>
  settled: Record<string, boolean>
  official: boolean
  players: Record<string, Player>
  guilds: Guild[]
  orders: Order[]
  bounties: Bounty[]
  season: number
  firsts: First[]
  feed: Notice[]
  version: number
  bots: number
  vault: Wallet
  treasury: Wallet
  dividends: Wallet
  tax: Wallet
  champion: string
  history: Record<number, { prizes: Weight[]; guild: Weight[] }>
  previous: Record<string, Record<string, number>>
  lastRanks: number
  plots: Plot[]
  visits: Record<string, number>
  requests: Record<string, number>
  lots: Record<string, { owner: string; amount: number; receipt?: string }>
  botMarket: number
  siegeWeek: number
  seasonGuild: string[]
  creators: Record<string, string>
  wins: Record<string, number>
  events: string[]
  lastSiege: number
}
export class GameError extends Error {}
export function stationed(s: State, id: string, except = 0) {
  return s.plots.some(
    (p) =>
      p.id !== except && [...p.layout, ...(s.beforeLease[p.id]?.layout || [])].some((b) => b.monkey === id),
  )
}
export function expireLeases(s: State, now = time()) {
  for (const plot of s.plots)
    if (plot.tenant && plot.expires <= now) {
      const before = s.beforeLease[plot.id]
      if (before) Object.assign(plot, before)
      else Object.assign(plot, { hash: '', layout: [], fee: 5 })
      plot.tenant = ''
      plot.expires = 0
      delete s.beforeLease[plot.id]
    }
}
export function check(ok: unknown, text = '无法完成此操作 / Action unavailable'): asserts ok {
  if (!ok) throw new GameError(text)
}
export function member(s: State, id: string) {
  check(Object.hasOwn(s.players, id), '玩家不存在 / Player unavailable')
  return s.players[id]
}
export const sample = <T>(a: readonly T[]) => a[randomInt(a.length)]
export function credit(p: Player, k: Currency, amount: number) {
  check(currencies.includes(k) && Number.isFinite(amount))
  const total = money(p[k] + amount)
  check(total >= 0 && total <= 1e12, '余额不足或超过上限 / Insufficient balance or limit exceeded')
  p[k] = total
}
export function notify(p: Player | State, zh: string, en: string, kind = 'news') {
  const list: Notice[] = 'feed' in p ? p.feed : p.notices
  list.unshift({ id: uid(), time: time(), zh, en, kind })
  if (list.length > 30) list.length = 30
}
const traitNames = ['Echo', 'Spark', 'Flux', 'Quartz', 'Aurora', 'Helix', 'Dawn', 'Nova']
export function monkey(art: number): Monkey {
  const r = catalog[art]
  return {
    id: uid(),
    art,
    family: r.family,
    rarity: r.rarity,
    stars: 1,
    trait: sample(traitNames),
    mutant: false,
  }
}
export function chip(c: { hash: string; hex: string; gates: number }, author: string, name: string): Chip {
  return { id: uid(), hash: c.hash, hex: c.hex, gates: c.gates, author, name, level: 0, broken: false }
}
export const program = [compileChip('rage'), compileChip('guard'), compileChip('scavenger')]
const goals: Record<string, [number, number, boolean]> = {
  extract: [1, 120, true],
  trade: [1, 90, true],
  summon: [1, 90, true],
  forge: [1, 100, true],
  tower: [1, 120, true],
  revenge: [1, 480, false],
  siege: [1, 500, false],
  fuse: [2, 500, false],
}
function quests(): Quest[] {
  return Object.entries(goals).map(([key, [goal, xp, daily]]) => ({
    key,
    daily,
    xp,
    goal,
    progress: 0,
    claimed: false,
  }))
}
export function quest(p: Player, key: string, n = 1) {
  const task = p.quests.find((q) => q.key === key)
  if (task) task.progress = Math.min(task.goal, task.progress + n)
  p.passXP = Math.min(
    5000,
    p.passXP +
      ({ summon: 5, trade: 2, fuse: 10, extract: 25, tower: 30, revenge: 20, siege: 80, forge: 10 }[key] || 0),
  )
}
export function createPlayer(id: string, official: boolean, i = -1): Player {
  const bot = i >= 0,
    template = bot ? botProfile(i) : undefined
  const monkeys = Array.from({ length: 5 }, (_, j) => {
    const f = template?.team[j]?.family || FAMILIES[[0, 0, 2, 3, 4][j]]
    const art =
      catalog.find((c) => c.family === f && c.collections.includes('signal')) ||
      catalog.find((c) => c.family === f)!
    const m = monkey(art.id)
    m.starter = true
    m.rarity = bot && i % 4 === 0 ? 'SSR' : 'R'
    if (bot && i === 0) m.stars = 3
    return m
  })
  const chips = program.map((_, j) =>
    chip(
      program[(j + (bot ? i % 3 : 0)) % 3],
      'system',
      ['Pulse', 'Halo', 'Magnet'][(j + (bot ? i % 3 : 0)) % 3],
    ),
  )
  const p: Player = {
    id,
    official,
    bot,
    name: template?.name || (official ? id.slice(0, 6) + '…' + id.slice(-4) : 'TM·' + id.slice(0, 6)),
    monkeys,
    chips,
    team: monkeys.slice(0, 3).map((m) => m.id),
    equipped: chips.slice(0, 2).map((c) => c.id),
    crystal: bot ? 20000 + i * 330 : official ? 0 : 12500,
    battery: bot ? 50 : 12,
    protector: 1,
    BEM: official ? 0 : 200,
    USDT: official ? 0 : 100,
    OKB: official ? 0 : 8,
    items: { part: 50, blueprint: 3, shard: bot ? 100 : 2, core: bot ? 4 : 0, key: 0 },
    weapon: 0,
    broken: false,
    repairUntil: 0,
    durability: 100,
    passXP: 0,
    premium: false,
    claims: [],
    quests: quests(),
    owned: [...new Set(monkeys.map((m) => m.art))],
    titles: [],
    base: { level: 1, last: time(), stored: bot ? 150 : 0, charge: bot ? 30 : 0, graffiti: '', decor: [] },
    guild: template?.guild || '',
    pity: 0,
    mythicPity: 0,
    ledger: [],
    notices: [],
    reports: [],
    tower: 0,
    points: 0,
    declaration: bot ? 'SIGNAL / ' + String(i + 1).padStart(2, '0') : '',
    kills: 0,
    redKills: 0,
    profit: 0,
    royalties: 0,
    rentals: 0,
    worship: 0,
    bonus: 0,
    power: 0,
    friends: [],
    title: '',
    stolen: {},
    helped: {},
    nemesis: [],
  }
  if (!bot) p.welcome = 'ready'
  if (!bot && !official) p.base.charge = 12
  refresh(p)
  return p
}
export function profile(p: Player, rank?: number): BattleProfile {
  const team = p.team.map((id) => p.monkeys.find((m) => m.id === id)!)
  const chips = p.equipped.map((id) => p.chips.find((c) => c.id === id)!)
  return {
    id: p.id,
    name: p.name,
    team,
    chips,
    rank,
    guild: p.guild || undefined,
    weaponLevel: p.weapon,
    bonus: p.bonus,
    nemesis: p.nemesis,
    enemies: p.ledger.filter((l) => !l.avenged).map((l) => l.by),
  }
}
export function refresh(p: Player) {
  const live = profile(p),
    s = stats(live)
  p.power = Math.floor(
    s.hp +
      12 * s.attack +
      3 * s.armor +
      15 * live.chips.reduce((v, c) => v + c.level, 0) +
      p.monkeys.length * 2,
  )
}
const sets = [
  ...collections
    .filter((c) => c.kind === 'character')
    .map((c) => ({ name: c.label, ids: catalog.filter((r) => r.collections.includes(c.id)).map((r) => r.id) })),
  ...FAMILIES.map((f) => ({ name: f, ids: catalog.filter((r) => r.family === f).map((r) => r.id) })),
]
export function collect(p: Player, m: Monkey) {
  if (!p.owned.includes(m.art)) p.owned.push(m.art)
  const owns = new Set(p.owned)
  for (const set of sets)
    if (!p.titles.includes(set.name) && set.ids.length && set.ids.every((id) => owns.has(id))) {
      p.titles.push(set.name)
      p.bonus = Math.min(0.12, p.bonus + 0.002)
      notify(p, '收集成就 · ' + set.name, 'Collection · ' + set.name, 'set')
    }
}
export function newState(official: boolean, bots: number): State {
  const players: State['players'] = {}
  for (let i = 0; i < 40; i++) players[BOTS[i].id] = createPlayer(BOTS[i].id, official, i)
  const guilds = Array.from({ length: 4 }, (_, i) => ({
    id: 'AI-' + (i + 1),
    name: ['极光回路', '山海引擎', '初日港', '银杉旅团'][i],
    owner: BOTS[i].id,
    members: Object.values(players)
      .filter((p) => p.guild === 'AI-' + (i + 1))
      .map((p) => p.id),
    score: 0,
    registered: true,
  }))
  return {
    layouts: {},
    beforeLease: {},
    settled: {},
    official,
    players,
    guilds,
    orders: [],
    bounties: [],
    season: Math.floor(time() / WEEK),
    firsts: [],
    feed: [],
    version: 1,
    bots,
    vault: wallet(),
    treasury: wallet(),
    dividends: wallet(),
    tax: wallet(),
    champion: '',
    history: {},
    previous: {},
    lastRanks: 0,
    plots: [],
    visits: {},
    requests: {},
    lots: {},
    botMarket: 0,
    siegeWeek: -1,
    seasonGuild: [],
    creators: {},
    wins: {},
    events: [],
    lastSiege: 0,
  }
}
export function activePlayers(s: State) {
  return Object.values(s.players).filter((p) => !p.bot || Number(p.id.slice(4)) < s.bots)
}
export function accrued(p: Player, now = time()) {
  const b = p.base,
    minutes = Math.max(0, (now - b.last) / 60000)
  return {
    ...b,
    last: now,
    stored: Math.min(b.level * 1440, b.stored + minutes * b.level),
    charge: Math.min(b.level * 48, b.charge + (minutes * b.level) / 15),
  }
}
export function updateDay(p: Player, now = time()) {
  const d = Math.floor(now / DAY)
  if (p.stolen._day !== d) {
    p.stolen = { _day: d }
    p.helped = {}
    for (const q of p.quests)
      if (q.daily) {
        q.progress = 0
        q.claimed = false
      }
  }
  for (const c of p.chips)
    if (c.expires && c.expires <= now) {
      const i = p.equipped.indexOf(c.id)
      if (i !== -1)
        p.equipped[i] = p.chips.find((other) => !other.expires && !p.equipped.includes(other.id))!.id
    }
  p.chips = p.chips.filter((c) => !c.expires || c.expires > now)
}
export function rankings(s: State, rates: Wallet, balances: Record<string, number> = {}) {
  const out = {} as Record<Board, Rank[]>,
    players = activePlayers(s)
  const scores: Record<Board, (p: Player) => number> = {
    power: (p) => p.power,
    wealth: (p) =>
      s.official ? balances[p.id] || 0 : money(currencies.reduce((sum, c) => sum + rates[c] * p[c], 0)),
    kills: (p) => p.redKills,
    design: (p) => money(p.rentals + p.royalties),
    tower: (p) => p.tower,
    profit: (p) => p.profit,
  }
  for (const board of Object.keys(scores) as Board[]) {
    const rows = players
      .map((p) => ({
        id: p.id,
        name: p.name,
        bot: p.bot,
        score: scores[board](p),
        art: p.monkeys.find((m) => m.id === p.team[0])!.art,
        declaration: p.declaration,
        delta: 0,
        gap: 0,
      }))
      .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
      .slice(0, 100)
    rows.forEach((r, i) => {
      r.delta = (s.previous[board]?.[r.id] ?? i) - i
      r.gap = i ? money(rows[i - 1].score - r.score) : 0
    })
    out[board] = rows
  }
  return out
}
export function rollover(s: State, now = time()) {
  const season = Math.floor(now / WEEK)
  if (season <= s.season) return false
  const eligible = Object.values(s.players).filter((p) => !p.bot)
  const boards = [
    (p: Player) => p.profit,
    (p: Player) => p.power,
    (p: Player) => s.guilds.find((g) => g.id === p.guild)?.score || 0,
  ]
  const weights = new Map<string, number>()
  for (const score of boards)
    eligible
      .filter((p) => score(p) > 0)
      .sort((a, b) => score(b) - score(a))
      .slice(0, 10)
      .forEach((p, i) => weights.set(p.id, (weights.get(p.id) || 0) + 10 - i))
  const prizes = [...weights].map(([address, weight]) => ({ address, weight })),
    guild = s.seasonGuild.map((address) => ({ address, weight: 1 }))
  s.history[s.season] = { prizes, guild }
  for (const [pot, recipients] of [
    [s.vault, prizes],
    [s.dividends, guild],
  ] as const) {
    const total = recipients.reduce((a, b) => a + b.weight, 0)
    if (!total) continue
    for (const c of currencies) {
      const fund = pot[c]
      if (fund <= 0) continue
      for (const { address, weight } of recipients) {
        const share = Math.floor(((fund * weight) / total) * 1e6) / 1e6
        credit(member(s, address), c, share)
        pot[c] = money(pot[c] - share)
      }
    }
  }
  s.seasonGuild = s.guilds.find((g) => g.id === s.champion)?.members.filter((id) => !s.players[id].bot) ?? []
  for (const g of s.guilds) {
    g.score = 0
    g.registered = g.id.startsWith('AI-')
  }
  for (const p of Object.values(s.players)) {
    p.profit = p.redKills = p.points = p.passXP = p.rentals = p.royalties = 0
    p.premium = false
    p.claims = []
    p.quests = quests()
  }
  s.season = season
  s.previous = {}
  s.tax = wallet()
  notify(s, '赛季交接完毕 · 晶圆留存', 'Season settled · Collection retained', 'season')
  return true
}
export const pickArt = (tier: string) => sample(catalog.filter((c) => c.rarity === tier)).id
export { uid, rarity, randomInt }
