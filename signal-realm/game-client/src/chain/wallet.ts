import { gameUrl } from '../../../shared/game-path'
import {
  BrowserProvider,
  Contract,
  ZeroAddress,
  getAddress,
  hexlify,
  toUtf8Bytes,
  formatEther,
  type Eip1193Provider,
} from 'ethers'
import {
  ERC20_READ,
  NETWORKS,
  type ContractName,
  type Deployment,
  type XNetwork,
} from '../../../shared/chain.ts'

type Injected = Eip1193Provider & {
  isOkxWallet?: boolean
  isOKExWallet?: boolean
  isMetaMask?: boolean
  providers?: Injected[]
}
export type WalletOption = { name: string; provider: Injected; okx: boolean }
let preferred: Injected | undefined
export interface Configuration {
  network: XNetwork
  manifest: Deployment | null
}
export function watchWallets(changed: (values: WalletOption[]) => void) {
  const w = window as Window & { okxwallet?: Injected; ethereum?: Injected }
  const wallets = new Map<Injected, WalletOption>()
  function add(p?: Injected, name?: string) {
    if (!p || typeof p.request !== 'function' || wallets.has(p)) return
    const okx = !!(p === w.okxwallet || p.isOkxWallet || p.isOKExWallet || name?.toLowerCase().includes('okx'))
    wallets.set(p, {
      name: okx ? 'OKX Wallet' : name?.slice(0, 60) || (p.isMetaMask ? 'MetaMask' : 'Browser wallet'),
      provider: p,
      okx,
    })
    changed([...wallets.values()].sort((a, b) => Number(b.okx) - Number(a.okx)))
  }
  function announce(event: Event) {
    const d = (event as CustomEvent).detail
    add(d?.provider, typeof d?.info?.name === 'string' ? d.info.name : undefined)
  }
  add(w.okxwallet)
  for (const p of w.ethereum?.providers || [w.ethereum]) add(p)
  window.addEventListener('eip6963:announceProvider', announce)
  window.dispatchEvent(new Event('eip6963:requestProvider'))
  return () => window.removeEventListener('eip6963:announceProvider', announce)
}

export async function request<T>(path: string, payload?: unknown, token?: string): Promise<T> {
  const res = await fetch(gameUrl('api/' + path), {
    method: payload === undefined ? 'GET' : 'POST',
    body: payload === undefined ? undefined : JSON.stringify(payload),
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    cache: 'no-store',
    signal: AbortSignal.timeout(20000),
  })
  const data = await res.json()
  if (!res.ok || data.error) throw new Error(data.error || '请求失败 / Request failed')
  return data
}
async function connect(p: Injected, network: XNetwork, ask: boolean) {
  const cfg = NETWORKS[network]
  const target = '0x' + cfg.chainId.toString(16)
  const accounts = await p.request({ method: ask ? 'eth_requestAccounts' : 'eth_accounts' })
  if (!accounts?.[0]) throw Error('请先签名连接钱包 / Sign in first')
  if (Number(await p.request({ method: 'eth_chainId' })) !== cfg.chainId) {
    try {
      await p.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: target }] })
    } catch (e) {
      if (Number((e as { code: number }).code) !== 4902 || !cfg.rpc) throw e
      await p.request({
        method: 'wallet_addEthereumChain',
        params: [
          {
            chainId: target,
            chainName: cfg.name,
            rpcUrls: [cfg.rpc],
            blockExplorerUrls: [cfg.explorer],
            nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 },
          },
        ],
      })
      await p.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: target }] })
    }
  }
  if (Number(await p.request({ method: 'eth_chainId' })) !== cfg.chainId)
    throw Error('钱包链不符 / Wallet chain mismatch')
  return getAddress(accounts[0])
}
export async function siwe(p: Injected, network: XNetwork) {
  const address = await connect(p, network, true)
  const { message } = await request<{ message: string }>('siwe/nonce', { address })
  const cfg = NETWORKS[network]
  if (
    !message.startsWith(
      location.host + ' wants you to sign in with your Ethereum account:\n' + address + '\n',
    ) ||
    !message.includes('\nChain ID: ' + cfg.chainId + '\n') ||
    !message.includes('\nURI: ' + location.origin + '\n')
  )
    throw Error('登录域名或网络不一致 / Check GAME_URL and chain')
  const signature = await p.request({
    method: 'personal_sign',
    params: [hexlify(toUtf8Bytes(message)), address],
  })
  const result = await request<{ token: string }>('siwe/verify', { message, signature })
  preferred = p
  return result.token
}
export function humanError(e: unknown, en = false) {
  const err = e as { code?: unknown; message?: string; info?: { error?: { code?: unknown } } }
  const code = String(err?.info?.error?.code || err?.code || '')
  const t = (a: string, b: string) => (en ? b : a)
  if (code === '4001' || code === 'ACTION_REJECTED') return t('你已取消钱包请求', 'Cancelled in wallet')
  if (code === 'INSUFFICIENT_FUNDS' || /insufficient funds/i.test(err?.message || ''))
    return t('OKB 不足以支付本次交易和 Gas', 'Insufficient OKB for value and gas')
  if (code === 'CALL_EXCEPTION')
    return t(
      '合约拒绝交易，请核对所有权、价格、授权、暂停状态和签名时限',
      'Contract declined. Check ownership, price, approval, pause or expiry.',
    )
  if (code === '4902' || code === 'NETWORK_ERROR')
    return t('请检查 X Layer 网络和 RPC', 'Check X Layer network and RPC')
  if (err?.message?.includes(' / ') && err.message.length < 220) return err.message
  return t(
    '交易未确认，请核对输入、账户及网络。已提交的交易请先查浏览器。',
    'Not confirmed. Check input, account and explorer before retrying.',
  )
}
export type Progress = (text: string, url?: string) => void
export async function wallet(address: string, conf: Configuration, progress: Progress, en = false) {
  const manifest = conf.manifest
  if (!manifest) throw Error('未部署合约 / Contracts have not been deployed')
  const cfg = NETWORKS[conf.network]
  if (manifest.chainId !== cfg.chainId) throw Error('合约网络不符 / Manifest chain mismatch')
  const p = preferred
  if (!p) throw Error('请重新签名登录 / Sign in again')
  const connected = await connect(p, conf.network, false)
  if (connected !== getAddress(address))
    throw Error('钱包账户已切换，请重新登录 / Wallet changed, sign in again')
  const provider = new BrowserProvider(p)
  const signer = await provider.getSigner(connected)
  const contract = (name: ContractName) => {
    const def = manifest.contracts[name]
    return new Contract(def.address, def.abi, signer)
  }
  const t = (a: string, b: string) => (en ? b : a)
  async function execute(c: Contract, method: string, args: unknown[], value = 0n) {
    if ((await connect(p!, conf.network, false)) !== connected) throw Error('请重新登录 / Sign in again')
    progress(t('正在估算 Gas', 'Estimating gas'))
    const fn = c.getFunction(method === 'withdraw' && !args.length ? 'withdraw()' : method)
    const fee = await provider.getFeeData()
    const gas = await fn.estimateGas(...args, { value, from: connected })
    const rate = fee.maxFeePerGas ?? fee.gasPrice
    progress(
      t('请在钱包确认', 'Confirm in wallet') +
        ' · ' +
        gas.toString() +
        ' Gas' +
        (rate ? ' ≈ ' + formatEther(gas * rate) + ' OKB' : ''),
    )
    const tx = await fn.send(...args, { value, gasLimit: (gas * 12n) / 10n })
    const url = cfg.explorer + '/tx/' + tx.hash
    progress(t('交易确认中', 'Awaiting confirmation'), url)
    const receipt = await tx.wait(1, 180000)
    if (!receipt?.status) throw Error('交易未成功 / Transaction not confirmed')
    progress(t('交易已确认', 'Confirmed'), url)
    return { url, hash: tx.hash as string }
  }
  async function tx(name: ContractName, method: string, args: unknown[], value = 0n) {
    return execute(contract(name), method, args, value)
  }
  async function pay(name: ContractName, method: string, args: unknown[], token: string, price: bigint) {
    if (token === ZeroAddress) return tx(name, method, args, price)
    if (!manifest!.currencies.some((x) => getAddress(x.address) === getAddress(token)))
      throw Error('未知币种 / Unknown token')
    const erc = new Contract(token, ERC20_READ, signer)
    const to = manifest!.contracts[name].address
    const amount = await erc.allowance(connected, to)
    if (amount < price) {
      if (amount > 0n) await execute(erc, 'approve', [to, 0n])
      await execute(erc, 'approve', [to, price])
    }
    return tx(name, method, args)
  }
  return { contract, tx, pay, provider }
}
