import { MathUtils, Quaternion, Vector3, type SkinnedMesh } from 'three'
import { reach, support } from '../locomotion'

const { clamp, smoothstep, lerp } = MathUtils
const axis = new Vector3(1, 0, 0)
const up = new Vector3(0, 1, 0)
const signed = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))

// Units: pos and planted contacts are on the server's X/Y floor. Ankle
// targets and all correction limits are in model X/Z, before projection.
export type FootMotion = {
  pos?: { x: number; y: number }
  last: number
  height: number
  phase: number
  run: number
  motion: number
  yaw: number
  yawDiff: number
  action?: string
  tumble: number
  air: number
  fall: number
  stance: number
}

function newShoe() {
  return {
    planted: false,
    worldX: 0,
    worldY: 0,
    heading: 0,
    shiftX: 0,
    shiftZ: 0,
    twist: 0,
    offAt: -1e6,
    replantAt: -1e6,
    stepped: false,
    prevX: 0,
    prevZ: 0,
  }
}
type Foot = ReturnType<typeof newShoe>

function newBalance(p: FootMotion) {
  return {
    right: newShoe(),
    left: newShoe(),
    x: p.pos!.x,
    y: p.pos!.y,
    yaw: p.yaw,
    height: p.height,
    last: p.last,
    stepping: 0,
    next: 0,
    driftX: 0,
    driftZ: 0,
    combat: p.stance > 0.21,
    second: false,
  }
}
type Balance = ReturnType<typeof newBalance>

// Tabulate the actual sole profile once. A tall boot and a short sandal
// change the distance travelled over a rolling heel quite differently.
function sole(mesh: SkinnedMesh, side: string) {
  const skeleton = mesh.skeleton
  const ankle = skeleton.bones.findIndex((b) => b.name === 'Foot' + side)
  const shin = skeleton.bones.findIndex((b) => b.name === 'Shin' + side)
  const pivot = new Vector3().setFromMatrixPosition(skeleton.boneInverses[ankle].clone().invert())
  const { position, skinIndex } = mesh.geometry.attributes
  const height = new Float32Array(81)
  const roll = new Float32Array(81)
  for (let j = 0; j < height.length; j++) {
    const pitch = (j - 40) * 0.025
    const c = Math.cos(pitch),
      s = Math.sin(pitch)
    for (let i = 0; i < position.count; i++) {
      const k = skinIndex.getX(i)
      if (position.getY(i) > 0.13 || (k !== ankle && k !== shin)) continue
      height[j] = Math.max(height[j], c * (pivot.y - position.getY(i)) + s * (position.getZ(i) - pivot.z))
    }
    if (j) roll[j] = roll[j - 1] + 0.0125 * (height[j - 1] + height[j])
  }
  // Rolling without slipping gives dz/dθ = distance from sole to ankle.
  const at = (a: Float32Array, pitch: number) => {
    const u = clamp(pitch * 40 + 40, 0, 79.999)
    const j = Math.floor(u)
    return lerp(a[j], a[j + 1], u - j) - a[40]
  }
  return { dz: (pitch: number) => at(roll, pitch), dy: (pitch: number) => at(height, pitch) }
}

// Cubic with endpoint speed in body heights per cycle. Swing and stance
// share the same derivatives at strike and push-off, including the loop seam.
function path(t: number, a: number, b: number, start: number, end: number, va: number, vb: number) {
  const u = (t - a) / (b - a),
    v = 1 - u
  return start + u * u * (3 - 2 * u) * (end - start) + u * v * (b - a) * (va * v - vb * u)
}

export function legSolver(mesh: SkinnedMesh) {
  const hips = mesh.skeleton.getBoneByName('Hips')!
  const pelvis = hips.position.clone()
  const make = (side: string, sign: number) => {
    const thigh = mesh.skeleton.getBoneByName('Thigh' + side)!
    const shin = mesh.skeleton.getBoneByName('Shin' + side)!
    const foot = mesh.skeleton.getBoneByName('Foot' + side)!
    const a = shin.position.length(),
      b = foot.position.length(),
      length = a + b
    const restA = shin.position.clone().normalize(),
      restB = foot.position.clone().normalize()
    const root = thigh.position.clone()
    const lateral = root.x + shin.position.x + foot.position.x
    const shoe = sole(mesh, side)
    const target = new Vector3(),
      knee = new Vector3(),
      offset = new Vector3()
    const upper = new Quaternion(),
      lower = new Quaternion(),
      ankle = new Quaternion(),
      inverse = new Quaternion()

    const tilt = new Quaternion()
    function resolve(move: number, pitch: number, x: number, twist: number, locking: boolean) {
      // Reach first by compressing the knee. A radial clamp would pull a
      // fully loaded boot through the paving while the pelvis turns.
      if (locking) {
        const room = (length * 0.996) ** 2 - target.x ** 2 - target.z ** 2
        if (room > 0) target.y = Math.max(target.y, -Math.sqrt(room))
      }
      const distance = clamp(target.length(), Math.abs(a - b) + 0.018, length * 0.996)
      target.normalize()
      const along = clamp((distance * distance + a * a - b * b) / (2 * distance), -a, a)
      // Solve the triangle in the hip-to-ankle plane, using a forward
      // pole so knees still bend the correct way when backpedalling.
      knee.set(0.19 * sign + x * 0.29, 0, 1)
      knee.addScaledVector(target, -knee.dot(target)).normalize()
      knee.multiplyScalar(Math.sqrt(Math.max(0, a * a - along * along))).addScaledVector(target, along)
      target.multiplyScalar(distance).sub(knee).normalize()
      inverse.copy(hips.quaternion).invert()
      upper.setFromUnitVectors(restA, knee.normalize().applyQuaternion(inverse))
      inverse.premultiply(ankle.copy(upper).invert())
      lower.setFromUnitVectors(restB, target.applyQuaternion(inverse))
      inverse.premultiply(ankle.copy(lower).invert())
      ankle.setFromAxisAngle(axis, pitch)
      if (twist) ankle.premultiply(tilt.setFromAxisAngle(up, twist))
      ankle.premultiply(inverse)
      thigh.quaternion.slerp(upper, move)
      shin.quaternion.slerp(lower, move)
      foot.quaternion.slerp(ankle, move)
    }

    const pose = (cycle: number, move: number, run: number, yaw: number) => {
      const t = (cycle + (sign > 0 ? 0.5 : 0)) % 1
      const x = Math.sin(yaw),
        z = Math.cos(yaw)
      const off = support(run)
      const drive = smoothstep(t, off * 0.52, off + 0.15)
      const brake = 1 - smoothstep(t, off + 0.206, 0.887)
      const heel = 1 - smoothstep(t, 0, 0.099) + smoothstep(t, 0.796, 0.973)
      const pitch = z * ((0.49 + 0.31 * run) * drive * brake - (0.203 - 0.087 * run) * heel)
      const swing = smoothstep(t, off, off + lerp(0.127, 0.207, run)) * (1 - smoothstep(t, 0.706, 0.934))

      // Match physical stride while the sole bears weight, then fold the
      // shin back before bringing the knee up in front. Short-legged sculpts
      // have less reach and roll over the toe earlier.
      const speed = reach(run)
      const start = speed * off * (0.434 - 0.065 * run)
      const end = start - speed * off
      const behind = off + lerp(0.045, 0.085, run)
      const peak = 0.884
      const back = end - (0.018 + 0.076 * run) * speed
      const front = start + 0.053 * speed
      const stepOffset =
        t <= off
          ? start - speed * t
          : t < behind
            ? path(t, off, behind, end, back, -speed, 0)
            : t < peak
              ? path(t, behind, peak, back, front, 0, 0)
              : path(t, peak, 1, front, start, 0, -speed)
      const limit = length * 0.25
      const short = Math.max(0, 1 - length / 0.251)
      const travel = stepOffset - short * Math.sign(stepOffset) * Math.max(0, Math.abs(stepOffset) - limit)
      const load = (1 + Math.cos(4 * Math.PI * (cycle - lerp(0.037, 0.136, run)))) * 0.5
      const depth = length * (0.953 - 0.042 * run - (0.044 + 0.089 * run) * load)
      const lift = length * (0.13 + 0.238 * run) * swing
      const step = x * travel
      // A narrow side-step may bring feet together but never through each
      // other. Both feet stay outside their own half of the pelvis.
      const sideStep = Math.max(0.041, sign * (lateral + step)) * sign
      target.set(
        sideStep,
        root.y - depth + shoe.dy(pitch) + lift,
        root.z + travel * z + shoe.dz(pitch) + 0.025 * sign * x,
      )
      offset.copy(root).applyQuaternion(hips.quaternion).add(hips.position).sub(pelvis)
      target.sub(offset)
      resolve(move, pitch, x, 0, false)
    }
    const raw = new Vector3(),
      part = new Vector3()
    const q = new Quaternion()
    const anchor = (
      p: FootMotion,
      f: Foot,
      dt: number,
      phase: number,
      moving: boolean,
      step: boolean,
      fresh: boolean,
      balance: Balance,
      floor: number,
    ) => {
      const { yaw, height, pos, last } = p
      if (!pos) return -Infinity
      // Read FK after all stance, recoil and upper-body layers. No second
      // palette upload or whole-mesh skinning is necessary.
      q.copy(hips.quaternion)
      offset.copy(thigh.position).applyQuaternion(q).add(hips.position)
      q.multiply(thigh.quaternion)
      raw.copy(shin.position).applyQuaternion(q).add(offset)
      q.multiply(shin.quaternion)
      raw.add(part.copy(foot.position).applyQuaternion(q))
      q.multiply(foot.quaternion)
      const pitch = clamp(
        Math.atan2(2 * (q.w * q.x + q.y * q.z), 1 - 2 * (q.x * q.x + q.z * q.z)),
        -0.95,
        0.95,
      )
      const contact = shoe.dz(pitch)
      const c = Math.cos(yaw),
        s = Math.sin(yaw)
      const stance = moving ? phase <= support(p.run) : !step
      const free = !stance || last < f.replantAt
      if (!free && !f.planted) {
        const neutral = raw.z - contact
        // The steering direction changes before the body can turn. Plant
        // towards the actual travel vector when landing across the old line.
        const dx = pos.x - balance.x,
          dy = pos.y - balance.y,
          d = Math.hypot(dx, dy)
        const steer =
          moving && phase < 0.085 && d > dt * 0.48 && !fresh
            ? 0.81 * smoothstep(Math.abs(signed(Math.atan2(dx, dy) - yaw)), 0.32, 1.86)
            : 0
        const lead = (height * Math.min(length * 0.37, 0.106)) / Math.max(d, 1e-6)
        f.planted = true
        f.worldX = pos.x + lerp(height * (raw.x * c + neutral * s), height * lateral * c + dx * lead, steer)
        f.worldY = pos.y + lerp(height * (neutral * c - raw.x * s), -height * lateral * s + dy * lead, steer)
        f.heading = yaw
        f.stepped = false
      }
      let lift = 0
      if (f.planted) {
        const dx = (f.worldX - pos.x) / height,
          dy = (f.worldY - pos.y) / height
        const twist = signed(f.heading - yaw)
        const x = dx * c - dy * s + Math.sin(twist) * contact
        const z = dy * c + dx * s + Math.cos(twist) * contact
        // A reversal faster than a step may move the hip outside the
        // leg's reach. Lift the heel instead of crossing or stretching it.
        const outside =
          Math.hypot(x - offset.x, z - offset.z) > length * 0.782 ||
          sign * x < -0.034 ||
          Math.abs(twist) > 1.52
        if (free || outside) {
          f.planted = false
          f.offAt = last
          f.stepped = step || (moving && phase > 0.61) || (outside && !moving)
          f.replantAt = last + (f.stepped ? 82 : outside ? 34 : 0)
        } else {
          f.shiftX = x - raw.x
          f.shiftZ = z - raw.z
          f.twist = twist
        }
      }
      const release = last - f.offAt
      const follow = f.planted ? 1 : 1 - smoothstep(release, 0, f.stepped ? 82 : 71)
      if (!f.planted && f.stepped && release < 82) lift = 0.043 * Math.sin((Math.PI * release) / 82)
      target.copy(raw)
      target.x += f.shiftX * follow
      target.z += f.shiftZ * follow
      target.y += lift
      const heightOffset = shoe.dy(pitch) + root.y - length
      if (!f.planted && moving) {
        const passing =
          smoothstep(phase, support(p.run) - 0.01, support(p.run) + 0.11) *
          (1 - smoothstep(phase, 0.85, 0.97))
        target.y = Math.max(target.y, Math.min(target.y + 0.044, floor + heightOffset + 0.032 * passing))
      }
      // A sudden reversal may put the new target beyond one frame's
      // reach. Decelerate into the landing and finish the turn over the
      // next frames, keeping the desired world anchor unchanged.
      if (!fresh) {
        // Bound landing velocity relative to the road. Measuring this
        // in hip space would *add* the pivot and travel to a loaded boot.
        const pivot = balance.yaw - yaw,
          cp = Math.cos(pivot),
          sp = Math.sin(pivot)
        const dx = (balance.x - pos.x) / height,
          dy = (balance.y - pos.y) / height
        const prevX = f.prevX * cp + f.prevZ * sp + dx * c - dy * s
        const prevZ = f.prevZ * cp - f.prevX * sp + dx * s + dy * c
        const x = target.x - prevX,
          z = target.z - prevZ
        const speed = f.planted ? 2.48 : moving ? (phase < support(p.run) ? 3.1 : 7.35) : 4.2
        const k = Math.min(1, (speed * dt) / Math.max(1e-8, Math.hypot(x, z)))
        target.x = prevX + k * x
        target.z = prevZ + k * z
        if (k < 1) {
          const d = Math.hypot(target.x - offset.x, target.z - offset.z)
          if (d > length * 0.77) {
            const a = (length * 0.77) / d
            target.x = offset.x + (target.x - offset.x) * a
            target.z = offset.z + (target.z - offset.z) * a
          }
        }
        if (f.planted && k < 1) target.y += 0.025 * (1 - k)
      }
      f.prevX = target.x
      f.prevZ = target.z
      if (target.distanceToSquared(raw) < 1e-10 && Math.abs(f.twist * follow) < 0.0001)
        return target.y - heightOffset
      target.sub(offset)
      const supportY =
        offset.y +
        Math.max(target.y, -Math.sqrt(Math.max(0, (length * 0.996) ** 2 - target.x ** 2 - target.z ** 2)))
      resolve(1, pitch, Math.sin(p.yawDiff) * p.motion, f.twist * follow, true)
      return supportY - heightOffset
    }
    return { pose, anchor, length, root }
  }
  const right = make('R', -1),
    left = make('L', 1)
  const sample = (phase: number, move: number, run: number, yaw: number) => {
    right.pose(phase, move, run, yaw)
    left.pose(phase, move, run, yaw)
  }
  // Each GLB is reused sequentially. Contacts belong to each individual
  // performance, and a discarded actor cannot keep skeleton state alive.
  const states = new WeakMap<FootMotion, Balance>()
  function anchor(p: FootMotion) {
    const { last, pos, yaw, height, action } = p
    if (
      !pos ||
      height <= 0 ||
      action === 'fall' ||
      action === 'roll' ||
      action === 'q' ||
      (p.tumble > 0.001 && p.tumble < 0.999) ||
      (action === 'r' && p.air > 0.004)
    ) {
      states.delete(p)
      return
    }
    const old = states.get(p)
    const gap = old ? last - old.last : 0
    const travel = old ? Math.hypot(old.x - pos.x, old.y - pos.y) : 0
    const fresh =
      !old || gap < 0 || gap > 165 || travel > height * 0.62 || Math.abs(height - old.height) > 0.02
    const state = fresh ? newBalance(p) : old
    if (fresh) states.set(p, state)
    const dt = fresh ? 1 / 60 : clamp(gap * 0.001, 0.001, 0.095)
    const moving = travel > dt * 0.16 || p.motion > 0.28
    // At rest one foot is the pivot. Step around it, transfer weight and
    // repeat if the player turned further while the other shoe was up.
    if (moving) {
      state.stepping = 0
      state.next = 0
      state.second = false
      state.combat = p.stance > 0.21
    } else {
      // Change stance with a deliberate split step, never by stretching
      // both ankles from their idle anchors to the wider guard at once.
      if ((p.stance > 0.21 && !state.combat) || (p.stance < 0.13 && state.combat)) {
        state.combat = !state.combat
        state.stepping = 1
        state.next = last + 87
        state.second = true
      } else if (last >= state.next && state.second) {
        state.stepping = -1
        state.next = last + 87
        state.second = false
      }
      if (state.stepping && last >= state.next) state.stepping = 0
      if (!state.stepping && last >= state.next && !fresh) {
        const l = state.left,
          r = state.right
        const err = (f: Foot) =>
          f.planted ? Math.abs(signed(yaw - f.heading)) + 3 * Math.hypot(f.shiftX, f.shiftZ) : 0
        const a = err(l),
          b = err(r)
        if (Math.max(a, b) > 0.32) {
          state.stepping = Math.abs(a - b) < 0.01 ? (signed(yaw - state.yaw) > 0 ? 1 : -1) : a > b ? 1 : -1
          state.next = last + 84
        }
      }
    }
    const useRight = moving ? p.phase < 0.5 : state.stepping >= 0
    const leg = useRight ? right : left
    const shoe = useRight ? state.right : state.left
    let mx = 0,
      mz = 0
    if (moving && shoe.planted) {
      // Transfer the pelvis towards the outside anchor before a tight
      // pivot exhausts the available knee travel. Keep the server root.
      const c = Math.cos(yaw),
        s = Math.sin(yaw),
        dx = (shoe.worldX - pos.x) / height,
        dy = (shoe.worldY - pos.y) / height
      const a = dx * c - dy * s - hips.position.x - leg.root.x,
        b = dx * s + dy * c - hips.position.z - leg.root.z
      const d = Math.hypot(a, b)
      const weight = smoothstep(
        Math.abs(p.yawDiff) + Math.abs(signed(shoe.heading - yaw)) + (1 - p.motion),
        0.02,
        0.64,
      )
      const correction = (clamp(d - leg.length * 0.37, 0, 0.069) * weight) / Math.max(d, 1e-4)
      mx = a * correction
      mz = b * correction
    }
    const damp = 1 - Math.exp(-dt * (mx || mz ? 46 : 24))
    state.driftX += damp * (mx - state.driftX)
    state.driftZ += damp * (mz - state.driftZ)
    hips.position.x += state.driftX
    hips.position.z += state.driftZ
    const other = useRight ? left : right
    const phaseL = (p.phase + 0.5) % 1
    const floor = leg.anchor(
      p,
      shoe,
      dt,
      useRight ? p.phase : phaseL,
      moving,
      useRight ? state.stepping < 0 : state.stepping > 0,
      fresh,
      state,
      -Infinity,
    )
    other.anchor(
      p,
      useRight ? state.left : state.right,
      dt,
      useRight ? phaseL : p.phase,
      moving,
      useRight ? state.stepping > 0 : state.stepping < 0,
      fresh,
      state,
      floor,
    )
    state.x = pos.x
    state.y = pos.y
    state.last = last
    state.yaw = yaw
  }
  return Object.assign(sample, { anchor })
}
