import { FAMILIES, type Family, type Unit, type BattleProfile, type Skill } from '../battle-types'
import { clamp, rng } from '../world'
import { readChip, runChip, compileChip, type Chip } from '../brain/index'

export const BOTS = [
  '青柚电池',
  'Echo·华',
  '薄荷晶圆',
  'Milo',
  '倒带城主',
  '布丁比特',
  'N0VA',
  '乌云在跑',
  '茶色方波',
  '竖琴',
  'Tango 9',
  '风铃侠',
  'Hopper',
  '77号线',
  '晚安量子',
  '一颗玻璃',
  '雨燕',
  '泡泡蓝',
  '苔藓',
  'MOSS',
  '风笛',
  '南风未眠',
  'Pixel Fizz',
  '红柿',
  '晨星漫游',
  'Vanilla',
  '满格信号',
  '双面铜',
  'Koi',
  '花椒',
  '热寂',
  '雨后',
  '海盐汽水',
  '林中巴士',
  '龙胆',
  'Si-28',
  '翡翠萝卜',
  '转角',
  'Octet',
  '晚风葡萄',
].map((name, i) => ({ name, id: 'bot-' + i }))

export function botProfile(i: number): BattleProfile {
  const family = FAMILIES[i % 8]
  const team: Unit[] = [0, 1, 2].map((j) => ({
    family: j === 2 && i % 3 ? FAMILIES[(i + 1) % 8] : family,
    rarity: i % 5 === 0 ? 'R' : 'N',
    stars: 1,
  }))
  const chips = [compileChip(i % 3 ? 'rage' : 'scavenger'), compileChip(i % 2 ? 'guard' : 'scavenger')].map(
    (c) => ({ hash: c.hash, hex: c.hex, level: 0 }),
  )
  return { ...BOTS[i], team, chips, guild: 'AI-' + (1 + (i % 4)) }
}
export function bonds(team: Unit[]) {
  if (team.length !== 3) return []
  const families = team.map((s) => s.family)
  const result: string[] = []
  for (const family of new Set(families)) {
    const same = families.filter((f) => f === family).length
    if (same > 1) result.push(family + ':' + same)
  }
  for (const [a, b] of [
    ['NAND', 'LATCH'],
    ['SHIFT', 'CMP'],
    ['DECODER', 'COUNTER'],
    ['DIVIDER', 'MUX'],
  ] as const)
    if (families.includes(a) && families.includes(b)) result.push(a + '+' + b)
  return result
}
export const QUALITY = { N: 0, R: 0.06, SR: 0.12, SSR: 0.18, MYTHIC: 0.25 }
export function stats(profile: BattleProfile) {
  const team = profile.team,
    buffs = bonds(team),
    family = team[0].family
  const bonus = clamp(profile.bonus ?? 0, 0, 0.12)
  const amp =
    team.reduce(
      (n, m, i) =>
        n +
        (i === 0 ? 0.62 : 0.19) *
          (QUALITY[m.rarity] + 0.14 * (m.stars - 1) + (m.mutant ? 0.045 : 0) + (m.trait?.length ? 0.02 : 0)),
      1,
    ) + bonus
  const pair = buffs.some((b) => b.endsWith(':3')) ? 0.1 : buffs.some((b) => b.endsWith(':2')) ? 0.05 : 0
  const harmonics = buffs.includes('NAND+LATCH') ? 0.1 : 0
  const charge = buffs.includes('SHIFT+CMP') ? 0.1 : 0
  const chain = buffs.includes('DECODER+COUNTER') ? 0.09 : 0
  const field = buffs.includes('DIVIDER+MUX') ? 0.12 : 0
  const affinity = {
    NAND: 1.045,
    CMP: 1.05,
    LATCH: 0.968,
    SHIFT: 0.964,
    COUNTER: 1.052,
    DIVIDER: 1.035,
    MUX: 0.98,
    DECODER: 0.945,
  }
  return {
    buffs,
    family,
    hp: Math.round(390 * amp * (1 + pair + harmonics)),
    attack: Math.round(
      33 * affinity[family] * amp * (1 + pair + chain + clamp(profile.weaponLevel ?? 0, 0, 15) * 0.035),
    ),
    armor: Math.round(24 * amp * (1 + pair + field)),
    crit: 0.1 + charge,
    speed: 6 * (family === 'SHIFT' ? 1.25 : 1),
    drop: team.some((m) => m.family === 'DECODER') ? 1.15 : 1,
    chip: profile.chips.slice(0, 2).map((c) => 1 + clamp(c.level, 0, 15) * 0.03),
  }
}
export type Stats = ReturnType<typeof stats>
export function combatState(stats: Stats) {
  return {
    hp: stats.hp,
    shield: 0,
    slow: 0,
    stun: 0,
    expose: 0,
    invincible: 0,
    critical: 0,
    stacks: 0,
    marks: 0,
    remember: 0,
    reflect: 0,
    stats,
  }
}
export type Combatant = ReturnType<typeof combatState>
export function maintain(c: Combatant, tick: number) {
  if (tick % 60 === 0 && c.stats.family === 'LATCH' && c.remember) {
    c.shield = Math.min((c.stats.hp * 0.35) | 0, c.shield + Math.round(c.remember * 0.23))
    c.reflect = tick + 25
    c.remember = 0
  }
}
export function restore(c: Combatant, value: number, kind: 'shield' | 'hp') {
  const before = c[kind]
  c[kind] = Math.min(Math.round(c.stats.hp * (kind === 'shield' ? 0.35 : 1)), before + Math.round(value))
  return c[kind] - before
}
export const STRENGTH: Record<Skill, number> = { attack: 1, roll: 0, q: 1.3, e: 2.25, r: 3.4 }
export function strike(
  a: Combatant,
  b: Combatant,
  skill: Skill | 'side' | 'chain',
  tick: number,
  rand: () => number,
  scale = 1,
) {
  const family = a.stats.family,
    foe = b.stats.family
  const strong = (FAMILIES.indexOf(family) + 1) % 8 === FAMILIES.indexOf(foe)
  const crit = rand() < a.stats.crit || a.critical > tick
  const potency = skill === 'side' ? 0.38 : skill === 'chain' ? 0.55 : STRENGTH[skill]
  const miss = b.invincible > tick || b.hp <= 0 || a.hp <= 0 || !potency
  if (miss) return { damage: 0, absorbed: 0, heal: 0, reflected: 0, crit: false, strong: false, chain: false }
  const basic = skill === 'attack'
  if (basic) a.stacks++
  const chain = basic && family === 'COUNTER' && a.stacks % 4 === 0
  const burst = basic && family === 'NAND' && ++b.marks % 3 === 0
  const execute = family === 'CMP' && b.hp < b.stats.hp * 0.35
  const pierce = family === 'DECODER'
  const wounded = a.hp < a.stats.hp * 0.45
  if (pierce) b.expose = tick + 80
  if (family === 'DIVIDER') b.slow = tick + 35
  if (skill === 'q') b.stun = tick + 10
  const armor = b.stats.armor * (b.expose > tick ? 0.25 : 1)
  const base = scale * a.stats.attack * (potency + (burst ? 0.51 : 0)) * (0.9 + 0.2 * rand())
  const dmg =
    ((base * 100) / (100 + armor)) *
    (crit ? (execute ? 2.4 : 1.5) : execute ? 1.44 : 1) *
    (strong ? 1.11 : 1) *
    (family === 'MUX' && !wounded ? 1.1 : 1) *
    (foe === 'MUX' && b.hp < b.stats.hp * 0.45 ? 0.91 : 1)
  const gross = Math.max(1, Math.round(dmg)),
    absorbed = Math.min(b.shield, gross),
    damage = Math.min(b.hp, gross - absorbed)
  b.shield -= absorbed
  b.hp -= damage
  b.remember += damage
  const heal = family === 'MUX' && wounded ? restore(a, damage * 0.11, 'hp') : 0
  const reflected = b.reflect > tick && a.invincible <= tick ? Math.min(a.hp - 1, Math.round(gross * 0.22)) : 0
  a.hp -= reflected
  return { damage, absorbed, heal, reflected, crit, strong, chain }
}

export function loadPrograms(p: BattleProfile) {
  return [0, 1].map((i) => {
    const c = p.chips[i]
    if (!c) return compileChip(i ? 'guard' : 'rage')
    const loaded = readChip(c.hex)
    if (loaded.hash !== c.hash) throw Error('Chip hash mismatch')
    return loaded
  })
}

export type DuelResult = {
  won: boolean
  ticks: number
  hp: number
  enemyHp: number
  casts: number
  actions: number
  summary: string[]
}
/** Offline arena for revenge. Each entrant rolls initiative independently each tick.
 * Uses the same gate pins, cooldown effects, damage, limits and guard budget as the field. */
export function duel(left: BattleProfile, right: BattleProfile, seed = 1): DuelResult {
  const rand = rng(seed),
    sides = [left, right].map((p) => ({
      body: combatState(stats(p)),
      programs: loadPrograms(p),
      state: [[], []] as number[][],
      power: 0.84 + 0.32 * rand(),
      attack: Math.floor(rand() * 9),
      e: Math.floor(25 + rand() * 68),
      roll: Math.floor(8 + rand() * 67),
      q: Math.floor(rand() * 50),
      r: Math.floor(80 + rand() * 155),
    }))
  let casts = 0,
    actions = 0,
    t = 0
  const summary: string[] = []
  while (++t <= 1200 && sides.every((s) => s.body.hp > 0)) {
    const first = rand() < 0.5 ? 0 : 1
    for (const i of [first, 1 - first]) {
      const s = sides[i],
        a = s.body,
        b = sides[1 - i].body
      if (!a.hp || !b.hp || a.stun > t) continue
      maintain(a, t)
      const cast = (skill: Skill | 'side' | 'chain', scale = 1) => {
        const d = strike(a, b, skill, t, rand, s.power * scale)
        if (d.chain) strike(a, b, 'chain', t, rand, s.power)
        if (d.damage && skill !== 'side')
          summary.push((i ? 'B' : 'A') + ' ' + skill + ' ' + d.damage + (d.crit ? '!' : ''))
        casts++
      }
      if (t % 4 === 0)
        s.programs.forEach((chip: Chip, j) => {
          const out = runChip(
            chip,
            {
              enemy: true,
              weak: b.hp < b.stats.hp * 0.35,
              close: true,
              drop: false,
              hp: a.hp / a.stats.hp,
              phase: t / 4 + 7 * j,
            },
            s.state[j].length ? s.state[j] : undefined,
          )
          s.state[j] = out.nextState
          actions++
          if ((t / 4 + j * 2) % 4 !== 0) return
          if (out.action === 'shield') restore(a, 13 * (a.stats.chip[j] || 1), 'shield')
          if (out.action === 'attack' || out.action === 'focus')
            cast('side', (a.stats.chip[j] || 1) * (out.action === 'focus' ? 1.25 : 1))
          if (out.action === 'retreat' || out.action === 'kite') restore(a, 4, 'shield')
        })
      if (t >= s.roll) {
        s.roll = t + 60 + Math.floor(rand() * 50)
        a.invincible = t + 7
        if (a.stats.family === 'SHIFT') a.critical = t + 40
      }
      if (t >= s.attack) {
        cast('attack')
        s.attack = t + (a.slow > t ? 14 : 11)
      }
      if (t >= s.q) {
        cast('q')
        s.q = t + 80
      }
      if (t >= s.e) {
        cast('e')
        s.e = t + 140
      }
      if (t >= s.r) {
        cast('r')
        s.r = t + 320
      }
    }
  }
  const [a, b] = sides.map((s) => s.body)
  return { won: a.hp > b.hp, ticks: t - 1, hp: a.hp, enemyHp: b.hp, casts, actions, summary: summary.slice(-7) }
}
export const simulateDuel = duel
