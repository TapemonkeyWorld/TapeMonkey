import content from './roster.json'
import { gameUrl } from './game-path'
import type { Family, Rarity } from './battle-types'
export type Character = Omit<(typeof content.catalog)[number], 'family' | 'rarity'> & {
  family: Family
  rarity: Rarity
}
export const catalog = content.catalog.map((entry) => ({
  ...entry,
  image: gameUrl(entry.image),
})) as Character[]
export const { buildings, collections } = content
export const rarity = ['N', 'R', 'SR', 'SSR', 'MYTHIC'] as const
