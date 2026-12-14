import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { Impact, eventColor, projection, minimap, mix } from '../motion'
import { PLOTS, STATIONS, FAMILIES } from '../../../shared/world'
import { stationText, lore, voice, timer, goodsName } from '../lexicon'

test('perspective and cursor round trips remain stable across zoom and landscape', () => {
  for (const [width, height, zoom] of [
    [1440, 900, 46],
    [844, 390, 20],
    [1920, 1080, 59],
  ]) {
    const project = projection({ x: -2, y: 9 }, width, height, zoom)
    for (const parcel of PLOTS) {
      const result = project.world(project.screen(parcel))
      assert.ok(Math.hypot(result.x - parcel.x, result.y - parcel.y) < 1e-8)
    }
  }
  assert.deepEqual(minimap({ x: 0, y: 0 }, 44), { x: 50, y: 50 })
  assert.equal(PLOTS.length, 128)
})
test('overlap cannot prolong hit stop or camera displacement', () => {
  const h = new Impact()
  h.add(100, 0.95, true)
  h.add(130, 0.25)
  assert.equal(h.until, 170)
  for (let i = 0; i < 30; i++) h.offset(170 + i * 17, 17, 1)
  assert.equal(h.trauma, 0)
  h.add(1000, 0)
  assert.equal(h.until, 1040)
  assert.equal(Math.abs(h.offset(1001, 1, 0).x), 0)
  assert.equal(eventColor({ kind: 'hit', x: 1, y: 1, strong: true }), '#b8ff2c')
  assert.equal(eventColor({ kind: 'drop', x: 1, y: 1, loot: { core: 1 } }), '#ff4e73')
})
test('movement interpolates nearby frames and snaps on authoritative teleports', () => {
  assert.deepEqual(mix({ x: 3, y: 3 }, { x: 4, y: 5 }, 0.5), { x: 3.5, y: 4 })
  assert.deepEqual(mix({ x: 5, y: 3 }, { x: 4, y: 15 }, 0.1), { x: 4, y: 15 })
})
test('all station and family records have distinct localized dialogue', () => {
  assert.equal(Object.keys(stationText).length, 12)
  for (const key of STATIONS) assert.ok(stationText[key].every((s) => s.length > 0))
  for (const family of FAMILIES) {
    assert.ok(lore[family].every((s) => s.length > 0))
    for (const kill of [true, false]) assert.notEqual(voice(family, kill, false), voice(family, kill, true))
  }
  assert.equal(timer(725), '12:05')
  assert.equal(goodsName('skin', true), 'Skin')
})
