import type { BattleResult, Loot } from '../../shared/battle-types'
import { LOOT_KEYS } from '../../shared/battle-types'
import type { Player, Ledger, Report } from '../../shared/model'
import {
  type State,
  time,
  notify,
  uid,
  quest,
  credit,
  member,
  refresh,
  profile,
  check,
  randomInt,
} from './domain'
import { duel } from '../../shared/combat'
import { inventory } from './market'
import { money } from '../../shared/rules'
export function loss(
  p: Player,
  k: Player,
  reason: Ledger['reason'],
  amount: number,
  items: Loot,
  summary: string[],
) {
  p.ledger.unshift({
    id: uid(),
    by: k.id,
    name: k.name,
    time: time(),
    amount,
    reason,
    avenged: false,
    items,
    summary,
  })
  if (p.ledger.length > 150) p.ledger.pop()
  notify(p, k.name + ' 留下了一笔旧账', 'New rival · ' + k.name, 'blood')
}
function avenge(s: State, k: Player, v: Player, bonus: Loot) {
  const rivalry = k.ledger.find((l) => l.by === v.id && !l.avenged)
  if (rivalry) {
    for (const l of k.ledger.filter((l) => l.by === v.id)) l.avenged = true
    quest(k, 'revenge')
    bonus.trophy = (bonus.trophy || 0) + 1
    notify(s, k.name + ' 向 ' + v.name + ' 讨回信标', k.name + ' reclaimed a beacon from ' + v.name, 'revenge')
  }
  for (const b of s.bounties)
    if (b.target === v.id && !b.paidTo && (b.hunters.includes(k.id) || b.issuer === k.id)) {
      b.paidTo = k.id
      credit(k, b.currency, b.amount)
      const owner = member(s, b.issuer)
      notify(
        owner,
        '血仇得报 · ' + k.name + ' 击败 ' + v.name,
        'Vendetta settled · ' + k.name + ' beat ' + v.name,
        'revenge',
      )
      if (k !== owner) {
        for (const l of owner.ledger) if (l.by === v.id) l.avenged = true
        quest(owner, 'revenge')
      }
    }
}
export function addReport(p: Player, r: BattleResult): Report {
  const report = {
    ...r,
    art: p.monkeys.find((m) => m.id === p.team[0])?.art,
    value:
      (r.loot.crystal || 0) +
      (r.loot.core || 0) * 220 +
      (r.loot.part || 0) * 10 +
      (r.loot.shard || 0) * 65 +
      (r.loot.blueprint || 0) * 100,
    idKey: uid(),
    time: time(),
  }
  p.reports.unshift(report)
  if (p.reports.length > 15) p.reports.length = 15
  return report
}
export function resolve(s: State, r: BattleResult) {
  const p = s.players[r.id]
  if (!p) return
  if (r.cancelled) {
    if (!p.bot) p.active = 'city'
    return
  }
  if (r.tutorial) {
    if (p.welcome === 'rift') {
      p.welcome = 'ticket'
      p.active = 'city'
      notify(p, '迎新十连券已入账', 'Welcome ten-pull ticket received', 'welcome')
    }
    return
  }
  const v = r.target ? s.players[r.target] : undefined
  const bonus: Loot = {}
  if ((r.kind === 'kill' || r.kind === 'revenge') && v && v !== p) {
    p.kills++
    if (r.zone === 'red') p.redKills++
    const key = p.id + '>' + v.id
    s.wins[key] = (s.wins[key] || 0) + 1
    if (s.wins[key] + (s.wins[v.id + '>' + p.id] || 0) > 3 && s.wins[v.id + '>' + p.id]) {
      if (!p.nemesis.includes(v.id)) {
        p.nemesis.push(v.id)
        v.nemesis.push(p.id)
      }
    }
    if (r.zone !== 'siege') avenge(s, p, v, bonus)
  }
  if (r.kind === 'death') {
    if (v && p !== v && ['red', 'yellow', 'black'].includes(r.zone))
      loss(p, v, 'kill', r.lost.crystal || 0, r.lost, r.summary)
    if (r.zone === 'red' || r.zone === 'black') p.repairUntil = time() + 600000
    if (r.zone !== 'green') p.durability = Math.max(0, p.durability - 10)
  }
  if (r.kind === 'tower' && r.level === p.tower + 1) {
    p.tower = r.level
    quest(p, 'tower')
    if (!s.firsts.some((f) => f.level === r.level)) {
      s.firsts.push({
        level: r.level,
        id: p.id,
        name: p.name,
        time: time(),
        chips: profile(p).chips.map((c) => ({ ...p.chips.find((m) => m.hash === c.hash)! })),
      })
      notify(s, p.name + ' 首通 ' + r.level + ' 层', p.name + ' cleared floor ' + r.level + ' first', 'tower')
    }
  }
  if (r.kind === 'siege') {
    quest(p, 'siege')
    const winner = r.guild || Object.entries(r.scores || {}).sort((a, b) => b[1] - a[1])[0]?.[0]
    if (winner && time() - s.lastSiege > 60000) {
      s.lastSiege = time()
      s.champion = winner
      for (const g of s.guilds) g.score += r.scores?.[g.id] || 0
      notify(s, '王座归属 · ' + winner, 'Throne captured · ' + winner, 'siege')
    }
  }
  // The field includes wild drops in the bag. Only terminal results can credit bag contents.
  if (['extract', 'tower', 'vault', 'death', 'siege', 'defense'].includes(r.kind)) {
    if (r.kind !== 'defense') p.active = 'city'
    for (const item of LOOT_KEYS) if (r.loot[item]) inventory(p, item, r.loot[item]!)
    p.points += r.loot.voucher || 0
  }
  for (const item of LOOT_KEYS) if (bonus[item]) inventory(p, item, bonus[item]!)
  const report = addReport(p, r.kind === 'kill' && bonus.trophy ? { ...r, kind: 'revenge' } : r)
  if (r.kind === 'extract') {
    p.profit += report.value
    quest(p, 'extract')
    if (r.zone === 'red' && report.value >= 400)
      notify(
        s,
        p.name + ' 携出 ' + report.value + ' 晶矿等值',
        p.name + ' extracted ' + report.value + ' in loot',
        'extract',
      )
  }
  if (r.loot.core || r.loot.skin) notify(s, p.name + ' 发现稀有信物！', p.name + ' found a rare relic!', 'drop')
  refresh(p)
  return report
}
export function revenge(s: State, p: Player, v: Player) {
  const bounty = s.bounties.some((b) => b.target === v.id && !b.paidTo && b.hunters.includes(p.id))
  check(
    p !== v && (p.ledger.some((l) => !l.avenged && l.by === v.id) || bounty),
    '没有待追踪的敌人 / No active rival',
  )
  check(p.battery >= 1, '电量不足 / No battery')
  p.battery--
  const d = duel(profile(p), profile(v), randomInt(0x7fffffff))
  const loot: Loot = d.won ? { crystal: 15 } : {} // 1.5x the standard 10-crystal duel reward
  if (d.won) {
    avenge(s, p, v, loot)
    credit(p, 'crystal', loot.crystal!)
    if (loot.trophy) inventory(p, 'trophy', loot.trophy)
  }
  const report = addReport(p, {
    kind: d.won ? 'revenge' : 'death',
    id: p.id,
    name: p.name,
    target: v.id,
    targetName: v.name,
    zone: 'city',
    level: 1,
    loot,
    lost: {},
    kills: +d.won,
    summary: d.summary,
    chips: profile(p).chips.map((c) => c.hash) as [string, string],
  })
  return { won: d.won, report }
}
export function bountyHunt(s: State, now = time()) {
  for (const b of s.bounties) {
    if (b.paidTo || !s.bots || now - b.time < 30000) continue
    const hunter = Object.values(s.players).find(
      (p) => p.bot && +p.id.slice(4) < s.bots && p.id !== b.target && p.battery > 0,
    )
    if (!hunter) continue
    if (!b.hunters.includes(hunter.id)) b.hunters.push(hunter.id)
    const win = revenge(s, hunter, member(s, b.target))
    if (win.won) {
      const holder = member(s, b.issuer)
      addReport(holder, {
        ...win.report,
        id: holder.id,
        name: holder.name,
        loot: {},
        summary: ['Hunter · ' + hunter.name, ...win.report.summary],
      })
    }
    break
  }
}
