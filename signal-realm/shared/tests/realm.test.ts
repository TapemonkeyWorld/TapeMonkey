import { test } from 'node:test'
import assert from 'node:assert/strict'
import { getBytes, sha256 } from 'ethers'
import { compileChip, runChip, readChip, type Gate } from '../brain'
import { botProfile, bonds, combatState, duel, maintain, stats, strike } from '../combat'
import { World } from '../../game-server/src/world'
import {
  FAMILIES,
  LOOT_KEYS,
  HZ,
  PLOTS,
  RADIUS,
  blocked,
  distance,
  field,
  rng,
  splitBag,
  stormRadius,
  type BattleProfile,
  type Family,
  type Zone,
} from '../world'

const profile = (id = 'test', family: Family = 'NAND'): BattleProfile => {
  const p = botProfile(0)
  return {
    ...p,
    id,
    name: id,
    guild: id,
    team: [0, 1, 2].map(() => ({ family, stars: 1, rarity: 'R' })),
    chips: [compileChip('rage'), compileChip('guard')].map((c) => ({ ...c, level: 0 })),
  }
}
const advance = (w: World, n: number) => Array.from({ length: n }, () => w.tick()).flat()
const setup = (z?: Zone, level = 1) => {
  const w = new World({ bots: 0, seed: 112, test: true, now: Date.UTC(2026, 11, 12) })
  w.join(profile())
  if (z) w.enter('test', z, level)
  return w
}
const removeHostiles = (w: World, z: Zone) => {
  const room = w.rooms.get(z)!
  for (const b of room.actors.values()) if (b.mob) room.actors.delete(b.p.id)
}

test('TAPNET/1 12:6, dual latched state, four sliders and manual graph budgets', () => {
  const c = compileChip('rage')
  assert.equal(c.hash, sha256(getBytes(c.hex)))
  assert.deepEqual(c, readChip(c.hex))
  const s = { enemy: true, close: true, weak: true, hp: 0.84, drop: false, phase: 15 }
  const one = runChip(c, s)
  assert.equal(one.action, 'focus')
  assert.equal(one.nextState[0], 1)
  assert.equal(runChip(c, { ...s, hp: 0.04, enemy: false, close: false }, one.nextState).action, 'retreat')
  assert.equal(runChip(c, { ...s, hp: 0.04, enemy: false, close: false }).action, 'follow')
  assert.equal(runChip(compileChip('guard'), { ...s, hp: 0.6, phase: 1 }).action, 'shield')
  assert.equal(runChip(compileChip('scavenger'), { ...s, drop: true }).action, 'loot')
  assert.equal(runChip(compileChip('guard'), s).action, 'kite')
  assert.equal(runChip(c, { ...s, weak: false }).action, 'attack')
  const g: Gate = { op: 'NAND', a: 1, b: 1 }
  for (const [size, tier] of [
    [32, 'bronze'],
    [64, 'silver'],
    [128, 'gold'],
    [256, 'master'],
  ] as const)
    assert.equal(compileChip(Array(size).fill(g)).tier, tier)
  assert.throws(() => compileChip(Array(257).fill(g)))
  assert.throws(() => compileChip(Array(17).fill({ op: 'LATCH', d: 0 })))
  assert.throws(() => readChip(c.hex + 'ff'))
  assert.throws(() => compileChip({ attack: NaN, guard: 1, greed: 1, retreat: 1 }))
  const p = profile()
  p.chips[0].hash = '0x00'
  assert.throws(() => duel(p, profile('b')))
})
test('Eight families + cross squad synergies, armor, LATCH and COUNTER', () => {
  for (const f of FAMILIES) assert.deepEqual(bonds(profile('a', f).team), [f + ':3'])
  const p = profile()
  p.team[2].family = 'LATCH'
  assert.deepEqual(bonds(p.team), ['NAND:2', 'NAND+LATCH'])
  const a = combatState(stats(profile('one', 'COUNTER'))),
    b = combatState(stats(profile('two', 'LATCH')))
  const outcomes = [1, 2, 3, 4].map((i) => strike(a, b, 'attack', i, () => 0.55))
  assert.deepEqual(
    outcomes.map((h) => h.chain),
    [false, false, false, true],
  )
  maintain(b, 60)
  assert(b.shield > 0 && b.remember === 0)
  assert(strike(a, b, 'attack', 61, () => 0.55).reflected > 0)
  assert.deepEqual(duel(p, profile('b', 'MUX'), 44), duel(p, profile('b', 'MUX'), 44))
})
test('128 plots have stable positions and are clear of all solid geometry and gate circles', () => {
  assert.equal(PLOTS.length, 128)
  assert.deepEqual(
    [PLOTS[35].id, PLOTS[36].id, PLOTS[115].zone, PLOTS[116].zone, PLOTS[122].zone],
    [36, 37, 'city', 'yellow', 'red'],
  )
  for (const z of ['city', 'yellow', 'red'] as const) {
    const plots = PLOTS.filter((p) => p.zone === z)
    for (let i = 0; i < 30; i++) {
      const nodes = field(z, rng(i))
      for (const p of plots) {
        assert(Math.hypot(p.x, p.y) < RADIUS[z] - 1)
        assert(!blocked(nodes, p))
        assert(nodes.every((n) => distance(n, p) > n.radius + 1))
        assert(plots.every((q) => q === p || distance(q, p) > 2.6))
      }
    }
  }
})
test('City locks combat, checks input speed and collision, keeps position on profile refresh', () => {
  const w = setup()
  for (let i = 0; i < 100; i++) w.input('test', { dx: Infinity, dy: -999999, skill: 'r' })
  w.tick()
  const a = w.players.get('test')!
  assert(distance(a, { x: 0, y: 2 }) <= 0.301)
  assert.equal(a.energy, 100)
  for (let i = 0; i < 90; i++) {
    w.input('test', { dy: -1 })
    w.tick()
  }
  assert(a.y > -10.31 && !blocked(a.room.objects, a))
  const y = a.y
  w.join(profile('test', 'LATCH'))
  assert.equal(w.players.get('test')!.y, y)
  assert.equal(w.snapshot('test').entities[0].family, 'LATCH')
})
test('Click-to-walk reaches every city block and both outpost rings without crossing solids', () => {
  for (const z of ['city', 'yellow', 'red'] as const) {
    const w = setup(z === 'city' ? undefined : z)
    removeHostiles(w, z)
    const a = w.players.get('test')!
    for (const p of PLOTS.filter((o) => o.zone === z)) {
      a.x = 0
      a.y = 2
      a.path = undefined
      w.input('test', { navigate: p })
      for (let i = 0; i < 300 && distance(a, p) > 0.36; i++) {
        w.tick()
        assert(!blocked(a.room.objects, a))
      }
      assert(distance(a, p) < 0.4, 'failed to reach ' + p.id)
    }
  }
})
test('Seven i-frames, 60-tick dodge CD; both VM instances step every four ticks', () => {
  const w = setup('green')
  const a = w.players.get('test')!
  w.input('test', { skill: 'roll' })
  w.tick()
  assert.equal(w.snapshot('test').cds.roll, 3)
  const first = a.body.invincible
  advance(w, 2)
  assert.deepEqual(
    a.sides.map((o) => o.pulse),
    [0, 0],
  )
  w.tick()
  assert.deepEqual(
    a.sides.map((o) => o.pulse),
    [1, 1],
  )
  w.input('test', { skill: 'roll' })
  advance(w, 3)
  assert.equal(a.body.invincible, first)
  assert.equal(w.snapshot('test').entities.find((b) => b.id === 'test')!.rolling, true)
  w.tick()
  assert.equal(w.snapshot('test').entities.find((b) => b.id === 'test')!.rolling, false)
  w.input('test', { skill: 'r' })
  w.tick()
  assert(w.snapshot('test').cds.r > 15)
})
test('PvE immunity, yellow half loss, red/black loss, shielded assets and one authoritative settlement', () => {
  const full = { crystal: 60, part: 2, core: 1 }
  assert.deepEqual(splitBag('green', full).kept, full)
  assert.deepEqual(splitBag('yellow', full), {
    kept: { crystal: 30, part: 1, core: 1 },
    lost: { crystal: 30, part: 1 },
  })
  for (const zone of ['red', 'black'] as const) assert.deepEqual(splitBag(zone, full).lost, full)
  for (const zone of ['green', 'yellow', 'red', 'black'] as const) {
    const w = setup(zone),
      a = w.players.get('test')!
    a.bag = { ...full }
    w.retreat('test')
    w.retreat('test')
    const events = advance(w, 3)
    assert.equal(events.length, 1)
    assert.deepEqual(events[0].loot, splitBag(zone, full).kept)
    assert.deepEqual(events[0].lost, splitBag(zone, full).lost)
  }
  assert(!LOOT_KEYS.includes('monkey' as never))
})
test('Authoritative 10s airdrop and 8s extraction, attacks blocked, duplicate pickup rejected', () => {
  const w = setup('red')
  removeHostiles(w, 'red')
  const a = w.players.get('test')!
  advance(w, HZ * 2)
  w.input('test', { interact: true })
  w.tick()
  assert.equal(a.channel?.kind, 'airdrop')
  w.input('test', { skill: 'r', attack: true })
  advance(w, 199)
  assert(!a.bag.key)
  assert.equal(a.energy, 100)
  w.tick()
  assert.equal(a.bag.key, 1)
  w.input('test', { interact: true })
  w.tick()
  assert(!a.channel)
  const gate = a.room.objects.find((o) => o.kind === 'gate')!
  a.x = gate.x
  a.y = gate.y
  w.input('test', { interact: true })
  w.tick()
  assert.equal(w.snapshot('test').entities[0].channel?.remaining, 8)
  advance(w, 159)
  assert.equal(w.locate('test'), 'red')
  assert.equal(w.tick()[0].kind, 'extract')
  assert.equal(w.locate('test'), 'city')
  assert.deepEqual(w.tick(), [])
})
test('Paid gate validates world distance, grants only the payer one interruptible 8s channel', () => {
  const w = setup('red')
  removeHostiles(w, 'red')
  const a = w.players.get('test')!,
    vip = PLOTS[122]
  assert.throws(() => w.vipGate('test', vip))
  a.x = vip.x
  a.y = vip.y
  w.vipGate('test', vip)
  w.input('test', { dx: 1 })
  advance(w, 165)
  assert.equal(w.locate('test'), 'red')
  assert(!a.channel)
  a.x = vip.x
  a.y = vip.y
  w.vipGate('test', vip)
  advance(w, 159)
  assert.equal(w.locate('test'), 'red')
  assert.equal(w.tick()[0].kind, 'extract')
  assert.throws(() => w.vipGate('test', vip))
})
test('Real red match uses minute six and 12m hard cap, storm and 2–3 gates', () => {
  const w = new World({ bots: 0, seed: 3, now: Date.UTC(2026, 11, 12) })
  w.join(profile())
  w.enter('test', 'red')
  const r = w.rooms.get('red')!,
    a = w.players.get('test')!
  assert([2, 3].includes(r.objects.filter((o) => o.kind === 'gate').length))
  assert.equal(w.snapshot('test').airdropIn, 360)
  removeHostiles(w, 'red')
  r.age = HZ * 120 - 1
  a.x = RADIUS.red - 2
  a.y = 0
  advance(w, 20)
  assert(a.body.hp < a.body.stats.hp)
  assert.equal(stormRadius('red', 120), w.snapshot('test').storm)
  r.age = HZ * 360 - 2
  w.tick()
  assert(!r.objects.some((o) => o.kind === 'airdrop'))
  w.tick()
  assert.equal(r.objects.filter((o) => o.kind === 'airdrop').length, 1)
  r.age = HZ * 720 - 1
  assert.equal(w.tick()[0].kind, 'death')
  assert.equal(r.round, 1)
})
test('Contested PvP logs nemesis and revenge while inventory transfers only once', () => {
  const w = setup('red')
  w.join(profile('other'))
  w.enter('other', 'red')
  removeHostiles(w, 'red')
  const a = w.players.get('test')!,
    b = w.players.get('other')!
  a.immunity = b.immunity = 0
  a.p.enemies = ['other']
  a.p.nemesis = ['other']
  assert(w.snapshot('test').entities.some((e) => e.nemesis && e.red))
  // Arrival deliberately selects the least crowded gate. A rival can be visible
  // on radar while out of attack range. Approach before striking the final blow.
  assert(distance(a, b) > 7.6)
  w.input('test', { skill: 'attack' })
  assert.deepEqual(w.tick(), [])
  advance(w, 11)
  b.x = a.x + 1
  b.y = a.y
  b.body.hp = 1
  b.bag = { crystal: 14, core: 1 }
  const mined = a.bag.crystal || 0
  w.input('test', { skill: 'attack' })
  const result = w.tick()
  assert.deepEqual(
    result.map((z) => z.kind),
    ['death', 'kill'],
  )
  assert.equal(a.bag.crystal, mined + 14 + 36)
  assert.equal(a.bag.core, 1)
  assert.equal(a.bag.trophy, 1)
  assert.equal(w.locate('other'), 'city')
  assert(!w.tick().length)
})
test('100 tower floors have ten distinct boss mechanics. Floor 1 can be cleared by keyboard skills', () => {
  const w = setup()
  const mechanics = new Set<string>()
  for (let i = 100; i > 1; i--) {
    w.enter('test', 'tower', i)
    const b = w.snapshot('test').entities.find((e) => e.kind === 'boss')
    if (i % 10 === 0) mechanics.add(b!.mechanism!)
    else assert(!b)
    w.retreat('test')
    w.tick()
  }
  assert.equal(mechanics.size, 10)
  w.enter('test', 'tower', 1)
  w.input('test', { skill: 'r', attack: true })
  const opening = w.tick()
  w.input('test', { skill: 'e' })
  assert([...opening, ...advance(w, 25)].some((r) => r.kind === 'tower'))
})
test('Guild members share a vault, non-members remain isolated, 240s timeout', () => {
  const w = setup('vault')
  w.join({ ...profile('party'), guild: 'test' })
  w.enter('party', 'vault')
  w.join(profile('solo'))
  w.enter('solo', 'vault')
  const r = w.players.get('party')!.room
  assert(r === w.players.get('test')!.room && r !== w.players.get('solo')!.room)
  w.retreat('party')
  assert(w.rooms.has(r.privateKey!))
  r.age = HZ * 240 - 1
  w.tick()
  assert.equal(w.locate('test'), 'city')
  assert.equal(w.locate('solo'), 'vault')
})
test('AI bot populations, bounty pursuit input, siege scoring and manual shutdown', () => {
  const w = setup()
  w.setBots(32)
  for (const z of ['city', 'green', 'yellow', 'red', 'black'])
    assert([...w.rooms.get(z)!.actors.values()].some((a) => a.bot && a.programs.length === 2))
  w.setWanted(['bot-8'])
  advance(w, 100)
  w.setBots(0)
  w.siege(true, true)
  w.enter('test', 'siege')
  assert.equal(w.snapshot('test').siegeLeft, 180)
  const a = w.players.get('test')!,
    nodes = a.room.objects
  assert.equal(nodes.filter((o) => o.kind === 'tower').length, 3)
  assert.equal(nodes.filter((o) => o.kind === 'throne').length, 1)
  w.input('test', { navigate: 'throne' })
  advance(w, HZ * 18)
  assert(a.room.scores.get('test')! > 0)
  w.siege(false)
  const result = w.tick()
  assert.equal(result[0].guild, 'test')
  assert.equal(result[0].kind, 'siege')
  assert.equal(w.locate('test'), 'city')
})
test('World boss on/off and periodic schedules', () => {
  const w = new World({ seed: 7, now: Date.UTC(2026, 11, 12, 11, 59, 59), bots: 0 })
  w.boss(false)
  const black = w.rooms.get('black')!
  assert(![...black.actors.values()].some((e) => e.boss))
  advance(w, 20)
  assert(['double', 'merchant', 'invasion'].includes(w.event))
  w.boss(true)
  w.boss(true)
  assert.equal([...black.actors.values()].filter((e) => e.boss).length, 1)
  w.join(profile())
  assert.equal(w.snapshot('test').bossIn, 1800)
})
test('32 live AI adventurers: mine, cast, open one supply drop, extract once at a real gate', () => {
  const w = new World({ test: true, bots: 32, seed: 321 })
  w.join(profile())
  w.enter('test', 'red')
  w.input('test', { dx: 1, skill: 'e' })
  const results = advance(w, 4)
  w.input('test', { dx: 0, skill: 'r' })
  results.push(...advance(w, 39))
  w.input('test', { navigate: 'airdrop' })
  results.push(...advance(w, 210))
  assert(w.snapshot('test').bag.key)
  w.input('test', { navigate: 'gate', attack: true })
  results.push(...advance(w, 260))
  const completed = results.filter((r) => r.id === 'test' && r.kind === 'extract')
  assert.equal(completed.length, 1)
  assert(completed[0].loot.crystal! >= 240 && completed[0].loot.blueprint! >= 1)
  assert.equal(w.locate('test'), 'city')
})
