import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { Performance, Ensemble, turn } from '../choreography'
import type { Frame } from '../../../shared/battle-types'
const origin = { x: 0, y: 0 }
test('stride distance is stable at 30, 60 and 120 Hz, with a clean stop', () => {
  const samples = [30, 60, 120].map((hz) => {
    const runner = new Performance('hero')
    let strikes = 0
    for (let i = 0; i <= 2 * hz; i++) {
      const ms = (1000 * i) / hz
      runner.sample({ x: (6 * i) / hz, y: 0 }, ms, 2.45)
      if (runner.step?.when === ms) strikes++
    }
    assert.equal(runner.state, 'run')
    assert.ok(Math.abs(runner.yaw - Math.PI / 2) < 0.005)
    const phase = runner.phase
    for (let i = 1; i <= hz; i++) runner.sample({ x: 12, y: 0 }, 2000 + (1000 * i) / hz, 2.45)
    assert.equal(runner.state, 'idle')
    assert.equal(runner.phase, phase)
    runner.sample({ x: 40, y: 1 }, 3010, 2.45)
    assert.equal(runner.step, undefined)
    return strikes
  })
  assert.ok(samples.every((n) => n >= 8 && n <= 9))
})
test('turn takes short arc through north, attacking respects moving feet and alternates', () => {
  const runner = new Performance('hero')
  runner.sample(origin, 0, 2.3)
  for (let i = 1; i <= 20; i++) runner.sample({ x: 0.002 * i, y: -0.1 * i }, i * 17, 2.3)
  const yaw = runner.yaw
  runner.sample({ x: 0.038, y: -2.1 }, 357, 2.3)
  assert.ok(Math.abs(turn(yaw - runner.yaw)) < 0.05)
  const phase = runner.phase
  runner.act('attack', 360, Math.PI * 0.75)
  runner.sample({ x: 0.036, y: -2.25 }, 415, 2.3)
  assert.ok(runner.charge > 0.8)
  runner.sample({ x: 0.034, y: -2.49 }, 470, 2.3)
  assert.ok(runner.stroke > 0.9 && runner.phase !== phase && runner.motion > 0.85)
  const first = runner.direction
  runner.act('attack', 910, -1)
  assert.equal(runner.direction, -first)
})
test('tuck and dash trajectories never extrapolate, aura and hit feedback settle', () => {
  for (const action of ['roll', 'q'] as const) {
    const runner = new Performance('hero'),
      end = { x: 3.6, y: 0 }
    runner.sample(origin, 0, 2)
    runner.act(action, 15, 0, end)
    const mid = runner.position(end, 133)
    assert.ok(mid.x > 0 && mid.x < 3.6)
    runner.sample(mid, 133, 2)
    assert.equal(runner.state, action)
    assert.equal(runner.step, undefined)
    assert.deepEqual(runner.position(end, 351), end)
    runner.hurtAt(371)
    runner.sample(end, 413, 2)
    assert.ok(runner.hurt > 0.98)
    runner.sample(end, 730, 2)
    assert.equal(runner.hurt + runner.tumble + runner.stroke + runner.air + runner.blink, 0)
  }
})
test('sidekick effects have distinct origins and do not interrupt flagship actions', () => {
  const ensemble = new Ensemble()
  const frame = {
    entities: [
      {
        id: 'a',
        ...origin,
        facing: 0,
        kind: 'player',
        sides: [
          { x: -1, y: 0 },
          { x: 1, y: 0 },
        ],
      },
    ],
    events: [
      { kind: 'hit', x: 2, y: 2, delivery: 'side', source: 'a', slot: 0, target: 'b' },
      { kind: 'shield', ...origin, source: 'a', target: 'a', slot: 1 },
      { kind: 'skill', skill: 'r', source: 'a', ...origin },
      { kind: 'loot', source: 'a', ...origin },
    ],
  } as Frame
  ensemble.cue(frame, 0)
  assert.equal(ensemble.at('a').state, 'r')
  assert.equal(ensemble.at('a', 0).state, 'attack')
  assert.equal(ensemble.at('a', 1).state, 'guard')
  assert.equal(ensemble.at('b').sample(origin, 70, 2).hurt, 0)
  assert.ok(ensemble.at('b').sample(origin, 144, 2).hurt > 0.95)
  const p = ensemble.at('a').sample(origin, 235, 2, undefined, true)
  assert.equal(p.energy + p.air + p.tumble, 0)
  assert.ok(p.stroke > 0.15)
})
test('holding the chest, opening a crate, interruption and falling have a definite end', () => {
  const p = new Performance('mob')
  for (let i = 0; i < 36; i++) p.sample(origin, i * 16, 2, { kind: 'airdrop', remaining: 4 })
  assert.ok(p.crouch > 0.98)
  for (let i = 36; i < 72; i++) p.sample(origin, i * 16, 2)
  assert.ok(p.crouch < 0.01)
  p.act('fall', 1152)
  p.act('attack', 1154)
  assert.equal(p.sample(origin, 1610, 2).fall, 1)
})
