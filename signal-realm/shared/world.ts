import type { Point, Landmark, Station, Zone, Skill, Loot } from './battle-types'
import { LOOT_KEYS } from './battle-types'
export * from './battle-types'

export const HZ = 20
export const ROUND = 720
export const CAPACITY = 24
// The original survey remains authoritative for deeds and inner landmarks.
// Changing the playable perimeter must never move a player's plot.
export const CORE_RADIUS: Record<Zone, number> = {
  city: 34,
  green: 44,
  yellow: 50,
  red: 56,
  black: 62,
  tower: 20,
  vault: 26,
  siege: 48,
}
export const RADIUS: Record<Zone, number> = {
  ...CORE_RADIUS,
  city: 41,
  green: 53,
  yellow: 60,
  red: 67,
  black: 74,
}
export const PROMENADE = 36.8
export const QUAY = PROMENADE - 3.4
const branches: Station[] = ['market', 'guild', 'forge', 'expedition', 'bounty', 'collection']
export const CD: Record<Skill, number> = { attack: 0.55, roll: 3, q: 4, e: 7, r: 16 }
export const ENERGY: Record<Skill, number> = { attack: 0, roll: 0, q: 10, e: 20, r: 45 }
export const STATIONS: Station[] = [
  'expedition',
  'market',
  'forge',
  'fusion',
  'summon',
  'guild',
  'honor',
  'base',
  'tower',
  'pass',
  'collection',
  'bounty',
]
export const LOOT_RATE: Record<Zone, number> = {
  city: 0,
  green: 1,
  yellow: 2.5,
  red: 6,
  black: 8,
  tower: 1,
  vault: 9,
  siege: 0,
}
export const isPvp = (zone: Zone) => ['yellow', 'red', 'black', 'siege'].includes(zone)
export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
export const polar = (r: number, a: number) => ({ x: r * Math.cos(a), y: r * Math.sin(a) })
export const clamp = (x: number, min: number, max: number) => Math.max(min, Math.min(max, x))
export const point = (p: Point) => ({ x: p.x, y: p.y })
export function rng(seed: number) {
  let n = seed | 0
  return () => {
    n = (n + 0x6d2b79f5) | 0
    let x = Math.imul(n ^ (n >>> 15), 1 | n)
    x ^= x + Math.imul(x ^ (x >>> 7), 61 | x)
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296
  }
}
export function bagCount(bag: Loot) {
  return LOOT_KEYS.reduce(
    (n, key) => n + Math.ceil((bag[key] ?? 0) / (key === 'crystal' ? 100 : key === 'part' ? 10 : 1)),
    0,
  )
}
export function cityMap(): Landmark[] {
  return [
    ...STATIONS.map((station, i) => ({
      kind: 'station' as const,
      station,
      id: station,
      radius: 2.3,
      ...polar(i % 2 === 0 ? 13 : 18, (i * Math.PI) / 6 - Math.PI / 2),
    })),
    { id: 'power', kind: 'statue', x: -4, y: -2, radius: 1.4 },
    { id: 'wealth', kind: 'statue', x: 4, y: -2, radius: 1.4 },
    ...branches.map((station, i) => ({
      id: 'promenade-' + station,
      kind: 'station' as const,
      station,
      radius: 2.3,
      // Corridors between the forty registered plots on each street.
      ...polar(PROMENADE, ((Math.floor((i * 40) / branches.length) + 0.5) * Math.PI) / 20),
    })),
  ]
}
export function field(zone: Zone, random: () => number): Landmark[] {
  if (zone === 'city') return cityMap()
  const radius = RADIUS[zone],
    nodes: Landmark[] = []
  const claims = PLOTS.filter((p) => p.zone === zone)
  const place = (kind: Landmark['kind'], p: Point, r: number, id = kind + '-' + nodes.length) => {
    nodes.push({ id, kind, radius: r, ...p, active: true })
  }
  if (zone === 'siege') {
    place('throne', { x: 0, y: 0 }, 4, 'throne')
    for (let n = 0; n < 3; n++) place('tower', polar(radius * 0.51, (n * 2 * Math.PI) / 3 - Math.PI / 2), 3.5)
  } else if (zone !== 'tower' && zone !== 'vault') {
    const gates = 2 + Math.floor(random() * 2)
    const start = random() * Math.PI * 2
    for (let i = 0; i < gates; i++) {
      const r = i === gates - 1 ? radius - 4.25 : CORE_RADIUS[zone] * (i === 0 ? 0.22 : 0.52)
      place('gate', polar(r, start + (2 * Math.PI * i) / gates), 2.6)
    }
    // Reassign the outermost seams, preserving the mine count, yield, cooldown
    // and random stream. The new ring has a vein in every 45-degree sector.
    const seams: Point[] = []
    for (let i = 0; i < 24; i++) {
      const p = polar(CORE_RADIUS[zone] * (0.16 + 0.7 * random()), i * 2.4)
      if (claims.every((c) => distance(c, p) > 3.5)) seams.push(p)
    }
    const outer = [...seams].sort((a, b) => Math.hypot(b.x, b.y) - Math.hypot(a.x, a.y)).slice(0, 8)
    const bearing = start + (2 * Math.PI * (gates - 1)) / gates
    for (const [i, ore] of outer.entries()) {
      Object.assign(ore, polar(radius - (i % 2 ? 3.2 : 6.2), bearing + ((i + 0.5) * Math.PI) / 4))
    }
    for (const p of seams) {
      // Keep the gate apron clear even if an original seam crosses a gate.
      if (nodes.some((o) => o.kind === 'gate' && distance(o, p) < 4.1)) {
        const a = Math.atan2(p.y, p.x)
        Object.assign(p, polar(CORE_RADIUS[zone] * 0.41, a + 0.41))
      }
      place('ore', p, 1.1)
    }
  }
  // Keep the entry approach, its guard, nearby ore and the inward route to each gate open.
  // Red adds flanking cover without consuming the RNG stream used for enemy and loot placement.
  const gates = nodes.filter((o) => o.kind === 'gate')
  const entries = gates.map((g) => {
    const k = 1 - 5.8 / Math.hypot(g.x, g.y)
    return { x: g.x * k, y: g.y * k }
  })
  function cover(p: Point, r: number) {
    if (entries.some((e) => distance(e, p) <= r + 3.8)) return
    if (nodes.every((o) => distance(o, p) > o.radius + r + 2) && claims.every((c) => distance(c, p) > r + 3))
      place('rock', p, r)
  }
  for (let i = 0; i < (zone === 'tower' ? 5 : 34); i++) {
    const p = polar(CORE_RADIUS[zone] * (0.44 + random() * 0.5), i * 2.4),
      r = 0.8 + random() * 1.3
    cover(p, r)
  }
  if (gates.length) {
    const gate = gates.at(-1)!
    const bearing = Math.atan2(gate.y, gate.x)
    // Broken ridges flank the approaches. Leave an open radial corridor
    // on the outer gate's bearing and keep every cover circle in the map.
    for (let i = 1; i < 24; i++) {
      const r = radius - (i % 2 ? 5.4 : 3.6)
      cover(polar(r, bearing + (i * Math.PI) / 12), 1.17 + (i % 4) * 0.22)
    }
  }
  if (zone === 'red') {
    for (const [i, g] of gates.entries()) {
      const len = Math.hypot(g.x, g.y),
        dx = g.x / len,
        dy = g.y / len
      for (const side of [-1, 1]) {
        const p = entries[i],
          lateral = side * (side > 0 ? 8 : 7.35)
        cover({ x: p.x - dy * lateral + dx * 2, y: p.y + dx * lateral + dy * 2 }, side > 0 ? 1.8 : 2.16)
      }
    }
    // Break the former empty centre into arcs with several lanes at the final storm radius.
    for (let i = 0; i < 29; i++) {
      const r = Math.sqrt(31 + i * 21)
      cover(polar(r, i * 2.39996 + 0.4), 1.18 + (i % 5) * 0.23)
    }
  }
  return nodes
}
export const PLOTS: { id: number; zone: Zone; x: number; y: number }[] = (() => {
  const map = cityMap(),
    plots: { id: number; zone: Zone; x: number; y: number }[] = []
  const add = (zone: Zone, p: Point) => plots.push({ zone, id: plots.length + 1, ...p })
  const business = map.filter((m) => m.id === 'expedition' || m.id === 'market')
  const grid = Array.from({ length: 255 }, (_, i) => ({
    x: ((i % 17) - 7) * 2.75,
    y: -24 + Math.floor(i / 17) * 2.75,
  }))
  const key = (p: Point) => Math.min(...business.map((m) => distance(m, p)))
  for (const p of grid.sort((a, b) => key(a) - key(b))) {
    if (
      Math.hypot(p.x, p.y) < 21 &&
      Math.hypot(p.x, p.y) > 5 &&
      map.every((o) => distance(o, p) > o.radius + 1.9)
    )
      add('city', p)
    if (plots.length === 36) break
  }
  for (let j = 0; j < 80; j++) add('city', polar(j < 40 ? 25 : 30, (j * Math.PI) / 20))
  for (const z of ['yellow', 'red'] as const)
    for (let k = 0; k < 6; k++) add(z, polar(CORE_RADIUS[z] * 0.69, (k * Math.PI) / 3))
  return plots
})()
export function blocked(objects: Landmark[], p: Point) {
  return objects.some(
    (o) =>
      (o.kind === 'rock' || o.kind === 'station' || o.kind === 'statue') && distance(o, p) < o.radius + 0.4,
  )
}
export function canStep(objects: Landmark[], radius: number, p: Point) {
  return Math.hypot(p.x, p.y) <= radius && !blocked(objects, p)
}
export const stormRadius = (zone: Zone, age: number) =>
  RADIUS[zone] * (isPvp(zone) && zone !== 'siege' ? Math.max(0.28, 1 - 0.144 * Math.floor(age / 120)) : 1)
export function dropFraction(zone: Zone) {
  return zone === 'yellow' ? 0.5 : zone === 'red' || zone === 'black' ? 1 : 0
}
export function splitBag(zone: Zone, bag: Loot) {
  const lost: Loot = {},
    kept: Loot = {}
  for (const key of LOOT_KEYS) {
    const n = bag[key] || 0,
      drop = Math.floor(n * dropFraction(zone))
    if (drop > 0) lost[key] = drop
    if (n > drop) kept[key] = n - drop
  }
  return { lost, kept }
}
