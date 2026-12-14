import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Escort } from '../vista'
import { Dolly } from '../cinematography'
import { FocusPlane } from '../lens'

test('lead stays bounded, glides through turns, settles at rest and resets on transfers', () => {
  const dolly = new Dolly()
  const p = { x: 0, y: 0 }
  for (let t = 0; t <= 90; t++) {
    p.x += 0.1
    dolly.frame({ ...p }, 1000 / 60, false)
    assert.ok(dolly.x >= 0 && dolly.x <= 1.28)
  }
  assert.ok(dolly.x > 1.14)
  dolly.frame({ x: p.x - 0.1, y: 0 }, 1000 / 60, false)
  assert.ok(dolly.x > 1.07)
  for (let t = 0; t < 99; t++) dolly.frame(p, 1000 / 60, false)
  assert.ok(Math.abs(dolly.x) < 0.001)
  dolly.frame({ x: 25, y: 34 }, 16, false)
  assert.equal(dolly.x, 0)
  for (let t = 0; t < 20; t++) dolly.frame({ x: 25, y: 34 - t * 0.05 }, 16, true)
  assert.equal(dolly.y, 0)
})

test('lens and cursor agree at the horizon, screen edges, and both sides of the hero', () => {
  const lens = new FocusPlane()
  for (const [w, h] of [
    [1920, 1080],
    [390, 844],
    [844, 390],
  ]) {
    for (const zone of ['city', 'red', 'green'] as const) {
      lens.align(w, h, zone, 0.635, true)
      for (const x of [0, w * 0.37, w * 0.5, w])
        for (const y of [0, h * 0.19, h * 0.55, h]) {
          const p = lens.ground({ x, y })
          const actual = lens.screen(p.x, p.y)
          assert.ok(Math.hypot(actual.x - x, actual.y - y) < 0.000001)
        }
    }
  }
})

test('companions trail the leader, settle exactly and reconnect without a snap across the scene', () => {
  const a = new Escort(),
    b = new Escort()
  const lead = { x: 0, y: 0 }
  const dt = 1000 / 60
  for (let i = 0; i <= 45; i++) {
    lead.x = i * 0.1
    a.at('pilot', lead, 0, i * dt, false)
    b.at('pilot', lead, 1, i * dt, false)
  }
  const left = a.at('pilot', lead, 0, 46 * dt, false),
    right = b.at('pilot', lead, 1, 46 * dt, false)
  assert.ok(lead.x - left.x > 1.89 && right.x - lead.x < 1.53)
  for (let i = 47; i < 115; i++) a.at('pilot', lead, 0, i * dt, false)
  assert.ok(Math.abs(a.at('pilot', lead, 0, 115 * dt, false).x - lead.x + 1.65) < 1e-5)
  assert.equal(a.at('pilot', { x: 29, y: 12 }, 0, 116 * dt, false).x, 29 - 1.65)
  assert.equal(a.at('pilot', { x: 29.5, y: 12 }, 0, 117 * dt, true).x, 29.5 - 1.65)
  assert.equal(b.at('new', lead, 1, 47 * dt, false).x, lead.x + 1.65)
})
