// Adapted from Signal Town's resident-sleeve-fit.js and nand-hand-action.js.
// Retain the original artist-space dimensions and measured sleeve guides.
import * as T from 'three'
import type { Family } from '../../../shared/battle-types'

type Point = [number, number, number]
type Guide = [number, number, number, number]
type Arm = {
  side: 'R' | 'L'
  shoulder: Point
  elbow: Point
  upper: Guide[]
  fore: Guide[]
  sideMask: (x: number, y: number, z: number) => number
  endMask: (x: number, y: number, z: number) => number
}

// Curves run through the actual sculpt, from each sleeve into the palm. At
// folded elbows the arm and forearm overlap in a frontal projection, so keep
// depth in the distance and restrict the correction to that side of the body.
const limbs: Partial<Record<Family, Arm[]>> = {
  NAND: [
    {
      side: 'R',
      shoulder: [-0.201, 0.666, 0.002],
      elbow: [-0.298, 0.524, 0.034],
      upper: [
        [-0.191, 0.651, -0.014, 0.074],
        [-0.293, 0.543, 0.005, 0.072],
      ],
      fore: [
        [-0.299, 0.542, 0.012, 0.067],
        [-0.335, 0.63, 0.081, 0.068],
        [-0.342, 0.682, 0.096, 0.062],
        [-0.296, 0.72, 0.095, 0.064],
        [-0.286, 0.782, 0.095, 0.045],
      ],
      sideMask: (x, y, z) => T.MathUtils.smoothstep(-0.197 - x + 0.14 * (z - 0.025), 0, 0.046),
      endMask: (x, y, z) =>
        T.MathUtils.smoothstep(y, 0.576, 0.644) * T.MathUtils.smoothstep(-x + 0.22 * z, 0.257, 0.297),
    },
  ],
  CMP: [
    {
      side: 'R',
      shoulder: [-0.066, 0.723, -0.015],
      elbow: [-0.167, 0.641, 0.058],
      upper: [
        [-0.072, 0.712, -0.012, 0.04],
        [-0.162, 0.64, 0.05, 0.04],
      ],
      fore: [
        [-0.164, 0.643, 0.055, 0.037],
        [-0.172, 0.789, 0.093, 0.04],
        [-0.145, 0.843, 0.108, 0.039],
        [-0.14, 0.886, 0.111, 0.023],
      ],
      sideMask: (x, y, z) => T.MathUtils.smoothstep(-x + 0.31 * z, 0.095, 0.145),
      endMask: (x, y, z) =>
        T.MathUtils.smoothstep(y, 0.661, 0.71) * T.MathUtils.smoothstep(-x + 0.34 * z, 0.109, 0.152),
    },
    {
      side: 'L',
      shoulder: [0.081, 0.715, -0.01],
      elbow: [0.153, 0.613, 0.063],
      upper: [
        [0.082, 0.705, -0.014, 0.039],
        [0.151, 0.61, 0.059, 0.038],
      ],
      fore: [
        [0.153, 0.612, 0.063, 0.038],
        [0.171, 0.749, 0.125, 0.041],
        [0.155, 0.805, 0.136, 0.033],
        [0.154, 0.846, 0.135, 0.024],
      ],
      sideMask: (x, y, z) => T.MathUtils.smoothstep(x + 0.32 * z, 0.121, 0.165),
      endMask: (x, y, z) =>
        T.MathUtils.smoothstep(y, 0.64, 0.7) * T.MathUtils.smoothstep(x + 0.34 * z, 0.139, 0.175),
    },
  ],
  SHIFT: [
    {
      side: 'L',
      shoulder: [0.121, 0.735, 0.026],
      elbow: [0.184, 0.571, 0.048],
      upper: [
        [0.119, 0.737, 0.032, 0.053],
        [0.184, 0.572, 0.048, 0.043],
      ],
      fore: [
        [0.184, 0.571, 0.048, 0.044],
        [0.221, 0.439, 0.053, 0.035],
        [0.226, 0.368, 0.052, 0.044],
      ],
      sideMask: (x, y, z) => T.MathUtils.smoothstep(x, 0.152, 0.193),
      endMask: (x, y, z) =>
        T.MathUtils.smoothstep(x, 0.159, 0.192) * (1 - T.MathUtils.smoothstep(y, 0.5, 0.561)),
    },
  ],
  MUX: [
    {
      side: 'L',
      shoulder: [0.085, 0.687, -0.031],
      elbow: [0.116, 0.558, -0.043],
      upper: [
        [0.085, 0.686, -0.031, 0.032],
        [0.119, 0.557, -0.045, 0.038],
      ],
      fore: [
        [0.116, 0.558, -0.043, 0.039],
        [0.149, 0.429, -0.032, 0.04],
        [0.145, 0.357, -0.026, 0.037],
      ],
      sideMask: (x, y, z) => T.MathUtils.smoothstep(x, 0.102, 0.138),
      endMask: (x, y, z) =>
        T.MathUtils.smoothstep(x, 0.115, 0.142) * (1 - T.MathUtils.smoothstep(y, 0.51, 0.55)),
    },
  ],
}

function tubeDistance(p: T.Vector3, guide: Guide[]) {
  let result = Infinity
  for (let i = 1; i < guide.length; i++) {
    const a = guide[i - 1],
      b = guide[i],
      x = b[0] - a[0],
      y = b[1] - a[1],
      z = b[2] - a[2]
    const u = p.x - a[0],
      v = p.y - a[1],
      w = p.z - a[2],
      t = T.MathUtils.clamp((u * x + v * y + w * z) / (x * x + y * y + z * z), 0, 1)
    result = Math.min(result, Math.hypot(u - t * x, v - t * y, w - t * z) - T.MathUtils.lerp(a[3], b[3], t))
  }
  return result
}

export function fitSleeves(id: Family, mesh: T.SkinnedMesh) {
  const { position, skinIndex, skinWeight } = mesh.geometry.attributes
  for (const arm of limbs[id] ?? []) {
    const shoulder = mesh.skeleton.getBoneByName('Arm' + arm.side),
      elbow = mesh.skeleton.getBoneByName('Fore' + arm.side)
    if (!shoulder || !elbow) throw new Error('Incomplete arm rig for ' + id)
    const upperId = mesh.skeleton.bones.indexOf(shoulder),
      foreId = mesh.skeleton.bones.indexOf(elbow)
    const origin = new T.Vector3(...arm.elbow),
      bind = new T.Vector3().setFromMatrixPosition(mesh.skeleton.boneInverses[foreId].clone().invert())
    const scale = origin.distanceTo(new T.Vector3(...arm.shoulder)) / elbow.position.length()
    const p = new T.Vector3(),
      weights = new Float32Array(mesh.skeleton.bones.length)
    for (let i = 0; i < position.count; i++) {
      p.fromBufferAttribute(position, i).sub(bind).multiplyScalar(scale).add(origin)
      const gate = arm.sideMask(p.x, p.y, p.z)
      if (gate < 0.0001) continue
      const u = tubeDistance(p, arm.upper),
        f = tubeDistance(p, arm.fore),
        near = 1 - T.MathUtils.smoothstep(Math.min(u, f), 0.019, 0.07)
      if (near < 0.0001) continue
      weights.fill(0)
      for (let c = 0; c < 4; c++) weights[skinIndex.getComponent(i, c)] += skinWeight.getComponent(i, c)
      const blend = gate * near
      const distal = Math.max(T.MathUtils.smoothstep(u - f, -0.048, 0.053), arm.endMask(p.x, p.y, p.z))
      for (let j = 0; j < weights.length; j++) weights[j] *= 1 - blend
      weights[upperId] += blend * (1 - distal)
      weights[foreId] += blend * distal
      if (blend > 0.999 && distal > 0.999) {
        skinIndex.setXYZW(i, foreId, 0, 0, 0)
        skinWeight.setXYZW(i, 1, 0, 0, 0)
        continue
      }
      const rank = Array.from(weights.keys())
        .sort((a, b) => weights[b] - weights[a])
        .slice(0, 4)
      const total = rank.reduce((sum, j) => sum + weights[j], 0)
      for (let j = 0; j < 4; j++) {
        skinIndex.setComponent(i, j, rank[j])
        skinWeight.setComponent(i, j, weights[rank[j]] / total)
      }
    }
  }
  if (id === 'NAND') prepareTesterWrist(mesh)
}

const smooth = T.MathUtils.smoothstep
// The authored sculpt has a bent arm holding the tester at rest. These offsets
// are in the source artist's coordinates, relative to its existing elbow.
const upperArmLength = Math.hypot(0.097, 0.142, 0.032)
const wristFromElbow = new T.Vector3(-0.036, 0.1, 0.044)

function prepareTesterWrist(mesh: T.SkinnedMesh) {
  const previous = mesh.skeleton,
    forearm = previous.getBoneByName('ForeR')
  if (!forearm) throw new Error('Missing right forearm')
  const foreIndex = previous.bones.indexOf(forearm),
    wristIndex = previous.bones.length
  const sourceScale = forearm.position.length() / upperArmLength
  const wrist = new T.Bone()
  wrist.name = 'TesterWristR'
  wrist.position.copy(wristFromElbow).multiplyScalar(sourceScale)
  forearm.add(wrist)
  wrist.updateMatrix()
  // The original bind matrices exclude the world scale and street placement.
  const bindMatrix = previous.boneInverses[foreIndex].clone().invert().multiply(wrist.matrix)
  const bindWrist = new T.Vector3().setFromMatrixPosition(bindMatrix)
  const { position, skinIndex, skinWeight } = mesh.geometry.attributes
  for (let i = 0; i < position.count; i++) {
    let foreSlot = -1
    for (let slot = 0; slot < 4; slot++) {
      if (skinIndex.getComponent(i, slot) === foreIndex && skinWeight.getComponent(i, slot) > 0)
        foreSlot = slot
    }
    if (foreSlot < 0) continue
    const x = (position.getX(i) - bindWrist.x) / sourceScale
    const y = (position.getY(i) - bindWrist.y) / sourceScale
    const z = (position.getZ(i) - bindWrist.z) / sourceScale
    // Roll through a band across the knitted cuff. The tips, tester face and
    // fingers above the cuff share the full wrist transform. Existing jacket,
    // face and tail influences outside the sleeve are left with their joints.
    const along = -0.25 * x + 0.86 * y + 0.4 * z
    const distal = Math.max(smooth(along, -0.031, 0.028), smooth(y, 0.025, 0.049))
    const blend = distal * (1 - smooth(x, 0.105, 0.14)) * smooth(z, -0.07, -0.03)
    if (blend <= 0.00001) continue
    if (blend >= 0.99999) {
      skinIndex.setComponent(i, foreSlot, wristIndex)
      continue
    }
    let freeSlot = foreSlot === 0 ? 1 : 0
    for (let slot = 0; slot < 4; slot++) {
      if (slot !== foreSlot && skinWeight.getComponent(i, slot) < skinWeight.getComponent(i, freeSlot))
        freeSlot = slot
    }
    const foreWeight = skinWeight.getComponent(i, foreSlot)
    const lost = skinWeight.getComponent(i, freeSlot)
    skinWeight.setComponent(i, foreSlot, foreWeight * (1 - blend))
    skinIndex.setComponent(i, freeSlot, wristIndex)
    skinWeight.setComponent(i, freeSlot, foreWeight * blend)
    if (lost > 0) {
      for (let slot = 0; slot < 4; slot++)
        skinWeight.setComponent(i, slot, skinWeight.getComponent(i, slot) / (1 - lost))
    }
  }
  skinIndex.needsUpdate = true
  skinWeight.needsUpdate = true
  const skeleton = new T.Skeleton([...previous.bones, wrist], [...previous.boneInverses, bindMatrix.invert()])
  mesh.bind(skeleton, mesh.bindMatrix)
  previous.dispose()
}
