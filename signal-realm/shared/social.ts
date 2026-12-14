import type { Item, Monkey, Chip } from './model'
export type Trophy = {
  item: Item
  ref: string
  art: number
  monkey?: Monkey
  chip?: Pick<Chip, 'name' | 'hash' | 'gates' | 'level'>
  quantity: number
}
export type Message = {
  id: string
  from: string
  name: string
  guild: string
  room: string
  text: string
  time: number
  card?: Trophy
}
export type Offer = {
  id: string
  card: Trophy
  from: string
  buyer: string
  to: string
  amount: number
  until: number
}
export type Stream = {
  key: string
  target: string
  name: string
  art: number
  value: number
  zone: 'siege' | 'red' | 'black'
  choices: string[]
  open: boolean
}
export type Stake = {
  key: string
  target: string
  player: string
  choice: string
  siege: boolean
  time: number
}
export type SocialState = { messages: Message[]; offers: Offer[]; stakes: Stake[] }
export type PublicSquare = {
  messages: Message[]
  offers: Offer[]
  live: (Stream & { pool: number; mine?: string })[]
}
export const cheerCost = 5
