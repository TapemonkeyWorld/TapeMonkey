import { Contract, formatUnits, getAddress, isAddress, type Provider } from 'ethers'
import { ERC20_READ, type Deployment } from '../../shared/chain.ts'
import type { Currency } from '../../shared/model.ts'
type Config = { manifest: Deployment; provider: Provider; confirmations: number }
let cfg: Config | undefined
export function configureQuotes(next?: Config) {
  cfg = next
}

const feedInterface = [
  'function decimals() view returns (uint8)',
  'function latestRoundData() view returns (uint80 roundId,int256 answer,uint256 startedAt,uint256 updatedAt,uint80 answeredInRound)',
]
const empty = () => ({
  balances: {} as Record<string, number>,
  rates: { USDT: 0, BEM: 0, OKB: 0, crystal: 0 } as Record<Currency, number>,
})
export function priceFromRound(
  answer: bigint,
  precision: number,
  updatedAt: number,
  now: number,
  maxAge: number,
  roundId: bigint,
  answeredInRound: bigint,
) {
  if (
    answer <= 0n ||
    roundId <= 0n ||
    answeredInRound < roundId ||
    precision < 0 ||
    precision > 36 ||
    !Number.isInteger(precision) ||
    updatedAt <= 0 ||
    updatedAt > now ||
    updatedAt + maxAge < now ||
    !Number.isSafeInteger(updatedAt)
  )
    return 0
  const rate = Number(formatUnits(answer, precision))
  return Number.isFinite(rate) ? rate : 0
}
/** Partial USDT value for the leaderboard. Never used for settlement or spending. */
export async function quoteWallets(addresses: string[]) {
  const source = cfg
  if (!source) return empty()
  const { manifest, provider, confirmations } = source
  const maxAge = Number(process.env.XLAYER_FEED_TTL_SECONDS || 3600)
  if (!Number.isSafeInteger(maxAge) || maxAge < 1 || maxAge > 86400) return empty()
  const net = await provider.getNetwork()
  if (Number(net.chainId) !== manifest.chainId) return empty()
  const blockTag = (await provider.getBlockNumber()) - confirmations + 1
  if (blockTag < 0) return empty()
  const at = { blockTag }
  const { rates, balances } = empty()
  const now = Math.floor(Date.now() / 1000)
  const symbols = new Set<Currency>([...manifest.currencies.map((x) => x.symbol), 'crystal'])
  await Promise.all(
    [...symbols].map(async (symbol) => {
      if (symbol === 'USDT') {
        rates.USDT = 1
        return
      }
      const address = process.env['XLAYER_' + symbol.toUpperCase() + '_FEED']
      if (!address || !isAddress(address)) return
      const oracle = new Contract(address, feedInterface, provider)
      try {
        const [precision, r] = await Promise.all([oracle.decimals(at), oracle.latestRoundData(at)])
        rates[symbol] = priceFromRound(
          r.answer,
          Number(precision),
          Number(r.updatedAt),
          now,
          maxAge,
          r.roundId,
          r.answeredInRound,
        )
      } catch {
        rates[symbol] = 0
      }
    }),
  )
  const assets = manifest.currencies.filter((x) => rates[x.symbol] > 0)
  if (!assets.length) return { rates, balances }
  const wallets = Array.from(new Set(addresses.filter(isAddress).map((x) => getAddress(x).toLowerCase())))
  for (let i = 0; i < wallets.length; i += 8) {
    await Promise.all(
      wallets.slice(i, i + 8).map(async (address) => {
        try {
          const values = await Promise.all(
            assets.map(async (a) => {
              const raw =
                a.symbol === 'OKB'
                  ? await provider.getBalance(address, blockTag)
                  : await new Contract(a.address, ERC20_READ, provider).balanceOf(address, at)
              return Number(formatUnits(raw, a.decimals)) * rates[a.symbol]
            }),
          )
          const value = values.reduce((a, b) => a + b, 0)
          if (Number.isFinite(value) && value >= 0) balances[address] = value
        } catch {
          /* Missing wallets remain absent, never substitute a demo balance. */
        }
      }),
    )
    if (i + 8 < wallets.length) await new Promise((resolve) => setTimeout(resolve, 320))
  }
  return { rates, balances }
}
