import type { Point } from '../../shared/world'

// Finite, causal curve over the authoritative trajectory. Integrating the
// piecewise line against 12u(1-u)^2 gives continuous speed and acceleration
// even at an abrupt corner. The kernel and its integral are non-negative,
// so the trajectory stays inside the recent path's convex hull.
const span = 65
const area = (u: number) => u * u * (6 + u * (3 * u - 8))
const moment = (u: number) => u * u * u * (4 + u * (2.4 * u - 6))
type Knot = Point & { when: number }

export class Travel {
  private points: Knot[] = []
  heading?: number
  time = -Infinity

  reset() {
    this.points.length = 0
    this.heading = undefined
    this.time = -Infinity
  }

  advance(p: Point, now: number): Point {
    const a = this.points
    const last = a.at(-1)
    this.heading = undefined
    if (last) {
      const dt = now - last.when
      // Rewind, network jump or a teleport. Never interpolate across it.
      if (dt < 0 || dt > 120 || Math.hypot(p.x - last.x, p.y - last.y) > 0.23 + 0.015 * dt) this.reset()
      else if (dt === 0) a.pop()
      else if (a.length === 1 && p.x === last.x && p.y === last.y) {
        last.when = now
        return p
      } else if (Math.hypot(p.x - last.x, p.y - last.y) > dt * 0.001)
        this.heading = Math.atan2(p.x - last.x, p.y - last.y)
    }
    this.time = now
    a.push({ x: p.x, y: p.y, when: now })
    if (a.length < 2) return p
    let dx = 0,
      dy = 0,
      b = 0,
      areaB = 0,
      momentB = 0
    for (let i = a.length - 2; i >= 0; i--) {
      const prev = a[i],
        next = a[i + 1]
      const end = (now - prev.when) / span
      const u = Math.min(1, end)
      const areaU = area(u),
        mom = moment(u)
      // Integral of this segment's linear ramp, plus all older samples.
      const w = 1 - areaU + (mom - momentB - b * (areaU - areaB)) / (end - b)
      dx += (prev.x - next.x) * w
      dy += (prev.y - next.y) * w
      if (end >= 1) {
        if (i) a.splice(0, i)
        break
      }
      b = u
      areaB = areaU
      momentB = mom
    }
    if (!dx && !dy) {
      if (a.every((v) => v.x === p.x && v.y === p.y)) a.splice(0, a.length - 1)
      return p
    }
    // The cap is differentiable where it joins the unmodified curve.
    const distance = Math.hypot(dx, dy)
    const scale = distance <= 0.16 ? 1 : (0.22 - 0.06 * Math.exp((0.16 - distance) / 0.06)) / distance
    return { x: p.x + dx * scale, y: p.y + dy * scale }
  }
}
