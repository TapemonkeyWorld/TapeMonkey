import { wallet, request, humanError, type Configuration } from './wallet.ts'
import { isAddress, isHexString } from 'ethers'
import { NETWORKS } from '../../../shared/chain.ts'
import { layoutHash, type Block } from '../../../shared/land.ts'
import type { View } from '../../../shared/model.ts'
type Operation =
  'buy' | 'list' | 'cancel' | 'offerRent' | 'rent' | 'setLayout' | 'setRate' | 'useService' | 'withdraw'

type Draft = { id: number; nonce: string } & (
  { method: 'useService'; k: number } | { method: 'setLayout'; layout: Block[]; hash: string }
)
export type LandRecord = Draft & {
  tx: string
  at: number
  status: 'signing' | 'sent' | 'confirmed' | 'settled' | 'archived'
}
type StoragePort = Pick<Storage, 'length' | 'key' | 'getItem' | 'setItem' | 'removeItem'>
type Broadcast = { scope: string; sent: (hash: string) => void }
const unavailable = '无法安全保存回执，付款已停止 / Receipt storage unavailable. Payment blocked.'
export const pendingRecord = (r: LandRecord) => r.status !== 'settled' && r.status !== 'archived'
export function landScope(address: string, config: Configuration) {
  const { manifest, network } = config
  const contract = manifest?.contracts.SignalLandNFT?.address
  if (
    !manifest ||
    manifest.chainId !== NETWORKS[network].chainId ||
    manifest.network !== network ||
    !contract ||
    !isAddress(contract) ||
    !isAddress(address)
  )
    throw Error('地契网络或合约不匹配 / Wrong land deployment')
  return [
    'signal-realm',
    'land',
    'v1',
    address.toLowerCase(),
    manifest.chainId,
    contract.toLowerCase(),
    '',
  ].join(':')
}

function valid(r: LandRecord) {
  return (
    r &&
    Number.isInteger(r.id) &&
    r.id >= 1 &&
    r.id <= 128 &&
    typeof r.nonce === 'string' &&
    /^[0-9a-f-]{36}$/i.test(r.nonce) &&
    Number.isFinite(r.at) &&
    ['signing', 'sent', 'confirmed', 'settled', 'archived'].includes(r.status) &&
    (isHexString(r.tx, 32) || (!r.tx && (r.status === 'signing' || r.status === 'archived'))) &&
    (r.method === 'useService'
      ? Number.isInteger(r.k) && r.k >= 20 && r.k <= 24
      : r.method === 'setLayout' &&
        Array.isArray(r.layout) &&
        r.layout.length <= 64 &&
        r.layout.every(
          (b) =>
            b &&
            Number.isInteger(b.x) &&
            Number.isInteger(b.y) &&
            b.x >= 0 &&
            b.x < 8 &&
            b.y >= 0 &&
            b.y < 8 &&
            Number.isInteger(b.kind) &&
            b.kind >= 0 &&
            b.kind < 28 &&
            Number.isInteger(b.rotation) &&
            b.rotation >= 0 &&
            b.rotation < 4 &&
            [0.75, 1, 1.25].includes(b.scale) &&
            (b.text === undefined || typeof b.text === 'string') &&
            (b.monkey === undefined || typeof b.monkey === 'string') &&
            (b.art === undefined || (Number.isInteger(b.art) && b.art >= 0 && b.art < 1048)),
        ) &&
        layoutHash(r.layout) === r.hash)
  )
}

/** Receipts are evidence for the authoritative API, never proof of payment on the client.
 * Reserve space before prompting the wallet. Each request has its own key so a second
 * tab cannot overwrite another transaction's nonce or blueprint. */
export function landBook(address: string, config: Configuration, storage: StoragePort) {
  const scope = landScope(address, config)
  const url = (tx: string) => NETWORKS[config.network].explorer + '/tx/' + tx
  function list() {
    const history: LandRecord[] = []
    try {
      for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i)
        if (!key?.startsWith(scope)) continue
        const record = JSON.parse(storage.getItem(key) || 'null')
        if (!valid(record) || scope + record.nonce !== key) throw Error(unavailable)
        history.push(record)
      }
    } catch {
      throw Error(unavailable)
    }
    return history.sort((a, b) => b.at - a.at)
  }
  function write(record: LandRecord) {
    try {
      // Leave enough room for the 66-character hash before the wallet opens.
      const raw = JSON.stringify(record) + (record.status === 'signing' ? ' '.repeat(90) : '')
      if (!valid(record)) throw Error(unavailable)
      storage.setItem(scope + record.nonce, raw)
      if (storage.getItem(scope + record.nonce) !== raw) throw Error(unavailable)
    } catch {
      throw Error(unavailable)
    }
    return record
  }
  async function publish(draft: Draft, send: (track: Broadcast) => Promise<{ hash: string }>) {
    const pending = list().find(
      (r) =>
        r.id === draft.id &&
        pendingRecord(r) &&
        (draft.method === 'useService'
          ? r.method === 'useService' && r.k === draft.k
          : r.method === 'setLayout'),
    )
    if (pending) throw Error('请先重交原回执或处理待同步蓝图 / Review pending records before signing')
    let record = write({ ...draft, tx: '', at: Date.now(), status: 'signing' })
    try {
      const sent = (hash: string) => {
        record = { ...record, status: 'sent', tx: hash }
        write(record)
      }
      const receipt = await send({ scope, sent })
      record = { ...record, status: 'confirmed', tx: receipt.hash }
      return write(record)
    } catch (error) {
      // Remove a pre-sign reservation only when no transaction hash was issued.
      if (!record.tx) storage.removeItem(scope + record.nonce)
      throw error
    }
  }
  const update = (record: LandRecord, status: 'settled' | 'archived') => {
    const saved = list().find((r) => r.nonce === record.nonce)
    if (!saved || saved.tx !== record.tx) throw Error('请刷新回执 / Refresh the receipt')
    if (saved.status !== 'settled') write({ ...saved, status })
  }
  async function sync(
    record: LandRecord,
    act: (op: string, payload: Record<string, unknown>) => Promise<unknown>,
  ) {
    const saved = list().find((r) => r.nonce === record.nonce)
    if (!saved?.tx || saved.tx !== record.tx || saved.id !== record.id)
      throw Error('等待交易哈希 / Awaiting transaction hash')
    if (saved.status === 'settled') return 'already'
    try {
      if (saved.method === 'useService')
        await act('use', { id: saved.id, kind: saved.k, nonce: saved.nonce, tx: saved.tx })
      else await act('save', { id: saved.id, layout: saved.layout })
    } catch (error) {
      const msg = (error as Error).message || ''
      if (saved.method === 'useService' && /该回执已结算|Receipt already settled/i.test(msg)) {
        update(saved, 'settled')
        return 'already'
      }
      if (/Receipt expired|回执已过期/i.test(msg))
        throw Error('回执已过期，请保留凭证 / Receipt expired. Keep your receipt.')
      if (/Terms changed|Layout hash mismatch|经营者已变更|链上哈希不符/i.test(msg))
        throw Error('回执条件或蓝图已变更，原记录仍保留 / Terms or blueprint changed. Record retained.')
      throw error
    }
    update(saved, 'settled')
    return 'synced'
  }
  return { scope, url, list, publish, sync, archive: (record: LandRecord) => update(record, 'archived') }
}
export type LandBook = ReturnType<typeof landBook>
export async function openLandBook(address: string) {
  const config = await request<Configuration>('chain/config')
  return landBook(address, config, window.localStorage)
}
export function checkFacility(
  k: number,
  { me, orders, now }: Pick<View, 'me' | 'orders' | 'now'>,
  red: boolean,
  channeling: boolean,
  en = false,
) {
  const t = (cn: string, us: string) => (en ? us : cn)
  if (
    k === 20 &&
    !me.broken &&
    me.durability >= 100 &&
    me.repairUntil <= now &&
    !me.chips.some((c) => c.broken)
  )
    return t('当前无需维修', 'Nothing to repair')
  if (k === 21 && me.broken) return t('请先维修', 'Repair first')
  if (k === 21 && me.weapon >= 15) return t('强化已达上限', 'Maximum level reached')
  if (k === 23 && (me.items.part ?? 0) < 1) return t('缺少寄售元件', 'One part required')
  if (k === 23 && orders.filter((o) => o.seller === me.id).length >= 30)
    return t('已达到 30 单寄售上限', '30 listings already active')
  if (k === 24 && (!red || channeling))
    return t('请在红区结束当前读条后使用', 'Use in the red zone while not channeling')
  return ''
}

export async function landTx(
  address: string,
  method: Operation,
  args: unknown[],
  valueWei: string,
  onStatus: (message: string) => void,
  en = false,
  track?: Broadcast,
): Promise<{ hash: string; url: string }> {
  try {
    const config = await request<Configuration>('chain/config')
    if (track && landScope(address, config) !== track.scope)
      throw Error('地契合约已变更，请重新打开 / Land deployment changed. Reopen the panel.')
    let sent = false
    const w = await wallet(
      address,
      config,
      (s, url) => {
        if (url && track && !sent) {
          const hash = url.split('/').at(-1)
          if (hash && isHexString(hash, 32)) {
            track.sent(hash)
            sent = true
          }
        }
        onStatus(s + (url ? ' · ' + url : ''))
      },
      en,
    )
    return await w.tx('SignalLandNFT', method, args, BigInt(valueWei))
  } catch (err) {
    const s = humanError(err, en)
    onStatus(s)
    throw Error(s)
  }
}
