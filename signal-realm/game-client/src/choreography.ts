import { clamp, type Frame, type Entity, type Point } from '../../shared/world'
import type { BattleEvent } from '../../shared/battle-types'
import { stride, rise } from './locomotion'
import { Travel } from './travel'

export const actorKey = (id: string, slot?: number) => (slot === undefined ? id : id + '/' + slot)
export const ease = (x: number) => {
  x = clamp(x, 0, 1)
  return x * x * (3 - 2 * x)
}
export const turn = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
const duration = { attack: 460, q: 415, e: 590, r: 880, roll: 398, gather: 480, guard: 520, fall: 600 }
type Action = keyof typeof duration
// Time, in ms, to the forward stroke. The server never waits for animation.
export const contact = { attack: 105, q: 137, e: 185, r: 260, roll: 170, gather: 185, guard: 155, fall: 99 }
// Local presentation offset. Never write to (or keep alive) the network packet.
const lead = new WeakMap<BattleEvent, number>()
export function hitDelay(ev: BattleEvent) {
  return ev.delivery === 'reflect' || ev.delivery === 'chain' || !ev.source
    ? 0
    : contact[ev.delivery === 'side' ? 'attack' : (ev.delivery ?? 'attack')] + (lead.get(ev) ?? 0)
}
const directed = (p: Point, q: Point) => Math.atan2(q.x - p.x, q.y - p.y)
function seed(id: string) {
  let n = 5381
  for (let i = 0; i < id.length; i++) n = ((n * 33) ^ id.charCodeAt(i)) >>> 0
  return (n % 1601) / 1601
}

/** All clocks are local to the performer. Position, contact and footsteps are in
 * world space, independent of viewport scale, shake, camera drift and zoom. */
export class Performance {
  private readonly path = new Travel()
  height = 1
  brake = 0
  launch = 0
  aimPitch = 0
  reach = 1
  fistYaw = 0
  recoilX = 0
  recoilZ = 0
  private headingX = 0
  private headingY = 0
  private opponentHeight = 0
  private range = 0
  private impactFrom?: number
  last = -1e6
  phase = 0
  motion = 0
  run = 0
  yaw = 0
  yawDiff = 0
  aim = 0
  look = 0
  lean = 0
  velocity = 0
  time = 0
  channel = 0
  crouch = 0
  hurt = 0
  blink = 0
  charge = 0
  stroke = 0
  release = 0
  transfer = 0
  shoulder = 0
  recovery = 0
  stance = 0
  landing = 0
  energy = 0
  tumble = 0
  fall = 0
  air = 0
  direction = 1
  pos?: Point
  step?: { x: number; y: number; when: number; dx: number; dy: number }
  action?: Action
  private start = -1e6
  private hit = -1e6
  private gaze = 0
  private route = 0
  private turnSpeed = 0
  private posture = 0
  private combatUntil = -1e6
  private target?: string
  private previousPunch = -1e6
  private arm = 1
  private rollStart = -1e6
  private windup = 0
  private swept?: { x: number; y: number; end: Point; time: number; ms: number }
  private readonly offset: number
  constructor(id: string) {
    this.offset = seed(id)
    this.phase = this.offset
  }

  act(kind: Action, now: number, angle?: number, end?: Point, target?: string) {
    // A chip proc or a held attack must not amputate a roll, finisher or dash.
    if (this.action && now - this.start < duration[this.action] * 0.8) {
      if (
        this.action === 'fall' ||
        (kind !== 'fall' &&
          (kind === 'gather' ||
            kind === 'guard' ||
            (kind === 'attack' &&
              this.action !== 'attack' &&
              this.action !== 'gather' &&
              this.action !== 'guard')))
      )
        return
      if (this.action === kind && now - this.start < 75) return
    }
    if (kind === 'attack') {
      this.arm = now - this.previousPunch < 950 ? -this.arm : 1
      this.previousPunch = now
    }
    this.direction = kind === 'attack' ? this.arm : 1
    if (kind === 'roll') this.rollStart = now
    if (kind === 'attack' || kind === 'q' || kind === 'e' || kind === 'r') {
      this.combatUntil = now + duration[kind] + 360
      this.target = target
    } else if (kind !== 'guard') {
      this.target = undefined
      this.combatUntil = now
    }
    this.action = kind
    this.start = now
    this.gaze = angle ?? this.yaw
    this.range = this.opponentHeight = 0
    // Big turns take an extra beat. The eyes lead, then the feet rotate
    // into place before the hand passes the shoulder on its way out.
    this.windup =
      kind === 'attack' && this.pos ? 67 * ease((Math.abs(turn(this.gaze - this.yaw)) - 0.88) / 2.22) : 0
    if ((kind === 'q' || kind === 'roll') && this.pos && end) {
      const d = Math.hypot(this.pos.x - end.x, this.pos.y - end.y)
      if (d > 0.26 && d < 5.8) {
        this.swept = { x: this.pos.x, y: this.pos.y, end, time: now, ms: kind === 'roll' ? 284 : 172 }
        this.gaze = directed(this.pos, end)
        this.route = this.gaze
      }
    }
  }
  delay(now: number) {
    return now === this.start ? this.windup : 0
  }
  // Use the last visible opponent height and location. A lethal hit can
  // remove the victim before the same packet even reports the strike.
  followTarget(entities: Map<string, Entity>, cast: Map<string, Performance>, now: number) {
    if (!this.target || !this.pos || now > this.combatUntil) return
    const visible = cast.get(this.target)
    const enemy = (visible && now - visible.last < 120 ? visible.pos : undefined) ?? entities.get(this.target)
    if (!enemy) return
    this.range = Math.hypot(enemy.x - this.pos.x, enemy.y - this.pos.y)
    this.opponentHeight = visible?.height ?? this.height
    if (this.range < 0.51 || (this.action === 'q' && now - this.start < 165)) return
    // Protect the plant when a foe runs through the palm's arc. A fresh
    // strike or follow-through can choose a new line on the other side.
    const error = turn(directed(this.pos, enemy) - this.gaze)
    const holding = this.action === 'attack' && now - this.start < 150 + this.windup
    if (!holding || Math.abs(error) < 0.9)
      this.gaze = turn(this.gaze + clamp(error, holding ? -0.27 : -0.58, holding ? 0.27 : 0.58))
  }
  hurtAt(at: number, source?: Point) {
    if (at - this.hit > 98) {
      this.hit = at
      this.impactFrom = source && this.pos ? directed(this.pos, source) : undefined
    }
  }
  position(p: Point, now: number): Point {
    const a = this.swept
    if (!a) return this.path.advance(p, now)
    this.path.reset()
    const t = (now - a.time) / a.ms
    if (t >= 1 || Math.hypot(p.x - a.end.x, p.y - a.end.y) > 5.9) {
      this.swept = undefined
      return p
    }
    const k = ease(t)
    return { x: a.x + (p.x - a.x) * k, y: a.y + (p.y - a.y) * k }
  }
  sample(p: Point, now: number, height: number, channel?: Entity['channel'], reduce = false) {
    this.height = height
    const dt = clamp((now - this.last) * 0.001, 0.001, 0.09)
    const old = this.pos,
      dx = p.x - (old?.x ?? p.x),
      dy = p.y - (old?.y ?? p.y)
    const d = Math.hypot(dx, dy)
    const reset = !old || now - this.last > 220 || d > 5.9
    if (reset) {
      this.motion = this.velocity = this.lean = this.run = 0
      this.route = this.yaw = this.aim = this.look = this.turnSpeed = this.posture = 0
      this.step = undefined
      this.headingX = this.headingY = this.brake = this.launch = this.yawDiff = 0
    }
    this.pos = p
    this.last = now
    const follow = (a: number, b: number, rate: number) => a + (b - a) * (1 - Math.exp(-rate * dt))
    const t = now - this.start
    if (this.action && t >= duration[this.action]) this.action = undefined
    const action = this.action
    const movingSpecial = action === 'roll' || (action === 'q' && t < 185) || action === 'fall'
    const speed = reset || movingSpecial ? 0 : Math.min(12, d / dt)
    const nextX = speed && d ? (dx / d) * speed : 0
    const nextY = speed && d ? (dy / d) * speed : 0
    const oldV = Math.hypot(this.headingX, this.headingY)
    const alignment = oldV > 0.05 ? (nextX * this.headingX + nextY * this.headingY) / oldV : 0
    const load = ease((oldV - alignment - 0.64) / 3.8)
    this.brake = follow(this.brake, reduce || movingSpecial ? 0 : load, load > this.brake ? 27 : 11)
    const kick = ease((speed - oldV - 0.58) / 3.5)
    this.launch = follow(this.launch, reduce || movingSpecial ? 0 : kick, kick > this.launch ? 25 : 10)
    this.headingX = follow(this.headingX, nextX, 15)
    this.headingY = follow(this.headingY, nextY, 15)
    this.velocity = follow(this.velocity, speed, speed > this.velocity ? 29 : 20)
    this.motion = follow(
      this.motion,
      movingSpecial ? 0 : ease((this.velocity - 0.15) / 1.22),
      movingSpecial ? 36 : 19,
    )
    this.run = follow(this.run, ease((this.velocity - 1.8) / 2.68), 15)
    this.time = reduce ? 0 : now * 0.001 + this.offset * 4
    if (speed > 0.35 && d > 0.001) {
      this.route = Math.atan2(dx, dy)
    }
    const combat = now < this.combatUntil && !channel && action !== 'roll' && action !== 'fall'
    this.posture = follow(this.posture, combat ? 1 : 0, combat ? 20 : 6)
    this.stance = this.posture * (reduce ? 0.5 : 1)
    const aim = combat || action === 'roll' || action === 'q'
    if (aim && speed < 0.35) {
      this.route = this.gaze
    }
    // A running attack should not pivot twice per shot. Rotate the chest
    // first, then let the feet adopt a diagonal stride or a backpedal.
    // The gaze can anticipate the bend from the newest real packet; the
    // supporting ankle must follow the actual filtered trajectory.
    const incoming = this.path.time === now ? this.path.heading : undefined
    const bodyAngle = aim ? this.gaze : (incoming ?? this.route)
    const cross = turn(bodyAngle - this.route)
    const feetAngle = aim && !movingSpecial ? bodyAngle - Math.sin(cross) * 0.56 * this.motion : bodyAngle
    const angle = turn(feetAngle - this.yaw)
    const pivot = ease((Math.abs(angle) - 0.68) / 1.58)
    const limit = aim ? 16 : 11.2 + 3.7 * pivot
    const rate = aim ? 18 : 12
    // Keep the established turn side even when packets straddle +/-pi.
    const stable =
      Math.abs(angle) > 2.92 && Math.abs(this.turnSpeed) > 1
        ? Math.abs(angle) * Math.sign(this.turnSpeed)
        : angle
    // Integrate a bounded second-order response at sub-frame intervals.
    // A hard reversal turns through a chosen shoulder, never alternates
    // left/right as the path fluctuates either side of 180 degrees.
    const steps = Math.ceil(dt * 120),
      step = dt / steps
    let pending = stable
    for (let i = 0; i < steps; i++) {
      const goal = clamp(pending * rate, -limit, limit)
      this.turnSpeed += (goal - this.turnSpeed) * (1 - Math.exp(-step * (aim ? 42 : 31)))
      const change = clamp(this.turnSpeed * step, -Math.abs(pending), Math.abs(pending))
      pending -= change
      this.yaw += change
    }
    this.yaw = turn(this.yaw)
    const arc = turn(this.route - this.yaw - this.yawDiff)
    const legAngle =
      Math.abs(arc) > 2.94 && Math.abs(this.turnSpeed) > 0.5 ? Math.abs(arc) * Math.sign(this.turnSpeed) : arc
    this.yawDiff = turn(this.yawDiff + clamp(legAngle * (1 - Math.exp(-dt * 44)), -dt * 25, dt * 25))
    const facing = turn(bodyAngle - this.yaw)
    this.aim = follow(this.aim, aim ? clamp(facing, -1.02, 1.02) : 0, aim ? 30 : 13)
    const measured = action === 'attack' && this.opponentHeight > 0
    const pitch = measured
      ? Math.atan2(0.57 * this.opponentHeight - 0.62 * height, Math.max(height * 0.39, this.range))
      : 0
    this.aimPitch = follow(this.aimPitch, clamp(pitch, -0.56, 0.49), 30)
    this.reach = follow(
      this.reach,
      measured ? 0.36 + 0.64 * ease((this.range / height - 0.18) / 0.49) : 1,
      31,
    )
    this.look = follow(this.look, clamp(facing, -0.85, 0.85), 35)
    this.lean = follow(this.lean, reduce ? 0 : clamp(angle, -1, 1) * this.motion, 10)
    if (!movingSpecial && speed > 0.085) {
      const advance = Math.min(d / stride(height, this.run), dt * 2.68)
      const next = this.phase + advance
      if (Math.floor(next * 2) !== Math.floor(this.phase * 2)) {
        const side = next >= 1 ? -1 : 1
        this.step = {
          x: p.x + Math.cos(this.yaw) * height * 0.09 * side + (dx / d) * height * 0.106,
          y: p.y - Math.sin(this.yaw) * height * 0.09 * side + (dy / d) * height * 0.106,
          dx: dx / d,
          dy: dy / d,
          when: now,
        }
      }
      this.phase = next % 1
    }
    this.channel = follow(this.channel, channel ? 1 : 0, 10)
    this.crouch = follow(this.crouch, channel?.kind === 'airdrop' ? 1 : 0, 10)
    const since = now - this.hit
    this.hurt = since < 0 || since > 253 ? 0 : ease(since / 42) * (1 - ease((since - 42) / 211))
    const impulse = (this.impactFrom ?? this.yaw) - this.yaw
    this.recoilX = Math.sin(impulse)
    this.recoilZ = Math.cos(impulse)
    this.blink = reduce || since < 0 ? 0 : Math.max(0, 1 - since / 114)
    this.charge = this.stroke = this.release = this.energy = this.air = this.tumble = this.fall = 0
    this.transfer = this.shoulder = this.recovery = this.landing = 0
    if (action) {
      const wind = contact[action] + this.windup,
        remainder = duration[action] - wind
      const anticipation = t / wind
      const after = (t - wind) / remainder
      // The hips open first. The fist catches up at contact, hangs for a
      // few frames then returns ahead of the shoulder and centre of mass.
      const drive = ease((anticipation - 0.27) / 0.756)
      this.charge = ease(anticipation / 0.49) * (1 - ease((anticipation - 0.393) / 0.59))
      this.transfer = ease((anticipation - 0.124) / 0.716) * (1 - ease((after - 0.1) / 0.86))
      this.shoulder = ease((anticipation - 0.2) / 0.743) * (1 - ease((after - 0.1) / 0.68))
      this.stroke = drive * (1 - ease((after - 0.105) / 0.5))
      this.release = drive * (1 - ease(after))
      this.recovery = ease((after - 0.24) / 0.35) * (1 - ease((after - 0.59) / 0.41))
      this.energy = drive * (1 - ease(after / 0.48))
      if (action === 'r') {
        this.air = Math.sin(Math.PI * ease((t - 114) / 436)) * 0.139
        this.landing = ease((t - 483) / 84) * (1 - ease((t - 567) / 223))
      }
      if (action === 'fall') this.fall = ease(t / 454)
    }
    // Finishing a somersault is independent of the next skill. A queued
    // ability can blend in, but must not snap an inverted body upright.
    const roll = now - this.rollStart
    if (roll >= 0 && roll < duration.roll) {
      this.tumble = ease((roll - 25) / 285)
      this.air = Math.max(this.air, Math.sin(Math.PI * ease((roll - 29) / 272)) * 0.1)
      this.landing = Math.max(this.landing, ease((roll - 239) / 69) * (1 - ease((roll - 308) / 90)))
    }
    if (!movingSpecial) this.air += this.motion * rise(this.phase, this.run)
    if (reduce) {
      this.hurt *= 0.32
      this.charge *= 0.45
      this.stroke *= 0.65
      this.transfer *= 0.45
      this.shoulder *= 0.58
      this.recovery *= 0.45
      this.landing *= 0.28
      this.air = this.tumble = this.energy = this.release = 0
    }
    this.fistYaw = this.aim + clamp(turn(facing - this.aim), -0.38, 0.38) * this.stroke
    return this
  }
  get state() {
    return (
      this.action ??
      (this.hurt > 0.3
        ? 'hit'
        : this.channel > 0.2
          ? 'channel'
          : this.motion < 0.15
            ? 'idle'
            : this.run > 0.4
              ? 'run'
              : 'walk')
    )
  }
}

export class Ensemble {
  readonly cast = new Map<string, Performance>()
  at(id: string, slot?: number) {
    const key = actorKey(id, slot)
    let value = this.cast.get(key)
    if (!value) {
      value = new Performance(key)
      this.cast.set(key, value)
    }
    return value
  }
  cue(frame: Frame, now: number) {
    const entities = new Map(frame.entities.map((e) => [e.id, e]))
    // Prune before queuing hits: a fatal blow may already have removed
    // the victim from this snapshot, but its final recoil must play.
    for (const [id, p] of this.cast)
      if (now - p.last > 2300 && !entities.has(id.split('/')[0])) this.cast.delete(id)
    const hits = new Map<string, BattleEvent>()
    for (const event of frame.events) {
      if (event.kind !== 'hit' && event.kind !== 'shield') continue
      const { source, target, slot, delivery } = event
      if (!source || delivery === 'reflect' || delivery === 'chain') continue
      const performer = this.at(source, slot),
        from = entities.get(source)
      if (!from) continue
      if (slot != null && target === source) performer.act('guard', now)
      else if (slot != null || from.kind === 'mob' || from.kind === 'boss') {
        performer.act(
          'attack',
          now,
          directed((slot != null ? from.sides[slot] : undefined) ?? from, event),
          undefined,
          target,
        )
      } else if (!hits.has(source)) hits.set(source, event)
    }
    for (const event of frame.events) {
      const { source, target, skill } = event
      if (!source) continue
      const e = entities.get(source)
      const performer = this.at(source, event.slot)
      if (event.kind === 'skill' && skill && e) {
        const objective = (target && entities.get(target)) || hits.get(source)
        const yaw =
          objective && skill !== 'roll' && Math.hypot(e.x - objective.x, e.y - objective.y) > 0.18
            ? directed(e, objective)
            : Math.PI / 2 - e.facing
        performer.act(
          skill,
          now,
          yaw,
          e,
          target ?? (skill === 'attack' ? hits.get(source)?.target : undefined),
        )
      }
      if (event.kind === 'loot') performer.act('gather', now)
      if (event.kind === 'warn' && e) performer.act('guard', now, directed(e, event))
      if (event.kind === 'boss' && e) performer.act('e', now, directed(e, event))
    }
    for (const p of this.cast.values()) p.followTarget(entities, this.cast, now)
    // Only now are both halves of an impact known. Damage may precede its
    // skill message in the same simulation tick.
    for (const event of frame.events) {
      const { source, target, delivery, kind } = event
      if (
        source &&
        (event.skill === 'attack' ||
          delivery === 'attack' ||
          delivery === 'side' ||
          (!delivery && (kind === 'shield' || kind === 'hit')))
      ) {
        const offset = this.at(source, event.slot).delay(now)
        if (offset) lead.set(event, offset)
      }
      if (target && kind === 'hit') {
        const from = source
          ? (this.cast.get(actorKey(source, event.slot))?.pos ?? entities.get(source))
          : undefined
        this.at(target).hurtAt(now + hitDelay(event), from)
      }
    }
  }
}
