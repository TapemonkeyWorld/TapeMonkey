import { HZ, clamp, type Entity, type Frame, type Point } from '../../shared/world'
import { mix } from './motion'

type Sample = { tick: number; actors: Map<string, Entity> }

/** One playback clock for every actor, sidekick and the camera. Hold one
 * packet of history so that irregular network arrivals don't restart a
 * tween. Coordinates are always bracketed by authoritative snapshots. */
export class FrameTrack {
  private samples: Sample[] = []
  private zone?: Frame['zone']
  private self?: string
  private cursor = 0
  private rate = 1
  private cadence = 1
  private lastGap = 0
  private pending = false
  private playing = false
  private primed = false

  reset() {
    this.samples.length = 0
    this.zone = this.self = undefined
    this.cursor = 0
    this.rate = this.cadence = 1
    this.lastGap = 0
    this.pending = this.playing = this.primed = false
  }

  push(frame: Frame) {
    const last = this.samples.at(-1)
    const gap = last ? frame.tick - last.tick : 0
    if (
      !last ||
      this.zone !== frame.zone ||
      this.self !== frame.self ||
      gap < 0 ||
      frame.tick - this.cursor > 6
    ) {
      this.reset()
      this.zone = frame.zone
      this.self = frame.self
      this.cursor = frame.tick
    } else {
      if (gap === 0) return
      // Spectating sends every second tick. One missed 20 Hz packet should
      // not put active play into 10 Hz mode.
      this.cadence = Math.min(2, gap, this.lastGap || gap)
      this.lastGap = gap
      this.pending = true
    }
    this.samples.push({ tick: frame.tick, actors: new Map(frame.entities.map((e) => [e.id, e])) })
  }

  advance(ms: number) {
    if (this.samples.length < 2) {
      this.primed = this.samples.length > 0
      return
    }
    const dt = Number.isFinite(ms) ? Math.max(0, ms) * (HZ / 1000) : 0
    const tip = this.samples.at(-1)!.tick
    if (this.pending) {
      if (!this.playing) {
        // The first repaint's elapsed time was spent waiting for sample #2.
        if (this.primed) this.cursor -= Math.min(dt, 1)
        this.playing = true
      } else {
        // Correct the speed over several packets instead of jumping the
        // cursor whenever a packet lands a render frame early or late.
        const error = tip - this.cadence - (this.cursor + dt)
        this.rate = clamp(1 + (error * 0.22) / this.cadence, 0.88, 1.65)
      }
      this.pending = false
    }
    this.cursor = Math.min(tip, this.cursor + dt * this.rate)
    while (this.samples.length > 2 && this.samples[1].tick <= this.cursor) this.samples.shift()
  }

  point(e: Entity, slot?: number): Point {
    let to = slot === undefined ? e : e.sides[slot]
    if (!to) return e
    let tick = this.samples.at(-1)?.tick
    if (tick === undefined || this.cursor >= tick) return to
    for (let i = this.samples.length - 2; i >= 0; i--) {
      const earlier = this.samples[i]
      const actor = earlier.actors.get(e.id)
      const from = slot === undefined ? actor : actor?.sides[slot]
      // Never reach back across a spawn or teleport, even while catching up.
      if (!from) return to
      if (earlier.tick <= this.cursor)
        return mix(from, to, (this.cursor - earlier.tick) / (tick - earlier.tick))
      if (Math.hypot(from.x - to.x, from.y - to.y) > 6) return to
      to = from
      tick = earlier.tick
    }
    return to
  }
}
