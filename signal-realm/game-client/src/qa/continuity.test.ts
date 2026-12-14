import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { Performance, Ensemble, turn } from '../choreography'
import { Travel } from '../travel'
import type { Frame } from '../../../shared/battle-types'

test('the turn arc has the same straight-line delay at 30, 60, 120 and 144 Hz, stops, and cannot extrapolate', () => {
  for (const hz of [30, 60, 120, 144]) {
    const path = new Travel()
    const trace = (k: number) => path.advance({ x: Math.min(k / hz, 1) * 6, y: 0 }, (k * 1000) / hz)
    for (let k = 0; k <= hz; k++) {
      const p = trace(k)
      assert.ok(p.x <= (6 * k) / hz + 1e-9)
      if ((k * 1000) / hz >= 65) assert.ok(Math.abs((6 * k) / hz - p.x - 0.156) < 1e-8)
    }
    let x = 0
    for (let k = hz + 1; k <= hz + Math.ceil(hz / 10); k++) {
      const p = trace(k)
      assert.ok(p.x >= x - 1e-9 && p.x <= 6 + 1e-9)
      x = p.x
    }
    assert.equal(x, 6)
    const warp = { x: 30, y: 12 }
    assert.deepEqual(path.advance(warp, 1140), warp)
    assert.deepEqual(path.advance({ x: 5, y: 0 }, 100), { x: 5, y: 0 })
  }
})

test('a full-speed reversal loads the knees, turns through one shoulder, then settles without twirling back', () => {
  for (const hz of [30, 60, 120]) {
    const p = new Performance('pivot')
    let maxLoad = 0,
      previous = p.yaw,
      course = p.yawDiff
    let sign = 0
    for (let i = 0; i <= 2 * hz; i++) {
      const t = (i * 1000) / hz
      const point = { x: 6 * (1 - Math.abs(t - 1000) / 1000), y: 0 }
      const path = p.position(point, t)
      assert.ok(Math.abs(path.x - point.x) <= 0.22 && path.x >= 0 && path.x <= 6)
      p.sample(path, t, 2.45)
      const dy = turn(p.yaw - previous)
      if (t > 1000) {
        maxLoad = Math.max(maxLoad, p.brake)
        if (Math.abs(dy) > 0.02) {
          if (!sign) sign = Math.sign(dy)
          assert.equal(Math.sign(dy), sign)
        }
      }
      assert.ok(Math.abs(turn(p.yawDiff - course)) * hz <= 25.001)
      assert.ok(Math.abs(dy) * hz < 15)
      previous = p.yaw
      course = p.yawDiff
    }
    assert.ok(maxLoad > 0.45)
    for (let i = 1; i <= hz * 5; i++) {
      const t = 2000 + (i * 1000) / hz
      p.sample(p.position({ x: 0, y: 0 }, t), t, 2.45)
    }
    assert.ok(Math.abs(p.yaw + Math.PI / 2) < 0.002 && p.brake < 0.001)
  }
})

test('aim uses the struck actor’s displayed height and distance, including on a lethal hit', () => {
  function sample(height: number, distance: number) {
    const party = new Ensemble()
    const pilot = party.at('lead')
    pilot.sample({ x: 0, y: 0 }, 0, 2.28)
    party.at('foe').sample({ x: 0, y: distance }, 0, height)
    party.cue(
      {
        events: [
          { kind: 'hit', source: 'lead', target: 'foe', delivery: 'attack', x: 0, y: distance },
          { kind: 'skill', source: 'lead', skill: 'attack', x: 0, y: 0 },
        ],
        entities: [{ id: 'lead', kind: 'player', x: 0, y: 0, facing: 0 }],
      } as Frame,
      0,
    )
    for (let t = 10; t <= 110; t += 10) pilot.sample({ x: 0, y: 0 }, t, 2.28)
    return pilot
  }
  const near = sample(1.35, 0.76),
    far = sample(1.35, 5)
  assert.ok(near.aimPitch < far.aimPitch && near.reach < far.reach)
  assert.ok(sample(3.62, 2).aimPitch > 0.2)
})

test('incoming blows from the left and right transfer weight in opposite directions', () => {
  const actor = new Performance('pilot')
  const origin = { x: 0, y: 0 }
  actor.sample(origin, 0, 2.28)
  actor.hurtAt(30, { x: -2, y: 0 })
  actor.sample(origin, 72, 2.28)
  assert.ok(actor.recoilX < -0.99 && actor.hurt > 0.99)
  actor.hurtAt(150, { x: 2, y: 0 })
  actor.sample(origin, 192, 2.28)
  assert.ok(actor.recoilX > 0.99 && actor.hurt > 0.99)
})
