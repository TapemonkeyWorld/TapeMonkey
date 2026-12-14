import { Euler, Quaternion, Vector3, type Bone, type Skeleton } from 'three'
import type { Performer } from './performers'
import type { Family } from '../../shared/world'
import type { Performance } from './choreography'

const euler = new Euler()
const delta = new Quaternion(),
  upper = new Quaternion(),
  lower = new Quaternion(),
  chest = new Quaternion()
const axis = new Vector3(),
  aim = new Vector3(),
  foot = new Vector3(),
  pole = new Vector3(),
  hip = new Vector3()
const up = new Vector3(0, 1, 0)
type Bones = Record<string, Bone>
const bones = new WeakMap<Skeleton, Bones>()
const previous = new WeakMap<Performance, { at: number; skeleton: Skeleton; q: Quaternion[] }>()
function rotate(bone: Bone, x: number, y = 0, z = 0) {
  if (!bone) return
  bone.quaternion.premultiply(delta.setFromEuler(euler.set(x, y, z, 'YXZ')))
}

// Solve shoulder/elbow against a moving wrist target. The elbow travels
// out first, the hand accelerates past it, then returns over a lower arc.
// Removing the parent rotations keeps the wrist pointed along the sightline.
function arm(
  body: Performer,
  b: Bones,
  side: 'R' | 'L',
  weight: number,
  yaw: number,
  extension: number,
  pull: number,
  lift: number,
  open: number,
  arc = 0,
  returning = 0,
) {
  const shoulder = b['Arm' + side],
    elbow = b['Fore' + side]
  if (!shoulder || !elbow || weight < 0.0001) return
  const sign = side === 'R' ? -1 : 1
  const a = elbow.position.length(),
    c = body.palmLength(side)
  if (a < 1e-4 || c < 1e-4) return
  const fraction = 0.545 + 0.436 * extension - 0.159 * pull - 0.069 * returning
  const length = Math.min((a + c) * 0.982, Math.max(Math.abs(a - c) + 0.01, (a + c) * fraction))
  const along = (a * a + length * length - c * c) / (2 * length)
  const bend = Math.sqrt(Math.max(0, a * a - along * along))
  const wide = sign * (-0.16 + open * 0.92 + pull * 0.32 + arc * 0.26 + returning * 0.17)
  foot
    .set(wide, -0.135 + extension * 0.09 + lift + pull * 0.085 - arc * 0.125 - returning * 0.165, 1)
    .normalize()
    .applyAxisAngle(up, yaw)
  // The outward pole keeps both elbows clear of the body at high flexion.
  pole.set(sign * (0.34 + 0.58 * arc + 0.37 * pull), -1, -0.14).applyAxisAngle(up, yaw)
  pole.addScaledVector(foot, -pole.dot(foot)).normalize()
  aim.copy(foot).multiplyScalar(along).addScaledVector(pole, bend).normalize()
  upper.setFromUnitVectors(axis.copy(elbow.position).normalize(), aim)
  delta.copy(chest).multiply(upper)
  shoulder.quaternion.slerp(delta, weight)
  aim
    .copy(foot)
    .multiplyScalar(length - along)
    .addScaledVector(pole, -bend)
    .normalize()
  lower.setFromUnitVectors(body.palmBind(side), aim)
  delta.copy(upper).invert().multiply(lower)
  elbow.quaternion.slerp(delta, weight)
}

// A split stance is solved at both ankles. The pelvis moves between them
// while the planted boots retain their headings and the lead knee flexes.
function plant(b: Bones, side: 'R' | 'L', weight: number, depth: number, forward: number, sway: number) {
  const thigh = b['Thigh' + side],
    knee = b['Shin' + side],
    boot = b['Foot' + side]
  const a = knee.position.length(),
    c = boot.position.length()
  const length = a + c,
    sign = side === 'R' ? -1 : 1
  hip.copy(thigh.position).applyQuaternion(b.Hips.quaternion)
  foot.copy(thigh.position).sub(hip)
  foot.x += sign * (0.033 + length * 0.033) - sway + knee.position.x + boot.position.x
  foot.y -= length * depth
  foot.z += length * sign * 0.297 - forward
  const reach = Math.min(0.997 * length, foot.length())
  foot.normalize()
  const along = (a * a + reach * reach - c * c) / (2 * reach)
  const radius = Math.sqrt(Math.max(0, a * a - along * along))
  pole.set(sign * 0.25, 0, 1)
  pole.addScaledVector(foot, -foot.dot(pole)).normalize()
  aim.copy(foot).multiplyScalar(along).addScaledVector(pole, radius).normalize()
  upper.setFromUnitVectors(axis.copy(knee.position).normalize(), aim)
  delta.copy(b.Hips.quaternion).invert().multiply(upper)
  thigh.quaternion.slerp(delta, weight)
  aim
    .copy(foot)
    .multiplyScalar(reach - along)
    .addScaledVector(pole, -radius)
    .normalize()
  lower.setFromUnitVectors(axis.copy(boot.position).normalize(), aim)
  delta.copy(upper).invert().multiply(lower)
  knee.quaternion.slerp(delta, weight)
  delta
    .copy(lower)
    .invert()
    .multiply(upper.setFromAxisAngle(up, sign * (side === 'R' ? 0.21 : 0.042)))
  boot.quaternion.slerp(delta, weight)
}

export function articulate(rig: Performer, family: Family, p: Performance) {
  const sk = rig.mesh.skeleton
  let b = bones.get(sk)
  if (!b) {
    b = Object.fromEntries(sk.bones.map((v) => [v.name, v]))
    bones.set(sk, b)
  }
  const {
    action: a,
    charge: c,
    stroke: s,
    release: k,
    hurt: h,
    channel: g,
    crouch,
    fall,
    stance,
    landing,
  } = p
  const carry = family === 'LATCH' || family === 'DIVIDER'
  const punch = a === 'attack' || a === 'q',
    cast = a === 'e' || a === 'r' || a === 'guard'
  const hand = p.direction > 0 ? 'R' : 'L'
  const opposite = hand === 'R' ? 'L' : 'R'
  const scoop = a === 'gather' ? 0.78 * (c + s) : 0
  const crouchWeight = Math.max(crouch * 0.87, scoop)
  const rush = a === 'q' ? c + k : 0
  const tuck = Math.sin(Math.PI * p.tumble)
  const brace = cast ? c : 0
  const push = cast ? s : 0
  const lift = a === 'r' ? 1 : 0
  const weight = Math.max(stance, landing, brace)
  const grounded = weight * (1 - p.motion) * (1 - tuck) * (1 - fall)
  const rest = 0.8 + 0.2 * Math.cos(p.time * 6.5)
  const coil = punch ? c : 0
  const lunge = punch ? p.transfer * (0.45 + 0.55 * p.reach) : 0
  const recoil = punch ? p.recovery : 0
  const drive = punch ? p.shoulder : 0
  const twist = punch ? p.direction * (0.285 * lunge - 0.27 * coil) : cast ? 0.09 * (push - brace) : 0
  const sweep = punch
    ? p.direction * (0.46 * drive - 0.36 * coil - 0.165 * recoil)
    : cast
      ? 0.25 * (push - brace)
      : 0
  // In a sprint, preserve the stride solution and restrict rotation to
  // the thorax. At rest the pelvis starts the strike and follows through.
  const pelvis = (1 - p.motion) * (twist - 0.13 * grounded)
  const braking = p.brake * (1 - tuck) * (1 - fall)
  const start = p.launch * p.motion * (1 - tuck)
  const pitch =
    0.17 * start -
    0.14 * braking +
    0.22 * rush +
    0.39 * crouchWeight +
    0.57 * tuck +
    0.22 * brace +
    0.105 * grounded * rest +
    (0.28 - 0.18 * p.aimPitch) * drive +
    0.09 * coil -
    0.22 * h * p.recoilZ -
    0.21 * lift * push +
    0.25 * landing
  const tilt =
    (punch ? -0.125 * p.direction * (drive - coil) : 0) -
    (0.2 + 0.105 * braking) * p.lean +
    0.23 * h * p.recoilX +
    0.24 * fall
  const turn =
    p.aim * 0.8 + sweep + 0.5 * twist * p.motion + 0.16 * p.lean * (1 - stance) - 0.17 * h * p.recoilX
  const length = b.ShinL.position.length() + b.FootL.position.length()
  const forward =
    length * (0.204 * lunge - 0.149 * coil - 0.046 * recoil - 0.089 * h * p.recoilZ + 0.06 * push)
  const sway = length * (0.125 * twist + 0.012 * coil * p.direction - 0.097 * h * p.recoilX)
  b.Hips.position.z += forward * grounded
  b.Hips.position.x += sway * grounded
  rotate(b.Hips, (0.09 * lunge + 0.12 * landing - 0.16 * fall) * (1 - p.motion), pelvis, 0.03 * p.lean)
  rotate(b.Chest, pitch, turn, tilt)
  rotate(
    b.Head,
    -pitch * 0.78 +
      0.25 * tuck +
      0.21 * crouchWeight -
      0.1 * h * p.recoilZ -
      0.1 * lift * push -
      0.44 * p.aimPitch,
    p.look * 0.93 - 0.85 * (turn + pelvis),
    0.082 * p.lean - 0.13 * h * p.recoilX - 0.42 * tilt,
  )
  rotate(
    b.Tail,
    -0.32 * rush - 0.3 * tuck + 0.14 * crouchWeight + 0.18 * coil - 0.2 * lunge,
    -0.36 * p.lean - 0.4 * sweep,
    0.13 * h,
  )
  if (b.TailMid) rotate(b.TailMid, -0.25 * tuck + 0.11 * recoil, 0.16 * p.lean, p.lean * 0.25)
  for (const side of ['R', 'L'] as const) {
    const sign = side === 'R' ? -1 : 1
    if (grounded > 0.001) {
      const depth =
        0.844 +
        0.017 * rest -
        0.17 * coil -
        0.109 * lunge -
        0.174 * brace -
        0.2 * landing -
        0.075 * h -
        0.085 * braking
      plant(b, side, grounded, depth, forward, sway)
    }
    const bend =
      (0.83 * tuck +
        (0.175 * braking + 0.086 * start) * (1 - grounded) +
        0.42 * crouchWeight +
        0.65 * fall +
        0.15 * h * (1 - grounded) +
        0.2 * landing * (1 - grounded) +
        0.24 * push * lift * (1 - sign * 0.45)) *
      (1 + sign * 0.15)
    rotate(b['Thigh' + side], -bend - 0.42 * tuck, 0, 0.07 * bend * sign)
    rotate(b['Shin' + side], bend * 1.81 + 0.32 * tuck)
    rotate(b['Foot' + side], -0.78 * bend)
    const fold = tuck * 0.78 + g * 0.31 + brace * 0.36
    rotate(b['Arm' + side], -0.51 * fold + 0.24 * h, -sign * h * 0.1, sign * (0.08 * h + 0.32 * fall))
    rotate(b['Fore' + side], -0.45 * fold + 0.11 * h)
  }
  chest.copy(b.Hips.quaternion).multiply(b.Chest.quaternion).invert()
  if (carry) {
    // Both palms stay on the same prop for the two-handed families.
    const extend = (punch ? s * 0.48 : push * 0.37) - 0.2 * c
    for (const side of ['R', 'L'] as const) {
      rotate(b['Arm' + side], -extend)
      rotate(b['Fore' + side], 0.55 * extend)
    }
  } else if (punch || (stance > 0.004 && !a)) {
    const extension = punch ? s * p.reach : 0
    const arc = 4 * drive * (1 - drive) * (p.direction < 0 ? 0.71 : 1)
    const guard = Math.min(1, Math.max(stance * (1 - p.motion * 0.5), extension, coil))
    arm(
      rig,
      b,
      hand,
      guard,
      p.fistYaw,
      extension,
      0.87 * coil + 0.12 * recoil,
      p.aimPitch * drive,
      0,
      arc,
      recoil,
    )
    arm(rig, b, opposite, guard, p.aim, 0.19 * coil, 0.52 * drive, 0.13 * coil, 0)
  } else if (cast || crouchWeight > 0) {
    const spread = a === 'e' ? push : 0
    const reach = Math.max(push, crouchWeight, stance * (1 - p.motion * 0.5))
    const extension = cast ? push : 0.81 * crouchWeight
    const height = cast ? lift * push * 1.23 : -crouchWeight
    arm(rig, b, 'R', reach, p.aim, extension, 0.38 * brace, height, spread)
    if (cast) arm(rig, b, 'L', reach, p.aim, extension, 0.38 * brace, height, spread)
  }
  // Inertia belongs to the performer, never the shared skeleton. Follow
  // the hands rapidly on release, lag on recovery, and the tail settles last.
  const buffer = previous.get(p)
  if (!buffer || buffer.skeleton !== sk || p.last - buffer.at > 120) {
    previous.set(p, { at: p.last, skeleton: sk, q: sk.bones.map((bone) => bone.quaternion.clone()) })
  } else {
    const dt = p.last - buffer.at
    for (let i = 0; i < sk.bones.length; i++) {
      const joint = sk.bones[i]
      if (/^(Thigh|Shin|Foot|Hips)/.test(joint.name)) continue
      const inertia = joint.name.startsWith('Tail')
        ? 55
        : joint.name === 'Head'
          ? 23
          : punch && s + c > 0.1
            ? 12
            : 21
      buffer.q[i].slerp(joint.quaternion, 1 - Math.exp(-dt / inertia))
      joint.quaternion.copy(buffer.q[i])
    }
    buffer.at = p.last
  }
  return rig.ground(p)
}
