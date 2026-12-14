import { BOTS, combatState, stats, loadPrograms, type Combatant } from '../../../shared/combat/index'
import {
  FAMILIES,
  HZ,
  RADIUS,
  canStep,
  clamp,
  distance,
  field,
  point,
  polar,
  type BattleProfile,
  type Sidekick,
  type Loot,
  type Point,
  type BattleEvent,
  type Landmark,
  type Skill,
  type Zone,
  type BattleInput,
} from '../../../shared/world'
import type { Chip } from '../../../shared/brain/index'
export { BOTS }

export const MECHANISMS = [
  'mirror',
  'hive',
  'laser',
  'frost',
  'siphon',
  'quake',
  'cloak',
  'rewind',
  'nova',
  'overload',
]
export type Channel = { object: string; until: number; kind: 'gate' | 'airdrop' }
export type Actor = Point & {
  p: BattleProfile
  bot: boolean
  mob: boolean
  boss: boolean
  level: number
  body: Combatant
  energy: number
  aim?: Point
  facing: number
  bag: Loot
  kills: number
  next: Record<Skill, number>
  channel?: Channel
  interact: boolean
  velocity: Point
  moveUntil: number
  nav?: BattleInput['navigate']
  skill?: Skill
  attack: boolean
  sides: Sidekick[]
  programs: Chip[]
  memory: number[][]
  proc: number[]
  summary: string[]
  behavior: number
  mechanism?: string
  timer: number
  warning?: Point
  path?: Point[]
  pathAt: number
  destination?: Point
  room: Room
  spawn: number
  immunity: number
  entry: number
}
export type Room = {
  zone: Zone
  age: number
  objects: Landmark[]
  actors: Map<string, Actor>
  events: BattleEvent[]
  restore: Map<string, number>
  privateKey?: string
  damage: Map<string, number>
  scores: Map<string, number>
  respawns: { at: number; p: Point }[]
  round: number
}
export function createRoom(zone: Zone, rand: () => number): Room {
  return {
    zone,
    age: 0,
    actors: new Map(),
    objects: field(zone, rand),
    events: [],
    restore: new Map(),
    damage: new Map(),
    scores: new Map(),
    respawns: [],
    round: 0,
  }
}
export function createActor(
  p: BattleProfile,
  room: Room,
  position: Point,
  tick: number,
  bot = false,
  level = 1,
  monster?: { index: number; boss: boolean; scale: number },
): Actor {
  const body = combatState(stats(p)),
    s = body.stats
  if (monster) {
    const boss = monster.boss
    body.hp = s.hp = Math.round((boss ? (room.zone === 'black' ? 6500 : 1400) : 92) * monster.scale)
    s.attack = (boss ? 46 : 22) * Math.sqrt(monster.scale)
    s.armor = boss ? 38 : 10
    s.speed = boss ? 2.1 : 2.7
  }
  const programs = monster ? [] : loadPrograms(p)
  const actor: Actor = {
    p,
    room,
    ...point(position),
    level,
    bot,
    mob: !!monster,
    boss: !!monster?.boss,
    body,
    energy: 100,
    facing: 0,
    bag: {},
    kills: 0,
    next: { q: 0, e: 0, r: 0, roll: 0, attack: 0 },
    interact: false,
    velocity: { x: 0, y: 0 },
    moveUntil: 0,
    attack: false,
    programs,
    sides: monster
      ? []
      : p.team.slice(1, 3).map((unit) => ({ ...unit, ...point(position), action: 'follow', pulse: 0 })),
    memory: programs.map((chip) => Array(chip.states).fill(0)),
    proc: [0, 0],
    summary: [],
    behavior: Math.max(
      0,
      BOTS.findIndex((b) => b.id === p.id),
    ),
    timer: tick + 60,
    mechanism: monster?.boss ? MECHANISMS[monster.index % 10] : undefined,
    pathAt: 0,
    spawn: tick,
    entry: tick,
    immunity: 0,
  }
  room.actors.set(p.id, actor)
  return actor
}
export function mobProfile(index: number, boss: boolean, name?: string): BattleProfile {
  const family = FAMILIES[index % 8]
  return {
    id: 'npc-' + index,
    name: name || (boss ? '失控硅核' : '游离脉冲 ' + index),
    team: [{ family, stars: boss ? 5 : 1, rarity: boss ? 'MYTHIC' : 'N' }],
    chips: [],
  }
}
export function hostile(a: Actor, b: Actor, tick: number) {
  if (a === b || a.room !== b.room || !b.body.hp || (a.mob && b.mob)) return false
  if (a.mob || b.mob) return true
  if (a.immunity > tick || b.immunity > tick) return false
  if (['green', 'city', 'vault', 'tower'].includes(a.room.zone)) return false
  return !a.p.guild || a.p.guild !== b.p.guild
}
export function nearest<T extends Point>(
  a: Point,
  all: Iterable<T>,
  filter: (b: T) => boolean,
  limit = Infinity,
) {
  let best: T | undefined
  for (const b of all) {
    if (!filter(b)) continue
    const d = distance(a, b)
    if (d < limit) {
      best = b
      limit = d
    }
  }
  return best
}
export function randomSpot(room: Room, rand: () => number, spread = 0.84) {
  for (let i = 0; i < 20; i++) {
    const p = polar((0.14 + rand() * (spread - 0.14)) * RADIUS[room.zone], rand() * Math.PI * 2)
    if (canStep(room.objects, RADIUS[room.zone], p)) return p
  }
  return { x: 0, y: 0 }
}
export function advance(a: Actor, dir: Point, len: number) {
  const norm = Math.hypot(dir.x, dir.y)
  if (!norm || !len) return
  const r = RADIUS[a.room.zone]
  const count = Math.ceil(Math.abs(len) / 0.35)
  for (let k = 0; k < count; k++) {
    const x = a.x + ((dir.x / norm) * len) / count,
      y = a.y + ((dir.y / norm) * len) / count
    if (canStep(a.room.objects, r, { x, y: a.y })) a.x = x
    if (canStep(a.room.objects, r, { x: a.x, y })) a.y = y
  }
}
export function steer(a: Actor, goal: Point, speed: number) {
  const d = distance(goal, a),
    theta = Math.atan2(goal.y - a.y, goal.x - a.x)
  if (d < 0.12) return
  const step = Math.min(d, speed / HZ)
  for (const turn of [0, 0.52, -0.52, 1.04, -1.04, 1.58, -1.58, 1.95, -1.95]) {
    const delta = polar(step, theta + turn),
      p = { x: a.x + delta.x, y: a.y + delta.y }
    // Look ahead for reliable glancing motion around rocks and walls.
    if (!canStep(a.room.objects, RADIUS[a.room.zone], p)) continue
    if (
      !turn &&
      !canStep(a.room.objects, RADIUS[a.room.zone], { x: p.x + delta.x * 2, y: p.y + delta.y * 2 })
    )
      continue
    a.facing = theta + turn
    a.x = p.x
    a.y = p.y
    break
  }
}
// Small visibility graph for click-to-walk. Route only around obstructions that
// intersect the requested line. In particular a plot behind a wall stays reachable.
function visible(nodes: Landmark[], a: Point, b: Point) {
  const x = b.x - a.x,
    y = b.y - a.y,
    s = x * x + y * y
  return nodes.every((n) => {
    const t = s ? clamp(((n.x - a.x) * x + (n.y - a.y) * y) / s, 0, 1) : 0
    return (n.x - a.x - t * x) ** 2 + (n.y - a.y - t * y) ** 2 >= (n.radius + 0.4) ** 2
  })
}
function plan(a: Actor, end: Point) {
  const radius = RADIUS[a.room.zone]
  const solids = a.room.objects.filter(
    (o) => o.kind === 'station' || o.kind === 'statue' || o.kind === 'rock',
  )
  if (canStep(solids, radius, end) && visible(solids, a, end)) return [point(end)]
  const samples: Point[] = []
  for (const o of solids) {
    for (let j = 0; j < 10; j++) {
      const angle = (2 * Math.PI * j) / 10
      const p = polar((o.radius + 0.48) / Math.cos(Math.PI / 10), angle)
      p.x += o.x
      p.y += o.y
      if (canStep(solids, radius, p)) samples.push(p)
    }
  }
  const goal = canStep(solids, radius, end) ? point(end) : nearest(end, samples, () => true)
  if (!goal) return []
  const nodes = [point(a), goal, ...samples]
  const via = new Int32Array(nodes.length).fill(-1)
  const cost = new Float64Array(nodes.length).fill(Infinity)
  const open = new Set([0])
  cost[0] = 0
  while (open.size) {
    let index = 0,
      min = Infinity
    for (const i of open) {
      const estimate = cost[i] + distance(nodes[i], goal)
      if (estimate < min) {
        min = estimate
        index = i
      }
    }
    open.delete(index)
    if (index === 1) {
      const path: Point[] = []
      for (let i = 1; i > 0; i = via[i]) path.unshift(nodes[i])
      return path
    }
    for (let i = 1; i < nodes.length; i++) {
      const through = cost[index] + distance(nodes[index], nodes[i])
      if (cost[i] <= through || !visible(solids, nodes[index], nodes[i])) continue
      cost[i] = through
      via[i] = index
      open.add(i)
    }
  }
  return []
}
export function navigate(a: Actor, end: Point, speed: number, tick: number) {
  if (!a.path || !a.destination || tick >= a.pathAt || distance(a.destination, end) > 1) {
    a.destination = point(end)
    a.path = plan(a, end)
    a.pathAt = tick + 80
  }
  if (a.path.length && distance(a, a.path[0]) < 0.025) a.path.shift()
  // On a solid map marker the last path point is the approach, not the
  // building centre. Stop steering once the approach has been reached.
  if (!a.path.length) {
    a.nav = undefined
    a.path = undefined
    return
  }
  const p = a.path[0]
  a.facing = Math.atan2(p.y - a.y, p.x - a.x)
  advance(a, { x: p.x - a.x, y: p.y - a.y }, Math.min(speed / HZ, distance(p, a)))
}
export function addLog(a: Actor, line: string) {
  a.summary.push(line)
  if (a.summary.length > 12) a.summary.shift()
}
const aimLimit = 2 * Math.max(...Object.values(RADIUS))
export const limitCoord = (v: number) => clamp(v, -aimLimit, aimLimit)
export function mapTarget(p: Point, zone: Zone) {
  const d = Math.hypot(p.x, p.y)
  if (d <= RADIUS[zone]) return point(p)
  // Project off-map clicks radially, preserving the selected bearing.
  return polar(RADIUS[zone] - 0.01, Math.atan2(p.y, p.x))
}
