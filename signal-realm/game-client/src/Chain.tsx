import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ZeroAddress, ZeroHash, formatUnits, getAddress, hexlify, parseUnits, randomBytes } from 'ethers'
import { CONTRACTS, NETWORKS, type ContractName, type Passport, type CurrencyInfo } from '../../shared/chain.ts'
import {
  humanError,
  request,
  siwe,
  wallet,
  watchWallets,
  type Configuration,
  type WalletOption,
} from './chain/wallet.ts'
import './chain/chain.css'

type Props = {
  token?: string
  address?: string
  en?: boolean
  admin?: boolean
  onLogin: (token: string) => void | Promise<void>
}
type Wallet = Awaited<ReturnType<typeof wallet>>
type Job = (w: Wallet) => Promise<unknown>
const trim = (s: string) => (s.length > 18 ? s.slice(0, 8) + '…' + s.slice(-6) : s)
const empty: Passport = { monkeys: [], chips: [], lots: [] }
interface Seal {
  name: 'SeasonPrizeVault' | 'GuildSiegeTreasury'
  season: number
  token: string
  amount: string
  root: string
  proof: string[]
  permit: string[] | null
}
type Listing = {
  num: string
  owner: string
  cost: string
  asset: string
  title: string
  closed: boolean
  lot?: string
}

export default function Chain({ token, address, en = false, onLogin, admin = false }: Props) {
  const t = (zh: string, eng: string) => (en ? eng : zh)
  const [options, setOptions] = useState<WalletOption[]>([])
  const [config, setConfig] = useState<Configuration>()
  const [status, setStatus] = useState(''),
    [link, setLink] = useState('')
  const [busy, setBusy] = useState(false)
  const [pass, setPass] = useState<Passport>(empty)
  const [tab, setTab] = useState('NFT')
  const [mid, setMid] = useState(''),
    [keep, setKeep] = useState(''),
    [burn, setBurn] = useState('')
  const [cid, setCid] = useState(''),
    [hash, setHash] = useState(''),
    [currency, setCurrency] = useState('OKB')
  const [price, setPrice] = useState(''),
    [quantity, setQuantity] = useState(''),
    [lot, setLot] = useState('')
  const [order, setOrder] = useState(''),
    [target, setTarget] = useState(''),
    [bid, setBid] = useState('')
  const [orders, setOrders] = useState<Listing[]>([]),
    [warrants, setWarrants] = useState<Listing[]>([])
  const [season, setSeason] = useState(String(Math.floor(Date.now() / 604800000) - 1))
  const [info, setInfo] = useState<string[]>([])
  const [which, setWhich] = useState<ContractName>('SignalMarketplace')
  const alive = useRef(true)
  const authenticated = !!token && !!address
  const manifest = config?.manifest
  const network = NETWORKS[config?.network ?? 'mainnet']
  const unit = manifest?.currencies.find((c) => c.symbol === currency)
  const byToken = (a: string) => manifest?.currencies.find((c) => c.address.toLowerCase() === a.toLowerCase())
  const call = <T,>(p: string, args: unknown = {}) => request<T>('chain/' + p, args, token)
  const progress = (s: string, url = '') => {
    if (alive.current) {
      setStatus(s)
      setLink(url)
    }
  }
  const failure = (err: unknown) => {
    if (alive.current) setStatus(humanError(err, en))
  }
  const refresh = async () => {
    const p = await call<Passport>('passport')
    if (alive.current) setPass(p)
  }
  const load = () =>
    request<Configuration>('chain/config')
      .then((c) => {
        if (alive.current) setConfig(c)
      })
      .catch(failure)
  useEffect(() => {
    alive.current = true
    const stop = watchWallets(setOptions)
    void load()
    return () => {
      alive.current = false
      stop()
    }
  }, [])
  useEffect(() => {
    setPass(empty)
    if (manifest && authenticated) void refresh().catch(failure)
  }, [address, token, manifest])
  async function enter(opt: WalletOption) {
    if (!config || busy) return
    setBusy(true)
    progress(t('钱包签名登录中 · 不会发起付款', 'Signing in · no payment'))
    try {
      const jwt = await siwe(opt.provider, config.network)
      await onLogin(jwt)
      progress(t('签名成功', 'Signed in'))
    } catch (e) {
      failure(e)
    } finally {
      setBusy(false)
    }
  }
  async function run(fn: Job) {
    if (busy || !config || !address || !token) return
    setBusy(true)
    progress(t('正在读取合约', 'Reading contracts'))
    try {
      const w = await wallet(address, config, progress, en)
      await fn(w)
    } catch (e) {
      failure(e)
    } finally {
      if (alive.current) setBusy(false)
    }
  }
  function action(label: string, fn: Job, disabled = false, main = false) {
    return (
      <button
        type="button"
        disabled={busy || disabled}
        className={main ? 'sr-chain-primary' : ''}
        onClick={() => void run(fn)}
      >
        {label}
      </button>
    )
  }
  function field(
    title: string,
    value: string,
    change: (v: string) => void,
    mode: 'numeric' | 'text' | 'decimal' = 'numeric',
  ) {
    return (
      <label>
        <span>{title}</span>
        <input inputMode={mode} maxLength={120} value={value} onChange={(e) => change(e.target.value.trim())} />
      </label>
    )
  }
  function amount() {
    if (!unit || !/^\d{1,30}(\.\d+)?$/.test(price)) throw Error('请输入正数价格 / Enter a price')
    const value = parseUnits(price, unit.decimals)
    if (value < 200n) throw Error('金额不足 200 个最小单位 / Minimum 200 atomic units')
    return value
  }
  function pretty(c: CurrencyInfo | undefined, v: bigint | string) {
    if (!c) throw Error('不支持此代币 / Unsupported token')
    return formatUnits(v, c.decimals) + ' ' + c.symbol
  }
  const idCheck = (val: string) => {
    if (!/^[1-9]\d{0,77}$/.test(val)) throw Error('编号无效 / Invalid ID')
    return val
  }
  const selected = pass.monkeys.find((m) => m.id === mid)
  const tokenCode = (val: string) => <code title={val}>{val}</code>
  const currencyPicker = (
    <label>
      <span>{t('结算币种', 'Asset')}</span>
      <select value={currency} onChange={(e) => setCurrency(e.target.value)}>
        {manifest?.currencies.map((c) => (
          <option key={c.symbol}>{c.symbol}</option>
        ))}
      </select>
    </label>
  )
  const priceFields = (
    <div className="sr-chain-flex">
      {currencyPicker}
      {field(t('总价', 'Total'), price, setPrice, 'decimal')}
    </div>
  )
  const tabs: Record<string, string> = {
    NFT: t('招募与融合', 'Summon & fuse'),
    chip: t('蓝图', 'Chips'),
    market: t('订单', 'Orders'),
    ore: t('晶矿交割', 'Crystal'),
    bounty: t('悬赏', 'Bounty'),
    season: t('周结算', 'Weekly'),
    income: t('收益', 'Income'),
  }
  if (admin) tabs.manage = t('紧急暂停', 'Emergency')
  function section(children: ReactNode) {
    return <div className="sr-chain-group">{children}</div>
  }
  function inspectListing(l: Listing, bounty: boolean) {
    return (
      <button
        type="button"
        key={l.num}
        onClick={() => {
          if (bounty) setBid(l.num)
          else setOrder(l.num)
          if (l.lot) setLot(l.lot)
          setInfo([l.title, l.owner, l.cost, l.lot || ''])
          progress(t('已选中 #', 'Selected #') + l.num)
        }}
      >
        <b>#{l.num}</b> {trim(l.title)} · {l.cost} · {l.closed ? t('已结束', 'Closed') : t('可用', 'Open')}
      </button>
    )
  }
  async function find(w: Wallet, bounty: boolean, number?: string) {
    const c = w.contract(bounty ? 'BountyEscrow' : 'SignalMarketplace')
    const end = BigInt(bounty ? await c.nextBounty() : await c.nextOrder())
    const list: Listing[] = []
    if (number && BigInt(idCheck(number)) > end) throw Error('不存在的编号 / Unknown ID')
    const first = number ? BigInt(number) : end
    for (let i = first; i > 0n && i > first - (number ? 1n : 8n); i--) {
      const d = bounty ? await c.rewards(i) : await c.orders(i)
      const asset = byToken(d.currency)
      const qty = bounty ? d.amount : d.price
      const title = bounty
        ? d.target
        : d.monkey
          ? 'NFT ' + d.monkey.toString()
          : String((await c.lots(d.lot)).amount) + ' ' + t('晶矿', 'Crystal')
      list.push({
        num: i.toString(),
        owner: bounty ? d.issuer : d.seller,
        title,
        asset: d.currency,
        cost: pretty(asset, qty),
        closed: bounty ? d.recipient !== ZeroAddress || Number(d.ends) * 1000 <= Date.now() : !d.open,
        lot: !bounty && d.lot !== ZeroHash ? d.lot : undefined,
      })
    }
    if (bounty) setWarrants(list)
    else setOrders(list)
    progress(
      list.length
        ? t('已更新，选择一项查看详情', 'Updated · select a row for details')
        : t('尚无记录', 'No entries yet'),
    )
  }
  async function pack(w: Wallet, release: boolean, existing = false) {
    const lotId = existing ? lot : hexlify(randomBytes(32))
    const qty = existing ? pass.lots.find((x) => x.lotId === lotId)?.amount : Number(quantity)
    if (!qty || !Number.isSafeInteger(qty) || qty < 1 || qty > 1000000)
      throw Error('请选择有效矿包 / Choose a valid lot')
    const cost = release ? 0n : amount()
    const { permit } = await call<{ permit: unknown }>('crystal', { lotId, amount: qty })
    setLot(lotId)
    await refresh()
    await w.tx('SignalMarketplace', 'listCrystal', [lotId, qty, unit!.address, cost, permit])
  }
  async function payout(w: Wallet, kind: 'guild' | 'prizes') {
    const result = await call<Seal>('reward', { kind, season: Number(season), currency })
    if (result.permit)
      await w.tx(result.name, 'finalize', [result.season, result.token, result.root, result.permit])
    if (result.amount === '0') {
      setStatus(t('本周没有你的份额', 'No allocation for this week'))
      return
    }
    if (await w.contract(result.name).claimed(result.season, result.token, address)) {
      setStatus(t('已领取', 'Already claimed'))
      return
    }
    await w.tx(result.name, 'claim', [result.season, result.token, result.amount, result.proof])
  }
  const withdrawal = (n: ContractName) =>
    action(
      n === 'SignalMarketplace'
        ? t('提取卖款', 'Withdraw sales')
        : n === 'SignalLandNFT'
          ? t('提取土地收入', 'Withdraw land')
          : t('提取版税', 'Withdraw royalties'),
      (w) => w.tx(n, n === 'SignalLandNFT' ? 'withdraw(address)' : 'withdraw', [unit!.address]),
    )
  return (
    <section className="sr-chain" aria-label="X Layer">
      <div className="sr-chain-head">
        <b>
          ◈ {network.name} · {network.chainId}
        </b>
        <span>{address ? trim(address) : 'SIWE'}</span>
      </div>
      <div className="sr-chain-flex">
        {options.map((opt, i) => (
          <button
            type="button"
            key={i}
            disabled={busy || !config}
            onClick={() => void enter(opt)}
            className={opt.okx ? 'sr-chain-primary' : ''}
          >
            {opt.okx ? '★ ' : ''}
            {opt.name} · {t('签名登录', 'Sign in')}
          </button>
        ))}
        {!options.length && (
          <>
            <a target="_blank" rel="noopener noreferrer" href="https://web3.okx.com/download">
              OKX Wallet ↗
            </a>
            <span>
              {t(
                '请在钱包浏览器打开，或安装扩展后刷新',
                'Open in a wallet browser or install a wallet extension and refresh',
              )}
            </span>
          </>
        )}
      </div>
      {!config && (
        <button type="button" onClick={() => void load()}>
          {t('重读网络配置', 'Reload network')}
        </button>
      )}
      {config && !manifest && (
        <small>
          {t(
            '尚未部署合约。签名仅登录正式账户，资金操作关闭。',
            'No deployed contracts. SIWE signs in to a separate account. Payments disabled.',
          )}
        </small>
      )}
      {(status || link) && (
        <div role="status" aria-live="polite" className="sr-chain-notice">
          {status}{' '}
          {link && (
            <a href={link} target="_blank" rel="noopener noreferrer">
              OKLink ↗
            </a>
          )}
        </div>
      )}
      {authenticated && manifest && (
        <>
          <div className="sr-chain-tabs">
            {Object.entries(tabs).map(([id, name]) => (
              <button
                key={id}
                type="button"
                aria-pressed={id === tab}
                onClick={() => {
                  setTab(id)
                  setInfo([])
                }}
              >
                {name}
              </button>
            ))}
          </div>
          <small>
            {t(
              '链上操作需钱包逐笔签名，涉及真实资产。交易前检查网络、金额和授权。',
              'Check network, payment and approvals. Each transaction requires wallet confirmation.',
            )}
          </small>
          {tab === 'NFT' && (
            <>
              {section(
                <>
                  <label>
                    {t('已招募角色', 'Recruits')}
                    <select
                      value={mid}
                      onChange={(e) => {
                        setMid(e.target.value)
                        setKeep(pass.monkeys.find((m) => m.id === e.target.value)?.tokenId || '')
                      }}
                    >
                      <option value="">{t('选择角色', 'Select recruit')}</option>
                      {pass.monkeys.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.family} · {m.rarity} · ★{m.stars} · {trim(m.id)}
                        </option>
                      ))}
                    </select>
                  </label>
                  {selected && tokenCode(selected.tokenId)}
                  <small>
                    {t(
                      '每只游戏角色仅能发行一次独立远征版。链上融合只消耗链上资产。',
                      'One independent NFT per recruit. Fusion consumes only on-chain assets.',
                    )}
                  </small>
                  {action(
                    t('铸造远征版', 'Mint expedition edition'),
                    async (w) =>
                      w.tx(
                        'SignalMonkeyNFT',
                        'summon',
                        (await call<{ args: unknown[] }>('summon', { id: mid })).args,
                      ),
                    !mid,
                    true,
                  )}
                  {action(t('刷新角色和芯片', 'Reload passport'), async () => {
                    await refresh()
                    progress(t('已刷新', 'Refreshed'))
                  })}
                </>,
              )}
              {section(
                <>
                  {field(t('保留的 NFT 编号', 'Keep NFT'), keep, setKeep)}
                  {field(t('销毁的同星 NFT 编号', 'Burn same-star NFT'), burn, setBurn)}
                  {action(
                    t('核对持有人和星级', 'Check holder & stars'),
                    async (w) => {
                      const nft = w.contract('SignalMonkeyNFT'),
                        lines: string[] = []
                      for (const n of [keep, burn].filter(Boolean))
                        lines.push(
                          '#' +
                            trim(n) +
                            ' · ' +
                            (await nft.ownerOf(idCheck(n))) +
                            ' · ★' +
                            (await nft.genes(n)).stars,
                        )
                      setInfo(lines)
                      progress(t('已读取链上状态', 'On-chain state loaded'))
                    },
                    !keep,
                  )}
                  {action(
                    t('永久销毁副猴并融合', 'Burn secondary & fuse'),
                    (w) => w.tx('SignalMonkeyNFT', 'fuse', [idCheck(keep), idCheck(burn)]),
                    !keep || !burn || keep === burn,
                  )}
                </>,
              )}
            </>
          )}
          {tab === 'chip' && (
            <>
              {section(
                <>
                  <label>
                    {t('我的原创网表', 'My original chips')}
                    <select
                      value={cid}
                      onChange={(e) => {
                        setCid(e.target.value)
                        setHash(pass.chips.find((c) => c.id === e.target.value)?.hash || '')
                      }}
                    >
                      <option value="">{t('选择已流片芯片', 'Select chip')}</option>
                      {pass.chips.map((c) => (
                        <option key={c.id} value={c.id}>
                          {trim(c.hash)} · {c.gates} gates
                        </option>
                      ))}
                    </select>
                  </label>
                  {priceFields}
                  <small>
                    {t(
                      '单次授权 7 天，作者 10%，交易税 4%，剩余 86% 进赛季池。未绑定官方电路时锚定编号为 0。',
                      '7 days · 10% royalty · 4% tax · 86% season fund. Circuit ID 0 means unbound.',
                    )}
                  </small>
                  {action(
                    t('登记哈希与定价', 'Register hash and price'),
                    async (w) => {
                      const r = await call<{
                        hash: string
                        gates: number
                        circuitId: number
                        permit: unknown
                      }>('register', { id: cid })
                      await w.tx('TapeChipRegistry', 'register', [
                        r.hash,
                        r.gates,
                        r.circuitId,
                        unit!.address,
                        amount(),
                        r.permit,
                      ])
                    },
                    !cid || !price,
                    true,
                  )}
                </>,
              )}
              {section(
                <>
                  {field('TAPNET/1 SHA-256', hash, setHash, 'text')}
                  {action(
                    t('核对租金', 'Read rent'),
                    async (w) => {
                      const d = await w.contract('TapeChipRegistry').designs(hash)
                      if (d.author === ZeroAddress) throw Error('尚未登记 / Not registered')
                      setInfo([d.author, pretty(byToken(d.currency), d.fee), d.gates + ' gates'])
                      progress(t('已核对蓝图', 'Design loaded'))
                    },
                    !hash,
                  )}
                  {action(
                    t('租用七天', 'Rent for a week'),
                    async (w) => {
                      const d = await w.contract('TapeChipRegistry').designs(hash)
                      if (d.author === ZeroAddress) throw Error('尚未登记 / Not registered')
                      return w.pay('TapeChipRegistry', 'rent', [hash], d.currency, d.fee)
                    },
                    !hash,
                  )}
                  {action(
                    t('同步已确认授权至游戏', 'Sync confirmed licence'),
                    async () => {
                      const r = await call<{ expires: number }>('license', { hash })
                      progress(t('已同步，到期时间 ', 'Synced until ') + new Date(r.expires).toLocaleString())
                    },
                    !hash,
                  )}
                </>,
              )}
            </>
          )}
          {tab === 'market' && (
            <>
              {section(
                <>
                  {field(t('挂牌 NFT 编号', 'NFT ID'), keep, setKeep)}
                  {priceFields}
                  {action(
                    t('授权单只并托管挂牌', 'Approve one NFT & list'),
                    async (w) => {
                      const n = idCheck(keep),
                        cost = amount(),
                        to = manifest.contracts.SignalMarketplace.address
                      if ((await w.contract('SignalMonkeyNFT').getApproved(n)) !== to)
                        await w.tx('SignalMonkeyNFT', 'approve', [to, n])
                      return w.tx('SignalMarketplace', 'list', [n, unit!.address, cost])
                    },
                    !keep || !price,
                    true,
                  )}
                  {action(
                    t('撤回未使用授权', 'Revoke unused approval'),
                    (w) => w.tx('SignalMonkeyNFT', 'approve', [ZeroAddress, idCheck(keep)]),
                    !keep,
                  )}
                </>,
              )}
              {section(
                <>
                  {field(t('订单编号', 'Order ID'), order, setOrder)}
                  {action(t('最近八单', 'Latest 8 orders'), (w) => find(w, false))}
                  {action(t('查单', 'Find order'), (w) => find(w, false, order), !order)}
                  {orders.map((l) => inspectListing(l, false))}
                  {action(
                    t('购买', 'Buy'),
                    async (w) => {
                      const n = idCheck(order),
                        d = await w.contract('SignalMarketplace').orders(n)
                      if (!d.open) throw Error('订单已关闭 / Order closed')
                      if (d.lot !== ZeroHash) setLot(d.lot)
                      return w.pay('SignalMarketplace', 'buy', [n], d.currency, d.price)
                    },
                    !order,
                    true,
                  )}
                  {action(
                    t('撤单', 'Cancel listing'),
                    (w) => w.tx('SignalMarketplace', 'cancel', [idCheck(order)]),
                    !order,
                  )}
                </>,
              )}
            </>
          )}
          {tab === 'ore' && (
            <>
              {section(
                <>
                  {field(t('打包晶矿数量', 'Crystal quantity'), quantity, setQuantity)}
                  {priceFields}
                  <small>
                    {t(
                      '先锁定游戏晶矿，随后签署链上订单。若取消签名，从下方恢复或链上解锁再取回。',
                      'Game crystals are reserved first. Resume any unsent order or unlock and redeem it below.',
                    )}
                  </small>
                  {action(t('锁定并挂牌', 'Lock and list'), (w) => pack(w, false), !quantity || !price, true)}
                </>,
              )}
              {section(
                <>
                  {action(t('刷新锁仓', 'Refresh lots'), async () => {
                    await refresh()
                    progress(t('锁仓已更新', 'Lots updated'))
                  })}
                  {pass.lots.map((x) => (
                    <button key={x.lotId} onClick={() => setLot(x.lotId)}>
                      {trim(x.lotId)} · {x.amount}
                    </button>
                  ))}
                  {field(t('矿包编号', 'Lot ID'), lot, setLot, 'text')}
                  {action(t('恢复挂牌', 'Resume listing'), (w) => pack(w, false, true), !lot || !price)}
                  {action(t('解锁未发布矿包', 'Unlock unposted lot'), (w) => pack(w, true, true), !lot)}
                  {action(
                    t('确认并取回游戏晶矿', 'Redeem confirmed delivery'),
                    async () => {
                      const r = await call<{ qty: number }>('deliver', { lotId: lot })
                      await refresh()
                      progress(t('交割数量 ', 'Delivered ') + r.qty)
                    },
                    !lot,
                    true,
                  )}
                </>,
              )}
            </>
          )}
          {tab === 'bounty' && (
            <>
              {section(
                <>
                  {field(t('目标钱包', 'Target wallet'), target, setTarget, 'text')}
                  {priceFields}
                  {action(
                    t('托管七天悬赏', 'Post 7-day bounty'),
                    (w) =>
                      w.pay(
                        'BountyEscrow',
                        'post',
                        [getAddress(target), unit!.address, amount()],
                        unit!.address,
                        amount(),
                      ),
                    !target || !price,
                    true,
                  )}
                </>,
              )}
              {section(
                <>
                  {field(t('悬赏编号', 'Bounty ID'), bid, setBid)}
                  {action(t('最近八单', 'Latest 8'), (w) => find(w, true))}
                  {action(t('查看悬赏', 'Find bounty'), (w) => find(w, true, bid), !bid)}
                  {warrants.map((l) => inspectListing(l, true))}
                  {action(
                    t('核验击杀并领赏', 'Verify kill & collect'),
                    async (w) =>
                      w.tx(
                        'BountyEscrow',
                        'collect',
                        (await call<{ args: unknown[] }>('bounty', { id: bid })).args,
                      ),
                    !bid,
                    true,
                  )}
                  {action(
                    t('到期退款', 'Refund expired bounty'),
                    (w) => w.tx('BountyEscrow', 'refund', [idCheck(bid)]),
                    !bid,
                  )}
                </>,
              )}
            </>
          )}
          {tab === 'season' &&
            section(
              <>
                {currencyPicker}
                {field(t('周赛季编号', 'Week number'), season, setSeason)}
                <small>
                  {t(
                    '按周四 UTC 结算，首笔领取需先提交服务端签名的 Merkle 根。',
                    'Settles Thursdays UTC. First claimant submits a signed Merkle root before claiming.',
                  )}
                </small>
                {action(t('领取赛季奖金', 'Claim prize'), (w) => payout(w, 'prizes'))}
                {action(t('领取公会分红', 'Claim guild share'), (w) => payout(w, 'guild'))}
              </>,
            )}
          {tab === 'income' &&
            section(
              <>
                {currencyPicker}
                {action(t('查询余额和奖池', 'Check balances & pools'), async (w) => {
                  const lines: string[] = []
                  for (const n of ['SignalMarketplace', 'TapeChipRegistry', 'SignalLandNFT'] as const) {
                    const c = w.contract(n)
                    lines.push(
                      n +
                        ' · ' +
                        pretty(unit, await c.credits(unit!.address, address)) +
                        ' · ' +
                        t('交易税 ', 'Tax ') +
                        pretty(unit, await c.totalFees(unit!.address)),
                    )
                  }
                  for (const n of ['SeasonPrizeVault', 'GuildSiegeTreasury'] as const) {
                    const v = w.contract(n),
                      s = await v.currentSeason()
                    lines.push(n + ' #' + s + ' · ' + pretty(unit, (await v.rounds(s, unit!.address)).total))
                  }
                  setInfo(lines)
                  progress(t('链上余额已更新', 'Refreshed'))
                })}
                {withdrawal('SignalMarketplace')}
                {withdrawal('TapeChipRegistry')}
                {withdrawal('SignalLandNFT')}
              </>,
            )}
          {tab === 'manage' &&
            admin &&
            section(
              <>
                <select value={which} onChange={(e) => setWhich(e.target.value as ContractName)}>
                  {CONTRACTS.map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
                <small>
                  {t(
                    '仅合约所有者可执行。多签必须通过所有者多签发起。',
                    'Owner only. Multisig owners must submit through their multisig.',
                  )}
                </small>
                {action(t('查询状态', 'Status'), async (w) => {
                  const x = w.contract(which)
                  setInfo([
                    which,
                    await x.owner(),
                    (await x.paused()) ? t('已暂停', 'Paused') : t('运行中', 'Live'),
                  ])
                  progress(t('已读取', 'Loaded'))
                })}
                {action(t('紧急暂停', 'Pause'), (w) => w.tx(which, 'pause', []))}
                {action(t('恢复', 'Resume'), (w) => w.tx(which, 'unpause', []))}
              </>,
            )}
          {info.length > 0 && (
            <output>
              {info.filter(Boolean).map((line, i) => (
                <div key={i}>{line}</div>
              ))}
            </output>
          )}
        </>
      )}
    </section>
  )
}
