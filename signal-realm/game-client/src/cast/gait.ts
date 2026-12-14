// Per-family dimensions and arm poses from Signal Town's resident-gait.js.
// All geometry and pose sampling stay in the original unit-height coordinate system.
import * as T from 'three'
import type { Family } from '../../../shared/battle-types'

type Point = [number, number, number]
type Arm = { length: number; hand: Point; fore?: Point; upper?: Point; swing: number }
type Swing = { swing: number; fore?: Point }
type Style = { right: Swing; left: Swing; carry?: boolean; period: number }

// Shoulder-to-elbow length and elbow-to-palm vector measured on each authored
// sculpt. Palm, elbow and foot probes below use the rendered skin, including
// the short forearms on LATCH and the independent left-hand bead ring.
const arms: Record<Family, [Arm, Arm]> = {
  LATCH: [
    { length: 0.131, hand: [0.062, 0.007, 0.043], swing: 0.022 },
    { length: 0.131, hand: [-0.06, 0.007, 0.043], swing: 0.022 },
  ],
  NAND: [
    {
      length: 0.175,
      hand: [-0.033, 0.157, 0.099],
      upper: [-0.083, -0.15, -0.019],
      fore: [-0.024, -0.097, 0.159],
      swing: 0.49,
    },
    {
      length: 0.185,
      hand: [-0.075, -0.095, 0.087],
      upper: [0.098, -0.153, -0.014],
      fore: [-0.005, -0.126, 0.078],
      swing: 0.48,
    },
  ],
  CMP: [
    {
      length: 0.149,
      hand: [0.001, 0.149, 0.052],
      upper: [-0.081, -0.129, 0.015],
      fore: [-0.009, 0.078, 0.136],
      swing: 0.34,
    },
    {
      length: 0.145,
      hand: [0.019, 0.133, 0.069],
      upper: [0.075, -0.117, 0.019],
      fore: [0.025, 0.072, 0.137],
      swing: 0.36,
    },
  ],
  SHIFT: [
    { length: 0.157, hand: [0.079, -0.043, 0.066], swing: 0.095 },
    {
      length: 0.177,
      hand: [0.041, -0.169, 0.005],
      upper: [0.062, -0.158, -0.008],
      fore: [0.031, -0.16, 0.042],
      swing: 0.46,
    },
  ],
  COUNTER: [
    { length: 0.134, hand: [0.099, -0.056, 0.056], swing: 0.12 },
    {
      length: 0.119,
      hand: [0.038, 0.147, 0.13],
      upper: [0.051, -0.111, 0.004],
      fore: [0.026, -0.016, 0.174],
      swing: 0.35,
    },
  ],
  DIVIDER: [
    { length: 0.194, hand: [0.179, 0.061, 0.099], swing: 0.022 },
    { length: 0.199, hand: [-0.12, 0.016, 0.117], swing: 0.022 },
  ],
  MUX: [
    { length: 0.137, hand: [0.104, -0.1, 0.103], swing: 0.13 },
    {
      length: 0.133,
      hand: [0.027, -0.202, 0.017],
      upper: [0.044, -0.124, -0.026],
      fore: [0.034, -0.191, 0.047],
      swing: 0.46,
    },
  ],
  DECODER: [
    {
      length: 0.185,
      hand: [0.019, -0.145, 0.018],
      upper: [-0.048, -0.173, -0.027],
      fore: [-0.012, -0.134, 0.05],
      swing: 0.63,
    },
    {
      length: 0.153,
      hand: [0.061, 0.123, 0.087],
      upper: [0.047, -0.133, 0.049],
      fore: [0.062, 0.099, 0.107],
      swing: 0.18,
    },
  ],
}

// A complete right-to-right stride at street sprint speed. Forearm targets
// describe the middle of the run in the chest frame, before the elbow pumps.
const runStyles: Record<Family, Style> = {
  LATCH: { period: 0.635, carry: true, right: { swing: 0.14 }, left: { swing: 0.14 } },
  NAND: {
    period: 0.6,
    right: { swing: 0.78, fore: [-0.026, -0.055, 0.168] },
    left: { swing: 0.82, fore: [-0.019, -0.052, 0.142] },
  },
  CMP: {
    period: 0.625,
    right: { swing: 0.62, fore: [-0.012, 0.019, 0.154] },
    left: { swing: 0.63, fore: [0.018, 0.015, 0.155] },
  },
  SHIFT: { period: 0.566, right: { swing: 0.26 }, left: { swing: 0.77, fore: [0.032, -0.061, 0.147] } },
  COUNTER: { period: 0.55, right: { swing: 0.35 }, left: { swing: 0.66, fore: [0.044, -0.035, 0.185] } },
  DIVIDER: { period: 0.642, carry: true, right: { swing: 0.16 }, left: { swing: 0.15 } },
  MUX: { period: 0.58, right: { swing: 0.3 }, left: { swing: 0.77, fore: [0.037, -0.07, 0.174] } },
  DECODER: {
    period: 0.626,
    right: { swing: 0.78, fore: [-0.028, -0.067, 0.122] },
    left: { swing: 0.39, fore: [0.061, 0.058, 0.135] },
  },
}
const xAxis = new T.Vector3(1, 0, 0)

function aim(direction: T.Vector3, goal?: Point) {
  return goal
    ? new T.Quaternion().setFromUnitVectors(direction.clone().normalize(), new T.Vector3(...goal).normalize())
    : new T.Quaternion()
}

function armClip(
  id: Family,
  side: 'L' | 'R',
  joint: T.Bone,
  profile: Arm,
  seconds: number,
  running: boolean,
) {
  const upper = 'Arm' + side,
    lower = 'Fore' + side
  const style = runStyles[id],
    runArm = side === 'R' ? style.right : style.left
  const upperAim = aim(joint.position, profile.upper)
  const foreAim = aim(new T.Vector3(...profile.hand), running ? (runArm.fore ?? profile.fore) : profile.fore)
  const extend = T.MathUtils.smoothstep(profile.swing, 0.12, 0.49)
  const wrist = id === 'NAND' && side === 'R'
  const times: number[] = [],
    upperTrack = [],
    lowerTrack = [],
    wristTrack = []
  for (let i = 0; i <= 40; i++) {
    const phase = (i / 40) * Math.PI * 2 - 1.12 + (side === 'L' ? Math.PI : 0)
    const lead = Math.sin(phase)
    let armPitch = -lead * profile.swing - extend * 0.085
    let forePitch = -extend * 0.1 - Math.sin(phase - 0.19) * profile.swing - extend * 0.055 * (1 + lead)
    if (running) {
      // The elbow leads out of the backswing. The delayed forearm folds
      // toward the ribs on recovery and opens as the hand passes the hip.
      armPitch = -runArm.swing * (1.186 * lead - 0.095 * Math.sin(2 * phase)) - extend * 0.104
      const recovery = Math.sin(phase - 0.32)
      forePitch =
        -runArm.swing * ((0.82 + 0.613 * extend) * recovery + 0.105 * Math.cos(2 * phase - 0.32)) -
        0.38 * runArm.swing
      if (style.carry) forePitch = -0.42 * armPitch - 0.095
    }
    const qUpper = new T.Quaternion().setFromAxisAngle(xAxis, armPitch).multiply(upperAim)
    const qFore = new T.Quaternion().setFromAxisAngle(xAxis, forePitch).multiply(foreAim)
    const localFore = qUpper.clone().invert().multiply(qFore)
    times.push((i * seconds) / 40)
    upperTrack.push(...qUpper.toArray())
    lowerTrack.push(...localFore.toArray())
    if (wrist) {
      const pitch = running ? -0.68 + 0.12 * Math.sin(phase - 0.42) : -0.68 + 0.04 * lead
      const hand = new T.Quaternion().setFromEuler(new T.Euler(pitch, 0.09 - 0.06 * lead, 0.055))
      wristTrack.push(...hand.toArray())
    }
  }
  const tracks = [
    new T.QuaternionKeyframeTrack(upper + '.quaternion', times, upperTrack),
    new T.QuaternionKeyframeTrack(lower + '.quaternion', times, lowerTrack),
  ]
  if (wrist) tracks.push(new T.QuaternionKeyframeTrack('TesterWristR.quaternion', times, wristTrack))
  return tracks
}

// Keep the head focused on the path while the hips preload the next stride.
// The waves are deliberately offset. A single sine driving all joints makes
// the whole character hinge around its belt.
function bodyTracks(clip: T.AnimationClip, skeleton: T.Skeleton, style: Style, run: boolean) {
  const times: number[] = [],
    hips: number[] = [],
    chest: number[] = [],
    head: number[] = []
  const shoulders: number[] = [],
    waist: number[] = [],
    tail: number[] = [],
    tailMid: number[] = [],
    tailTip: number[] = []
  const rest = skeleton.getBoneByName('Chest')!.position
  const root = skeleton.getBoneByName('Hips')!.position
  const rotation = new T.Quaternion(),
    angles = new T.Euler()
  const lean = run ? (style.carry ? 0.337 : 0.465) : 0.119
  const twist = run ? (style.carry ? 0.378 : 0.348) : 0.209
  function turn(target: number[], pitch: number, yaw: number, roll: number) {
    target.push(...rotation.setFromEuler(angles.set(pitch, yaw, roll, 'YXZ')).toArray())
  }
  for (let i = 0; i <= 64; i++) {
    const phase = (i / 64) * Math.PI * 2
    const reach = Math.cos(phase + 0.53)
    const arm = Math.cos(phase + 0.305)
    const load = Math.cos(2 * (phase - (run ? 0.88 : 0.36)))
    const carry = Math.cos(phase - 0.98)
    const bounce = Math.cos(2 * phase - 2.05)
    const stride = run ? 1 : 0.52
    times.push((i * clip.duration) / 64)
    waist.push(root.x - (run ? 0.013 : 0.019) * carry, root.y, root.z)
    turn(hips, 0.028 * stride, (run ? 0.129 : 0.107) * reach, (run ? -0.034 : -0.045) * carry)
    turn(chest, lean + 0.052 * stride * load, -twist * arm, 0.089 * stride * carry)
    turn(
      head,
      -lean * 0.824 - 0.045 * stride * bounce,
      (twist - 0.11) * 0.82 * Math.cos(phase + 0.19),
      -0.049 * stride * carry,
    )
    shoulders.push(
      rest.x,
      rest.y - 0.012 * stride - 0.007 * stride * bounce,
      rest.z + (run ? 0.061 : 0.009) + 0.005 * load,
    )
    // Curl the tip after the base. The tail is sculpted to the left, so the
    // final two segments use roll as well as pitch to obtain vertical follow.
    turn(
      tail,
      stride * (0.24 + 0.1 * Math.cos(phase * 2 - 0.75)),
      -0.21 * stride * Math.cos(phase - 0.47),
      -0.09 * stride * load,
    )
    turn(
      tailMid,
      -0.18 * stride * Math.cos(phase * 2 - 1.42),
      0.14 * stride * Math.sin(phase - 0.78),
      0.16 * stride * bounce,
    )
    turn(
      tailTip,
      0.08 * stride * Math.sin(phase * 2 - 2.3),
      0.13 * stride * Math.cos(phase - 1.33),
      0.142 * stride * Math.sin(2 * phase - 0.88),
    )
  }
  return [
    new T.VectorKeyframeTrack('Hips.position', times, waist),
    new T.VectorKeyframeTrack('Chest.position', times, shoulders),
    ...Object.entries({
      Hips: hips,
      Chest: chest,
      Head: head,
      Tail: tail,
      TailMid: tailMid,
      TailTip: tailTip,
    }).map(([name, values]) => new T.QuaternionKeyframeTrack(name + '.quaternion', times, values)),
  ]
}

function closestVertex(mesh: T.SkinnedMesh, point: T.Vector3, joints: number[] | null) {
  const positions = mesh.geometry.attributes.position,
    v = new T.Vector3()
  let nearest = 0,
    distance = Infinity
  const { skinIndex, skinWeight } = mesh.geometry.attributes
  for (let i = 0; i < positions.count; i++) {
    if (joints) {
      let weight = 0
      for (let c = 0; c < 4; c++)
        if (joints.includes(skinIndex.getComponent(i, c))) weight += skinWeight.getComponent(i, c)
      if (weight < 0.38) continue
    }
    const d = v.fromBufferAttribute(positions, i).distanceToSquared(point)
    if (d < distance) {
      distance = d
      nearest = i
    }
  }
  return nearest
}

/** Locate one vertex on each real hand. Reuse the skinned position of these probes
 * for effects, so a moving wrist and a carried object remain synchronized. */
export function palmProbes(id: Family, mesh: T.SkinnedMesh) {
  const skeleton = mesh.skeleton
  const probe = (side: 'R' | 'L', profile: Arm) => {
    const foreIndex = skeleton.bones.findIndex((b) => b.name === 'Fore' + side)
    const elbow = skeleton.bones[foreIndex]
    const bind = skeleton.boneInverses[foreIndex].clone().invert()
    const palm = new T.Vector3(...profile.hand)
      .multiplyScalar(elbow.position.length() / profile.length)
      .applyMatrix4(bind)
    const wristIndex = skeleton.bones.findIndex((b) => b.name === 'TesterWristR')
    return closestVertex(
      mesh,
      palm,
      id === 'LATCH' || id === 'DIVIDER' ? null : [foreIndex, side === 'R' ? wristIndex : -1],
    )
  }
  return { R: probe('R', arms[id][0]), L: probe('L', arms[id][1]) }
}

export function gaitTracks(id: Family, clip: T.AnimationClip, skeleton: T.Skeleton) {
  if (clip.name === 'Idle') return clip.tracks
  const running = clip.name === 'Run'
  const arm = (side: 'R' | 'L', profile: Arm) => {
    const elbow = skeleton.getBoneByName('Fore' + side)
    if (!elbow) throw new Error('Missing elbow on ' + id)
    return armClip(id, side, elbow, profile, clip.duration, running)
  }
  return [
    ...bodyTracks(clip, skeleton, runStyles[id], running),
    ...arm('R', arms[id][0]),
    ...arm('L', arms[id][1]),
  ]
}
