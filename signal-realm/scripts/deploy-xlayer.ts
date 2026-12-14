import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { config } from 'dotenv'
import {
  Contract,
  ContractFactory,
  JsonRpcProvider,
  Wallet,
  ZeroAddress,
  getAddress,
  keccak256,
  type Signer,
} from 'ethers'
import {
  CONTRACTS,
  DEPLOYMENT_FILENAME,
  ERC20_READ,
  NETWORKS,
  networkFrom,
  type Deployment,
  type ContractName,
  type XNetwork,
} from '../shared/chain.ts'

type Options = {
  net: XNetwork
  user: Signer
  signer: string
  treasury: string
  uri: string
  assets: Partial<Record<'BEM' | 'USDT', string>>
  confirmations?: number
  nominatedOwner?: string
  output?: string
  local?: boolean
}
const publicAddress = (x: string | undefined, label: string) => {
  const addr = getAddress(x || ZeroAddress)
  if (addr === ZeroAddress) throw Error('Missing ' + label)
  return addr
}
function atomicWrite(file: string, value: unknown) {
  const tmp = file + '.next'
  writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n', { flag: 'wx' })
  renameSync(tmp, file)
}
function artifact(name: ContractName) {
  return JSON.parse(readFileSync(resolve('contracts/artifacts/src/' + name + '.sol/' + name + '.json'), 'utf8'))
}
export async function deploy(opts: Options) {
  const { net, user } = opts
  if (!user.provider) throw Error('A connected signer is required')
  const provider = user.provider
  const chainId = Number((await provider.getNetwork()).chainId)
  if (chainId !== (opts.local ? 31337 : NETWORKS[net].chainId)) throw Error('RPC chain ID mismatch')
  const owner = await user.getAddress()
  const signer = publicAddress(opts.signer, 'TRANSACTION_SIGNER_KEY')
  const treasury = publicAddress(opts.treasury, 'TREASURY_ADDRESS')
  if (owner === signer) throw Error('Authority and deployer must be distinct')
  const approvals = opts.confirmations ?? 1
  const output = opts.output
  const nomination = opts.nominatedOwner ? publicAddress(opts.nominatedOwner, 'MULTISIG_OWNER') : undefined
  if (nomination === signer) throw Error('Owner and signer must be distinct')
  if (!Number.isSafeInteger(approvals) || approvals < 1 || approvals > 128)
    throw Error('Invalid XLAYER_CONFIRMATIONS')
  const out: Deployment = {
    network: net,
    chainId,
    contracts: {} as Deployment['contracts'],
    currencies: [{ symbol: 'OKB', address: ZeroAddress, decimals: 18 }],
    signer,
    treasury,
  }
  for (const symbol of ['BEM', 'USDT'] as const) {
    const value = opts.assets[symbol]
    if (!value) continue
    const address = publicAddress(value, symbol + '_ADDRESS')
    if (out.currencies.some((x) => x.address === address) || (await provider.getCode(address)) === '0x')
      throw Error('Invalid ' + symbol + ' contract')
    const decimals = Number(await new Contract(address, ERC20_READ, provider).decimals())
    if (decimals < 0 || decimals > 36) throw Error('Unsupported token precision')
    out.currencies.push({ address, symbol, decimals })
  }
  const partial = output + '.partial'
  if (output) {
    if (existsSync(output))
      throw Error('Deployment already exists at ' + output + '; preserve it before another deployment')
    if (existsSync(partial)) {
      const saved = JSON.parse(readFileSync(partial, 'utf8'))
      if (
        saved.owner !== owner ||
        saved.uri !== opts.uri ||
        saved.chainId !== chainId ||
        saved.signer !== signer ||
        saved.treasury !== treasury ||
        JSON.stringify(saved.currencies) !== JSON.stringify(out.currencies)
      )
        throw Error('Pending deployment uses a different environment')
      out.contracts = saved.contracts
    }
  }
  const live = {} as Record<ContractName, Contract>
  const address = (name: ContractName) => out.contracts[name].address
  for (const name of CONTRACTS) {
    const a = artifact(name)
    const args: unknown[] = []
    if (name === 'SignalMonkeyNFT') args.push(opts.uri)
    if (name === 'SignalMarketplace' || name === 'TapeChipRegistry' || name === 'SignalLandNFT')
      args.push(address('SeasonPrizeVault'), address('GuildSiegeTreasury'))
    if (name === 'SignalMarketplace') args.push(address('SignalMonkeyNFT'))
    if (name === 'SignalLandNFT') args.push(opts.uri.replace('/monkeys/', '/land/'))
    if (!out.contracts[name]) {
      const instance = await new ContractFactory(a.abi, a.bytecode, user).deploy(...args)
      const tx = instance.deploymentTransaction()
      if (!tx) throw Error('No deployment transaction')
      const r = await tx.wait(approvals)
      if (!r?.status) throw Error('Failed to deploy ' + name)
      const addr = await instance.getAddress()
      const code = await provider.getCode(addr)
      if (code === '0x') throw Error('No code at ' + addr)
      out.contracts[name] = { address: addr, abi: a.abi, codeHash: keccak256(code), block: r.blockNumber }
      if (output) atomicWrite(partial, { ...out, uri: opts.uri, owner })
    }
    if (keccak256(await provider.getCode(address(name))) !== out.contracts[name].codeHash)
      throw Error('Contract changed ' + name)
    live[name] = new Contract(address(name), a.abi, user)
    if ((await live[name].owner()) !== owner) throw Error('Deployer no longer owns ' + name)
    console.info(name, address(name))
  }
  async function send(call: Promise<{ wait: (n: number) => Promise<{ status: number | null } | null> }>) {
    if (!(await (await call).wait(approvals))?.status) throw Error('Role assignment failed')
  }
  for (const name of CONTRACTS) {
    const x = live[name]
    if ((await x.signer()) !== signer) await send(x.setSigner(signer))
    if (name === 'SignalMonkeyNFT') {
      if (!(await x.minters(signer))) await send(x.setMinter(signer, true))
    } else {
      for (const asset of out.currencies.slice(1)) {
        if (!(await x.allowed(asset.address))) await send(x.setCurrency(asset.address, true))
      }
    }
    if (name === 'SeasonPrizeVault' || name === 'GuildSiegeTreasury') {
      for (const funder of ['SignalMarketplace', 'TapeChipRegistry', 'SignalLandNFT'] as const) {
        if (!(await x.funders(address(funder)))) await send(x.setFunder(address(funder), true))
      }
    }
    if (name === 'SignalMarketplace' || name === 'TapeChipRegistry' || name === 'SignalLandNFT') {
      if ((await x.treasury()) !== treasury) await send(x.setTreasury(treasury))
    }
  }
  if (nomination && nomination !== owner) {
    for (const x of Object.values(live))
      if ((await x.pendingOwner()) !== nomination) await send(x.transferOwnership(nomination))
    console.info('The nominated multisig must call acceptOwnership() on all seven contracts.')
  }
  if (output) {
    atomicWrite(output, out)
    renameSync(partial, output + '.completed')
    console.info('Manifest ready at', output)
  }
  return out
}

async function main() {
  config({ path: ['.env', '.env.production'], quiet: true })
  const env = process.env
  const net = networkFrom(process.argv[2])
  if (!process.argv[2] || (env.XLAYER_NETWORK && env.XLAYER_NETWORK !== net))
    throw Error('Select one consistent XLAYER_NETWORK')
  const rpc = env['XLAYER_' + net.toUpperCase() + '_RPC'] || NETWORKS[net].rpc
  if (!rpc.startsWith('https://')) throw Error('Set a verified HTTPS RPC endpoint')
  if (!env.DEPLOYER_PRIVATE_KEY || !env.TRANSACTION_SIGNER_KEY) throw Error('Missing deployer or authority key')
  const origin = new URL(env.GAME_URL || '')
  if (origin.protocol !== 'https:' || origin.username || origin.password) throw Error('Use HTTPS GAME_URL')
  const provider = new JsonRpcProvider(rpc)
  try {
    const owner = new Wallet(env.DEPLOYER_PRIVATE_KEY, provider)
    const output = resolve('deployments', DEPLOYMENT_FILENAME(net))
    mkdirSync(resolve('deployments'), { recursive: true })
    await deploy({
      net,
      output,
      user: owner,
      signer: new Wallet(env.TRANSACTION_SIGNER_KEY).address,
      treasury: env.TREASURY_ADDRESS || '',
      assets: { BEM: env.BEM_ADDRESS, USDT: env.USDT_ADDRESS },
      nominatedOwner: env.MULTISIG_OWNER,
      confirmations: Number(env.XLAYER_CONFIRMATIONS || 2),
      uri: origin.origin + '/api/chain/monkeys/',
    })
  } finally {
    provider.destroy()
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch((e) => {
    const label = e?.code || e?.name || 'ERROR'
    // Never echo RPC bodies, private values, or signed transaction payloads.
    console.error(
      'Deployment stopped',
      label,
      e?.code || e?.name !== 'Error' ? 'Check network, credentials and environment.' : e.message,
    )
    process.exitCode = 1
  })
