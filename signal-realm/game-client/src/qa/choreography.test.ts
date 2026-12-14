import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import type { BattleEvent, Frame } from '../../../shared/battle-types'
import { contact, Ensemble, hitDelay, Performance, turn } from '../choreography'

const origin = { x: 0, y: 0 }

test('hips precede the shoulder, hand reaches contact, guard bridges consecutive hits', () => {
  const actor = new Performance('hero')
  actor.sample(origin, 0, 2.28)
  actor.act('attack', 0, 0)
  for (let t = 5; t <= 60; t += 5) actor.sample(origin, t, 2.28)
  assert.ok(actor.transfer > actor.shoulder && actor.shoulder > actor.stroke)
  actor.sample(origin, contact.attack, 2.28)
  assert.ok(actor.stroke > 0.98)
  actor.sample(origin, 305, 2.28)
  assert.ok(actor.stroke < 0.1 && actor.recovery > 0.9 && actor.transfer > 0.4)
  for (let t = 310; t <= 550; t += 10) actor.sample(origin, t, 2.28)
  assert.equal(actor.action, undefined)
  assert.ok(actor.stance > 0.99)
  actor.act('attack', 550, 0)
  assert.equal(actor.direction, -1)
  for (let t = 560; t <= 2750; t += 10) actor.sample(origin, t, 2.28)
  assert.ok(actor.stance < 0.001)
})

test('a target behind the actor adds a bounded pivot shared by the release and recoil', () => {
  const party = new Ensemble()
  const actor = party.at('lead')
  actor.sample(origin, 0, 2.28)
  const hit: BattleEvent = { x: 0, y: -3, kind: 'hit', source: 'lead', target: 'foe', delivery: 'attack' }
  const skill: BattleEvent = { ...origin, kind: 'skill', skill: 'attack', source: 'lead', target: 'foe' }
  Object.freeze(hit)
  Object.freeze(skill)
  party.cue(
    {
      events: [hit, skill],
      entities: [
        { ...origin, id: 'lead', kind: 'player', facing: 0 },
        { x: 0, y: -3, id: 'foe', kind: 'mob' },
      ],
    } as Frame,
    0,
  )
  const when = hitDelay(hit)
  assert.equal(when, hitDelay(skill))
  assert.ok(when > contact.attack + 60 && when < 180)
  for (let t = 10; t < when; t += 10) {
    const before = actor.yaw
    actor.sample(origin, t, 2.28)
    assert.ok(Math.abs(turn(actor.yaw - before)) <= 0.161)
    assert.equal(party.at('foe').sample(origin, t, 1.35).hurt, 0)
  }
  assert.ok(Math.abs(turn(actor.yaw + actor.aim - Math.PI)) < 0.4)
  assert.equal(party.at('foe').sample(origin, when + 42, 1.35).hurt, 1)
  assert.equal(hitDelay({ ...hit }), contact.attack)
})

test('moving away while firing keeps backwards gait through the gap between attacks', () => {
  const actor = new Performance('pilot')
  const at = (t: number) => actor.sample({ x: 0, y: -t * 0.005 }, t, 2.4)
  at(0)
  actor.act('attack', 0, 0)
  for (let t = 10; t <= 540; t += 10) at(t)
  assert.ok(actor.motion > 0.98 && Math.abs(actor.yaw) < 0.01 && Math.abs(actor.yawDiff) > 3.13)
})

test('skill interruptions preserve the arc of a roll and settle the landing', () => {
  const actor = new Performance('pilot')
  actor.sample(origin, 0, 2.4)
  actor.act('roll', 0, 0)
  let prev = 0
  for (let t = 10; t <= 310; t += 10) {
    if (t === 150) actor.act('e', t, 0)
    actor.sample(origin, t, 2.4)
    assert.ok(actor.tumble >= prev && actor.tumble - prev < 0.06)
    prev = actor.tumble
  }
  assert.equal(actor.tumble, 1)
  assert.ok(actor.landing > 0.95)
  actor.sample(origin, 410, 2.4)
  assert.equal(actor.tumble + actor.air + actor.landing, 0)
})
