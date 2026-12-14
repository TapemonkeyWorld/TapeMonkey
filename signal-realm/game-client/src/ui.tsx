import { createContext, useContext, useState, type ReactNode } from 'react'
import { type View, type Monkey, type Report, type Currency } from '../../shared/model'
import { STATIONS, type Frame, type Station, type Input } from '../../shared/world'
import { catalog } from '../../shared/catalog'
import { tier } from './art'
import { HoloMonkeyCard } from './HoloMonkeyCard'
import { stationName, phrases, goodsName } from './lexicon'
import {
  Compass,
  Store,
  Cpu,
  GitMerge,
  Orbit,
  Flag,
  Trophy,
  House,
  TowerControl,
  Ticket,
  BookOpen,
  Crosshair,
  Users,
  Backpack,
  Mail,
  Settings,
  Wallet,
  MapPinned,
  Grid2X2,
  SlidersHorizontal,
  ScrollText,
  Map,
} from 'lucide-react'

export const extras = {
  live: ['战区直播', 'Live feed'],
  team: ['上阵编队', 'Squad'],
  wallet: ['钱包与链上操作', 'Wallet'],
  bag: ['背包装备', 'Inventory'],
  mail: ['消息与战报', 'Reports'],
  settings: ['游戏设置', 'Settings'],
  admin: ['运营管理', 'Admin'],
  land: ['领地', 'Land'],
  menu: ['信号之城', 'Signal City'],
  report: ['战报', 'After action'],
  map: ['地图', 'Map'],
}
export type Panel = Station | keyof typeof extras
export const isStation = (name: Panel): name is Station => STATIONS.includes(name as Station)
export const title = (p: Panel, en: boolean) => (isStation(p) ? stationName(p, en) : extras[p][+en])
export const icons = {
  live: TowerControl,
  expedition: Compass,
  market: Store,
  forge: Cpu,
  fusion: GitMerge,
  summon: Orbit,
  guild: Flag,
  honor: Trophy,
  base: House,
  tower: TowerControl,
  pass: Ticket,
  collection: BookOpen,
  bounty: Crosshair,
  team: Users,
  bag: Backpack,
  mail: Mail,
  settings: Settings,
  wallet: Wallet,
  land: MapPinned,
  menu: Grid2X2,
  admin: SlidersHorizontal,
  report: ScrollText,
  map: Map,
}
export const media = Object.fromEntries(
  Object.entries(import.meta.glob('./media/*.webp', { eager: true, import: 'default' })).map(([key, v]) => [
    key.slice(key.lastIndexOf('/') + 1, -5),
    v,
  ]),
) as Record<string, string>
export const charName = (art: number, en: boolean) => (en ? catalog[art]?.en : catalog[art]?.name) || '#' + art
export const slotName = (index: number, en: boolean) =>
  index === 0 ? (en ? 'Captain' : '主猴') : (en ? 'Support ' : '副猴 ') + index
export const currencyName = (key: Currency, en: boolean) => goodsName(key, en)
export type Run = (
  verb: string,
  params?: Record<string, unknown>,
  after?: (result: any) => void,
) => Promise<void>
export interface Ui {
  data: View
  me: View['me']
  en: boolean
  t: ReturnType<typeof phrases>
  frame: Frame | null
  run: Run
  send: (input: Input) => void
  busy: boolean
  open: (name?: Panel, plot?: number) => void
  report: (r: Report) => void
  toast: (s: string) => void
}
export const UiContext = createContext<Ui | null>(null)
export function useUi() {
  return useContext(UiContext)!
}
export function Art({ id, large = false }: { id: number; large?: boolean }) {
  const character = catalog[id]
  const [failed, set] = useState(false)
  const family = character?.family ?? 'NAND'
  return (
    <img
      className={large ? 'sr-art' : 'sr-ava'}
      src={!failed && character?.image ? character.image : media[family]}
      alt={character?.name || family}
      onError={(e) => {
        if (!failed) set(true)
        else e.currentTarget.hidden = true
      }}
    />
  )
}
export function Stats({ values }: { values: [ReactNode, ReactNode][] }) {
  return (
    <div className="sr-stats">
      {values.map(([label, v], i) => (
        <div key={i}>
          <small>{label}</small>
          <strong>{v}</strong>
        </div>
      ))}
    </div>
  )
}
export function Tag({ children, color }: { children: ReactNode; color?: string }) {
  return (
    <span className="sr-tag" style={{ color }}>
      {children}
    </span>
  )
}
export function UnitCard({
  unit,
  children,
  active,
  select,
}: {
  unit: Monkey
  children?: ReactNode
  active?: boolean
  select?: () => void
}) {
  const { en, t } = useUi()
  return (
    <article
      className={'sr-card unit ' + (active ? 'selected' : '')}
      style={{ borderTopColor: tier[unit.rarity] }}
    >
      <button className="unit-art" type="button" disabled={!select} onClick={select}>
        <HoloMonkeyCard art={unit.art} rarity={unit.rarity} />
      </button>
      <div>
        <strong>{charName(unit.art, en)}</strong>
        <p>
          <Tag color={tier[unit.rarity]}>{unit.rarity}</Tag> {unit.family}
        </p>
        <small>
          {'★'.repeat(unit.stars)} {unit.mutant ? t('异色', 'Prism') : ''} {unit.trait}
        </small>
      </div>
      {children}
    </article>
  )
}
export function Tabs<K extends string>({
  options,
  current,
  set,
}: {
  options: [K, string][]
  current: K
  set: (s: K) => void
}) {
  return (
    <div className="sr-tabs">
      {options.map(([key, name]) => (
        <button key={key} aria-pressed={current === key} onClick={() => set(key)}>
          {name}
        </button>
      ))}
    </div>
  )
}
export function Count({
  value,
  set,
  min = 1,
  max = 1e6,
}: {
  value: number
  set: (n: number) => void
  min?: number
  max?: number
}) {
  return (
    <input
      type="number"
      inputMode="numeric"
      min={min}
      max={max}
      value={value || ''}
      onChange={(e) => set(Math.max(0, Math.min(Math.floor(+e.target.value), max)))}
    />
  )
}
export function Action({
  verb,
  params,
  children,
  primary = false,
  id,
  disabled = false,
  after,
  confirm,
}: {
  verb: string
  params?: Record<string, unknown>
  children: ReactNode
  primary?: boolean
  id?: string
  disabled?: boolean
  after?: (r: any) => void
  confirm?: string
}) {
  const { run, busy } = useUi()
  return (
    <button
      className={primary ? 'primary' : ''}
      data-testid={id ?? verb}
      disabled={busy || disabled}
      onClick={() => {
        if (!confirm || window.confirm(confirm)) void run(verb, params, after)
      }}
    >
      {children}
    </button>
  )
}
