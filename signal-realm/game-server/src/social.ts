import { z } from 'zod'
import {
  check,
  uid,
  type State,
  member,
  credit,
  notify,
  time,
  profile,
  monkey,
  pickArt,
  program,
} from './domain'
import { list, purchase, items } from './market'
import type { Player } from '../../shared/model'
import type { BattleResult, Loot } from '../../shared/world'
import {
  cheerCost,
  type SocialState,
  type Stream,
  type Trophy,
  type Stake,
  type PublicSquare,
} from '../../shared/social'
import type { World } from './world'
export function trialTeam(p: Player) {
  const team = ['MYTHIC', 'SSR', 'SSR'].map((tier) => ({
    ...monkey(pickArt(tier as 'MYTHIC' | 'SSR')),
    stars: 5,
  }))
  return { ...profile(p), team, weaponLevel: 15, chips: program.slice(0, 2).map((c) => ({ ...c, level: 15 })) }
}
export const channel = (s: State): SocialState => (s.social ??= { messages: [], offers: [], stakes: [] })
export function coverage(world: World, s: State) {
  const streams: Stream[] = []
  const siege = world.siegeUntil
  const guilds = s.guilds.filter((g) => g.registered).map((g) => g.id)
  for (const a of world.players.values()) {
    const zone = a.room.zone
    if (zone !== 'red' && zone !== 'black' && zone !== 'siege') continue
    const b = a.bag
    const value =
      (b.crystal || 0) +
      (b.part || 0) * 10 +
      (b.core || 0) * 220 +
      (b.blueprint || 0) * 100 +
      (b.shard || 0) * 65
    streams.push({
      key: world.streamKey(a),
      target: a.p.id,
      name: a.p.name,
      art: a.p.team[0].art ?? 0,
      value,
      zone,
      choices: zone === 'siege' ? guilds : ['extract', 'death'],
      open: zone === 'siege' ? siege > time() + 45000 : !a.channel && a.body.hp > a.body.stats.hp * 0.45,
    })
  }
  return streams.sort((a, b) => b.value - a.value)
}
export function square(s: State, p: Player, world: World): PublicSquare {
  const { messages, offers, stakes } = s.social || { messages: [], offers: [], stakes: [] }
  return {
    messages: messages.filter((m) => !m.guild || m.guild === p.guild).slice(0, 65),
    offers: offers.filter((o) => (o.to === p.id || o.from === p.id) && o.until > time()),
    live: coverage(world, s).map((st) => {
      const entries = stakes.filter((x) => x.key === st.key)
      return { ...st, pool: entries.length * cheerCost, mine: entries.find((e) => e.player === p.id)?.choice }
    }),
  }
}
const ref = z.string().max(100)
const clean = z
  .string()
  .trim()
  .max(100)
  .regex(/^[^<>\u0000-\u001f\u202a-\u202e]*$/)
const params = z.discriminatedUnion('op', [
  z.object({
    op: z.literal('post'),
    guild: z.boolean().default(false),
    room: ref.default(''),
    text: clean.default(''),
    item: z.enum(items).optional(),
    ref: ref.default(''),
  }),
  z.object({ op: z.literal('quote'), id: ref, amount: z.number().int().positive().max(100000) }),
  z.object({ op: z.literal('respond'), id: ref, accept: z.boolean() }),
  z.object({ op: z.literal('cheer'), key: ref, choice: ref }),
])
function verifyCard(p: Player, item: Trophy['item'], ref: string): Trophy {
  const hero = profile(p).team[0].art!
  if (item === 'monkey') {
    const monkey = p.monkeys.find((m) => m.id === ref)
    check(monkey)
    return { item, ref, art: monkey.art, monkey: { ...monkey }, quantity: 1 }
  }
  if (item === 'chip') {
    const c = p.chips.find((c) => c.id === ref)
    check(c)
    const { hash, gates, name, level } = c
    return { item, ref, art: hero, chip: { hash, name, gates, level }, quantity: 1 }
  }
  const r = p.reports.find((r) => r.idKey === ref && r.kind === 'extract')
  const quantity =
    item === 'crystal' ? p.crystal : item === 'battery' || item === 'protector' ? 0 : p.items[item]
  check(r && r.loot[item as keyof Loot] && quantity && quantity >= 1, '战利品不可用 / Loot unavailable')
  return {
    item,
    ref,
    art: r.art ?? hero,
    quantity: Math.min(Math.floor(quantity), r.loot[item as keyof Loot]!),
  }
}
export function socialAction(s: State, p: Player, world: World, raw: unknown) {
  const input = params.safeParse(raw)
  check(input.success)
  const a = input.data,
    now = time(),
    c = channel(s)
  c.offers = c.offers.filter((o) => o.until > now)
  if (a.op === 'post') {
    check(a.item || a.text)
    check(!a.guild || p.guild)
    check(!a.room || (!a.guild && coverage(world, s).some((st) => st.key === a.room)))
    check(!c.messages.some((m) => m.from === p.id && now - m.time < 750), '发言太快 / Slow down')
    const card = a.item ? verifyCard(p, a.item, a.ref) : undefined
    c.messages.unshift({
      id: uid(),
      from: p.id,
      name: p.name,
      guild: a.guild ? p.guild : '',
      room: a.room,
      time: now,
      text: a.text,
      card,
    })
    c.messages.length = Math.min(180, c.messages.length)
    return { message: c.messages[0] }
  }
  check(world.locate(p.id) === 'city', '回城后操作 / Return to city')
  if (a.op === 'quote') {
    const m = c.messages.find((m) => m.id === a.id)
    check(m && m.card && m.from !== p.id && (!m.guild || m.guild === p.guild))
    check(p.crystal >= a.amount && m.card.item !== 'crystal')
    check(!s.official || m.card.item !== 'monkey', 'NFT 请走链上市场 / Use NFT market')
    const owner = member(s, m.from),
      card = verifyCard(owner, m.card.item, m.card.ref)
    check(
      card.item !== 'chip' ||
        owner.chips.some((x) => x.id === card.ref && x.author === m.from && !x.expires && !x.broken),
      '仅限原创芯片 / Original designs only',
    )
    check(c.offers.filter((o) => o.from === p.id).length < 8)
    c.offers.unshift({
      id: uid(),
      from: p.id,
      buyer: p.name,
      to: m.from,
      card,
      amount: a.amount,
      until: now + 120000,
    })
    notify(
      owner,
      p.name + ' 求购 · ' + a.amount + ' 晶矿',
      p.name + ' offered ' + a.amount + ' crystals',
      'quote',
    )
  } else if (a.op === 'respond') {
    const o = c.offers.find((o) => o.id === a.id)
    check(o && (p.id === o.to || (!a.accept && p.id === o.from)))
    const buyer = member(s, o.from)
    if (a.accept) {
      verifyCard(p, o.card.item, o.card.ref)
      const { order } = list(s, p, o.card.item, 1, o.amount, 'crystal', o.card.ref, false)
      purchase(s, buyer, order.id)
    }
    c.offers = c.offers.filter((x) => x !== o)
    notify(buyer, a.accept ? '求购已成交' : '报价已关闭', a.accept ? 'Offer filled' : 'Offer closed', 'quote')
  } else {
    check(!s.official && p.active !== 'siege')
    const st = coverage(world, s).find((st) => st.key === a.key)
    check(st && st.target !== p.id && st.open && st.choices.includes(a.choice), '助威已封盘 / Closed')
    check(!c.stakes.some((e) => e.player === p.id && e.key === a.key))
    credit(p, 'crystal', -cheerCost)
    c.stakes.push({
      key: a.key,
      target: st.target,
      player: p.id,
      choice: a.choice,
      siege: st.zone === 'siege',
      time: now,
    })
  }
  return {}
}
function pay(s: State, entries: Stake[], choice?: string) {
  const winners = entries.filter((b) => b.choice === choice),
    paid = winners.length ? winners : entries
  const total = entries.length * cheerCost
  paid.forEach((e, i) => {
    const amount = Math.floor(total / paid.length) + (i < total % paid.length ? 1 : 0)
    const p = member(s, e.player)
    credit(p, 'crystal', amount)
    notify(
      p,
      (winners.length ? '助威命中' : '助威退回') + ' +' + amount,
      (winners.length ? 'Cheer won' : 'Cheer refund') + ' +' + amount,
      'cheer',
    )
  })
}
export function settlePool(s: State, result?: BattleResult, reset = false) {
  if (!s.social?.stakes.length) return
  const c = s.social
  const keys = new Set(
    c.stakes
      .filter((e) => {
        if (reset) return true
        if (!result) return time() - e.time > 1860000
        if (e.key !== result.streamKey) return false
        if (e.siege) return result.kind === 'siege' && !result.cancelled
        return result.id === e.target && ['extract', 'death'].includes(result.kind)
      })
      .map((e) => e.key),
  )
  for (const key of keys) {
    const entries = c.stakes.filter((e) => e.key === key)
    pay(s, entries, result?.cancelled ? undefined : result?.kind === 'siege' ? result.guild : result?.kind)
    c.stakes = c.stakes.filter((e) => e.key !== key)
  }
}
