import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import type { Entity, Frame } from '../../../shared/battle-types'
import { FrameTrack } from '../track'
import { CueWindow, eventsSince } from '../cues'

function snapshot(tick: number, x = tick * 0.3, zone: Frame['zone'] = 'city', self = 'lead'): Frame {
  const lead: Entity = {
    id: self,
    name: self,
    kind: 'player',
    x,
    y: 2,
    facing: 0,
    hp: 1,
    maxHp: 1,
    energy: 1,
    family: 'NAND',
    rarity: 'N',
    stars: 1,
    shield: 0,
    buffs: [],
    rolling: false,
    sides: [-1, 1].map((sx) => ({
      x: sx,
      y: 2 + sx * x,
      family: 'CMP',
      stars: 1,
      rarity: 'R',
      action: 'follow',
      pulse: 0,
    })),
  }
  return {
    tick,
    zone,
    self,
    entities: [lead],
    events: [],
    objects: [],
    radius: 34,
    storm: 0,
    left: 10,
    level: 1,
    bag: {},
    capacity: 1,
    kills: 0,
    cds: { attack: 0, e: 0, q: 0, r: 0, roll: 0 },
  }
}

const close = (a: number, b: number, epsilon = 1e-7) => assert.ok(Math.abs(a - b) < epsilon, `${a} vs ${b}`)

test('a burst of packets preserves the ultimate once per renderer and overlay', () => {
  const stream = new CueWindow()
  const first = stream.push(snapshot(1))
  const cue = stream.push({
    ...snapshot(2),
    events: [{ kind: 'skill', x: 0, y: 0, source: 'lead', skill: 'r' }],
  })
  const end = stream.push(snapshot(5))
  assert.deepEqual(eventsSince(end, first), cue.events)
  assert.deepEqual(eventsSince(end, cue), [])
  assert.deepEqual(eventsSince(end), cue.events)
  assert.deepEqual(eventsSince(end, end), [])
  assert.deepEqual(end.events, [])
  assert.deepEqual(eventsSince(stream.push(snapshot(10))), [])
})

test('animation cues never cross room or spectator changes', () => {
  const stream = new CueWindow()
  const cast = (tick: number) => stream.push({ ...snapshot(tick), events: [{ kind: 'loot', x: 0, y: 0 }] })
  cast(1)
  assert.deepEqual(eventsSince(stream.push(snapshot(2, 0, 'red'))), [])
  cast(3)
  assert.deepEqual(eventsSince(stream.push(snapshot(4, 0, 'city', 'other'))), [])
})

test('20 Hz play and 10 Hz spectating advance evenly at 60 and 120 fps', () => {
  for (const period of [1, 2]) {
    for (const fps of [60, 120]) {
      const track = new FrameTrack()
      const stride = (fps * period) / 20
      let frame = snapshot(0)
      for (let i = 0; i <= fps * 4; i++) {
        if (i % stride === 0) {
          frame = snapshot((i * 20) / fps)
          track.push(frame)
        }
        track.advance(1000 / fps)
        const x = Math.max(0, ((i - stride) * 6) / fps)
        const entity = frame.entities[0]
        close(track.point(entity).x, x)
        close(track.point(entity, 0).y, 2 - x)
        close(track.point(entity, 1).y, 2 + x)
        // Camera, sorting and painting may all sample the same point.
        close(track.point(entity).x, x)
        close(entity.x, frame.tick * 0.3)
      }
    }
  }
})

test('non-aligned screen refresh rates keep continuous playback', () => {
  for (const fps of [30, 45, 72, 144]) {
    const track = new FrameTrack()
    let next = 0
    let frame = snapshot(0)
    let old = 0
    for (let i = 0; i <= fps * 3; i++) {
      if (i * 20 >= fps * next) {
        frame = snapshot(next++)
        track.push(frame)
      }
      track.advance(1000 / fps)
      const x = track.point(frame.entities[0]).x
      if (i > fps) close((x - old) * fps, 6, 0.5)
      old = x
    }
  }
})

test('jitter, duplicate updates, a lost snapshot and hit stop cannot overshoot or reverse travel', () => {
  const track = new FrameTrack()
  const jitter = [0, 1, 0, 0, -1, 0, 1, -1]
  let frame = snapshot(0),
    old = 0,
    next = 0
  for (let i = 0; i <= 250; i++) {
    if (i >= 3 * next + jitter[next % jitter.length]) {
      frame = snapshot(next)
      if (++next === 19) next++
    }
    track.push(frame)
    track.advance(i === 104 || i === 105 ? 0 : 1000 / 60)
    const x = track.point(frame.entities[0]).x
    assert.ok(old <= x && x <= frame.entities[0].x)
    assert.ok(x - old < 0.17)
    if (i === 104 || i === 105) close(x, old)
    old = x
  }
  track.advance(5000)
  close(track.point(frame.entities[0]).x, frame.entities[0].x)
  track.advance(20)
  close(track.point(frame.entities[0]).x, frame.entities[0].x)
})

test('reset, room and camera switches, clock rewind and long pauses drop stale motion', () => {
  const track = new FrameTrack()
  for (const frame of [
    snapshot(10, 0),
    snapshot(11, 1, 'red'),
    snapshot(12, 2, 'red', 'other'),
    snapshot(1, 3, 'red', 'other'),
    snapshot(80, 4, 'red', 'other'),
  ]) {
    track.push(frame)
    track.advance(5)
    close(track.point(frame.entities[0]).x, frame.entities[0].x)
  }
  track.reset()
  const next = snapshot(81, 5, 'red', 'other')
  track.push(next)
  track.advance(16)
  close(track.point(next.entities[0]).x, 5)
})

test('teleports, absent companions and a respawn break interpolation immediately', () => {
  const track = new FrameTrack()
  const one = snapshot(1, 0),
    two = snapshot(2, 1),
    three = snapshot(3, 15)
  track.push(one)
  track.push(two)
  track.advance(25)
  close(track.point(two.entities[0]).x, 0.5)
  track.push(three)
  track.advance(4)
  close(track.point(three.entities[0]).x, 15)
  const empty = snapshot(4, 16)
  empty.entities = []
  track.push(empty)
  const respawn = snapshot(5, 17)
  respawn.entities[0].sides = []
  track.push(respawn)
  track.advance(1)
  close(track.point(respawn.entities[0]).x, 17)
  const again = snapshot(6, 18)
  track.push(again)
  track.advance(1)
  close(track.point(again.entities[0], 1).y, 20)
})
