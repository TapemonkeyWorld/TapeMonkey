import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { RADIUS, polar, distance } from '../../../shared/world'
import { minimap } from '../motion'
import { radarTarget } from '../radar'

test('both radar sizes and letterboxed touch targets round-trip the full authoritative circle', () => {
  for (const radius of Object.values(RADIUS))
    for (const [width, height] of [
      [152, 152],
      [540, 540],
      [390, 263],
      [262, 414],
    ]) {
      const rect = { x: 26, y: 34, width, height }
      const span = Math.min(width, height)
      for (let i = 0; i < 40; i++) {
        const p = polar(radius, (i * Math.PI) / 20)
        const n = minimap(p, radius)
        const back = radarTarget(
          {
            x: rect.x + width / 2 + ((n.x - 50) * span) / 100,
            y: rect.y + height / 2 + ((n.y - 50) * span) / 100,
          },
          rect,
          radius,
        )
        assert.ok(back && distance(p, back) < 1e-7)
      }
      assert.equal(radarTarget(rect, rect, radius), undefined)
    }
})
