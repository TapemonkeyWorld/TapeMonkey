/** JSON wire format. Coordinates are world units, origin at map centre. Time is in seconds. */
export const FAMILIES = ['NAND', 'CMP', 'LATCH', 'SHIFT', 'COUNTER', 'DIVIDER', 'MUX', 'DECODER'] as const
export type Family = (typeof FAMILIES)[number]
export type Rarity = 'N' | 'R' | 'SR' | 'SSR' | 'MYTHIC'
export type Unit = {
  family: Family
  rarity: Rarity
  stars: number
  art?: number
  trait?: string
  mutant?: boolean
}
export type EquippedChip = { hash: string; hex: string; level: number }
export type BattleProfile = {
  id: string
  name: string
  team: Unit[]
  chips: EquippedChip[]
  guild?: string
  enemies?: string[]
  nemesis?: string[]
  wanted?: string[]
  rank?: number
  chipLevel?: number
  weaponLevel?: number
  bonus?: number
}
export type Zone = 'city' | 'green' | 'yellow' | 'red' | 'black' | 'tower' | 'vault' | 'siege'
export type Skill = 'attack' | 'roll' | 'q' | 'e' | 'r'
export type Point = { x: number; y: number }
export const LOOT_KEYS = [
  'crystal',
  'part',
  'blueprint',
  'core',
  'shard',
  'key',
  'skin',
  'voucher',
  'trophy',
] as const
export type Loot = Partial<Record<(typeof LOOT_KEYS)[number], number>>
export type BattleInput = {
  dx?: number
  dy?: number
  aim?: Point
  skill?: Skill
  attack?: boolean
  navigate?: Point | 'gate' | 'airdrop' | 'ore' | 'enemy' | 'throne'
  interact?: boolean
  cancel?: boolean
}
export type SideAction = 'attack' | 'focus' | 'kite' | 'shield' | 'loot' | 'retreat' | 'follow'
export type Sidekick = Point & Unit & { action: SideAction; pulse: number }
export type Entity = Point &
  Unit & {
    id: string
    name: string
    kind: 'player' | 'bot' | 'mob' | 'boss'
    guild?: string
    rank?: number
    hp: number
    maxHp: number
    energy: number
    shield: number
    facing: number
    sides: Sidekick[]
    buffs: string[]
    rolling: boolean
    channel?: { kind: 'gate' | 'airdrop'; remaining: number }
    mechanism?: string
    red?: boolean
    nemesis?: boolean
  }
export type Station =
  | 'expedition'
  | 'market'
  | 'forge'
  | 'fusion'
  | 'summon'
  | 'guild'
  | 'honor'
  | 'base'
  | 'tower'
  | 'pass'
  | 'collection'
  | 'bounty'
export type Landmark = Point & {
  id: string
  kind: 'ore' | 'gate' | 'airdrop' | 'drop' | 'station' | 'rock' | 'tower' | 'throne' | 'statue'
  radius: number
  station?: Station
  loot?: Loot
  owner?: string
  progress?: number
  active?: boolean
}
export type BattleEvent = Point & {
  /** Presentation metadata. A sidekick keeps the captain's kill credit. */
  slot?: number
  delivery?: Skill | 'side' | 'chain' | 'reflect'
  kind:
    | 'hit'
    | 'heal'
    | 'shield'
    | 'skill'
    | 'kill'
    | 'loot'
    | 'pulse'
    | 'drop'
    | 'boss'
    | 'airdrop'
    | 'extract'
    | 'death'
    | 'revenge'
    | 'defense'
    | 'capture'
    | 'warn'
  source?: string
  target?: string
  amount?: number
  crit?: boolean
  strong?: boolean
  skill?: Skill
  loot?: Loot
  label?: string
}
export type BattleSnapshot = {
  intro?: number
  zone: Zone
  tick: number
  self: string
  radius: number
  storm: number
  left: number
  level: number
  entities: Entity[]
  objects: Landmark[]
  events: BattleEvent[]
  bag: Loot
  capacity: number
  kills: number
  cds: Record<Skill, number>
  airdropIn?: number
  siegeLeft?: number
  scores?: Record<string, number>
  worldEvent?: 'double' | 'invasion' | 'merchant'
  eventLeft?: number
  bossIn?: number
}
export type BattleResult = {
  streamKey?: string
  cancelled?: boolean
  tutorial?: boolean
  kind: 'extract' | 'death' | 'kill' | 'tower' | 'vault' | 'siege' | 'defense' | 'boss' | 'revenge'
  id: string
  name: string
  zone: Zone
  loot: Loot
  lost: Loot
  kills: number
  level: number
  chips: [string, string]
  target?: string
  targetName?: string
  guild?: string
  scores?: Record<string, number>
  nemesis?: boolean
  summary: string[]
}
export type Frame = BattleSnapshot
export type Input = BattleInput
export interface WorldOptions {
  test?: boolean
  seed?: number
  bots?: number | BattleProfile[]
  now?: number
}
export interface WorldAPI {
  vipGate(id: string, point: Point): void
  join(profile: BattleProfile): void
  leave(id: string): void
  enter(id: string, zone: Zone, level?: number): void
  input(id: string, input: BattleInput): void
  tick(): BattleResult[]
  snapshot(id: string): BattleSnapshot
  locate(id: string): Zone | undefined
  setBots(n: number | BattleProfile[]): void
  setWanted(ids: string[]): void
  retreat(id: string): void
  resetSeason(): void
  readonly botCount: number
  readonly siegeUntil: number
  readonly event: string
  boss(on: boolean): void
  siege(on: boolean, sim?: boolean): void
}
