import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { SkinnedMesh, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { FAMILIES } from '../../../shared/world'
import { legSolver } from '../cast/footwork'
import { reach, rise, support } from '../locomotion'

test('the running flight arc connects consecutive contacts and never lifts a walking foot', () => {
  for (let step = 0; step < 2; step++) {
    const start = support(1) + step * 0.5,
      end = (step + 1) * 0.5
    assert.ok(Math.abs(rise(start, 1)) < 1e-8)
    assert.equal(rise(end, 1), 0)
    assert.ok(rise((start + end) / 2, 1) > 0.03)
  }
  for (let i = 0; i <= 100; i++) assert.equal(rise(i / 100, 0), 0)
})

// Read the real geometry without asking the Node test runner to decode the
// WebP albedo. Keep all binary vertex, skeleton and weight data unchanged.
async function actor(family: string) {
  const bytes = readFileSync(new URL('../../public/actors/' + family + '.glb', import.meta.url))
  const end = 20 + bytes.readUInt32LE(12)
  const doc = JSON.parse(bytes.toString('utf8', 20, end))
  delete doc.images
  delete doc.textures
  delete doc.extensionsUsed
  delete doc.extensionsRequired
  doc.materials = [{}]
  bytes.fill(32, 20, end)
  bytes.write(JSON.stringify(doc), 20, end - 20)
  const gltf = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '')
  const mesh = gltf.scene.getObjectByName(family + '_Skin')
  assert.ok(mesh instanceof SkinnedMesh)
  return mesh
}

test('all eight rigs plant a loaded ankle, fold on recovery and remain finite on turns', async () => {
  const point = new Vector3()
  for (const family of FAMILIES) {
    const mesh = await actor(family)
    const solve = legSolver(mesh)
    const foot = mesh.skeleton.getBoneByName('FootR')!
    const sample = (phase: number, yaw = 0) => {
      solve(phase, 1, 1, yaw)
      mesh.skeleton.bones[0].updateMatrixWorld(true)
      mesh.skeleton.update()
      assert.ok(mesh.skeleton.boneMatrices!.every(Number.isFinite), family)
      return foot.getWorldPosition(point)
    }
    const plant = sample(0.1).z
    const sink = sample(0.16).y
    assert.ok(Math.abs(plant - sample(0.16).z - 0.06 * reach(1)) < 0.004, family)
    assert.ok(sample(0.52).y - sink > 0.047, family)
    for (const yaw of [0, -Math.PI / 2, Math.PI]) {
      const first = sample(0, yaw).clone()
      for (let i = 1; i <= 32; i++) sample(i / 32, yaw)
      assert.ok(first.distanceTo(point) < 1e-6, family)
    }
  }
})
