/** A disposable, in-process chain using Hardhat's generated signers. No private keys or external RPC. */
import assert from 'node:assert/strict'
import { resolve, join } from 'node:path'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { once } from 'node:events'
import express from 'express'
import { Contract, ZeroAddress, id, sha256, hexlify, randomBytes, parseEther } from 'ethers'
import { deploy } from '../scripts/deploy-xlayer.ts'
import { quoteWallets, priceFromRound } from '../game-server/src/quotes.ts'
import { mountChain, allocation } from '../game-server/src/chain.ts'
import { readLands, readLandIncome, verifyLandService } from '../game-server/src/chain-land.ts'
import { CONTRACTS, type ChainFacts } from '../shared/chain.ts'

async function main() {
  process.env.HARDHAT_CONFIG = resolve('contracts/hardhat.config.cjs')
  process.env.GAME_URL = 'https://localhost'
  process.env.XLAYER_NETWORK = 'testnet'
  const hardhat = require('hardhat')
  const [owner, authority, a, b, c] = await hardhat.ethers.getSigners()
  const provider = hardhat.ethers.provider
  const output = join(mkdtempSync(join(tmpdir(), 'signal-realm-local-')), 'local.json')
  const manifest = await deploy({
    net: 'testnet',
    user: owner,
    signer: authority.address,
    treasury: c.address,
    uri: 'https://localhost/api/chain/monkeys/',
    output,
    local: true,
    assets: {},
  })
  assert.deepEqual(JSON.parse(readFileSync(output, 'utf8')), manifest)
  const contract = (name: (typeof CONTRACTS)[number], actor = a) =>
    new Contract(manifest.contracts[name].address, manifest.contracts[name].abi, actor)
  for (const name of CONTRACTS) {
    assert.equal(await contract(name).signer(), authority.address)
    assert((await provider.getCode(manifest.contracts[name].address)).length > 10)
  }
  const alice = a.address.toLowerCase(),
    bob = b.address.toLowerCase()
  const hash = sha256(randomBytes(64))
  const info: ChainFacts = {
    id: alice,
    monkeys: [
      { id: 'summon001', art: 1, family: 'NAND', rarity: 'SR', stars: 3, trait: 'Quartz', mutant: false },
    ],
    chips: [{ id: 'test', hash, author: alice, gates: 31 }],
    ledger: [],
  }
  info.monkeys.push({ ...info.monkeys[0], id: 'free', starter: true })
  const app = express()
  app.use(express.json())
  const lots = new Map<string, number>()
  const delivered = new Set<string>()
  const licenses: string[] = []
  mountChain(
    app,
    async (req) => {
      const who = req.get('X-Test-Wallet')
      return who === alice || who === bob ? who : undefined
    },
    async (address) => (address === alice ? info : { id: address, monkeys: [], chips: [], ledger: [] }),
    undefined,
    {
      async list() {
        return [...lots].map(([lotId, amount]) => ({ lotId, amount }))
      },
      async lock(who, key, qty) {
        assert.equal(who, alice)
        lots.set(key, qty)
      },
      async deliver(who, amount, receipt) {
        assert.equal(who, bob)
        assert.equal(amount, 53)
        delivered.add(receipt)
      },
      async license(renter, author, hashValue, expiry) {
        assert.equal(renter, bob)
        assert.equal(author, alice)
        assert(expiry > Date.now())
        licenses.push(hashValue)
      },
    },
    { manifest, provider, signer: authority, confirmations: 1 },
  )
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const bound = server.address()
  assert(bound && typeof bound === 'object')
  const url = 'http://127.0.0.1:' + bound.port + '/api/chain/'
  const post = async (path: string, body: unknown, who = alice, status = 200) => {
    const res = await fetch(url + path, {
      method: 'POST',
      headers: { 'X-Test-Wallet': who, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const data = await res.json()
    assert.equal(res.status, status, JSON.stringify(data))
    return data
  }
  try {
    assert.equal((await (await fetch(url + 'config')).json()).manifest.chainId, 31337)
    await post('summon', { id: 'summon001' }, 'guest', 401)
    await post('summon', { id: 'summon001' }, bob, 409)
    await post('summon', { id: 'free' }, alice, 409)
    const card = await post('summon', { id: 'summon001' })
    await (await contract('SignalMonkeyNFT').summon(...card.args)).wait()
    const metadata = await fetch(url + 'monkeys/' + card.args[0])
    assert.equal(metadata.status, 200)
    await post('summon', { id: 'summon001' }, alice, 409)
    const reg = await post('register', { id: 'test' })
    await (await contract('TapeChipRegistry').register(hash, 31, 0, ZeroAddress, 10000, reg.permit)).wait()
    await (await contract('TapeChipRegistry', b).rent(hash, { value: 10000 })).wait()
    await post('license', { hash }, bob)
    assert.equal(licenses[0], hash)
    const lotId = hexlify(randomBytes(32))
    const pack = await post('crystal', { lotId, amount: 53 })
    await (await contract('SignalMarketplace').listCrystal(lotId, 53, ZeroAddress, 10000, pack.permit)).wait()
    await post('deliver', { lotId }, bob, 409)
    await (await contract('SignalMarketplace', b).buy(1, { value: 10000 })).wait()
    await post('deliver', { lotId }, alice, 409)
    await post('deliver', { lotId }, bob)
    await post('deliver', { lotId }, bob)
    assert.equal(delivered.size, 1)
    delete process.env.XLAYER_OKB_FEED
    const absent = await quoteWallets([alice])
    assert.equal(absent.rates.OKB, 0)
    assert.equal(absent.balances[alice], undefined)
    assert.equal(priceFromRound(125000000n, 8, 1000, 1100, 101, 1n, 1n), 1.25)
    assert.equal(priceFromRound(125000000n, 8, 1000, 1100, 99, 1n, 1n), 0)
    assert.equal(priceFromRound(125000000n, 8, 1000, 1100, 101, 2n, 1n), 0)
    assert.equal(priceFromRound(-1n, 8, 1000, 1100, 101, 2n, 2n), 0)
    const initial = await readLands(Array.from({ length: 128 }, (_, i) => i + 1))
    assert.equal(initial.length, 128)
    await (await contract('SignalLandNFT').buy(1, { value: parseEther('0.03') })).wait()
    assert.equal((await readLands([1]))[0].controller, alice)
    await (await contract('SignalLandNFT').setRate(1, 12)).wait()
    const tx = await contract('SignalLandNFT', b).useService(1, id('repair-123'), 12, { value: 10000 })
    await tx.wait()
    assert.equal(await readLandIncome(alice), '1200')
    const receipt = await verifyLandService(tx.hash, bob, 1, '10000', 'repair-123')
    assert.equal(receipt.wei, '1200')
    await assert.rejects(verifyLandService(tx.hash, alice, 1, '10000', 'repair-123'))
    await assert.rejects(verifyLandService(tx.hash, bob, 1, '10000', 'other'))
    const pool = contract('SeasonPrizeVault')
    const season = Number(await pool.currentSeason())
    const rows = [
      { address: alice, weight: 1 },
      { address: bob, weight: 1 },
      { address: c.address, weight: 1 },
    ]
    const awards = rows.map((x) =>
      allocation(31337, String(pool.target), season, ZeroAddress, 10001n, rows, x.address),
    )
    assert.equal(
      awards.reduce((sum, x) => sum + BigInt(x.amount), 0n),
      10001n,
    )
    assert(awards.every((x) => x.root === awards[0].root))
    console.log(
      'PASS: local deployment, ABI, seven permissions, authenticated permits, chip licence, crystal delivery, 128 plots, receipts and prize conservation',
    )
  } finally {
    server.closeAllConnections()
    server.close()
  }
}
main().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
