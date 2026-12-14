import { z } from 'zod'
import { readChip } from '../../shared/brain'
import { stationed } from './domain'
import { upgrade } from '../../shared/rules'
import type { Player, Monkey } from '../../shared/model'
import { bonusLevel, passReward } from '../../shared/model'
import {
  type State,
  accrued,
  credit,
  chip,
  check,
  collect,
  member,
  notify,
  randomInt,
  rarity,
  sample,
  time,
  DAY,
  uid,
  currencies,
  monkey,
  pickArt,
  quest,
  GameError,
} from './domain'
import { license, inventory, items, list, purchase } from './market'
import { loss, revenge } from './rewards'
import { testMode } from './auth'
const int = z.number().int().nonnegative()
const qty = int.min(1).max(1000000)
const text = z
  .string()
  .trim()
  .max(60)
  .regex(/^[^<>\u0000-\u001f]*$/)
const id = z.string().min(1).max(80)
const currency = z.enum(currencies)
const uuid = { id }
const specs = {
  summon: { count: z.union([z.literal(1), z.literal(10)]) },
  team: { ...uuid, slot: int.max(2) },
  equip: { ...uuid, slot: int.max(1) },
  fuse: { main: id, sub: id },
  forge: { name: text, hex: z.string().max(3900) },
  enhance: { ...uuid, protect: z.boolean().optional() },
  repair: {},
  shop: { item: z.enum(['battery', 'protector', 'part', 'blueprint']), qty },
  list: {
    item: z.enum(items),
    price: qty,
    currency,
    qty,
    id: z.string().max(80).optional(),
    rent: z.boolean().optional(),
  },
  buy: uuid,
  cancel: uuid,
  guildCreate: { name: text.min(1).max(18) },
  guildJoin: uuid,
  guildRegister: {},
  guildLeave: {},
  worship: uuid,
  egg: uuid,
  declare: { text },
  friend: uuid,
  steal: { ...uuid, text: text.optional() },
  help: uuid,
  collect: {},
  upgradeBase: {},
  decorate: {
    x: int.max(7),
    y: int.max(5),
    kind: z.enum(['lamp', 'tree', 'stand', 'remove']),
    art: int.max(1047).optional(),
  },
  bounty: { ...uuid, amount: qty, currency, text: text.optional() },
  hunt: uuid,
  revenge: uuid,
  observe: { level: int.min(1).max(100), slot: int.max(1) },
  premium: {},
  claim: { level: int.min(1).max(50), premium: z.boolean() },
  quest: { key: text },
  title: { title: text },
  read: {},
}
function swap(a: string[], target: string, slot: number) {
  const old = a.indexOf(target)
  if (old >= 0) a[old] = a[slot]
  a[slot] = target
}
export function tune(p: Player, id: string, protect: boolean, paid = false) {
  const c = id === 'weapon' ? undefined : p.chips.find((c) => c.id === id)
  check(id === 'weapon' || (c && !c.expires), '租用芯片不可强化 / Rental cannot be tuned')
  check(!(c ? c.broken : p.broken), '请先维修 / Repair first')
  const old = c ? c.level : p.weapon
  check(old < 15, '已达上限 / Maximum level')
  if (protect) {
    check(p.protector > 0, '缺少保护芯 / No protector')
    p.protector--
  }
  const u = upgrade(old, protect, randomInt(1000000) / 1000000)
  if (!paid) credit(p, 'crystal', -u.cost)
  if (c) {
    c.level = u.level
    c.broken = u.broken
  } else {
    p.weapon = u.level
    p.broken = u.broken
  }
  return u
}
export function repair(p: Player, paid = false) {
  if (!paid) {
    credit(p, 'crystal', -50)
    if (p.repairUntil > time()) inventory(p, 'battery', -1)
  }
  p.broken = false
  p.repairUntil = 0
  p.durability = 100
  for (const c of p.chips) c.broken = false
}
export function joinGuild(s: State, p: Player, name?: string, id?: string) {
  check(!p.guild, '请先退出公会 / Leave your guild first')
  if (name) {
    check(!s.guilds.some((g) => g.name === name))
    p.guild = uid()
    s.guilds.push({ name, id: p.guild, owner: p.id, members: [p.id], registered: false, score: 0 })
  } else {
    const g = s.guilds.find((g) => g.id === id)
    check(g && g.members.length < 48)
    p.guild = g.id
    g.members.push(p.id)
  }
}
export function action(
  s: State,
  p: Player,
  type: string,
  raw: Record<string, unknown>,
  leaders: string[],
  event: string,
) {
  check(Object.hasOwn(specs, type), '未知操作 / Unknown intent')
  const parsed = z.object(specs[type as keyof typeof specs]).safeParse(raw)
  check(parsed.success, '参数不合法 / Invalid fields')
  // Only the server-owned validator above determines the set and shape of each intent.
  const a = parsed.data as Record<string, any>
  const now = time(),
    day = Math.floor(now / DAY)
  switch (type) {
    case 'summon': {
      check(p.monkeys.length + a.count <= 1400, '背包已满 / Inventory full')
      const welcome = a.count === 10 && p.welcome === 'ticket'
      if (welcome) p.welcome = 'squad'
      else credit(p, 'crystal', -100 * a.count)
      const monkeys: Monkey[] = []
      for (let i = 0; i < a.count; i++) {
        const roll = randomInt(10000)
        let tier = roll < 4000 ? 0 : roll < 7000 ? 1 : roll < 8800 ? 2 : roll < 9800 ? 3 : 4
        if (++p.pity >= 10 || (testMode && !s.official && a.count === 10 && i === 9)) tier = Math.max(3, tier)
        if (++p.mythicPity >= 80) tier = 4
        if (tier >= 3) p.pity = 0
        if (tier === 4) {
          p.mythicPity = 0
          notify(s, p.name + ' 招募了神话猴！', p.name + ' summoned a Mythic!', 'summon')
        }
        const m = monkey(pickArt(rarity[tier]))
        if (welcome && s.official) m.starter = true
        if (tier >= 3) s.showcase = [m.art, ...(s.showcase || [])].slice(0, 12)
        p.monkeys.push(m)
        collect(p, m)
        monkeys.push(m)
      }
      quest(p, 'summon', a.count)
      return { monkeys }
    }
    case 'team':
      check(p.monkeys.some((m) => m.id === a.id))
      swap(p.team, a.id, a.slot)
      if (p.welcome === 'squad') p.welcome = 'done'
      break
    case 'equip':
      check(p.chips.some((c) => c.id === a.id))
      swap(p.equipped, a.id, a.slot)
      break
    case 'fuse': {
      const m = p.monkeys.find((m) => m.id === a.main),
        c = p.monkeys.find((m) => m.id === a.sub)
      check(
        m && c && c !== m && m.stars === c.stars && m.stars < 5,
        '同星级且低于五星 / Equal stars below five',
      )
      check(
        !s.official || (!m.starter && !c.starter),
        '试玩初始猴不能参与正式融合 / Starter units are practice only',
      )
      check(!p.team.includes(c.id) && !stationed(s, c.id), '副猴仍在出战或驻地 / Recall material monkey')
      credit(p, 'crystal', -100 * m.stars)
      p.monkeys.splice(p.monkeys.indexOf(c), 1)
      m.stars++
      m.trait = sample([m.trait, c.trait])
      if (randomInt(100) < 16) {
        m.mutant = true
        m.rarity = rarity[Math.min(4, rarity.indexOf(m.rarity) + 1)]
      }
      if (m.mutant && m.stars === 5)
        notify(s, p.name + ' 合成五星异色猴！', p.name + ' fused a five-star variant!', 'fusion')
      quest(p, 'fuse')
      return { monkey: m }
    }
    case 'forge': {
      let c
      try {
        c = readChip(a.hex)
      } catch {
        throw new GameError('网表或端口无效 / Invalid TAPNET')
      }
      check(p.chips.length < 200)
      credit(p, 'crystal', -30)
      inventory(p, 'part', -2)
      const designer = (s.creators[c.hash] ??= p.id)
      const created = chip(c, designer, a.name || 'IC-' + c.hash.slice(2, 6))
      p.chips.push(created)
      quest(p, 'forge')
      return { chip: created }
    }
    case 'enhance': {
      const result = tune(p, a.id, !!a.protect)
      if (result.success && result.level >= 10)
        notify(s, p.name + ' 超频成功 +' + result.level, p.name + ' overclocked +' + result.level, 'enhance')
      return result
    }
    case 'repair':
      repair(p)
      break
    case 'shop': {
      const costs: Record<string, number> = {
        battery: 25,
        protector: 80,
        part: 10,
        blueprint: event === 'merchant' ? 50 : 100,
      }
      credit(p, 'crystal', -a.qty * costs[a.item])
      inventory(p, a.item, a.qty)
      break
    }
    case 'list':
      return list(s, p, a.item, a.qty, a.price, a.currency, a.id, !!a.rent)
    case 'buy':
    case 'cancel':
      return purchase(s, p, a.id, type === 'cancel')
    case 'guildJoin':
      joinGuild(s, p, undefined, a.id)
      break
    case 'guildCreate':
      joinGuild(s, p, a.name)
      break
    case 'guildRegister': {
      const g = s.guilds.find((g) => g.id === p.guild)
      check(g)
      g.registered = true
      break
    }
    case 'guildLeave': {
      const g = s.guilds.find((g) => g.id === p.guild)
      check(g)
      g.members = g.members.filter((id) => id !== p.id)
      p.guild = ''
      if (!g.members.length) s.guilds.splice(s.guilds.indexOf(g), 1)
      else if (g.owner === p.id) g.owner = g.members[0]
      break
    }
    case 'declare':
      p.declaration = a.text
      break
    case 'worship': {
      check(
        leaders.includes(a.id) && p.worship !== day,
        '今日已膜拜或排名变动 / Already claimed or rank changed',
      )
      p.worship = day
      p.battery += 3
      break
    }
    case 'egg': {
      check(leaders.includes(a.id))
      credit(p, 'crystal', -5)
      const v = member(s, a.id)
      notify(v, p.name + ' 向你的金像扔了电磁蛋！', p.name + ' egged your statue!', 'egg')
      notify(s, p.name + ' 向 ' + v.name + ' 扔了电磁蛋', p.name + ' egged ' + v.name, 'egg')
      break
    }
    case 'friend': {
      const v = member(s, a.id)
      check(p !== v)
      if (p.friends.includes(v.id)) p.friends = p.friends.filter((i) => i !== v.id)
      else p.friends.push(v.id)
      break
    }
    case 'steal':
    case 'help': {
      const v = member(s, a.id)
      check(p !== v)
      const b = (v.base = accrued(v, now))
      if (type === 'steal') {
        const n = Math.floor(b.charge * 0.15)
        check(n > 0 && !p.stolen[v.id], '电量不足或今日已拿取 / Too little charge or daily limit')
        b.charge -= n
        p.battery += n
        p.stolen[v.id] = day
        b.graffiti = p.name + ' · ' + (a.text || '⚡')
        loss(v, p, 'theft', n, {}, [b.graffiti])
        // An AI neighbour can raid back. Transfer stored energy once, just like a player visit.
        if (v.bot && v.stolen[p.id] !== day) {
          const base = (p.base = accrued(p, now)),
            charge = Math.floor(base.charge * 0.15)
          if (charge) {
            base.charge -= charge
            v.battery += charge
            v.stolen[p.id] = day
            base.graffiti = v.name + ' · ⚡↩'
            loss(p, v, 'theft', charge, {}, [base.graffiti])
          }
        }
        return { amount: n }
      }
      check(v.guild && v.guild === p.guild && !p.helped[v.id], '需为同公会且每日一次 / Guildmates once a day')
      b.charge = Math.min(48 * b.level, b.charge + 3)
      p.helped[v.id] = day
      notify(v, p.name + ' 帮你加速了充能', p.name + ' boosted your charge')
      break
    }
    case 'collect': {
      const b = (p.base = accrued(p, now)),
        c = Math.floor(b.stored),
        n = Math.floor(b.charge)
      credit(p, 'crystal', c)
      p.battery += n
      b.stored -= c
      b.charge -= n
      return { crystal: c, battery: n }
    }
    case 'upgradeBase':
      check(p.base.level < 10)
      credit(p, 'crystal', -200 * p.base.level)
      p.base = accrued(p, now)
      p.base.level++
      break
    case 'decorate': {
      if (a.kind === 'stand') check(p.monkeys.some((m) => m.art === a.art))
      p.base.decor = p.base.decor.filter((d) => d.x !== a.x || d.y !== a.y)
      if (a.kind !== 'remove') p.base.decor.push({ x: a.x, y: a.y, kind: a.kind, art: a.art })
      break
    }
    case 'bounty': {
      const v = member(s, a.id)
      check(
        v !== p && p.ledger.some((l) => l.by === a.id && !l.avenged),
        '请从生死簿选仇人 / Choose an unresolved rival',
      )
      check(a.currency !== 'OKB' && (!s.official || a.currency === 'crystal'))
      check(
        !s.bounties.some((b) => b.target === v.id && b.issuer === p.id && !b.paidTo),
        '已有悬赏 / Already wanted',
      )
      credit(p, a.currency, -a.amount)
      s.bounties.unshift({
        id: uid(),
        issuer: p.id,
        issuerName: p.name,
        name: v.name,
        target: v.id,
        amount: a.amount,
        currency: a.currency,
        hunters: [],
        time: now,
        text: a.text || '',
      })
      notify(
        s,
        '通缉 ' + v.name + ' · ' + a.amount + ' ' + a.currency,
        'Wanted ' + v.name + ' · ' + a.amount + ' ' + a.currency,
        'bounty',
      )
      break
    }
    case 'hunt': {
      const b = s.bounties.find((b) => b.id === a.id)
      check(b && !b.paidTo && b.target !== p.id && !b.hunters.includes(p.id))
      b.hunters.push(p.id)
      break
    }
    case 'revenge':
      return revenge(s, p, member(s, a.id))
    case 'observe': {
      const first = s.firsts.find((f) => f.level === a.level)
      check(first)
      const c = first.chips[a.slot]
      credit(p, 'crystal', -10)
      const author = member(s, first.id)
      credit(author, 'crystal', 10)
      author.royalties += 10
      author.rentals++
      return { chip: license(p, c, now + 7 * DAY) }
    }
    case 'premium':
      check(!p.premium)
      credit(p, 'crystal', -1000)
      p.premium = true
      break
    case 'claim': {
      const k = (a.premium ? 'p' : 'f') + a.level
      check(!p.claims.includes(k) && (!a.premium || p.premium) && bonusLevel(p.passXP) >= a.level)
      const gift = passReward(a.level, a.premium)
      p.claims.push(k)
      inventory(p, gift.key as 'crystal' | 'battery' | 'protector', gift.amount)
      return gift
    }
    case 'quest': {
      const q = p.quests.find((q) => q.key === a.key)
      check(q && !q.claimed && q.progress >= q.goal)
      q.claimed = true
      p.passXP = Math.min(5000, p.passXP + q.xp)
      break
    }
    case 'title':
      check(!a.title || p.titles.includes(a.title))
      p.title = a.title
      break
    case 'read':
      p.notices = []
      break
  }
  return {}
}
