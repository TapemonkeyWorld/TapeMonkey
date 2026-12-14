import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { MeshStandardMaterial, SkinnedMesh, Texture } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { FAMILIES, type Family } from '../../../shared/world'
import { bindPerformer, type Performer } from '../performers'
import { Performance } from '../choreography'
import { articulate } from '../gestures'

// Use the shipped mesh, skin weights and keyframes. Skip image decoding
// so the test also works on the server without WebGL or a browser.
async function character(family: Family) {
  const glb = readFileSync(new URL('../../public/actors/' + family + '.glb', import.meta.url))
  const end = 20 + glb.readUInt32LE(12)
  const doc = JSON.parse(glb.toString('utf8', 20, end))
  for (const key of ['images', 'textures', 'extensionsUsed', 'extensionsRequired']) delete doc[key]
  doc.materials = [{}]
  glb.fill(32, 20, end)
  glb.write(JSON.stringify(doc), 20, end - 20)
  const file = await new GLTFLoader().parseAsync(Uint8Array.from(glb).buffer, '')
  const body = file.scene.getObjectByName(family + '_Skin')
  assert.ok(body instanceof SkinnedMesh && body.material instanceof MeshStandardMaterial)
  body.material.map = new Texture()
  return bindPerformer(family, file)
}

function draw(rig: Performer, family: Family, p: Performance) {
  rig.pose(p.phase, p.time, p.motion, p.run, p.yawDiff)
  const floor = articulate(rig, family, p)
  const c = Math.cos(p.yaw),
    s = Math.sin(p.yaw)
  return (['R', 'L'] as const).map((side) => {
    const foot = rig.sole(side)
    return {
      x: p.pos!.x / p.height + c * foot.x + s * foot.z,
      y: p.pos!.y / p.height + c * foot.z - s * foot.x,
      h: foot.y - floor + p.air,
    }
  })
}

// Compare like-for-like over the same 60 Hz route. Normalize by actor
// height and measure only soles within 0.8% of the world floor twice.
function run(rig: Performer, family: Family, fixed: boolean) {
  const p = new Performance('hero')
  const body = fixed ? rig : { ...rig, ground: () => rig.ground() }
  let previous: ReturnType<typeof draw> | undefined
  let x = 0,
    y = 0,
    distance = 0,
    standing = 0,
    count = 0
  for (let i = 0; i < 450; i++) {
    const t = (1000 * i) / 60
    const moving = i > 0 && i < 361
    const dir =
      i < 44
        ? 0
        : i < 88
          ? Math.PI / 2
          : i < 132
            ? -Math.PI / 2
            : i < 168
              ? Math.PI
              : i < 202
                ? 0
                : ((Math.floor(i / 17) % 4) * Math.PI) / 2
    if (moving) {
      x += Math.sin(dir) * 0.1
      y += Math.cos(dir) * 0.1
    }
    if (i === 372 || i === 414) p.act('attack', t, i === 372 ? 2.52 : -1)
    p.sample(p.position({ x, y }, t), t, 2.45)
    const marks = draw(body, family, p)
    assert.ok(rig.mesh.skeleton.boneMatrices!.every(Number.isFinite))
    if (previous)
      for (let j = 0; j <= 1; j++) {
        const a = marks[j],
          b = previous[j]
        if (a.h >= 0.008 || b.h >= 0.008) continue
        const d = Math.hypot(a.x - b.x, a.y - b.y)
        if (moving && Math.abs(p.yawDiff) > 0.1) {
          distance += d
          count++
        }
        if (i > 370) standing += d
      }
    previous = marks
  }
  assert.ok(count > 70)
  return { mean: distance / count, standing }
}

test('planted soles reduce world slip over 90/180 degree redirects and pivot punches on every rig', async (t) => {
  for (const family of FAMILIES) {
    const rig = await character(family)
    const raw = run(rig, family, false)
    const held = run(rig, family, true)
    t.diagnostic(
      family + ' ground motion (body heights) ' + JSON.stringify({ unpinned: raw, planted: held }),
    )
    assert.ok(
      held.mean < 0.018 && held.mean < raw.mean * 0.65,
      family + ' stride ' + JSON.stringify({ raw, held }),
    )
    assert.ok(held.standing < raw.standing * 0.6, family + ' pivot ' + JSON.stringify({ raw, held }))
    rig.destroy()
  }
})

test('anchors belong to the actor, reset on teleport and do not survive a roll', async () => {
  const rig = await character('NAND')
  const a = new Performance('actor-A'),
    b = new Performance('actor-B')
  const step = (p: Performance, i: number, x: number) => {
    p.sample({ x, y: 0 }, (i * 1000) / 60, 2.45)
    return draw(rig, 'NAND', p)
  }
  const expected = step(new Performance('actor-B'), 0, 20)
  for (let i = 0; i < 20; i++) step(a, i, i * 0.1)
  assert.deepEqual(step(b, 0, 20), expected)
  step(a, 21, 40)
  const baseline = { ...rig, ground: () => rig.ground() }
  assert.deepEqual(draw(rig, 'NAND', a), draw(baseline, 'NAND', a))
  a.act('roll', 400, Math.PI, { x: 42, y: 0 })
  step(a, 30, 41)
  assert.deepEqual(draw(rig, 'NAND', a), draw(baseline, 'NAND', a))
  rig.destroy()
})
