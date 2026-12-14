import { configureQuotes } from './quotes.ts'
import { configureLand, readLands } from './chain-land.ts'
import { randomBytes } from 'node:crypto'
import { readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  AbiCoder,
  Contract,
  JsonRpcProvider,
  Wallet,
  ZeroAddress,
  ZeroHash,
  concat,
  getAddress,
  hexlify,
  id,
  isAddress,
  isHexString,
  keccak256,
  type Provider,
  type Signer,
} from 'ethers'
import { type Express, type Request, type Response } from 'express'
import {
  CONTRACTS,
  DEPLOYMENT_FILENAME,
  GENE_TYPE,
  NETWORKS,
  PERMIT_FIELDS,
  networkFrom,
  type ContractName,
  type Deployment,
  type ChainBridge,
  type ChainFacts,
  type ChainHistory,
  type Passport,
} from '../../shared/chain.ts'
import { catalog, rarity } from '../../shared/catalog.ts'
import { FAMILIES } from '../../shared/battle-types.ts'

type Maybe<T> = T | Promise<T>
type Runtime = { manifest: Deployment; signer: Signer; provider: Provider; confirmations: number }
type History = (season: number) => Maybe<ChainHistory | undefined>
const coder = AbiCoder.defaultAbiCoder()
const hash = (types: string[], values: unknown[]) => keccak256(coder.encode(types, values))
const tokenId = (gameId: string) => BigInt(id('Signal Realm / ' + gameId)).toString()
const week = 604800
const addr = (s: string) => getAddress(s).toLowerCase()

class Refused extends Error {}
function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Refused(message)
}
function bytes32(v: unknown) {
  check(isHexString(v, 32) && v !== ZeroHash, '无效编号 / Invalid identifier')
  return v.toLowerCase()
}
function integer(v: unknown) {
  check(
    typeof v === 'string' && /^[1-9]\d{0,77}$/.test(v) && BigInt(v) < 2n ** 256n,
    '无效编号 / Invalid number',
  )
  return BigInt(v)
}
export function allocation(
  chain: number,
  vault: string,
  season: number,
  token: string,
  total: bigint,
  entries: ChainHistory['prizes'],
  address: string,
) {
  // Consolidate duplicate rows, allocate whole atomic units and use the largest
  // remainder method. Sort every tie by address for reproducible independent proofs.
  const weights = new Map<string, bigint>()
  for (const item of entries) {
    if (
      !isAddress(item.address) ||
      item.address === ZeroAddress ||
      !Number.isFinite(item.weight) ||
      item.weight <= 0
    )
      continue
    const key = addr(item.address),
      weight = BigInt(Math.round(item.weight * 1000000))
    if (weight > 0n) weights.set(key, (weights.get(key) ?? 0n) + weight)
  }
  const sum = Array.from(weights.values()).reduce((a, b) => a + b, 0n)
  check(sum > 0n && total > 0n, '本周没有有效奖励 / No eligible payouts')
  const rows = Array.from(weights, ([who, w]) => ({ who, amount: (total * w) / sum, rem: (total * w) % sum }))
  rows.sort((a, b) => (a.rem === b.rem ? a.who.localeCompare(b.who) : a.rem > b.rem ? -1 : 1))
  const extra = total - rows.reduce((s, r) => s + r.amount, 0n)
  for (let i = 0; i < Number(extra); i++) rows[i].amount++
  const payable = rows.filter((x) => x.amount > 0n)
  let index = payable.findIndex((x) => x.who === addr(address))
  const amount = payable[index]?.amount ?? 0n
  let level = payable.map((x) =>
    keccak256(
      hash(
        ['uint256', 'address', 'uint256', 'address', 'address', 'uint256'],
        [chain, vault, season, token, x.who, x.amount],
      ),
    ),
  )
  const proof: string[] = []
  while (level.length > 1) {
    const next: string[] = []
    for (let i = 0; i < level.length; i += 2) {
      const left = level[i],
        right = level[i + 1]
      next.push(right ? keccak256(concat([left, right].sort())) : left)
    }
    if (index >= 0 && level[index ^ 1]) proof.push(level[index ^ 1])
    index = Math.floor(index / 2)
    level = next
  }
  return { root: level[0], proof, amount: amount.toString() }
}

function loadChain(): Runtime | undefined {
  const env = process.env,
    net = networkFrom(env.XLAYER_NETWORK)
  const filepath = resolve('deployments', DEPLOYMENT_FILENAME(net))
  if (!existsSync(filepath)) return
  const manifest = JSON.parse(readFileSync(filepath, 'utf8')) as Deployment
  if (manifest.network !== net || manifest.chainId !== NETWORKS[net].chainId)
    throw Error('Wrong chain manifest')
  const rpc = env['XLAYER_' + net.toUpperCase() + '_RPC'] || NETWORKS[net].rpc
  const confirmations = Number(env.XLAYER_CONFIRMATIONS || 2)
  if (
    !env.TRANSACTION_SIGNER_KEY ||
    !rpc.startsWith('https://') ||
    !Number.isSafeInteger(confirmations) ||
    confirmations < 1 ||
    confirmations > 128
  )
    throw Error('Chain settings required')
  const signer = new Wallet(env.TRANSACTION_SIGNER_KEY)
  if (signer.address !== getAddress(manifest.signer)) throw Error('Incorrect signing key')
  return { manifest, provider: new JsonRpcProvider(rpc), signer, confirmations }
}

export function mountChain(
  app: Express,
  auth: (r: Request) => Maybe<string | undefined>,
  snapshot: (address: string) => Maybe<ChainFacts | undefined>,
  history?: History,
  bridge?: ChainBridge,
  runtime = loadChain(),
) {
  const net = networkFrom(process.env.XLAYER_NETWORK)
  configureQuotes(runtime)
  configureLand(runtime)
  const manifest = runtime?.manifest
  const contracts = {} as Record<ContractName, Contract>
  if (runtime && manifest)
    for (const name of CONTRACTS) {
      const x = manifest.contracts[name]
      contracts[name] = new Contract(x.address, x.abi, runtime.provider)
    }
  const {
    SignalMonkeyNFT: nft,
    SignalMarketplace: market,
    BountyEscrow: bounties,
    TapeChipRegistry: chips,
  } = contracts
  let trustedAt = 0
  let validating: Promise<void> | undefined
  async function ready() {
    check(runtime && manifest, '合约尚未部署 / Contracts have not been deployed')
    if (trustedAt > Date.now() - 60000) return
    validating ??= (async () => {
      const chain = await runtime.provider.getNetwork()
      check(Number(chain.chainId) === manifest.chainId, 'RPC 网络不符 / Network mismatch')
      await Promise.all(
        CONTRACTS.map(async (n) => {
          const target = manifest.contracts[n]
          if (
            keccak256(await runtime.provider.getCode(target.address)) !== target.codeHash ||
            addr(await contracts[n].signer()) !== addr(manifest.signer)
          )
            throw Error('Contract verification failed')
        }),
      )
      trustedAt = Date.now()
    })().finally(() => {
      validating = undefined
    })
    await validating
  }
  function fail(res: Response, e: unknown) {
    res.status(e instanceof Refused ? 409 : 503).json({
      error:
        e instanceof Refused
          ? e.message
          : '链上结果暂不可用，请核对账户、额度和 RPC / Chain request unavailable',
    })
  }
  async function confirmed() {
    if (!runtime) throw Error('Chain unavailable')
    const block = (await runtime.provider.getBlockNumber()) - runtime.confirmations + 1
    check(block >= 0, '等待确认 / Awaiting confirmations')
    return { blockTag: block }
  }
  async function sign(name: ContractName, action: string, account: string, data: string) {
    if (!runtime || !manifest) throw Error('Chain unavailable')
    const nonce = hexlify(randomBytes(32))
    const deadline = Math.floor(Date.now() / 1000) + 300
    const signature = await runtime.signer.signTypedData(
      {
        name: 'SignalRealm',
        version: '1',
        chainId: manifest.chainId,
        verifyingContract: manifest.contracts[name].address,
      },
      { Permit: PERMIT_FIELDS },
      { action: id(action), account, data, nonce, deadline },
    )
    return [nonce, deadline, signature]
  }
  const route = (url: string, fn: (req: Request, address: string) => Maybe<unknown>) => {
    app.post('/api/chain/' + url, async (req, res) => {
      res.set('Cache-Control', 'private, no-store')
      let address: string | undefined
      try {
        address = await auth(req)
      } catch {
        address = undefined
      }
      if (!address || !isAddress(address))
        return void res.status(401).json({ error: '请签名登录 / Sign in with your wallet' })
      try {
        await ready()
        res.json(await fn(req, addr(address)))
      } catch (e) {
        fail(res, e)
      }
    })
  }
  const player = async (address: string) => {
    const p = await snapshot(address)
    check(p && p.id === address, '账户不可用 / Player unavailable')
    return p
  }
  const passport = async (address: string): Promise<Passport> => {
    const p = await player(address)
    return {
      monkeys: p.monkeys.filter((m) => !m.starter).map((m) => ({ ...m, tokenId: tokenId(m.id) })),
      chips: p.chips
        .filter(
          (c) =>
            c.author.toLowerCase() === address &&
            !c.expires &&
            isHexString(c.hash, 32) &&
            c.gates > 0 &&
            c.gates <= 256,
        )
        .map((c) => ({ id: c.id, author: c.author, gates: c.gates, hash: c.hash, netlistHash: c.hash })),
      lots: (await bridge?.list(address)) ?? [],
    }
  }
  app.get('/api/chain/config', (_req, res) => {
    res.set('Cache-Control', 'no-store').json({ network: net, manifest: manifest ?? null })
  })
  app.get('/api/chain/land/:id', async (req, res) => {
    try {
      const index = Number(integer(req.params.id))
      const [plot] = await readLands([index])
      if (!plot.minted) return void res.status(404).json({ error: 'Land not minted' })
      res.json({
        name: 'Signal Realm · ' + index,
        description: 'Signal Land',
        attributes: [
          { trait_type: 'Zone', value: index <= 36 ? 'Commerce' : index <= 116 ? 'Neighborhood' : 'Outpost' },
          { trait_type: 'Layout SHA-256', value: plot.layoutHash },
          { trait_type: 'Service rate (%)', value: plot.fee },
        ],
      })
    } catch (e) {
      fail(res, e)
    }
  })
  app.get('/api/chain/monkeys/:id', async (req, res) => {
    try {
      const tid = integer(req.params.id)
      await ready()
      const gene = await nft.genes(tid)
      if (!gene.stars) return void res.status(404).json({ error: 'Token not found' })
      const art = catalog[Number(gene.art)]
      res.json({
        name: 'Signal Realm · ' + art.name,
        description: 'TapeMonkey Signal Realm · Expedition edition',
        image: new URL(art.image, process.env.GAME_URL).href,
        attributes: [
          ['Family', FAMILIES[Number(gene.family)]],
          ['Rarity', rarity[Number(gene.rarity)]],
          ['Stars', Number(gene.stars)],
          ['Mutant', gene.mutant],
          ['Trait hash', gene.trait],
        ].map(([trait_type, value]) => ({ trait_type, value })),
      })
    } catch (e) {
      fail(res, e)
    }
  })
  route('passport', (_, address) => passport(address))
  route('summon', async (req, address) => {
    const m = (await passport(address)).monkeys.find((m) => m.id === req.body?.id)
    check(m && m.art >= 0 && m.art < 1048, '角色不可用 / Monkey unavailable')
    check(!(await nft.issued(m.tokenId)), '该游戏角色已生成链上版 / Already issued')
    const gene = [
      m.art,
      FAMILIES.indexOf(m.family as (typeof FAMILIES)[number]),
      rarity.indexOf(m.rarity as (typeof rarity)[number]),
      m.stars,
      m.mutant,
      id(m.trait),
    ]
    const permit = await sign(
      'SignalMonkeyNFT',
      'summon',
      address,
      hash(['uint256', GENE_TYPE], [m.tokenId, gene]),
    )
    return { args: [m.tokenId, gene, permit] }
  })
  route('register', async (req, address) => {
    const c = (await passport(address)).chips.find((c) => c.id === req.body?.id)
    check(c, '请选择自己流片的芯片 / Select your own forged chip')
    // A zero anchor indicates a local TAPNET result. Never attest to a fabricated TapeOut circuit.
    const circuitId = 0
    const permit = await sign(
      'TapeChipRegistry',
      'register',
      address,
      hash(['bytes32', 'uint16', 'uint256'], [c.hash, c.gates, circuitId]),
    )
    return { hash: c.hash, gates: c.gates, circuitId, permit }
  })
  route('license', async (req, address) => {
    check(bridge?.license, '租赁服务不可用 / Licence service unavailable')
    const h = bytes32(req.body?.hash)
    const block = await confirmed()
    const [design, expires] = await Promise.all([chips.designs(h, block), chips.expires(h, address, block)])
    const value = Number(expires) * 1000
    check(
      value > Date.now() && design.author !== ZeroAddress,
      '租赁未确认或已到期 / Wait for confirmation or renew',
    )
    await bridge.license(address, addr(design.author), h, value)
    return { expires: value }
  })
  route('crystal', async (req, address) => {
    check(bridge, '晶矿托管不可用 / Crystal escrow unavailable')
    const lot = bytes32(req.body?.lotId),
      qty = req.body?.amount
    check(Number.isSafeInteger(qty) && qty > 0 && qty <= 1000000, '矿石数量应为 1–1,000,000 / Invalid quantity')
    check((await market.lots(lot)).amount === 0n, '此包已经提交 / Lot already posted')
    const permit = await sign('SignalMarketplace', 'crystal', address, hash(['bytes32', 'uint256'], [lot, qty]))
    await bridge.lock(address, lot, qty)
    return { lot, qty, permit }
  })
  route('deliver', async (req, address) => {
    check(bridge && manifest, '交割服务不可用 / Delivery unavailable')
    const lot = bytes32(req.body?.lotId)
    const sale = await market.lots(lot, await confirmed())
    check(
      addr(sale.recipient) === address && sale.amount > 0n,
      '尚未确认交割，请稍后再试 / Retry after confirmation',
    )
    const receipt = [manifest.chainId, addr(manifest.contracts.SignalMarketplace.address), lot].join(':')
    await bridge.deliver(address, Number(sale.amount), receipt)
    return { lot, qty: Number(sale.amount), receipt }
  })
  route('bounty', async (req, address) => {
    const n = integer(req.body?.id)
    const b = await bounties.rewards(n, await confirmed())
    check(
      b.recipient === ZeroAddress && b.issuer !== ZeroAddress && Number(b.ends) > Date.now() / 1000,
      '悬赏无效或已结束 / Closed bounty',
    )
    const p = await player(addr(b.target))
    const kill = p.ledger
      .filter(
        (l) =>
          l.reason === 'kill' &&
          l.by.toLowerCase() === address &&
          Math.floor(l.time / 1000) > Number(b.posted) &&
          l.time <= Date.now(),
      )
      .sort((a, b) => a.time - b.time)[0]
    check(kill, '未找到悬赏发布后的真实击杀 / No eligible kill')
    const battle = id(kill.id),
      time = Math.floor(kill.time / 1000)
    const permitted = await sign(
      'BountyEscrow',
      'kill',
      address,
      hash(['uint256', 'address', 'bytes32', 'uint256'], [n, b.target, battle, time]),
    )
    return { args: [n.toString(), battle, time, permitted] }
  })
  route('reward', async (req, address) => {
    check(history && manifest, '历史结算未开启 / Settlement unavailable')
    const { season, currency, kind } = req.body ?? {}
    check(
      Number.isSafeInteger(season) && season >= 0 && season < Math.floor(Date.now() / 1000 / week),
      '请选择已结束的周 / Select a closed week',
    )
    check(kind === 'guild' || kind === 'prizes', '未知奖池 / Unknown reward type')
    const token = manifest.currencies.find((c) => c.symbol === currency)?.address
    check(token, '不支持的代币 / Unsupported currency')
    const name = kind === 'guild' ? 'GuildSiegeTreasury' : 'SeasonPrizeVault'
    const vault = contracts[name]
    const previous = await history(season)
    check(previous, '未找到冻结的赛季结果 / Season snapshot unavailable')
    const round = await vault.rounds(season, token, await confirmed())
    const tree = allocation(
      manifest.chainId,
      manifest.contracts[name].address,
      season,
      token,
      round.total,
      kind === 'guild' ? previous.guild : previous.prizes,
      address,
    )
    check(round.root === ZeroHash || round.root === tree.root, '公开根与快照不一致 / Settlement mismatch')
    const permit =
      round.root === ZeroHash
        ? await sign(
            name,
            'finalize',
            ZeroAddress,
            hash(['uint256', 'address', 'uint256', 'bytes32'], [season, token, round.total, tree.root]),
          )
        : null
    return { name, season, token, ...tree, permit }
  })
}
