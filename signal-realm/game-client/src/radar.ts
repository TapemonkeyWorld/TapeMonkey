import type { Point } from '../../shared/battle-types'

// Radar uses a 100-unit SVG with a three-unit bezel. Project through the
// visible square, including letterboxing on a resized landscape/portrait HUD.
export function radarTarget(
  cursor: Point,
  rect: { x: number; y: number; width: number; height: number },
  radius: number,
) {
  const size = Math.min(rect.width, rect.height)
  if (size <= 0 || radius <= 0) return
  const scale = radius / (size * 0.47)
  const x = (cursor.x - rect.x - rect.width / 2) * scale
  const y = (cursor.y - rect.y - rect.height / 2) * scale
  return Math.hypot(x, y) <= radius + 1e-7 ? { x, y } : undefined
}
