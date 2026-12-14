import type { Item, Currency, Order, Player, Chip } from '../../shared/model'
import { LOOT_KEYS } from '../../shared/battle-types'
import { stationed } from './domain'
import { tax, money } from '../../shared/rules'
import {
  type State,
  uid,
  time,
  check,
  credit,
  collect,
  quest,
  member,
  refresh,
  notify,
  DAY,
  activePlayers,
  sample,
  chip,
  program,
} from './domain'
export const items = [...LOOT_KEYS, 'battery', 'protector', 'monkey', 'chip'] as const
export function inventory(p: Player, k: Item, delta: number) {
  if (k === 'crystal' || k === 'battery' || k === 'protector') {
    p[k] = money(p[k] + delta)
    check(p[k] >= 0, '库存不足 / Stock too low')
    return
  }
  check(k !== 'monkey' && k !== 'chip' && LOOT_KEYS.includes(k))
  const n = (p.items[k] || 0) + delta
  check(n >= 0 && Number.isSafeInteger(n), '库存不足 / Stock too low')
  p.items[k] = n
}
export function removeMonkey(s: State, p: Player, id: string) {
  const m = p.monkeys.find((m) => m.id === id)
  check(m && !p.team.includes(id) && !stationed(s, id), '请先撤下出战或驻地猴 / Unequip or recall first')
  check(!s.official || p.bot, '正式猴子请通过 NFT 合约转让 / Use NFT market')
  p.monkeys.splice(p.monkeys.indexOf(m), 1)
  refresh(p)
  return m
}
export function list(
  s: State,
  p: Player,
  item: Item,
  qty: number,
  price: number,
  currency: Currency,
  id: string,
  rent: boolean,
) {
  check(items.includes(item) && s.orders.filter((o) => o.seller === p.id).length < 30)
  check(!s.official || currency === 'crystal')
  check(item !== currency, '商品与支付单位应不同 / Choose another currency')
  const o: Order = {
    id: uid(),
    item,
    seller: p.id,
    name: p.name,
    qty,
    price,
    currency,
    rent: item === 'chip' && rent,
    time: time(),
  }
  if (item === 'monkey') {
    check(qty === 1)
    o.monkey = removeMonkey(s, p, id)
  } else if (item === 'chip') {
    const c = p.chips.find((c) => c.id === id)
    check(
      c && c.author === p.id && !c.broken && !c.expires && qty === 1,
      '仅限自制芯片 / Original designs only',
    )
    o.chip = { ...c, level: 0 }
  } else inventory(p, item, -qty)
  s.orders.unshift(o)
  return { order: o }
}
export function license(p: Player, c: Chip, expires?: number) {
  const existing = p.chips.find((other) => other.author === c.author && other.hash === c.hash && other.expires)
  if (existing && expires) {
    existing.expires = Math.max(existing.expires!, expires)
    return existing
  }
  const copy = { ...c, id: uid(), level: 0, broken: false, expires }
  p.chips.push(copy)
  return copy
}
export function purchase(s: State, p: Player, id: string, cancel = false) {
  const idx = s.orders.findIndex((o) => o.id === id)
  const o = s.orders[idx]
  check(o, '订单已成交或取消 / Order closed')
  const seller = member(s, o.seller)
  if (cancel) check(seller === p)
  else {
    check(seller !== p, '不能购买自己的订单 / Cannot self-trade')
    const k = o.currency,
      t = tax(o.price)
    credit(p, k, -o.price)
    const royalty = o.chip ? money(o.price * 0.1) : 0
    credit(seller, k, t.net - royalty)
    if (o.chip) {
      const author = member(s, o.chip.author)
      credit(author, k, royalty)
      author.royalties = money(author.royalties + royalty)
      author.rentals++
    }
    s.tax[k] = money(s.tax[k] + t.treasury + t.vault + t.guild)
    s.vault[k] = money(s.vault[k] + t.vault)
    s.treasury[k] = money(s.treasury[k] + t.treasury)
    s.dividends[k] = money(s.dividends[k] + t.guild)
    for (const x of [seller, p]) quest(x, 'trade')
    notify(seller, '订单成交 +' + t.net + ' ' + k, 'Order sold +' + t.net + ' ' + k, 'sale')
  }
  if (o.monkey) {
    p.monkeys.push(o.monkey)
    collect(p, o.monkey)
    refresh(p)
  } else if (o.chip) {
    if (!cancel) license(p, o.chip, o.rent ? time() + DAY * 7 : undefined)
  } else inventory(p, o.item, o.qty)
  s.orders.splice(idx, 1)
  return { order: o }
}
export function marketCycle(s: State, now = time()) {
  if (now - s.botMarket < 16000) return
  s.botMarket = now
  const bots = activePlayers(s).filter((p) => p.bot)
  if (!bots.length) return
  // Every bot trades its own finite stock. No buyer mints currency to fill an order.
  for (const o of s.orders.filter((o) => !s.players[o.seller].bot && now - o.time >= 5000).slice(0, 8)) {
    if (o.item !== 'crystal' && o.item !== 'shard' && o.item !== 'part') continue
    const fair = o.qty * (o.item === 'crystal' ? 1 : o.item === 'shard' ? 65 : 8)
    if (o.price > fair * { crystal: 1.2, BEM: 0.012, USDT: 0.006, OKB: 0.00012 }[o.currency]) continue
    const buyer = bots.find((b) => b[o.currency] >= o.price)
    if (buyer) purchase(s, buyer, o.id)
  }
  if (s.orders.filter((o) => s.players[o.seller].bot).length >= 12) return
  for (const [i, p] of bots.slice(0, 10).entries()) {
    if (s.orders.some((o) => o.seller === p.id)) continue
    if (i === 0 && !s.official && p.crystal >= 500) list(s, p, 'crystal', 500, 2, 'BEM', '', false)
    else if (i === 1 && p.monkeys.length > 3 && !s.official)
      list(s, p, 'monkey', 1, 180, 'crystal', p.monkeys.at(-1)!.id, false)
    else if (i === 2) {
      const c = p.chips.find((c) => c.author === p.id) || chip(sample(program), p.id, 'Mirage')
      if (!p.chips.includes(c)) p.chips.push(c)
      list(s, p, 'chip', 1, 40, 'crystal', c.id, true)
    } else if (i === 3 && p.items.core) list(s, p, 'core', 1, 220, 'crystal', '', false)
    else if (i === 4 && p.battery > 5) list(s, p, 'battery', 3, 55, 'crystal', '', false)
    else if ((p.items.part || 0) >= 5) list(s, p, 'part', 5, 30 + i, 'crystal', '', false)
  }
}
