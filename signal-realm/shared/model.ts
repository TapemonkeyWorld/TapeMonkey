import type { Unit, EquippedChip, BattleResult, Loot, Zone } from './battle-types'
export type Monkey = Unit & { id: string; art: number; trait: string; mutant: boolean; starter?: boolean }
export type Chip = EquippedChip & {
  id: string
  name: string
  gates: number
  author: string
  broken: boolean
  expires?: number
}
export type Currency = 'crystal' | 'BEM' | 'USDT' | 'OKB'
export type Item = keyof Loot | 'battery' | 'protector' | 'monkey' | 'chip'
export type Quest = {
  key: string
  daily: boolean
  progress: number
  goal: number
  claimed: boolean
  xp: number
}
export type Notice = { id: string; time: number; zh: string; en: string; kind: string }
export type Base = {
  level: number
  last: number
  stored: number
  charge: number
  graffiti: string
  decor: { x: number; y: number; kind: string; art?: number }[]
}
export type Ledger = {
  id: string
  by: string
  name: string
  time: number
  amount: number
  reason: 'kill' | 'theft'
  avenged: boolean
  items: Loot
  summary: string[]
}
export type Player = {
  welcome?: 'ready' | 'rift' | 'ticket' | 'squad' | 'done'
  id: string
  name: string
  official: boolean
  bot: boolean
  monkeys: Monkey[]
  team: string[]
  chips: Chip[]
  equipped: string[]
  crystal: number
  BEM: number
  USDT: number
  OKB: number
  battery: number
  protector: number
  items: Loot
  weapon: number
  broken: boolean
  repairUntil: number
  durability: number
  passXP: number
  premium: boolean
  claims: string[]
  quests: Quest[]
  owned: number[]
  titles: string[]
  base: Base
  guild: string
  pity: number
  mythicPity: number
  ledger: Ledger[]
  notices: Notice[]
  reports: Report[]
  tower: number
  points: number
  declaration: string
  kills: number
  redKills: number
  profit: number
  royalties: number
  rentals: number
  worship: number
  bonus: number
  power: number
  friends: string[]
  title: string
  stolen: Record<string, number>
  helped: Record<string, number>
  nemesis: string[]
  active?: Zone
}
export type Report = BattleResult & { time: number; value: number; idKey: string; art?: number }
export type Order = {
  id: string
  seller: string
  name: string
  item: Item
  qty: number
  price: number
  currency: Currency
  monkey?: Monkey
  chip?: Chip
  rent: boolean
  time: number
}
export type Guild = {
  id: string
  name: string
  owner: string
  members: string[]
  registered: boolean
  score: number
}
export type Bounty = {
  id: string
  issuer: string
  issuerName: string
  target: string
  name: string
  amount: number
  currency: Currency
  text: string
  hunters: string[]
  time: number
  paidTo?: string
}
export type Rank = {
  id: string
  name: string
  score: number
  delta: number
  gap: number
  art: number
  declaration: string
  bot: boolean
}
export type Board = 'power' | 'wealth' | 'kills' | 'design' | 'tower' | 'profit'
export type Visitor = {
  id: string
  name: string
  bot: boolean
  art: number
  guild: string
  zone: Zone
  base: Base
}
export type First = { level: number; id: string; name: string; time: number; chips: Chip[] }
export type View = {
  showcase?: number[]
  social?: import('./social').PublicSquare
  plots: import('./land').Plot[]
  me: Player
  now: number
  admin: boolean
  season: number
  seasonEnds: number
  orders: Order[]
  guilds: Guild[]
  bounties: Bounty[]
  ranks: Record<Board, Rank[]>
  champion: string
  firsts: First[]
  feed: Notice[]
  visitors: Visitor[]
  vault: Record<Currency, number>
  rates: Record<Currency, number>
  simulation: boolean
  online: number
  botCount: number
  siegeUntil: number
  event: string
  pricesLive: boolean
}
export const bonusLevel = (xp: number) => Math.min(50, Math.floor(xp / 100))
export const passReward = (n: number, premium: boolean) => ({
  key: n % 10 === 0 ? 'protector' : n % 5 === 0 ? 'battery' : 'crystal',
  amount: (premium ? 3 : 1) * (n % 10 === 0 ? 1 : n % 5 === 0 ? 3 : 20 + n),
})
