import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { openStore, Postgres, DocumentStore } from '../src/store'
import { verify, nonce, identity, sign } from '../src/auth'
import { Wallet } from 'ethers'
import { type State, createPlayer, newState, rollover, WEEK } from '../src/domain'
import { action } from '../src/actions'
import { marketCycle } from '../src/market'
import { compileChip } from '../../shared/brain'
import { bountyHunt } from '../src/rewards'
function fixture() {
  const s = newState(false, 24)
  const a = (s.players.A = createPlayer('A', false)),
    b = (s.players.B = createPlayer('B', false))
  const act = (type: string, params = {}, p = a) => action(s, p, type, params, ['bot-0', 'bot-1'], '') as any
  return { s, a, b, act }
}
test('SIWE domain, one-use nonce and role-bound JWT', async () => {
  const w = Wallet.createRandom(),
    msg = nonce(w.address),
    sig = await w.signMessage(msg)
  assert.equal(await verify(msg, sig), w.address.toLowerCase())
  await assert.rejects(verify(msg, sig))
  await assert.rejects(verify(nonce(w.address), sig))
  const t = await sign(w.address, true)
  assert.equal((await identity(t)).official, true)
  await assert.rejects(identity(t + 'a'))
})
test('SQLite real order race + atomic rollback and seller split', async () => {
  const base = await openStore('', ':memory:')
  try {
    const { s, a, b, act } = fixture()
    const { order } = act('list', { item: 'crystal', qty: 32, price: 10, currency: 'BEM' })
    const doc = new DocumentStore<State>(base, 'test', await base.load('test', () => s))
    const buy = () => doc.write((r) => action(r, r.players.B, 'buy', { id: order.id }, [], ''))
    const out = await Promise.allSettled([buy(), buy(), buy()])
    assert.equal(out.filter((v) => v.status === 'fulfilled').length, 1)
    assert.equal(doc.current.players.B.crystal, b.crystal + 32)
    assert.equal(doc.current.players.A.BEM, a.BEM + 9.6)
    assert.equal(doc.current.vault.BEM, 0.25)
    assert.equal(doc.current.dividends.BEM, 0.1)
    assert.equal(doc.current.treasury.BEM, 0.05)
    await assert.rejects(
      doc.write((r) => {
        r.players.A.BEM = 500
        throw Error('rollback')
      }),
    )
    assert.equal((await base.load('test', () => s)).players.A.BEM, a.BEM + 9.6)
  } finally {
    await base.close()
  }
})
test('Postgres migration twice and SELECT FOR UPDATE rollback on embedded PG', async () => {
  const pg = new PGlite()
  const query = async (q: string, args?: any[]) => pg.query(q, args)
  const db = new Postgres({
    query,
    connect: async () => ({
      query,
      release() {
        assert.ok(!pg.closed)
      },
    }),
    end: () => pg.close(),
  })
  try {
    await db.migrate()
    await db.migrate()
    const init = () => ({ balance: 100 })
    await db.load('t', init)
    await db.change<ReturnType<typeof init>, void>('t', (s) => {
      s.balance -= 2
    })
    await assert.rejects(
      db.change<ReturnType<typeof init>, void>('t', (s) => {
        s.balance -= 5
        throw Error('fail')
      }),
    )
    assert.deepEqual(await db.load('t', init), { balance: 98 })
  } finally {
    await db.close()
  }
})
test('gear, forge, designers, summons, mutation and seasonal permanence', () => {
  const { s, a, b, act } = fixture()
  const { monkeys } = act('summon', { count: 10 })
  assert.ok(monkeys.some((m: any) => ['SSR', 'MYTHIC'].includes(m.rarity)))
  const { chip } = act('forge', { name: 'lumen', hex: compileChip().hex })
  act('equip', { id: chip.id, slot: 0 })
  for (let i = 1; i <= 6; i++) assert.equal(act('enhance', { id: chip.id }).level, i)
  const { order } = act('list', {
    id: chip.id,
    item: 'chip',
    qty: 1,
    price: 100,
    currency: 'crystal',
    rent: true,
  })
  act('buy', { id: order.id }, b)
  assert.equal(a.royalties, 10)
  assert.equal(b.chips.at(-1)?.hash, chip.hash)
  const m = act('fuse', { main: a.monkeys[0].id, sub: a.monkeys[4].id }).monkey
  assert.equal(m.stars, 2)
  act('premium')
  a.passXP = 5000
  act('claim', { level: 50, premium: true })
  assert.throws(() => act('claim', { level: 50, premium: true }))
  const before = a.monkeys.length
  assert.ok(rollover(s, (s.season + 1) * WEEK))
  assert.equal(a.monkeys.length, before)
  assert.equal(a.chips.at(-1)?.level, 6)
  assert.equal(a.passXP, 0)
})
test('visits, daily worship, ledger, bounty escrow and paid notification', () => {
  const { s, a, b, act } = fixture()
  act('worship', { id: 'bot-0' })
  assert.throws(() => act('worship', { id: 'bot-1' }))
  act('egg', { id: 'bot-1' })
  assert.equal(s.players['bot-1'].notices.at(0)?.kind, 'egg')
  a.base.charge = 40
  act('steal', { id: a.id, text: 'Oops' }, b)
  assert.equal(a.ledger[0].amount, 6)
  assert.throws(() => act('steal', { id: a.id }, b))
  const before = a.crystal
  act('bounty', { id: b.id, currency: 'crystal', amount: 60 })
  assert.equal(a.crystal, before - 60)
  for (let j = 0; j < 500 && !s.bounties[0].paidTo; j++) bountyHunt(s, Date.now() + 40000)
  assert.ok(s.bounties[0].paidTo)
  assert.equal(a.reports[0].kind, 'revenge')
  assert.equal(a.ledger[0].avenged, true)
  marketCycle(s)
  assert.ok(s.orders.length >= 7)
})
