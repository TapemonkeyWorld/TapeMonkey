const assert = require('node:assert/strict')
const { ethers: e, network } = require('hardhat')
const z = e.ZeroAddress
const encode = e.AbiCoder.defaultAbiCoder()
const geneType = 'tuple(uint32 art,uint8 family,uint8 rarity,uint8 stars,bool mutant,bytes32 trait)'
const fields = ['action:bytes32', 'account:address', 'data:bytes32', 'nonce:uint256', 'deadline:uint256'].map(
  (s) => {
    const [name, type] = s.split(':')
    return { name, type }
  },
)
const leaf = (chain, vault, season, token, player, value) =>
  e.keccak256(
    e.keccak256(
      encode.encode(
        ['uint256', 'address', 'uint256', 'address', 'address', 'uint256'],
        [chain, vault, season, token, player, value],
      ),
    ),
  )
const send = async (p) => (await p).wait()
const now = async () => (await e.provider.getBlock('latest')).timestamp
const wait = async (seconds) => {
  await network.provider.send('evm_increaseTime', [seconds])
  await network.provider.send('evm_mine')
}

describe('Signal Realm / local contracts', function () {
  this.timeout(120000)
  let land,
    owner,
    authority,
    a,
    b,
    c,
    monkey,
    market,
    chip,
    prize,
    guild,
    escrow,
    asset,
    list,
    nonce = 1,
    snapshot
  const deploy = async (name, ...args) => {
    const x = await e.deployContract(name, args)
    await x.waitForDeployment()
    return x
  }
  const gene = (stars = 1, art = 0) => [art, 3, 2, stars, false, e.id('Tangerine')]
  async function permit(x, action, account, types, values, n = nonce++, deadline) {
    deadline ??= (await now()) + 180
    const data = e.keccak256(encode.encode(types, values))
    const sig = await authority.signTypedData(
      { name: 'SignalRealm', version: '1', chainId: 31337, verifyingContract: x.target },
      { Permit: fields },
      { action: e.id(action), account, data, nonce: n, deadline },
    )
    return [n, deadline, sig]
  }
  async function mint(id, stars = 1) {
    const g = gene(stars)
    const p = await permit(monkey, 'summon', a.address, ['uint256', geneType], [id, g])
    await send(monkey.connect(a).summon(id, g, p))
  }
  async function listed() {
    await mint(88)
    await send(monkey.connect(a).approve(market.target, 88))
    await send(market.connect(a).list(88, z, 10000))
  }
  before(async () => {
    ;[owner, authority, a, b, c] = await e.getSigners()
    monkey = await deploy('SignalMonkeyNFT', 'https://localhost/api/chain/monkeys/')
    prize = await deploy('SeasonPrizeVault')
    guild = await deploy('GuildSiegeTreasury')
    market = await deploy('SignalMarketplace', prize.target, guild.target, monkey.target)
    chip = await deploy('TapeChipRegistry', prize.target, guild.target)
    escrow = await deploy('BountyEscrow')
    asset = await deploy('TestAsset')
    land = await deploy('SignalLandNFT', prize.target, guild.target, 'https://localhost/api/chain/land/')
    list = [monkey, market, chip, prize, guild, escrow, land]
    for (const x of list) {
      await send(x.setSigner(authority.address))
      if (x !== monkey) await send(x.setCurrency(asset.target, true))
    }
    for (const x of [market, chip, land]) {
      await send(x.setTreasury(c.address))
      for (const v of [prize, guild]) await send(v.setFunder(x.target, true))
    }
    await send(monkey.setMinter(authority.address, true))
    snapshot = await network.provider.send('evm_snapshot')
  })
  beforeEach(async () => {
    await network.provider.send('evm_revert', [snapshot])
    snapshot = await network.provider.send('evm_snapshot')
  })
  it('guards all seven contracts with two-step ownership, signer separation and pause', async () => {
    for (const x of list) {
      await assert.rejects(x.connect(b).pause())
      await assert.rejects(x.connect(b).setSigner(b.address))
      await assert.rejects(x.setSigner(z))
      await send(x.pause())
      assert.equal(await x.paused(), true)
      await send(x.unpause())
      await send(x.transferOwnership(a.address))
      assert.equal(await x.owner(), owner.address)
      await assert.rejects(x.connect(c).acceptOwnership())
      await send(x.connect(a).acceptOwnership())
      assert.equal(await x.owner(), a.address)
      await assert.rejects(x.connect(a).renounceOwnership())
    }
  })
  it('binds mint data, player, expiry, domain and nonce, never reissues a burned ID', async () => {
    const args = ['uint256', geneType],
      g = gene()
    const voucher = await permit(monkey, 'summon', a.address, args, [1, g], 22)
    await assert.rejects(monkey.connect(b).summon(1, g, voucher))
    await assert.rejects(monkey.connect(a).summon(1, gene(3), voucher))
    await assert.rejects(
      monkey.connect(a).summon(1, g, await permit(chip, 'summon', a.address, args, [1, g])),
    )
    await assert.rejects(
      monkey.connect(a).summon(1, g, await permit(monkey, 'summon', a.address, args, [1, g], 19, 1)),
    )
    await send(monkey.connect(a).summon(1, g, voucher))
    assert.equal(await monkey.ownerOf(1), a.address)
    assert.equal((await monkey.genes(1)).family, 3n)
    assert.equal(await monkey.tokenURI(1), 'https://localhost/api/chain/monkeys/1')
    await assert.rejects(
      monkey.connect(a).summon(2, g, await permit(monkey, 'summon', a.address, args, [2, g], 22)),
    )
    await mint(2)
    await mint(3, 2)
    await assert.rejects(monkey.connect(a).fuse(1, 3))
    await assert.rejects(monkey.connect(b).fuse(1, 2))
    await assert.rejects(monkey.connect(a).fuse(1, 1))
    await send(monkey.connect(a).fuse(1, 2))
    assert.equal((await monkey.genes(1)).stars, 2n)
    await assert.rejects(monkey.ownerOf(2))
    await assert.rejects(mint(2))
    await mint(4, 5)
    await mint(5, 5)
    await assert.rejects(monkey.connect(a).fuse(4, 5))
  })
  it('locks NFT and splits OKB exactly 2.5/1/0.5, credit withdrawal is single-use', async () => {
    await listed()
    assert.equal(await monkey.ownerOf(88), market.target)
    await assert.rejects(market.connect(b).cancel(1))
    await assert.rejects(market.connect(b).buy(1, { value: 9999 }))
    await send(market.connect(b).buy(1, { value: 10000 }))
    assert.equal(await monkey.ownerOf(88), b.address)
    assert.equal(await market.totalFees(z), 400n)
    assert.equal(await market.credits(z, a.address), 9600n)
    assert.equal(await market.credits(z, c.address), 50n)
    const s = await prize.currentSeason()
    assert.equal((await prize.rounds(s, z)).total, 250n)
    assert.equal((await guild.rounds(s, z)).total, 100n)
    await assert.rejects(market.connect(b).buy(1, { value: 10000 }))
    await send(market.connect(a).withdraw(z))
    await assert.rejects(market.connect(a).withdraw(z))
  })
  it('emergency pause prevents settlement and cancellation returns escrowed NFT', async () => {
    await listed()
    await send(market.pause())
    await assert.rejects(market.connect(c).buy(1, { value: 10000 }))
    await send(market.unpause())
    await send(market.connect(a).cancel(1))
    assert.equal(await monkey.ownerOf(88), a.address)
    await assert.rejects(market.connect(a).cancel(1))
  })
  it('token settlement, disabled currency, signed crystal escrow and single release', async () => {
    const lot = e.id('sealed'),
      qty = 100
    const p = await permit(market, 'crystal', a.address, ['bytes32', 'uint256'], [lot, qty])
    await assert.rejects(market.connect(a).listCrystal(lot, 101, asset.target, 10000, p))
    await send(market.connect(a).listCrystal(lot, qty, asset.target, 10000, p))
    await send(asset.approve(market.target, 10000))
    await send(market.setCurrency(asset.target, false))
    await assert.rejects(market.buy(1))
    await send(market.setCurrency(asset.target, true))
    await assert.rejects(market.buy(1, { value: 1 }))
    await send(market.buy(1))
    assert.equal((await market.lots(lot)).recipient, owner.address)
    assert.equal(await asset.balanceOf(prize.target), 250n)
    assert.equal(await asset.balanceOf(guild.target), 100n)
    await send(market.connect(a).withdraw(asset.target))
    assert.equal(await asset.balanceOf(a.address), 9600n)
    await assert.rejects(market.connect(a).listCrystal(lot, qty, asset.target, 10000, p))
    const unused = e.id('unused')
    await send(
      market
        .connect(a)
        .listCrystal(
          unused,
          1,
          z,
          0,
          await permit(market, 'crystal', a.address, ['bytes32', 'uint256'], [unused, 1]),
        ),
    )
    assert.equal((await market.lots(unused)).recipient, a.address)
  })
  it('registers an authorized hash, rejects over-budget gates and pays 10% licence royalty', async () => {
    const hash = e.sha256(e.toUtf8Bytes('TAPNET/1'))
    const sig = await permit(chip, 'register', a.address, ['bytes32', 'uint16', 'uint256'], [hash, 256, 132])
    await assert.rejects(chip.connect(a).register(hash, 257, 132, z, 10000, sig))
    await assert.rejects(chip.connect(a).register(hash, 256, 133, z, 10000, sig))
    await send(chip.connect(a).register(hash, 256, 132, z, 10000, sig))
    await assert.rejects(chip.connect(a).register(hash, 256, 132, z, 10000, sig))
    await send(chip.connect(b).rent(hash, { value: 10000 }))
    assert.equal(await chip.credits(z, a.address), 1000n)
    assert.equal(await chip.credits(z, c.address), 50n)
    const t = await chip.expires(hash, b.address)
    assert.equal(t, BigInt((await now()) + 604800))
    await send(chip.connect(b).rent(hash, { value: 10000 }))
    assert.equal(await chip.expires(hash, b.address), t + 604800n)
  })
  it('vault can only seal after the week, verifies sorted Merkle proofs and prevents double claims', async () => {
    await listed()
    await send(market.connect(b).buy(1, { value: 10000 }))
    const s = await prize.currentSeason()
    for (const [v, amt] of [
      [prize, 250],
      [guild, 100],
    ]) {
      const left = leaf(31337, v.target, s, z, a.address, amt - 50)
      const right = leaf(31337, v.target, s, z, b.address, 50)
      const root = e.keccak256(e.concat([left, right].sort()))
      const voucher = await permit(
        v,
        'finalize',
        z,
        ['uint256', 'address', 'uint256', 'bytes32'],
        [s, z, amt, root],
        23,
        (await now()) + 900000,
      )
      if (v === prize) {
        await assert.rejects(v.finalize(s, z, root, voucher))
        await wait(604800)
      }
      await send(v.finalize(s, z, root, voucher))
      await assert.rejects(v.finalize(s, z, root, voucher))
      await assert.rejects(v.connect(c).claim(s, z, amt - 50, [right]))
      await assert.rejects(v.connect(a).claim(s, z, amt - 51, [right]))
      await send(v.connect(a).claim(s, z, amt - 50, [right]))
      await assert.rejects(v.connect(a).claim(s, z, amt - 50, [right]))
      await send(v.connect(b).claim(s, z, 50, [left]))
      assert.equal((await v.rounds(s, z)).paid, BigInt(amt))
    }
  })
  it('pays a bounty for a post-issuance server-signed kill; enforces replay and expiry bounds', async () => {
    await send(escrow.connect(a).post(c.address, z, 2000, { value: 2000 }))
    const posted = Number((await escrow.rewards(1)).posted)
    await wait(20)
    const battle = e.id('duel'),
      kill = posted + 10
    const p = await permit(
      escrow,
      'kill',
      b.address,
      ['uint256', 'address', 'bytes32', 'uint256'],
      [1, c.address, battle, kill],
    )
    await assert.rejects(escrow.connect(b).collect(1, battle, posted, p))
    await assert.rejects(escrow.connect(c).collect(1, battle, kill, p))
    await assert.rejects(escrow.connect(b).collect(1, e.id('other'), kill, p))
    await send(escrow.connect(b).collect(1, battle, kill, p))
    assert.equal((await escrow.rewards(1)).recipient, b.address)
    await assert.rejects(escrow.connect(b).collect(1, battle, kill, p))
    await send(escrow.connect(a).post(c.address, z, 1000, { value: 1000 }))
    await assert.rejects(escrow.connect(a).refund(2))
    await wait(604801)
    await assert.rejects(escrow.connect(b).refund(2))
    await send(escrow.connect(a).refund(2))
    assert.equal(await e.provider.getBalance(escrow.target), 0n)
  })
  it('maps exactly 128 plots and sells fixed or falling-price land with excess refunded as credit', async () => {
    const ids = Array.from({ length: 128 }, (_, i) => i + 1)
    const batch = await land.batch(ids)
    assert.equal(batch.length, 128)
    await assert.rejects(land.details(0))
    await assert.rejects(land.details(129))
    assert.deepEqual(await Promise.all([1, 36, 37, 116, 117, 128].map((i) => land.area(i))), [
      0n,
      0n,
      1n,
      1n,
      2n,
      2n,
    ])
    assert.equal(batch[0].price, e.parseEther('0.03'))
    assert.equal(batch[0].auction, false)
    assert.equal(batch[1].auction, true)
    await send(land.connect(a).buy(1, { value: batch[0].price }))
    assert.equal(await land.ownerOf(1), a.address)
    await assert.rejects(land.connect(c).buy(1, { value: batch[0].price }))
    await wait(86400)
    const lower = await land.details(2)
    assert(lower.price < batch[1].price)
    await send(land.connect(b).buy(2, { value: batch[1].price }))
    assert((await land.credits(z, b.address)) > 0n)
    assert.equal(await land.totalSupply(), 2n)
    await send(land.connect(b)['withdraw()']())
    assert.equal(await land.credits(z, b.address), 0n)
  })
  it('renter has scoped editing rights, owner settings restore on expiry, sale clears layout and offers', async () => {
    await send(land.connect(a).buy(37, { value: e.parseEther('0.01') }))
    await send(land.connect(a).setLayout(37, e.id('owner')))
    await send(land.connect(a).setRate(37, 12))
    await assert.rejects(land.connect(a).setRate(37, 16))
    await assert.rejects(land.connect(a).setRate(37, 0))
    await send(land.connect(a).offerRent(37, 10000, 3600))
    await send(land.connect(b).rent(37, { value: 10000 }))
    await assert.rejects(land.connect(a).setLayout(37, e.id('new')))
    await assert.rejects(land.connect(a).transferFrom(a.address, c.address, 37))
    await assert.rejects(land.connect(a).list(37, 10000))
    await send(land.connect(b).setLayout(37, e.id('tenant')))
    assert.equal((await land.details(37)).layoutHash, e.id('tenant'))
    await send(land.connect(b).setRate(37, 15))
    const order = e.id('charged-service')
    await assert.rejects(land.connect(owner).useService(37, order, 12, { value: 10000 }))
    await send(land.connect(owner).useService(37, order, 15, { value: 10000 }))
    await assert.rejects(land.connect(owner).useService(37, order, 15, { value: 10000 }))
    assert.equal(await land.credits(z, b.address), 1500n)
    assert.equal(await land.credits(z, a.address), 9600n)
    assert.equal(await land.credits(z, c.address), e.parseEther('0.01') + 8500n + 50n)
    await wait(3601)
    await assert.rejects(land.connect(b).setRate(37, 5))
    const d = await land.details(37)
    assert.equal(d.fee, 12n)
    assert.equal(d.layoutHash, e.id('owner'))
    await send(land.connect(a).list(37, 15000))
    await send(land.connect(a).cancel(37))
    await send(land.connect(a).list(37, 12000))
    await send(land.connect(c).buy(37, { value: 12000 }))
    assert.equal((await land.details(37)).layoutHash, e.ZeroHash)
    assert.equal((await land.details(37)).price, 0n)
    assert.equal(await land.ownerOf(37), c.address)
  })
  it('local receiver cannot reenter withdrawal, balances remain conserved', async () => {
    const r = await deploy('Receiver')
    await send(market.setTreasury(r.target))
    await listed()
    await send(market.connect(b).buy(1, { value: 10000 }))
    await send(r.take(market.target))
    assert.equal(await r.blocked(), true)
    assert.equal(await e.provider.getBalance(r.target), 50n)
    assert.equal(await market.credits(z, r.target), 0n)
    assert.equal(await e.provider.getBalance(market.target), 9600n)
  })
})
