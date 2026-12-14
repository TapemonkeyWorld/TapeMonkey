import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { createHash } from 'node:crypto'
import { World } from '../../game-server/src/world'
import { botProfile } from '../combat'
import {
  CORE_RADIUS,
  HZ,
  PLOTS,
  RADIUS,
  blocked,
  cityMap,
  distance,
  field,
  polar,
  rng,
  stormRadius,
  type Zone,
} from '../world'

const publicZones = ['green', 'yellow', 'red', 'black'] as const
const length = (p: { x: number; y: number }) => Math.hypot(p.x, p.y)

function both(z: Zone) {
  const w = new World({ seed: 3702, bots: 0, now: Date.UTC(2026, 11, 13) })
  for (const id of ['pilot', 'witness']) {
    w.join({ ...botProfile(0), id })
    if (z !== 'city') w.enter(id, z)
  }
  const a = w.players.get('pilot')!
  for (const b of a.room.actors.values()) if (b.mob) a.room.actors.delete(b.p.id)
  return { w, a }
}
test('survey: 128 registered positions are unchanged, only five public zones expand', () => {
  const survey = PLOTS.map((p) => [p.id, p.zone, p.x.toFixed(6), p.y.toFixed(6)])
  assert.equal(
    createHash('sha256').update(JSON.stringify(survey)).digest('hex'),
    '72b914d014857b1087c6060eca1fcfa47fe9f18bc9d0606ab1f0d62696baf659',
  )
  assert.deepEqual(RADIUS, {
    city: 41,
    green: 53,
    yellow: 60,
    red: 67,
    black: 74,
    tower: 20,
    vault: 26,
    siege: 48,
  })
  const nodes = cityMap()
  assert.equal(new Set(nodes.map((o) => o.id)).size, nodes.length)
  const branches = nodes.filter((o) => length(o) > CORE_RADIUS.city)
  assert.equal(branches.length, 6)
  for (const branch of branches) assert(nodes.some((o) => o.id === branch.station))
  const world = new World({ seed: 31, bots: 0 })
  for (const z of publicZones) {
    const room = world.rooms.get(z)!
    const guards = [...room.actors.values()].filter((a) => a.mob && !a.boss)
    assert.equal(guards.length, 15)
    const outer = guards.filter((a) => length(a) > CORE_RADIUS[z])
    assert(outer.length >= 4)
    assert(outer.every((a) => !blocked(room.objects, a)))
  }
})
test('outer routes: balanced reserves, no obstructions, one exit at the rim and one inside the final storm', () => {
  for (const z of publicZones)
    for (let i = 0; i < 120; i++) {
      const nodes = field(z, rng(i))
      const rand = rng(i)
      const gates = 2 + Math.floor(rand() * 2)
      rand()
      const original = Array.from({ length: 24 }, (_, i) =>
        polar(CORE_RADIUS[z] * (0.16 + 0.7 * rand()), i * 2.4),
      ).filter((o) => PLOTS.every((p) => p.zone !== z || distance(p, o) > 3.5))
      assert.equal(nodes.filter((n) => n.kind === 'ore').length, original.length)
      assert.equal(nodes.filter((n) => n.kind === 'gate').length, gates)
      const ring = nodes.filter((o) => length(o) > CORE_RADIUS[z])
      assert.equal(ring.filter((n) => n.kind === 'gate').length, 1)
      assert.equal(ring.filter((n) => n.kind === 'ore').length, 8)
      assert(ring.filter((n) => n.kind === 'rock').length >= 10)
      for (const n of nodes) {
        assert(length(n) + n.radius <= RADIUS[z])
        if (n.kind === 'gate' || n.kind === 'ore') assert(!blocked(nodes, n))
      }
      assert(nodes.some((n) => n.kind === 'gate' && length(n) + n.radius <= stormRadius(z, 720)))
    }
})
test('a second connection sees the same pilot cross the old boundary on all maps including x > 64', () => {
  for (const z of ['city', ...publicZones] as const) {
    const { w, a } = both(z)
    const r = RADIUS[z]
    const p = { x: r - 0.65, y: 0 }
    assert(!blocked(a.room.objects, p))
    w.input('pilot', { navigate: p })
    for (let i = 0; i < 660 && distance(p, a) > 0.33; i++) {
      w.tick()
      assert(!blocked(a.room.objects, a))
      assert(length(a) <= r)
    }
    assert(distance(p, a) < 0.34, z + ' failed to reach rim ' + JSON.stringify({ x: a.x, y: a.y }))
    const witness = w.snapshot('witness')
    assert.equal(witness.radius, r)
    assert.equal(witness.storm, r)
    assert.equal(
      distance(
        witness.entities.find((e) => e.id === 'pilot')!,
        a,
      ),
      0,
    )
    w.input('pilot', { navigate: { x: 10000, y: 0 } })
    for (let i = 0; i < 12; i++) w.tick()
    assert(length(a) <= r)
    w.input('pilot', { dx: 1, skill: 'roll' })
    w.tick()
    assert(length(a) <= r)
  }
})
test('each of six promenade counters is reachable from the central plaza without walking through the facade', () => {
  const { w, a } = both('city')
  for (const s of a.room.objects.filter((o) => o.id.startsWith('promenade-'))) {
    a.x = 0
    a.y = 2
    w.input('pilot', { navigate: s })
    for (let i = 0; i < 500 && a.nav; i++) {
      w.tick()
      assert(!blocked(a.room.objects, a))
    }
    assert.equal(a.nav, undefined, s.id)
    assert(distance(a, s) < s.radius + 2.3, s.id)
  }
})
test('outer gate extracts for eight seconds, but automatic navigation avoids a closing exit', () => {
  for (const closing of [false, true]) {
    const { w, a } = both('red')
    const gate = a.room.objects.find((o) => o.kind === 'gate' && length(o) > CORE_RADIUS.red)!
    a.x = gate.x
    a.y = gate.y
    if (closing) a.room.age = 116 * HZ
    w.input('pilot', { navigate: 'gate' })
    w.tick()
    if (closing) {
      assert(!a.channel)
      assert(distance(a, gate) > 0)
    } else {
      assert.equal(a.channel?.object, gate.id)
      for (let i = 0; i < 8 * HZ - 1; i++) w.tick()
      assert.equal(w.locate('pilot'), 'red')
      w.tick()
      assert.equal(w.locate('pilot'), 'city')
    }
  }
})
