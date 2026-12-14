import {
  HZ,
  ROUND,
  RADIUS,
  CORE_RADIUS,
  CD,
  ENERGY,
  CAPACITY,
  LOOT_RATE,
  LOOT_KEYS,
  bagCount,
  rng,
  polar,
  point,
  stormRadius,
  clamp,
  distance,
  isPvp,
  splitBag,
  type Point,
  type Zone,
  type BattleProfile,
  type WorldOptions,
  type BattleResult,
  type BattleInput,
  type BattleSnapshot,
  type WorldAPI,
  type Entity,
  type Skill,
  type Loot,
  type Landmark,
} from '../../../shared/world'
import { botProfile, maintain, strike, restore } from '../../../shared/combat/index'
import { runChip } from '../../../shared/brain/index'
import {
  createActor,
  createRoom,
  hostile,
  advance,
  addLog,
  steer,
  navigate,
  randomSpot,
  mobProfile,
  nearest,
  limitCoord,
  mapTarget,
  type Actor,
  type Room,
} from './actors'
export { BOTS, duel, simulateDuel, botProfile } from '../../../shared/combat/index'
export * from '../../../shared/battle-types'

const center = { x: 0, y: 0 }
const secs = (n: number) => Math.max(0, n / HZ)
const roundDuration = (zone: Zone) => (zone === 'vault' ? 240 : zone === 'tower' ? 300 : ROUND)
const skills: Skill[] = ['attack', 'roll', 'q', 'e', 'r']
const tangible = (v: unknown): v is Point =>
  !!v && typeof v === 'object' && Number.isFinite((v as Point).x) && Number.isFinite((v as Point).y)

export class World implements WorldAPI {
  private roundIds = new WeakMap<Actor, string>()
  private siegeKey = ''
  streamKey(a: Actor) {
    if (a.room.zone === 'siege') return this.siegeKey
    let id = this.roundIds.get(a)
    if (!id) this.roundIds.set(a, (id = crypto.randomUUID()))
    return id
  }
  readonly rooms = new Map<string, Room>()
  readonly players = new Map<string, Actor>()
  private pending: BattleResult[] = []
  private wanted = new Set<string>()
  private schedule = new Map<string, { time: number; zone: Zone }>()
  private disconnected = new Map<string, number>()
  private rand: () => number
  private seq = 0
  private start: number
  private t = 0
  private test: boolean
  private nextBoss = 0
  private hour = -1
  private eventEnd = 0
  private until = 0
  botCount = 0
  siegeUntil = 0
  event: NonNullable<BattleSnapshot['worldEvent']> | '' = ''
  constructor(options: WorldOptions = {}) {
    this.rand = rng(options.seed ?? Math.floor(Math.random() * 2 ** 31))
    this.start = options.now ?? Date.now()
    this.test = !!options.test
    for (const z of ['city', 'green', 'yellow', 'red', 'black', 'siege'] as const)
      this.rooms.set(z, createRoom(z, this.rand))
    for (const z of ['green', 'yellow', 'red', 'black'] as const) this.populate(this.room(z))
    this.boss(true)
    this.setBots(options.bots ?? 32)
    this.hour = Math.floor(this.start / 3600000)
  }
  private room(z: Zone) {
    return this.rooms.get(z)!
  }
  private now() {
    return this.start + this.t * 50
  }
  private spawn(room: Room, p: Point, boss = false, scale = 1, index = 0, name?: string) {
    const spec = mobProfile(++this.seq, boss, name)
    return createActor(spec, room, p, this.t, false, 1, { boss, scale, index })
  }
  private populate(room: Room) {
    const seams = room.objects
      .filter((o) => o.kind === 'ore' && Math.hypot(o.x, o.y) > CORE_RADIUS[room.zone])
      .sort((a, b) => Math.atan2(a.y, a.x) - Math.atan2(b.y, b.x))
    for (let i = 0; i < 15; i++) {
      // Four existing guards defend alternate outer seams. The reserve and
      // the total number of mobs remain unchanged.
      const guard = seams[i * 2]
      const spawn = guard
        ? polar(Math.hypot(guard.x, guard.y) - 1.7, Math.atan2(guard.y, guard.x))
        : randomSpot(room, this.rand)
      this.spawn(room, spawn, false, 1 + LOOT_RATE[room.zone] * 0.04)
    }
  }
  private require(id: string) {
    const a = this.players.get(id)
    if (!a) throw Error('Not connected')
    return a
  }
  locate(id: string) {
    return this.players.get(id)?.room.zone
  }
  join(p: BattleProfile) {
    const old = this.players.get(p.id)
    if (old?.bot) throw Error('AI id in use')
    this.disconnected.delete(p.id)
    if (old && old.room.zone !== 'city') {
      old.p.enemies = p.enemies
      old.p.nemesis = p.nemesis
      old.p.wanted = p.wanted
      return
    }
    if (p.team.length !== 3) throw Error('A squad requires three units')
    const a = createActor(p, this.room('city'), old ? point(old) : { x: 0, y: 2 }, this.t)
    this.players.set(p.id, a)
  }
  leave(id: string) {
    const a = this.players.get(id)
    if (!a || a.bot) return
    if (a.room.zone !== 'city') {
      a.attack = false
      a.nav = undefined
      a.channel = undefined
      a.moveUntil = 0
      this.disconnected.set(id, this.t + 30 * HZ)
    } else this.remove(a)
  }
  private remove(a: Actor) {
    this.disconnected.delete(a.p.id)
    this.schedule.delete(a.p.id)
    a.room.actors.delete(a.p.id)
    if (a.room.privateKey && ![...a.room.actors.values()].some((b) => !b.mob))
      this.rooms.delete(a.room.privateKey)
    this.players.delete(a.p.id)
  }
  private transport(a: Actor, r: Room, p: Point, lvl = 1) {
    const prev = a.room
    prev.actors.delete(a.p.id)
    if (prev.privateKey && ![...prev.actors.values()].some((b) => !b.mob)) this.rooms.delete(prev.privateKey)
    const fresh = createActor(a.p, r, p, this.t, a.bot, lvl)
    this.players.set(a.p.id, fresh)
    return fresh
  }
  private loan = new Map<string, BattleProfile>()
  prologue(id: string, team: BattleProfile) {
    const a = this.require(id)
    if (a.bot || a.room.zone !== 'city' || this.loan.has(id)) throw Error('Already in combat')
    const r = createRoom('green', this.rand)
    r.privateKey = 'intro:' + id
    this.rooms.set(r.privateKey, r)
    r.objects = []
    this.loan.set(id, a.p)
    a.p = team
    this.transport(a, r, { x: 0, y: 0 })
    for (let i = 0; i < 7; i++) this.spawn(r, polar(4 + (i % 3), i * 0.85), false, 0.65)
  }
  enter(id: string, zone: Zone, level = 1) {
    const a = this.require(id)
    if (a.room.zone !== 'city' || zone === 'city' || !Object.hasOwn(RADIUS, zone))
      throw Error('Invalid expedition')
    if (!Number.isInteger(level) || level < 1 || level > (zone === 'tower' ? 100 : 3))
      throw Error('Invalid difficulty')
    if (zone === 'siege' && (!this.until || !a.p.guild)) throw Error('Siege closed or guild required')
    let room = this.rooms.get(zone)
    if (zone === 'tower' || zone === 'vault') {
      const key = zone === 'vault' && a.p.guild ? 'vault:guild:' + a.p.guild : zone + ':' + id
      const instance = this.rooms.get(key)
      if (instance && instance.age < HZ * 120) {
        if ([...instance.actors.values()].filter((b) => !b.mob).length >= 4) throw Error('Foundry party full')
        this.transport(a, instance, { x: 0, y: 3 }, level)
        return
      }
      if (instance) throw Error('Foundry doors closed for this run')
      room = createRoom(zone, this.rand)
      room.privateKey = key
      this.rooms.set(key, room)
      if (zone === 'tower') {
        const scale = 1 + level * 0.026
        if (level % 10 === 0)
          this.spawn(room, { x: 0, y: -3 }, true, scale * 0.65, level / 10 - 1, '守塔者 ' + level)
        else
          for (let j = 0; j < 2 + Math.floor(level / 25); j++)
            this.spawn(room, { x: (j - 1) * 2, y: -2 - j }, false, scale)
      } else {
        for (let i = 0; i < 5; i++) this.spawn(room, polar(7, i * 1.25), false, 1.8)
        this.spawn(room, { x: 0, y: -9 }, true, 1, 1, '晶圆看守者')
      }
    }
    if (!room) throw Error('Unknown zone')
    if (isPvp(zone) && zone !== 'siege' && room.age > HZ * (ROUND - 35))
      throw Error('Storm ending, wait for the next wave')
    if (
      this.test &&
      zone === 'red' &&
      !a.bot &&
      !Array.from(room.actors.values()).some((b) => !b.mob && !b.bot)
    ) {
      room.age = 0
      room.objects = room.objects.filter((n) => n.kind !== 'airdrop')
    }
    let spawn: Point = { x: 0, y: 3 }
    if (zone === 'siege' || a.bot) spawn = randomSpot(room, this.rand, 0.7)
    else if (!room.privateKey) {
      // Spawn on the inward side of the quietest gate still in the storm. An
      // ambusher can patrol one gate, but cannot lock every arrival to that point.
      const gates = room.objects.filter(
        (o) => o.kind === 'gate' && Math.hypot(o.x, o.y) < stormRadius(zone, room!.age / HZ + 15),
      )
      const crowd = (o: Landmark) =>
        [...room!.actors.values()].reduce((n, b) => n + Math.max(0, 16 - distance(b, o)) * (b.mob ? 1 : 4), 0)
      const gate = gates.sort((a, b) => crowd(a) - crowd(b))[0]
      const offset = 1 - 5.8 / Math.hypot(gate.x, gate.y)
      spawn = { x: gate.x * offset, y: gate.y * offset }
      const guard = nearest(spawn, room.actors.values(), (e) => e.mob && !e.boss)
      if (guard && distance(guard, spawn) > 5) Object.assign(guard, { x: spawn.x + 3, y: spawn.y + 1 })
      const ore = nearest(spawn, room.objects, (o) => o.kind === 'ore' && o.active !== false)
      if (ore && distance(ore, spawn) > 3) Object.assign(ore, { x: spawn.x - 1.4, y: spawn.y + 1.6 })
    }
    const actor = this.transport(a, room, spawn, level)
    actor.immunity = this.t + (a.bot ? 20 : HZ * 4)
  }
  retreat(id: string) {
    const a = this.require(id)
    if (a.room.zone === 'city') return
    if (a.room.zone === 'siege') this.home(a)
    else this.defeat(a)
  }
  private home(a: Actor) {
    const real = this.loan.get(a.p.id)
    if (real) {
      a.p = real
      this.loan.delete(a.p.id)
    }
    if (this.disconnected.has(a.p.id)) {
      this.remove(a)
      return
    }
    const zone = a.room.zone
    const fresh = this.transport(
      a,
      this.room('city'),
      a.bot ? randomSpot(this.room('city'), this.rand) : { x: 0, y: 2 },
    )
    if (a.bot)
      this.schedule.set(fresh.p.id, {
        time: this.t + HZ * (2 + Math.floor(this.rand() * 5)),
        zone: zone === 'siege' && !this.until ? 'black' : zone,
      })
  }
  setBots(values: number | BattleProfile[]) {
    const list = Array.isArray(values)
      ? values.slice(0, 40)
      : Array.from({ length: clamp(Math.floor(values), 0, 40) }, (_, i) => botProfile(i))
    for (const item of this.players.values())
      if (item.bot) {
        if (['red', 'black'].includes(item.room.zone))
          this.result(item, 'death', {}, {}, undefined, undefined, true)
        this.remove(item)
      }
    this.botCount = list.length
    const zones: Zone[] = ['city', 'green', 'yellow', 'red', 'black']
    list.forEach((p, i) => {
      const z = zones[i % 5],
        room = this.room(z)
      const actor = createActor(
        { ...p, guild: p.guild || 'AI-' + (1 + (i % 4)) },
        room,
        randomSpot(room, this.rand),
        this.t,
        true,
      )
      actor.behavior = i
      this.players.set(p.id, actor)
    })
  }
  setWanted(ids: string[]) {
    this.wanted = new Set(ids)
  }
  boss(on: boolean) {
    const room = this.room('black')
    for (const b of room.actors.values()) if (b.boss) room.actors.delete(b.p.id)
    this.nextBoss = this.t + 1800 * HZ
    if (on) {
      this.spawn(room, center, true, 1, 9)
      room.events.push({ ...center, kind: 'boss' })
    }
  }
  siege(on: boolean, sim = false) {
    const room = this.room('siege')
    if (on) {
      if (this.until) return
      this.siegeKey = crypto.randomUUID()
      this.until = this.t + (sim ? 180 : 1800) * HZ
      this.siegeUntil = this.start + this.until * 50
      room.scores.clear()
      room.age = 0
      room.objects = createRoom('siege', this.rand).objects
      for (const bot of [...this.players.values()].filter((b) => b.bot).slice(0, 10)) {
        if (['red', 'black'].includes(bot.room.zone))
          this.result(bot, 'death', {}, {}, undefined, undefined, true)
        this.schedule.delete(bot.p.id)
        this.transport(bot, room, randomSpot(room, this.rand))
      }
    } else if (this.until) {
      this.until = 0
      this.siegeUntil = 0
      const winner = [...room.scores].sort((a, b) => b[1] - a[1])[0]?.[0]
      for (const a of [...room.actors.values()]) {
        this.result(a, 'siege', {}, {}, undefined, winner)
        this.home(a)
      }
    }
  }
  resetSeason() {
    for (const z of ['green', 'yellow', 'red', 'black'] as const) {
      const room = this.room(z)
      this.restart(room)
    }
  }
  input(id: string, input: BattleInput) {
    const a = this.players.get(id)
    if (!a || a.bot || !input || typeof input !== 'object') return
    if (Number.isFinite(input.dx) || Number.isFinite(input.dy)) {
      const dx = Number.isFinite(input.dx) ? clamp(input.dx!, -1, 1) : 0
      const dy = Number.isFinite(input.dy) ? clamp(input.dy!, -1, 1) : 0
      a.velocity = { x: dx, y: dy }
      a.moveUntil = this.t + 7
      if (dx || dy) {
        a.nav = undefined
        a.channel = undefined
        a.path = undefined
      }
    }
    if (typeof input.attack === 'boolean') a.attack = input.attack
    if (tangible(input.aim)) a.aim = { x: limitCoord(input.aim.x), y: limitCoord(input.aim.y) }
    if (input.skill && skills.includes(input.skill)) a.skill = input.skill
    if (input.navigate) {
      if (tangible(input.navigate)) a.nav = mapTarget(input.navigate, a.room.zone)
      else if (['gate', 'airdrop', 'tower', 'ore', 'enemy', 'throne'].includes(input.navigate))
        a.nav = input.navigate
      if (a.nav) {
        a.channel = undefined
        a.moveUntil = 0
        a.path = undefined
      }
    }
    if (input.interact === true) a.interact = true
    if (input.cancel === true) {
      a.nav = undefined
      a.channel = undefined
      a.moveUntil = 0
      a.attack = false
      a.interact = false
    }
  }

  private vip = new Map<string, { point: Point; at: number }>()
  vipGate(id: string, p: Point) {
    const a = this.require(id)
    if (a.room.zone !== 'red' || !tangible(p) || distance(a, p) > 3 || a.channel)
      throw Error('Approach your outpost')
    this.vip.set(id, { point: point(p), at: this.t })
    a.nav = undefined
    a.moveUntil = 0
    a.channel = { kind: 'gate', object: 'vip', until: this.t + HZ * 8 }
    a.room.events.push({ ...point(a), kind: 'pulse', source: a.p.id })
  }
  private result(
    a: Actor,
    kind: BattleResult['kind'],
    loot: Loot = {},
    lost: Loot = {},
    target?: Actor,
    winner?: string,
    cancelled = false,
  ) {
    const room = a.room
    this.pending.push({
      streamKey: this.streamKey(a),
      cancelled,
      tutorial: room.privateKey?.startsWith('intro:'),
      kind,
      id: a.p.id,
      name: a.p.name,
      zone: room.zone,
      loot: { ...loot },
      lost: { ...lost },
      kills: a.kills,
      level: a.level,
      chips: [a.p.chips[0]?.hash || '', a.p.chips[1]?.hash || ''],
      target: target?.p.id,
      targetName: target?.p.name,
      guild: kind === 'siege' ? winner : a.p.guild,
      scores: room.zone === 'siege' ? Object.fromEntries(room.scores) : undefined,
      nemesis: !!target && a.p.nemesis?.includes(target.p.id),
      summary: [...a.summary],
    })
  }
  private drop(r: Room, p: Point, loot: Loot) {
    if (!Object.keys(loot).length || r.objects.length >= 180) return
    const id = 'loot-' + ++this.seq
    r.objects.push({ ...point(p), kind: 'drop', radius: 1, loot, id, active: true })
    r.events.push({ kind: 'drop', ...point(p), loot })
    r.restore.set(id, this.t + 45 * HZ)
  }
  private loot(a: Actor, loot: Loot, slot?: number) {
    if (a.mob) return false
    const bag = { ...a.bag }
    for (const k of LOOT_KEYS) if (loot[k]) bag[k] = (a.bag[k] ?? 0) + loot[k]!
    if (bagCount(bag) > CAPACITY) return false
    a.bag = bag
    a.room.events.push({ ...point(a), kind: 'loot', source: a.p.id, loot, slot })
    return true
  }
  private pickup(a: Actor, o: Landmark, slot?: number) {
    const r = a.room
    if (!o.active || r.zone === 'city' || r.zone === 'siege' || a.channel) return
    if (o.kind === 'drop' && o.loot && this.loot(a, o.loot, slot)) {
      o.active = false
      r.restore.delete(o.id)
      r.objects = r.objects.filter((p) => p !== o)
    } else if (o.kind === 'ore') {
      const amount = 10 * LOOT_RATE[r.zone] * (this.event === 'double' ? 2 : 1)
      if (this.loot(a, { crystal: amount, part: r.zone === 'green' ? 1 : 2 }, slot)) {
        o.active = false
        r.restore.set(o.id, this.t + HZ * 24)
      }
    }
  }
  private defeat(a: Actor, killer?: Actor) {
    const r = a.room,
      z = r.zone
    r.events.push({ ...point(a), kind: 'kill', source: killer?.p.id, target: a.p.id })
    if (killer && !killer.mob) killer.kills++
    if (a.mob) {
      r.actors.delete(a.p.id)
      if (r.privateKey?.startsWith('intro:')) {
        if (killer && !killer.mob) {
          this.loot(killer, { crystal: 12 })
          if (!r.objects.length) {
            r.objects.push({
              ...point(a),
              kind: 'drop',
              id: 'welcome-chest',
              active: true,
              radius: 1.6,
              loot: { core: 1, crystal: 180 },
            })
            r.events.push({ ...point(a), kind: 'drop', loot: { core: 1 } })
          }
        }
        return
      }
      if (z === 'city') return
      if (!a.boss && z !== 'tower' && z !== 'vault') r.respawns.push({ at: this.t + HZ * 12, p: point(a) })
      if (!killer || killer.mob) return
      if (z === 'vault' || z === 'tower') {
        this.loot(killer, { crystal: z === 'tower' ? 5 : 65, part: z === 'tower' ? 1 : 3 })
        if (![...r.actors.values()].some((b) => b.mob)) {
          for (const member of [...r.actors.values()]) {
            const loot: Loot =
              z === 'tower'
                ? {
                    ...member.bag,
                    crystal: (member.bag.crystal || 0) + 10 + member.level * 2,
                    ...(member.level % 10 === 0 ? { blueprint: 1 } : {}),
                  }
                : { ...member.bag, skin: 1, blueprint: 2, core: 1 }
            this.result(member, z, loot)
            this.home(member)
          }
        }
        return
      }
      if (a.boss) {
        this.drop(r, a, { core: 1, voucher: 1, crystal: 250, blueprint: 1 })
        this.result(killer, 'boss')
      } else {
        const chance = (base: number) => this.rand() < base * killer.body.stats.drop
        const loot: Loot = {
          crystal: Math.round(4 * LOOT_RATE[z] * (1 + 0.25 * (killer.level - 1))),
          part: 1,
        }
        if (z === 'red' || z === 'black') {
          if (chance(0.19)) loot.shard = 1
          if (chance(0.09)) loot.blueprint = 1
          if (z === 'red' && chance(0.045)) loot.key = 1
        }
        this.drop(r, a, loot)
      }
      return
    }
    if (z === 'siege') {
      if (killer?.p.guild) r.scores.set(killer.p.guild, (r.scores.get(killer.p.guild) || 0) + 3)
      const fresh = this.transport(a, r, randomSpot(r, this.rand))
      fresh.immunity = this.t + 60
      fresh.kills = a.kills
      return
    }
    const { kept, lost } = splitBag(z, a.bag)
    this.result(
      a,
      'death',
      z === 'tower' || z === 'vault' ? {} : kept,
      lost,
      killer?.mob ? undefined : killer,
    )
    r.events.push({ ...point(a), kind: 'death', source: a.p.id, target: killer?.p.id })
    if (killer && !killer.mob) {
      const revenge = killer.p.enemies?.includes(a.p.id)
      const reward = { ...lost }
      if (revenge) {
        // Only the native kill bonus scales. Transferred inventory must never duplicate.
        reward.crystal = (reward.crystal || 0) + Math.round(1.5 * 4 * LOOT_RATE[z])
        killer.p.enemies = killer.p.enemies?.filter((id) => id !== a.p.id)
        r.events.push({ ...point(killer), kind: 'revenge', source: killer.p.id, target: a.p.id })
      } else if (z !== 'green') reward.crystal = (reward.crystal || 0) + 4 * LOOT_RATE[z]
      if (killer.p.nemesis?.includes(a.p.id)) reward.trophy = (reward.trophy || 0) + 1
      this.result(killer, 'kill', revenge ? reward : {}, lost, a)
      if (!this.loot(killer, reward)) this.drop(r, a, reward)
    } else this.drop(r, a, lost)
    this.home(a)
  }
  private channel(a: Actor, o?: Landmark) {
    const r = a.room
    if (o && o.active && (o.kind === 'gate' || o.kind === 'airdrop') && !a.channel) {
      a.channel = {
        kind: o.kind,
        object: o.id,
        until: this.t + (o.kind === 'gate' ? (this.loan.has(a.p.id) ? 5 : 8) : 10) * HZ,
      }
      a.nav = undefined
      a.moveUntil = 0
    }
    const c = a.channel
    if (!c) return false
    const node = r.objects.find((n) => n.id === c.object && n.active)
    const vip = this.vip.get(a.p.id)
    if (
      c.object === 'vip'
        ? !vip || this.t - vip.at > 160 || distance(a, vip.point) > 3
        : !node || distance(a, node) > node.radius
    ) {
      a.channel = undefined
      return false
    }
    if (this.t % 10 === 0 || o) r.events.push({ ...point(a), kind: 'pulse', source: a.p.id })
    if (this.t < c.until) return true
    a.channel = undefined
    if (c.kind === 'airdrop' && node) {
      const goods: Loot = { crystal: 240, shard: 2, blueprint: 1, key: 1 }
      if (this.loot(a, goods)) node.active = false
    } else {
      this.vip.delete(a.p.id)
      this.result(a, 'extract', a.bag)
      r.events.push({ ...point(a), kind: 'extract', source: a.p.id })
      this.home(a)
    }
    return true
  }
  private deal(a: Actor, b: Actor, skill: Skill | 'side' | 'chain', multiplier = 1, slot?: number) {
    if (a.room !== b.room || !a.body.hp || !b.body.hp || !hostile(a, b, this.t)) return
    const r = a.room,
      body = b.body
    // PvE and synthetic opponents observe the chosen field difficulty. Human
    // duels always use the same ratios regardless of the chosen expedition.
    const scale = a.mob
      ? 1 + 0.18 * (b.level - 1) * (r.zone === 'tower' ? 0 : 1)
      : b.mob && r.zone !== 'tower'
        ? 1 / (1 + 0.2 * (a.level - 1))
        : a.bot && !b.bot && !b.mob && r.zone !== 'siege'
          ? 0.32 + 0.24 * (b.level - 1)
          : 1
    const impact = strike(a.body, b.body, skill, this.t, this.rand, multiplier * scale)
    if (!impact.damage && !impact.absorbed) return
    const info = { ...point(b), source: a.p.id, target: b.p.id, delivery: skill, slot }
    if (impact.damage) {
      r.events.push({
        ...info,
        kind: 'hit',
        amount: impact.damage,
        crit: impact.crit,
        strong: impact.strong,
        label: impact.crit && a.p.enemies?.includes(b.p.id) ? 'revenge' : undefined,
      })
      addLog(b, a.p.name + ' · ' + skill + ' −' + impact.damage)
      addLog(a, b.p.name + ' · ' + skill + ' +' + impact.damage)
    }
    if (impact.absorbed) r.events.push({ ...info, kind: 'shield', amount: impact.absorbed })
    if (impact.heal)
      r.events.push({ ...point(a), source: a.p.id, target: a.p.id, kind: 'heal', amount: impact.heal })
    if (impact.reflected)
      r.events.push({
        ...point(a),
        source: b.p.id,
        target: a.p.id,
        kind: 'hit',
        amount: impact.reflected,
        delivery: 'reflect',
      })
    if (r.zone === 'city' && b.mob) r.damage.set(a.p.id, (r.damage.get(a.p.id) || 0) + impact.damage)
    if (!b.boss && !b.channel && skill !== 'side')
      advance(b, { x: b.x - a.x, y: b.y - a.y }, skill === 'q' ? 0.95 : 0.15)
    if (!body.hp) this.defeat(b, a)
    if (impact.chain && a.room === r) {
      const chain = [...r.actors.values()]
        .filter((m) => hostile(a, m, this.t) && distance(m, b) < 6)
        .slice(0, 4)
      for (const c of chain) this.deal(a, c, 'chain')
    }
  }
  private cast(a: Actor, skill: Skill, target?: Actor) {
    const r = a.room,
      t = this.t,
      c = a.body
    if (t < a.next[skill] || a.energy < ENERGY[skill] || c.stun > t) return
    const angle = a.aim
      ? Math.atan2(a.aim.y - a.y, a.aim.x - a.x)
      : target
        ? Math.atan2(target.y - a.y, target.x - a.x)
        : a.facing
    a.facing = angle
    if (skill === 'roll') {
      a.next.roll = t + 60
      c.invincible = t + 7
      if (c.stats.family === 'SHIFT') c.critical = t + 40
      advance(
        a,
        a.moveUntil >= t && Math.hypot(a.velocity.x, a.velocity.y) ? a.velocity : polar(1, angle),
        3.6,
      )
    } else {
      if (r.zone === 'city' && this.event !== 'invasion') return
      if (a.immunity > t && target && !target.mob) return
      const reach = skill === 'r' ? 10 : skill === 'q' ? 8 : 7.6
      let victim = target
      if (a.aim && skill === 'attack')
        victim =
          nearest(a.aim, r.actors.values(), (b) => hostile(a, b, t) && distance(a, b) < reach) ?? victim
      a.next[skill] = t + Math.round(CD[skill] * HZ * (c.slow > t ? 1.26 : 1))
      a.energy -= ENERGY[skill]
      if (skill === 'q') advance(a, polar(1, angle), Math.min(3.2, victim ? distance(a, victim) : 3.2))
      if (skill === 'e') {
        switch (c.stats.family) {
          case 'LATCH':
            restore(c, 80, 'shield')
            c.reflect = t + 50
            break
          case 'SHIFT':
            c.critical = t + 40
            break
          case 'CMP':
            if (victim && victim.body.hp < victim.body.stats.hp * 0.35) c.critical = t + 8
            break
          case 'COUNTER':
            c.stacks = 3
            break
          case 'MUX':
            restore(c, 40, 'hp')
            break
          case 'NAND':
            if (victim) victim.body.marks = 2
            break
          case 'DIVIDER':
          case 'DECODER':
            break
        }
      }
      if (skill === 'attack') {
        target = victim
        if (victim && distance(a, victim) < reach) this.deal(a, victim, skill)
      } else {
        for (const b of [...r.actors.values()]) {
          if (a.room !== r || distance(a, b) > reach || !hostile(a, b, t)) continue
          if (skill === 'e' && c.stats.family === 'DIVIDER') b.body.stun = t + 25
          if (skill === 'e' && c.stats.family === 'DECODER') b.body.expose = t + 160
          this.deal(a, b, skill)
        }
      }
    }
    r.events.push({ ...point(a), kind: 'skill', skill, source: a.p.id, target: target?.p.id })
  }

  private sides(a: Actor) {
    const r = a.room
    for (const [j, s] of a.sides.entries()) {
      if (a.room !== r) return
      const near = nearest(a, r.actors.values(), (b) => hostile(a, b, this.t), 9)
      const weak = nearest(
        a,
        r.actors.values(),
        (b) => hostile(a, b, this.t) && b.body.hp < b.body.stats.hp * 0.35,
        9,
      )
      const item = nearest(
        a,
        r.objects,
        (n) => (n.kind === 'drop' || n.kind === 'ore') && n.active !== false,
        6,
      )
      if (this.t % 4 === 0) {
        const out = runChip(
          a.programs[j],
          {
            enemy: !!near,
            weak: !!weak,
            close: !!near && distance(a, near) < 3,
            drop: !!item,
            hp: a.body.hp / a.body.stats.hp,
            phase: this.t / 4 + 7 * j,
          },
          a.memory[j],
        )
        a.memory[j] = out.nextState
        s.action = out.action
        s.pulse = 1
      } else s.pulse = Math.max(0, s.pulse - 0.25)
      const victim = s.action === 'focus' ? weak || near : near
      let goal: Point = { x: a.x + (j ? 1.15 : -1.15), y: a.y + 1.1 }
      if (s.action === 'loot' && item) goal = item
      if ((s.action === 'retreat' || s.action === 'kite') && near)
        goal = { x: a.x + Math.sign(a.x - near.x) * 2, y: a.y + Math.sign(a.y - near.y) * 2 }
      if (victim && (s.action === 'attack' || s.action === 'focus'))
        goal = { x: a.x + (victim.x - a.x) * 0.35, y: a.y + (victim.y - a.y) * 0.35 }
      const d = distance(s, goal) || 1
      s.x += (goal.x - s.x) * Math.min(1, 0.56 / d)
      s.y += (goal.y - s.y) * Math.min(1, 0.56 / d)
      if (this.t % 4 || this.t < a.proc[j] || a.channel?.kind === 'airdrop') continue
      const mult = a.body.stats.chip[j] || 1
      if (s.action === 'loot' && item && distance(s, item) < 1.7) {
        this.pickup(a, item, j)
      } else if (s.action === 'shield') {
        const amount = restore(a.body, 13 * mult, 'shield')
        if (amount)
          r.events.push({ ...point(a), kind: 'shield', source: a.p.id, target: a.p.id, amount, slot: j })
      } else if ((s.action === 'attack' || s.action === 'focus') && victim && distance(s, victim) < 8) {
        this.deal(a, victim, 'side', mult * (s.action === 'focus' ? 1.25 : 1), j)
      } else if (s.action === 'retreat' || s.action === 'kite') restore(a.body, 4, 'shield')
      else continue
      a.proc[j] = this.t + 16
    }
  }
  private enemy(a: Actor) {
    const r = a.room
    const hero = nearest(
      a,
      r.actors.values(),
      (b) => !b.mob && b.body.hp > 0,
      a.boss || r.privateKey ? Infinity : 6.5,
    )
    if (!hero || a.body.stun > this.t) return
    if (a.boss) this.mechanic(a, hero)
    if (r.zone === 'city') return
    if (hero.room !== r) return
    const range = a.boss ? 4 : 1.75
    if (distance(hero, a) > range) steer(a, hero, a.body.stats.speed * (a.body.slow > this.t ? 0.65 : 1))
    else if (a.next.attack <= this.t) {
      a.next.attack = this.t + Math.ceil((a.boss ? 25 : 32) * (a.body.slow > this.t ? 1.25 : 1))
      this.deal(a, hero, 'attack')
    }
  }
  private mechanic(a: Actor, v: Actor) {
    const r = a.room,
      t = this.t
    if (t === a.timer - 24) {
      a.warning = point(v)
      r.events.push({ ...point(v), kind: 'warn', source: a.p.id, target: v.p.id, label: a.mechanism })
    }
    if (t < a.timer) return
    a.timer = t + 90
    const aim = a.warning || point(v)
    a.warning = undefined
    r.events.push({ ...aim, kind: 'boss', source: a.p.id, label: a.mechanism })
    switch (a.mechanism) {
      case 'mirror':
        a.body.reflect = t + 52
        restore(a.body, 65, 'shield')
        break
      case 'hive':
        if (r.actors.size < 9) this.spawn(r, { x: a.x + 0.8, y: a.y + 0.8 }, false, 0.8)
        break
      case 'laser':
        if (distance(v, aim) < 2.5) this.deal(a, v, 'attack', 2.5)
        break
      case 'frost':
        if (distance(v, a) < 8) v.body.slow = t + 65
        break
      case 'siphon':
        restore(a.body, Math.min(v.energy, 25) * 2, 'hp')
        v.energy = Math.max(0, v.energy - 25)
        break
      case 'quake':
        if (distance(v, a) < 6) {
          this.deal(a, v, 'attack', 1.45)
          advance(v, { x: v.x - a.x, y: v.y - a.y }, 2)
        }
        break
      case 'cloak':
        a.body.invincible = t + 23
        break
      case 'rewind':
        Object.assign(a, point(center))
        restore(a.body, 65, 'hp')
        break
      case 'nova':
        if (distance(v, a) > 4) this.deal(a, v, 'attack', 1.6)
        break
      case 'overload':
        for (const b of [...r.actors.values()])
          if (!b.mob && distance(b, a) < 9) this.deal(a, b, 'attack', distance(b, aim) < 2.5 ? 2 : 1)
        if (a.body.hp < a.body.stats.hp * 0.45) a.timer = t + 62
    }
  }
  private bot(a: Actor, enemy?: Actor) {
    if (this.t % 5 || a.channel) return
    const r = a.room,
      z = r.zone,
      n = a.behavior
    if (z === 'city') {
      if (!a.nav || this.t % 160 === 0) a.nav = randomSpot(r, this.rand, n % 3 === 0 ? 0.97 : 0.58)
      if (this.event === 'invasion' && enemy) a.skill = 'attack'
      return
    }
    const hunter = nearest(a, r.actors.values(), (b) => hostile(a, b, this.t) && this.wanted.has(b.p.id))
    const boss = nearest(a, r.actors.values(), (b) => b.boss)
    if (z === 'siege') {
      a.nav = point(r.objects[n % 4])
    } else if (bagCount(a.bag) > 5 || r.age > HZ * 610 || a.body.hp < a.body.stats.hp * 0.3) a.nav = 'gate'
    else if (hunter) a.nav = point(hunter)
    else if (boss && n % 3) a.nav = point(boss)
    else if (n % 4 === 2 && z !== 'green') {
      const gate = r.objects.find((o) => o.kind === 'gate')
      if (gate) a.nav = { x: gate.x + 3.5, y: gate.y }
    } else if (!a.nav || this.t % 60 === 0) a.nav = 'ore'
    if (enemy && distance(a, enemy) < 7.4) {
      a.skill =
        a.next.e <= this.t && a.energy >= 20
          ? 'e'
          : a.next.q <= this.t && a.energy >= 10 && n % 2
            ? 'q'
            : 'attack'
      if (n % 3 === 0 && this.t % 65 === 0) a.skill = 'roll'
    }
  }
  private pilot(a: Actor) {
    const r = a.room,
      t = this.t
    const enemy = nearest(a, r.actors.values(), (b) => hostile(a, b, t), 12)
    const skill = a.skill,
      interact = a.interact
    a.skill = undefined
    a.interact = false
    if (a.channel) {
      if (this.channel(a)) {
        if (!a.channel || a.room !== r) return
        if (a.channel.kind === 'airdrop') return
      }
    }
    if (a.bot) this.bot(a, enemy)
    const speed = a.body.stats.speed * (t < a.body.slow ? 0.68 : 1)
    if (!a.channel && a.body.stun <= t) {
      if (a.moveUntil >= t && Math.hypot(a.velocity.x, a.velocity.y)) {
        advance(a, a.velocity, speed / HZ)
        a.facing = Math.atan2(a.velocity.y, a.velocity.x)
      } else if (a.nav) {
        const dest = a.nav
        const goal =
          typeof dest === 'object'
            ? dest
            : dest === 'enemy'
              ? nearest(a, r.actors.values(), (b) => hostile(a, b, t))
              : nearest(a, r.objects, (o) => {
                  if (o.kind !== dest || o.active === false) return false
                  // Auto-route only to exits that will still be safe after
                  // crossing and channelling. Explicit map clicks stay manual.
                  if (dest !== 'gate' || !isPvp(r.zone)) return true
                  const arrival = r.age / HZ + distance(a, o) / speed + 8
                  return Math.hypot(o.x, o.y) < stormRadius(r.zone, arrival)
                })
        if (goal) {
          const margin = dest === 'enemy' ? 5 : typeof dest === 'string' ? 1.2 : 0.32
          if (distance(a, goal) > margin) {
            if (a.bot) steer(a, goal, speed)
            else navigate(a, goal, speed, t)
          } else {
            a.nav = undefined
            if ((dest === 'gate' || dest === 'airdrop') && 'kind' in goal) this.channel(a, goal as Landmark)
          }
        } else if (dest !== 'airdrop') a.nav = undefined
      }
    }
    if (interact) {
      const target = nearest(
        a,
        r.objects,
        (n) =>
          n.active !== false && (n.kind === 'gate' || n.kind === 'airdrop') && distance(a, n) <= n.radius,
      )
      if (target) this.channel(a, target)
    }
    if (a.channel?.kind === 'airdrop') return
    const requested = a.bot ? a.skill : skill
    if (requested) this.cast(a, requested, enemy)
    else if (!a.bot && a.attack) this.cast(a, 'attack', enemy)
    if (a.room !== r || this.players.get(a.p.id) !== a) return
    if (r.zone !== 'city' || this.event === 'invasion') this.sides(a)
    if (this.players.get(a.p.id) !== a) return
    const item = nearest(
      a,
      r.objects,
      (o) => (o.kind === 'drop' || o.kind === 'ore') && o.active !== false,
      1.65,
    )
    if (item) this.pickup(a, item)
    if (
      t % HZ === 0 &&
      isPvp(r.zone) &&
      r.zone !== 'siege' &&
      Math.hypot(a.x, a.y) > stormRadius(r.zone, r.age / HZ)
    ) {
      const damage = Math.ceil(a.body.stats.hp * 0.075)
      a.body.hp = Math.max(0, a.body.hp - damage)
      r.events.push({ ...point(a), kind: 'hit', target: a.p.id, amount: damage, label: 'storm' })
      if (a.body.hp <= 0) this.defeat(a)
    }
  }
  private siegePoints(r: Room) {
    for (const n of r.objects) {
      if (n.kind !== 'tower' && n.kind !== 'throne') continue
      const factions = new Set(
        [...r.actors.values()]
          .filter((a) => distance(a, n) <= n.radius)
          .map((a) => a.p.guild)
          .filter(Boolean),
      )
      const faction = [...factions][0]
      if (factions.size === 1 && faction) {
        if (!n.owner) {
          n.owner = faction
          n.progress = 0
        }
        n.progress = clamp((n.progress || 0) + (faction === n.owner ? 20 : -20), 0, 100)
        if (!n.progress) n.owner = faction
        if (n.progress === 100 && n.active === true) {
          n.active = undefined
          r.events.push({ ...point(n), kind: 'capture', label: n.owner })
        } else if (n.progress < 100) n.active = true
      }
      if (n.owner && n.progress === 100)
        r.scores.set(n.owner, (r.scores.get(n.owner) || 0) + (n.kind === 'tower' ? 1 : 3))
    }
  }
  private hourly() {
    const now = this.now()
    const hour = Math.floor(now / 3600000)
    const r = this.room('city')
    if (this.hour !== hour) {
      this.hour = hour
      this.event = (['double', 'merchant', 'invasion'] as const)[Math.floor(this.rand() * 3)]
      this.eventEnd = this.t + HZ * 600
      if (this.event === 'invasion') {
        r.damage.clear()
        for (let i = 0; i < 12; i++) this.spawn(r, randomSpot(r, this.rand, 0.47), false, 4)
      }
    }
    if (
      this.event === 'invasion' &&
      (this.t >= this.eventEnd || ![...r.actors.values()].some((a) => a.mob))
    ) {
      const total = [...r.damage.values()].reduce((a, b) => a + b, 0)
      for (const a of r.actors.values()) {
        if (a.mob) r.actors.delete(a.p.id)
        else if (r.damage.has(a.p.id) && total)
          this.result(a, 'defense', { crystal: Math.floor((5000 * r.damage.get(a.p.id)!) / total) })
      }
      this.event = ''
      r.damage.clear()
    }
    if (this.eventEnd <= this.t) this.event = ''
  }
  private restart(r: Room) {
    for (const a of [...r.actors.values()]) {
      if (a.mob) {
        if (!a.boss) r.actors.delete(a.p.id)
      } else this.defeat(a)
    }
    r.round++
    r.age = 0
    r.objects = createRoom(r.zone, this.rand).objects
    r.restore.clear()
    r.respawns = []
    this.populate(r)
  }
  private manage(r: Room) {
    r.age++
    if (r.privateKey?.startsWith('intro:')) {
      const pilot = [...r.actors.values()].find((a) => !a.mob)
      if (!pilot) return
      if (r.age % 10 === 0) pilot.body.hp = Math.min(pilot.body.stats.hp, pilot.body.hp + 40)
      if (r.age % (HZ * 9) === 0 && r.age < 45 * HZ) {
        for (let i = 0; i < 5; i++) {
          const p = polar(5, i * 1.25)
          this.spawn(r, { x: pilot.x + p.x, y: pilot.y + p.y }, false, 0.7)
        }
      }
      if (!r.objects.some((o) => o.kind === 'gate') && (pilot.bag.core || r.age >= 45 * HZ)) {
        r.objects.push({ x: pilot.x + 4, y: pilot.y, kind: 'gate', radius: 2, id: 'rift', active: true })
      }
      if (r.age === 55 * HZ && !pilot.channel) {
        const gate = r.objects.find((o) => o.kind === 'gate')!
        Object.assign(gate, point(pilot))
        this.channel(pilot, gate)
      }
      if (r.age > 60 * HZ) {
        this.result(pilot, 'extract')
        this.home(pilot)
        return
      }
    }
    if (r.privateKey && r.age >= roundDuration(r.zone) * HZ) {
      for (const a of [...r.actors.values()]) if (!a.mob) this.defeat(a)
      return
    }
    if (isPvp(r.zone) && r.zone !== 'siege' && r.age >= ROUND * HZ) this.restart(r)
    if (r.zone === 'red' && r.age === this.airdropTime() * HZ) {
      const initial = this.test ? [...r.actors.values()].find((a) => !a.mob && !a.bot) : undefined
      const p = initial ? { x: initial.x + 1.8, y: initial.y } : randomSpot(r, this.rand, 0.44)
      r.objects.push({ ...p, kind: 'airdrop', radius: 2.1, id: 'legendary', active: true })
      r.events.push({ ...p, kind: 'airdrop' })
    }
    if (r.zone === 'siege' && this.until && this.t % HZ === 0) this.siegePoints(r)
    for (const [id, when] of r.restore)
      if (when <= this.t) {
        const item = r.objects.find((o) => o.id === id)
        if (item?.kind === 'ore') item.active = true
        else if (item) r.objects = r.objects.filter((n) => n !== item)
        r.restore.delete(id)
      }
    while (r.respawns.length && r.respawns[0].at <= this.t) {
      r.respawns.shift()
      this.spawn(r, randomSpot(r, this.rand), false, 1 + LOOT_RATE[r.zone] * 0.04)
    }
    for (const a of [...r.actors.values()]) {
      if (r.actors.get(a.p.id) !== a || !a.body.hp) continue
      maintain(a.body, this.t)
      if (this.t % 3 === 0) a.energy = Math.min(100, a.energy + 1)
      if (a.mob) this.enemy(a)
      else this.pilot(a)
    }
  }
  private airdropTime() {
    return this.test ? 2 : 360
  }
  tick() {
    this.t++
    for (const r of this.rooms.values()) r.events = []
    if (this.t % HZ === 0) this.hourly()
    if (this.nextBoss <= this.t) this.boss(true)
    if (this.until && this.t >= this.until) this.siege(false)
    for (const [id, when] of this.disconnected)
      if (this.t >= when) {
        const a = this.players.get(id)
        if (a && a.room.zone !== 'city' && a.room.zone !== 'siege') this.defeat(a)
        else if (a) {
          if (a.room.zone === 'siege') this.result(a, 'siege', {}, {}, undefined, undefined, true)
          this.remove(a)
        }
      }
    for (const [id, job] of this.schedule)
      if (job.time <= this.t) {
        const a = this.players.get(id)
        if (!a || a.room.zone !== 'city') {
          this.schedule.delete(id)
          continue
        }
        if (job.zone === 'siege' && !this.until) job.zone = 'black'
        if (job.zone !== 'siege' && isPvp(job.zone) && this.room(job.zone).age > HZ * (ROUND - 35)) continue
        this.schedule.delete(id)
        this.enter(id, job.zone)
      }
    for (const r of [...this.rooms.values()]) this.manage(r)
    return this.pending.splice(0)
  }
  snapshot(id: string): BattleSnapshot {
    const a = this.require(id),
      r = a.room,
      z = r.zone,
      t = this.t
    const entities: Entity[] = []
    for (const b of r.actors.values()) {
      const c = b.body
      entities.push({
        ...point(b),
        ...b.p.team[0],
        id: b.p.id,
        name: b.p.name,
        rank: b.p.rank,
        guild: b.p.guild,
        kind: b.boss ? 'boss' : b.mob ? 'mob' : b.bot ? 'bot' : 'player',
        hp: c.hp,
        maxHp: c.stats.hp,
        shield: c.shield,
        energy: b.energy,
        facing: b.facing,
        sides: b.sides.map((o) => ({ ...o })),
        buffs: c.stats.buffs,
        rolling: c.invincible > t,
        channel: b.channel ? { kind: b.channel.kind, remaining: secs(b.channel.until - t) } : undefined,
        mechanism: b.mechanism,
        red: this.wanted.has(b.p.id) || a.p.enemies?.includes(b.p.id),
        nemesis: a.p.nemesis?.includes(b.p.id),
      })
    }
    const cds = { ...a.next }
    for (const k of skills) cds[k] = secs(cds[k] - t)
    return {
      zone: z,
      intro: this.loan.has(id) ? secs(60 * HZ - r.age) : undefined,
      tick: t,
      self: id,
      entities,
      events: r.events,
      objects: r.objects,
      radius: RADIUS[z],
      storm: stormRadius(z, r.age / HZ),
      left: z === 'siege' ? secs(this.until - t) : secs(roundDuration(z) * HZ - r.age),
      level: a.level,
      bag: { ...a.bag },
      capacity: CAPACITY,
      kills: a.kills,
      cds,
      airdropIn: z === 'red' ? secs(this.airdropTime() * HZ - r.age) : undefined,
      bossIn: secs(this.nextBoss - t),
      siegeLeft: secs(this.until - t),
      scores: z === 'siege' ? Object.fromEntries(r.scores) : undefined,
      worldEvent: this.event || undefined,
      eventLeft: secs(this.eventEnd - t),
    }
  }
}
