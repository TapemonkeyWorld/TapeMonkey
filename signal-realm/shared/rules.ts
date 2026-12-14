export const money = (x: number) => Math.round(x * 1e6) / 1e6
export function tax(price: number) {
  if (!Number.isFinite(price) || price <= 0 || price > 1e9) throw Error('Invalid price')
  const vault = money(price * 0.025),
    guild = money(price * 0.01),
    treasury = money(price * 0.005)
  return { vault, guild, treasury, net: money(price - vault - guild - treasury) }
}
export function upgrade(level: number, protect: boolean, roll: number) {
  if (!Number.isInteger(level) || level < 0 || level >= 15 || !(roll >= 0 && roll < 1))
    throw Error('Invalid tuning')
  const chance = level < 6 ? 1 : Math.max(0.16, 0.86 - (level - 6) * 0.085)
  const success = roll < chance,
    broken = !success && !protect && roll > 0.94
  return {
    cost: 20 * (level + 1),
    chance,
    success,
    broken,
    level: success ? level + 1 : protect ? level : Math.max(6, level - 1),
  }
}
