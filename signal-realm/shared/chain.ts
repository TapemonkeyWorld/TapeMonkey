/** Public metadata only. The private RPC and signing environment never leave the server. */
export const CONTRACTS = [
  'SignalMonkeyNFT',
  'SeasonPrizeVault',
  'GuildSiegeTreasury',
  'SignalMarketplace',
  'TapeChipRegistry',
  'BountyEscrow',
  'SignalLandNFT',
] as const
export type ContractName = (typeof CONTRACTS)[number]
export type XNetwork = 'mainnet' | 'testnet' | 'legacy'
export const NETWORKS = {
  mainnet: {
    chainId: 196,
    name: 'X Layer',
    rpc: 'https://rpc.xlayer.tech',
    explorer: 'https://www.oklink.com/xlayer',
  },
  testnet: {
    chainId: 1952,
    name: 'X Layer Testnet',
    rpc: 'https://testrpc.xlayer.tech/terigon',
    explorer: 'https://www.oklink.com/x-layer-testnet',
  },
  legacy: {
    chainId: 195,
    name: 'X Layer Legacy Testnet',
    rpc: '',
    explorer: 'https://www.oklink.com/x-layer-testnet',
  },
} as const
export interface CurrencyInfo {
  symbol: 'BEM' | 'USDT' | 'OKB'
  address: string
  decimals: number
}
export interface Deployment {
  network: XNetwork
  chainId: number
  contracts: Record<ContractName, { address: string; abi: object[]; codeHash: string; block: number }>
  currencies: CurrencyInfo[]
  signer: string
  treasury: string
}
export interface ChainMonkey {
  id: string
  art: number
  family: string
  rarity: string
  stars: number
  trait: string
  mutant: boolean
  starter?: boolean
}
export interface ChainChip {
  id: string
  hash: string
  gates: number
  author: string
  expires?: number
}
export interface ChainFacts {
  id: string
  monkeys: ChainMonkey[]
  chips: ChainChip[]
  ledger: { id: string; by: string; reason: string; time: number }[]
}
export interface ChainHistory {
  prizes: { address: string; weight: number }[]
  guild: { address: string; weight: number }[]
}
export interface CrystalLot {
  lotId: string
  amount: number
}
export interface ChainBridge {
  lock(address: string, lotId: string, amount: number): Promise<void>
  deliver(address: string, amount: number, receipt: string): Promise<void>
  list(address: string): Promise<CrystalLot[]>
  license?(renter: string, author: string, hash: string, expires: number): Promise<void>
}
export interface Passport {
  monkeys: (ChainMonkey & { tokenId: string })[]
  chips: (ChainChip & { netlistHash: string })[]
  lots: CrystalLot[]
}
export const PERMIT_FIELDS = [
  { name: 'action', type: 'bytes32' },
  { name: 'account', type: 'address' },
  { name: 'data', type: 'bytes32' },
  { name: 'nonce', type: 'uint256' },
  { name: 'deadline', type: 'uint256' },
]
export const GENE_TYPE = 'tuple(uint32 art,uint8 family,uint8 rarity,uint8 stars,bool mutant,bytes32 trait)'
export const DEPLOYMENT_FILENAME = (network: XNetwork) => 'xlayer-' + network + '.json'
export const ERC20_READ = [
  'function decimals() view returns (uint8)',
  'function balanceOf(address) view returns (uint256)',
  'function allowance(address,address) view returns (uint256)',
  'function approve(address,uint256) returns (bool)',
]
export const networkFrom = (network?: string): XNetwork => {
  if (!network) return 'mainnet'
  if (network !== 'mainnet' && network !== 'testnet' && network !== 'legacy')
    throw Error('XLAYER_NETWORK must be mainnet, testnet or legacy')
  return network
}
export type LandInfo = {
  id: number
  owner: string
  tenant: string
  expires: number
  fee: number
  layoutHash: string
  priceWei: string
  rentWei: string
  rentSeconds: number
  controller: string
  minted: boolean
  auction: boolean
}
