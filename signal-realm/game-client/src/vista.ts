import { plate, random } from './art'
import { gameUrl } from '../../shared/game-path'
import { skyline } from './distance'
import type { Point } from '../../shared/world'

// Two painted plates share one request. Only the far, non-interactive part
// of the world is in this layer. Its movement is independent of the floor.
let atlas: HTMLImageElement | undefined
export async function loadVista() {
  if (atlas) return
  const img = new Image()
  img.src = gameUrl('panoramas.png')
  try {
    await img.decode()
    atlas = img
  } catch {
    /* Procedural mountain range below. */
  }
}
export function vista(city: boolean, hot: boolean) {
  if (!atlas || (!city && !hot)) return skyline(city, hot)
  const w = atlas.naturalWidth,
    h = Math.floor(atlas.naturalHeight / 2) - 2
  const { canvas, c } = plate(w, h)
  c.drawImage(atlas, 0, city ? 1 : atlas.naturalHeight - h - 1, w, h, 0, 0, w, h)
  c.globalCompositeOperation = 'destination-in'
  // Vary the fog line across the width so the ridges emerge from the mist.
  const ramp = c.createLinearGradient(0, 0, 0, h)
  for (const [p, a] of [
    [0, 1],
    [0.38, 1],
    [0.52, 0.96],
    [0.66, 0.68],
    [0.8, 0.22],
    [0.94, 0.01],
    [1, 0],
  ])
    ramp.addColorStop(p, 'rgba(0,0,0,' + a + ')')
  c.fillStyle = ramp
  c.fillRect(0, 0, w, h)
  return canvas
}
export function spindrift() {
  const { canvas, c } = plate(896, 188)
  const rnd = random(376)
  c.globalCompositeOperation = 'lighter'
  for (let i = 0; i < 312; i++) {
    const x = (rnd() - 0.5) * 1.64
    const fall = 1 - x * x
    const y = (rnd() - 0.5) * 0.5 * fall + Math.sin(8 * x) * 0.07
    const r = (18 + 106 * rnd()) * fall
    const g = c.createRadialGradient(0, 0, 0, 0, 0, r)
    g.addColorStop(0, '#ffffff13')
    g.addColorStop(0.41, '#ffffff0a')
    g.addColorStop(1, '#ffffff00')
    c.save()
    c.translate(448 + x * 448, 94 + y * 188)
    c.scale(1, 0.27 + rnd() * 0.28)
    c.fillStyle = g
    c.fillRect(-r, -r, r * 2, r * 2)
    c.restore()
  }
  return canvas
}

// City companions keep a different following distance on each flank.
// The analytic spring has continuous velocity at a stop or direction change.
export class Escort {
  private v = { x: 0, y: 0 }
  private here?: Point
  private time = 0
  private source = ''
  clear() {
    this.here = undefined
    this.time = 0
  }
  at(id: string, p: Point, slot: number, now: number, reduce: boolean): Point {
    const goal = { x: p.x + (slot === 0 ? -1.65 : 1.65), y: p.y + (slot === 0 ? 0.49 : 0.62) }
    const dt = (now - this.time) * 0.001
    this.time = now
    const last = this.here
    if (
      !last ||
      id !== this.source ||
      dt < 0 ||
      dt > 0.14 ||
      reduce ||
      Math.hypot(last.x - goal.x, last.y - goal.y) > 3
    ) {
      this.source = id
      this.v.x = this.v.y = 0
      return (this.here = goal)
    }
    const omega = slot === 0 ? 16.5 : 21.4
    const decay = Math.exp(-omega * dt)
    for (const k of ['x', 'y'] as const) {
      const offset = last[k] - goal[k]
      const wave = (this.v[k] + omega * offset) * dt
      this.v[k] = (this.v[k] - omega * wave) * decay
      goal[k] += (offset + wave) * decay
    }
    return (this.here = goal)
  }
}
