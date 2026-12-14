import assert from 'node:assert/strict'
import { getBytes, hexlify, sha256 } from 'ethers'
import { FAMILIES, rng, splitBag, LOOT_RATE, type BattleProfile, type Family } from '../shared/world'
import { compileChip, decodeTapnet, encodeTapnet, runChip, readChip } from '../shared/brain/index'
import { duel, bonds } from '../shared/combat/index'
import { tax, upgrade, money } from '../shared/rules'

const random = rng(107202612),
  size = 1000
const entries = Object.fromEntries(FAMILIES.map((f) => [f, { wins: 0, plays: 0 }]))
let checks = 0,
  choices = 0
const programs = ['rage', 'guard', 'scavenger'].map((_, i) =>
  compileChip((['rage', 'guard', 'scavenger'] as const)[i]),
)
function build(family: Family, n: number): BattleProfile {
  const i = FAMILIES.indexOf(family)
  const team = [0, 1, 2].map((k) => ({
    family: k !== 2 || n % 2 === 0 ? family : FAMILIES[i ^ 1],
    rarity: 'R' as const,
    stars: 2,
  }))
  assert(bonds(team).length)
  const chips = [programs[0], programs[n % 3]].map((chip) => {
    const bytes = getBytes(chip.hex),
      again = encodeTapnet(decodeTapnet(bytes))
    assert.equal(hexlify(again), chip.hex)
    assert.equal(sha256(again), chip.hash)
    const sensors = { enemy: true, weak: n % 2 === 0, close: true, drop: true, hp: random(), phase: n }
    assert.deepEqual(runChip(chip, sensors), runChip(readChip(hexlify(again)), sensors))
    checks++
    return { hex: chip.hex, hash: chip.hash, level: n % 7 }
  })
  return { id: family, name: family, team, chips }
}
// Equal appearances and near-equal pair frequencies. No mirrored (same-family) opponents.
const initialCrystal = 250000,
  initialBem = 50000
let crystal = initialCrystal,
  creator = 0,
  bem = initialBem,
  minted = 0,
  burned = 0,
  dropped = 0,
  overloads = 0,
  upgrades = 0,
  ticks = 0
const pool = { vault: 0, guild: 0, treasury: 0 }
const gear = Array(24).fill(0)
for (let round = 0; round < size; round++) {
  const i = round % 8,
    j = (i + 1 + (Math.floor(round / 8) % 7)) % 8
  const a = FAMILIES[i],
    b = FAMILIES[j],
    loadout = Math.floor(round / 8)
  const result = duel(build(a, loadout), build(b, loadout), Math.floor(random() * 0xffffffff))
  entries[a].plays++
  entries[b].plays++
  entries[result.won ? a : b].wins++
  assert(result.ticks < 1200 && result.casts > 0 && result.actions > 0)
  choices += result.actions
  ticks += result.ticks
  // Simulated economy scenario: a gatherer mines a bounded 1–4 nodes on a rotation
  // through the four rings. PvP transfers do not mint a second copy of the bag.
  const zone = (['green', 'yellow', 'red', 'black'] as const)[round % 4]
  const ore = (1 + Math.floor(random() * 4)) * 10 * LOOT_RATE[zone]
  const { lost, kept } = splitBag(zone, { crystal: ore })
  assert.equal((lost.crystal || 0) + (kept.crystal || 0), ore)
  const recovered = result.won ? ore : kept.crystal || 0
  dropped += ore - recovered
  minted += recovered
  crystal += recovered
  const index = Math.floor(round / 3) % gear.length
  if (gear[index] === 15) gear[index] = 0
  const protectedChip = round % 5 === 0
  const outcome = upgrade(gear[index], protectedChip, random())
  const cost = outcome.cost + (protectedChip ? 80 : 0)
  if (round % 3 === 0 && crystal >= cost) {
    crystal -= cost
    burned += cost
    gear[index] = outcome.level
    upgrades++
    if (outcome.broken) overloads++
    assert(outcome.level <= 15 && outcome.level >= 0)
  }
  const price = 10 + Math.floor(random() * 80),
    fees = tax(price)
  const royalty = round % 6 === 0 ? money(price * 0.1) : 0
  creator = money(creator + royalty)
  bem = money(bem - price + (fees.net - royalty))
  for (const key of ['vault', 'guild', 'treasury'] as const) pool[key] = money(pool[key] + fees[key])
  assert.equal(money(fees.net + fees.vault + fees.treasury + fees.guild), price)
  assert.equal(money(bem + creator + pool.vault + pool.guild + pool.treasury), initialBem)
  assert(crystal >= 0 && bem >= 0)
}
const rows = FAMILIES.map((f) => ({
  family: f,
  ...entries[f],
  winPct: (100 * entries[f].wins) / entries[f].plays,
}))
const inflation = (crystal / initialCrystal - 1) * 100
console.table(rows)
console.log(
  JSON.stringify(
    {
      seed: 107202612,
      rounds: size,
      avgSeconds: ticks / size / 20,
      gateDecisions: choices,
      tapnetChecks: checks,
      scenario:
        '1–4 ore nodes/field, one paid upgrade every 3 matches, one peer sale per match. No cash value.',
      crystal: {
        initialCrystal,
        minted,
        dropped,
        burned,
        crystal,
        inflationPct: +inflation.toFixed(3),
        upgrades,
        overloads,
      },
      settlement: { initialBem, traders: bem, creator, ...pool, inflationPct: 0 },
    },
    null,
    2,
  ),
)
assert.equal(checks, 4000)
assert.equal(initialCrystal + minted - burned, crystal)
assert(inflation <= 5, 'Inflation outside simulated budget')
assert(
  rows.every((r) => r.winPct >= 42 && r.winPct <= 58),
  'Balance outside [42%,58%]',
)
