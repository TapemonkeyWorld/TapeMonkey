import type { Point, BattleEvent, Frame } from '../../shared/battle-types'
import { clamp } from '../../shared/world'

export const skew = 0.625
export function projection(center: Point, w: number, h: number, zoom: number) {
  const x0 = w / 2 - center.x * zoom,
    y0 = h * 0.53 - center.y * zoom * skew
  return {
    x0,
    y0,
    screen: (p: Point) => ({ x: x0 + p.x * zoom, y: y0 + p.y * skew * zoom }),
    world: (p: Point) => ({ x: (p.x - x0) / zoom, y: (p.y - y0) / (skew * zoom) }),
  }
}
export function mix(prev: Point | undefined, current: Point, t: number) {
  if (!prev || Math.hypot(prev.x - current.x, prev.y - current.y) > 6) return current
  return { x: prev.x + (current.x - prev.x) * t, y: prev.y + (current.y - prev.y) * t }
}
export class Impact {
  trauma = 0
  until = 0
  last = -Infinity
  add(t: number, fraction: number, crit = false) {
    this.trauma = Math.min(1, this.trauma + clamp(fraction * 1.4, 0.14, 0.49) + (crit ? 0.24 : 0))
    if (t - this.last >= 140) {
      this.until = t + clamp(40 + fraction * 70 + (crit ? 10 : 0), 40, 70)
      this.last = t
    }
  }
  offset(time: number, delta: number, amount: number) {
    this.trauma = Math.max(0, this.trauma - delta * 0.0027)
    const s = this.trauma ** 2 * amount
    return { x: Math.sin(time * 0.052) * s * 12, y: Math.sin(time * 0.073) * s * 9 }
  }
}
export function eventColor(ev: BattleEvent) {
  if (ev.kind === 'shield') return '#64cfff'
  if (ev.kind === 'heal' || ev.kind === 'extract') return '#67ffaa'
  if (ev.kind === 'drop' || ev.kind === 'loot' || ev.kind === 'kill') {
    const d = ev.loot
    return d?.core || d?.skin
      ? '#ff4e73'
      : d?.key || d?.shard
        ? '#ffd658'
        : d?.blueprint || d?.voucher
          ? '#ba80ff'
          : '#59d7ff'
  }
  return ev.crit ? '#ffd451' : ev.strong ? '#b8ff2c' : '#ffffff'
}
export const activeEntity = (frame: Frame) => frame.entities.find((e) => e.id === frame.self)
export const minimap = (p: Point, r: number) => ({ x: 50 + (p.x / r) * 47, y: 50 + (p.y / r) * 47 })
