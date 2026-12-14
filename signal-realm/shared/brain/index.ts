/** Signal Realm port contract v1. CHIP compares four-bit HP and phase buses on the
 * actual netlist. Only the state-free environment sensors are supplied by the host.
 * The VM retains its original 12:2 trial API. We take the last six signal pins from
 * its trace, as declared by the 12:6 TAPNET file, without changing gate execution. */
import { getBytes, hexlify } from 'ethers'
import { decodeTapnet, encodeTapnet, TAPNET_LIMITS } from './tapnet'
import { stepCircuit, type Gate, type BrainCircuit } from './monkeyBrain'
import type { SideAction } from '../battle-types'

export type { Gate, BrainCircuit }
export { decodeTapnet, encodeTapnet, stepCircuit }
export type Tactics = { attack: number; guard: number; retreat: number; greed: number }
export const PRESETS = {
  rage: { attack: 100, guard: 10, retreat: 10, greed: 15 },
  guard: { attack: 60, guard: 90, retreat: 35, greed: 20 },
  scavenger: { attack: 55, guard: 30, retreat: 45, greed: 100 },
} satisfies Record<string, Tactics>
export type Template = keyof typeof PRESETS
export const OUTPUTS = ['retreat', 'shield', 'loot', 'focus', 'kite', 'attack'] as const
export const INPUTS = [
  'enemy',
  'weak',
  'close',
  'drop',
  'hp0',
  'hp1',
  'hp2',
  'hp3',
  'phase0',
  'phase1',
  'phase2',
  'phase3',
]
export type Chip = {
  hash: string
  netlistHash: string
  hex: string
  gates: number
  states: number
  tier: 'bronze' | 'silver' | 'gold' | 'master'
  records: Gate[]
}
export type Sensors = {
  enemy: boolean
  weak: boolean
  close: boolean
  drop: boolean
  hp: number
  phase: number
}

export function readChip(hex: string): Chip {
  if (typeof hex !== 'string' || hex.length > 2 + 2 * TAPNET_LIMITS.maxBytes) throw Error('TAPNET/1 length')
  const file = decodeTapnet(getBytes(hex))
  if (file.nIn !== 12 || file.nOut !== 6) throw Error('Signal Realm needs 12 inputs and 6 outputs')
  const { gateCount: gates, latchCount: states, sha256: hash, records } = file
  return {
    hash,
    netlistHash: hash,
    hex: hex.toLowerCase(),
    gates,
    states,
    records,
    tier: gates <= 32 ? 'bronze' : gates <= 64 ? 'silver' : gates <= 128 ? 'gold' : 'master',
  }
}
export function compileChip(settings: Tactics | Template | Gate[] = 'rage'): Chip {
  const records = Array.isArray(settings)
    ? settings
    : build(typeof settings === 'string' ? PRESETS[settings] : settings)
  return readChip(hexlify(encodeTapnet({ nIn: 12, nOut: 6, records })))
}
export function runChip(chip: Chip, s: Sensors, state: number[] = Array(chip.states).fill(0)) {
  const bits = (v: number) => [v & 1, (v >> 1) & 1, (v >> 2) & 1, (v >> 3) & 1]
  const inputs = [
    +s.enemy,
    +s.weak,
    +s.close,
    +s.drop,
    ...bits(Math.max(0, Math.min(15, Math.floor(s.hp * 16)))),
    ...bits(s.phase),
  ]
  const vm: BrainCircuit = { name: 'Realm', records: chip.records, nIn: 12, nOut: 2 }
  const { signals, nextState } = stepCircuit(vm, inputs, state)
  const outputs = signals.slice(-6)
  const action: SideAction = OUTPUTS[outputs.indexOf(1)] ?? 'follow'
  return { action, inputs, outputs, nextState }
}

function build(t: Tactics): Gate[] {
  if (
    !t ||
    typeof t !== 'object' ||
    !['attack', 'guard', 'retreat', 'greed'].every((k) => {
      const v = t[k as keyof Tactics]
      return Number.isFinite(v) && v >= 0 && v <= 100
    })
  )
    throw Error('Chip sliders require values in [0,100]')
  const g: Gate[] = []
  const add = (op: Gate) => 13 + g.push(op)
  const nand = (a: number, b: number) => add({ op: 'NAND', a, b })
  const not = (a: number) => nand(a, a)
  const and = (a: number, b: number) => not(nand(a, b))
  const or = (a: number, b: number) => nand(not(a), not(b))
  const below = (base: number, percentage: number) => {
    const n = Math.round((percentage * 16) / 100)
    if (n === 16) return 1
    if (n === 0) return 0
    let out = 0
    for (let i = 0; i < 4; i++) {
      const neg = not(base + i)
      out = (n >> i) & 1 ? or(neg, out) : and(neg, out)
    }
    return out
  }
  const enemy = 2,
    weak = 3,
    close = 4,
    drop = 5,
    hp = 6,
    phase = 10
  const recent = add({ op: 'LATCH', d: enemy })
  const danger = or(recent, enemy)
  const attack = and(enemy, below(phase, t.attack))
  const protect = and(and(danger, below(hp, 82)), below(phase, t.guard))
  const retreat = and(danger, below(hp, t.retreat))
  const salvage = and(drop, below(phase, t.greed))
  const focus = and(attack, weak)
  const kite = and(close, not(attack))
  const actions = [retreat, protect, salvage, focus, kite, attack].map(not)
  actions.forEach(not)
  return g
}
