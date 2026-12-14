import { Contract, ZeroAddress, getAddress, id, isHexString, keccak256, type Provider } from 'ethers'
import { type Deployment, type LandInfo } from '../../shared/chain.ts'

type Reader = { provider: Provider; manifest: Deployment; confirmations: number }
let reader: Reader | undefined
export function configureLand(source?: Reader) {
  reader = source
}
function account(a: string) {
  return a === ZeroAddress ? '' : a.toLowerCase()
}
async function service() {
  if (!reader) throw Error('土地合约尚未部署 / Land contracts unavailable')
  const { manifest, provider, confirmations } = reader
  const def = manifest.contracts.SignalLandNFT
  const [net, height, code] = await Promise.all([
    provider.getNetwork(),
    provider.getBlockNumber(),
    provider.getCode(def.address),
  ])
  if (Number(net.chainId) !== manifest.chainId || keccak256(code) !== def.codeHash)
    throw Error('土地验证失败 / Wrong chain or contract')
  const contract = new Contract(def.address, def.abi, provider)
  return { contract, def, provider, manifest, height, block: height + 1 - confirmations }
}
export async function readLands(ids: number[]): Promise<LandInfo[]> {
  if (!ids.length) return []
  if (ids.length > 128 || ids.some((n) => !Number.isInteger(n) || n < 1 || n > 128))
    throw Error('土地编号错误 / Invalid plot')
  const { contract } = await service()
  const out: LandInfo[] = []
  for (let i = 0; i < ids.length; i += 32) {
    const rows = await contract.batch(ids.slice(i, i + 32))
    for (const d of rows) {
      const tenant = account(d.tenant),
        owner = account(d.holder)
      out.push({
        id: Number(d.id),
        owner,
        tenant,
        controller: tenant || owner,
        expires: Number(d.expires) * 1000,
        fee: Number(d.fee),
        priceWei: d.price.toString(),
        rentWei: d.rent.toString(),
        rentSeconds: Number(d.duration),
        minted: !!owner,
        auction: d.auction,
        layoutHash: d.layoutHash,
      })
    }
  }
  return out
}
export async function readLandIncome(address: string): Promise<string> {
  const { contract } = await service()
  return String(await contract.credits(ZeroAddress, getAddress(address)))
}
export async function verifyLandService(
  hash: string,
  address: string,
  landId: number,
  amountWei: string,
  serviceId: string,
) {
  if (!isHexString(hash, 32)) throw Error('交易哈希无效 / Invalid hash')
  const { provider, contract, def, manifest, block } = await service()
  const r = await provider.getTransactionReceipt(hash)
  if (
    !r ||
    r.status !== 1 ||
    r.blockNumber > block ||
    r.to?.toLowerCase() !== def.address.toLowerCase() ||
    r.from.toLowerCase() !== getAddress(address).toLowerCase()
  )
    throw Error('回执尚未确认 / Receipt is pending or mismatched')
  const canonical = await provider.getBlock(r.blockNumber)
  if (canonical?.hash !== r.blockHash) throw Error('等待链确认 / Receipt not canonical')
  for (const l of r.logs) {
    if (l.address.toLowerCase() !== def.address.toLowerCase()) continue
    const e = contract.interface.parseLog({ topics: [...l.topics], data: l.data })
    if (
      e?.name === 'Service' &&
      Number(e.args.id) === landId &&
      e.args.serviceId === id(serviceId) &&
      e.args.payer.toLowerCase() === address.toLowerCase() &&
      e.args.gross === BigInt(amountWei)
    ) {
      return {
        receipt: [manifest.chainId, def.address.toLowerCase(), r.hash.toLowerCase()].join(':'),
        wei: String(e.args.earnings),
        grossWei: String(e.args.gross),
        beneficiary: e.args.beneficiary.toLowerCase(),
        fee: Number(e.args.fee),
      }
    }
  }
  throw Error('服务凭证不匹配 / Service receipt mismatch')
}
