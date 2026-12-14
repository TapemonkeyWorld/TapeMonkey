import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { layoutHash } from '../../../shared/land.ts'
import type { View } from '../../../shared/model.ts'
import { landBook, checkFacility, pendingRecord } from '../chain/land.ts'
import type { Configuration } from '../chain/wallet.ts'
const hex = (n: number) => '0x' + randomBytes(n).toString('hex')
const account = hex(20),
  contract = hex(20)
const config = (address = contract, legacy = false) =>
  ({
    network: legacy ? 'legacy' : 'testnet',
    manifest: {
      network: legacy ? 'legacy' : 'testnet',
      chainId: legacy ? 195 : 1952,
      contracts: { SignalLandNFT: { address } },
    },
  }) as Configuration
class Store {
  rows = new Map<string, string>()
  get length() {
    return this.rows.size
  }
  key(i: number) {
    return [...this.rows.keys()][i] ?? null
  }
  setItem(k: string, v: string) {
    this.rows.set(k, v)
  }
  getItem(k: string) {
    return this.rows.get(k) ?? null
  }
  removeItem(k: string) {
    this.rows.delete(k)
  }
}
const payment = () => ({ method: 'useService' as const, k: 22, id: 120, nonce: randomUUID() })
test('Confirmed service survives API timeout and reload, blocks duplicate payment and retries only the original proof', async () => {
  const db = new Store(),
    book = landBook(account, config(), db)
  const draft = payment(),
    hash = hex(32)
  let paid = 0
  const issue = async () => {
    paid++
    return { hash }
  }
  const row = await book.publish(draft, issue)
  await assert.rejects(
    book.sync(row, async () => {
      throw Error('timeout')
    }),
    /timeout/,
  )
  const next = landBook(account, config(), db)
  assert.deepEqual(next.list(), [row])
  assert.equal(row.status, 'confirmed')
  await assert.rejects(next.publish(payment(), issue), /pending/)
  assert.equal(paid, 1)
  assert.equal(
    await next.sync(next.list()[0], async (op, p) => {
      assert.equal(op, 'use')
      assert.deepEqual(p, { id: draft.id, kind: draft.k, nonce: draft.nonce, tx: hash })
    }),
    'synced',
  )
  assert.equal(next.list()[0].status, 'settled')
  assert.equal(await next.sync(row, async () => assert.fail('duplicate settlement')), 'already')
  assert.equal(db.length, 1)
})
test('Isolation by wallet, chain and land contract. Settled and expired records remain reviewable', async () => {
  const db = new Store(),
    book = landBook(account, config(), db)
  const row = await book.publish(payment(), async () => ({ hash: hex(32) }))
  assert.equal(landBook(hex(20), config(), db).list().length, 0)
  assert.equal(landBook(account, config(contract, true), db).list().length, 0)
  assert.equal(landBook(account, config(hex(20)), db).list().length, 0)
  for (const message of ['Receipt expired', 'Terms changed']) {
    await assert.rejects(
      book.sync(row, async () => {
        throw Error(message)
      }),
      /回执/,
    )
    assert.equal(pendingRecord(book.list()[0]), true)
  }
  book.archive(row)
  assert.equal(book.list()[0].status, 'archived')
  assert.equal(
    await book.sync(row, async () => {
      throw Error('该回执已结算 / Receipt already settled')
    }),
    'already',
  )
  assert.equal(book.list()[0].status, 'settled')
})
test('Sent transaction survives confirmation timeout. Unavailable storage or a busy wallet blocks signing', async () => {
  const db = new Store(),
    book = landBook(account, config(), db),
    hash = hex(32)
  await assert.rejects(
    book.publish(payment(), async () => {
      throw Error('rejected')
    }),
    /rejected/,
  )
  assert.equal(db.length, 0)
  await assert.rejects(
    book.publish(payment(), async (track) => {
      assert.equal(book.list()[0].status, 'signing')
      await assert.rejects(
        book.publish(payment(), async () => assert.fail('concurrent signing')),
        /pending/,
      )
      track.sent(hash)
      throw Error('waiting')
    }),
    /waiting/,
  )
  assert.equal(book.list()[0].tx, hash)
  assert.equal(book.list()[0].status, 'sent')
  book.archive(book.list()[0])
  db.setItem = () => {
    throw Error('quota')
  }
  await assert.rejects(
    book.publish(payment(), async () => assert.fail('unsafe')),
    /storage unavailable/,
  )
})
test('A blueprint and confirmed hash can be recovered after the API failed, without a new signature', async () => {
  const db = new Store(),
    book = landBook(account, config(), db)
  const layout = [{ kind: 23, x: 1, y: 5, scale: 1, rotation: 0 }]
  const draft = {
    method: 'setLayout' as const,
    id: 55,
    nonce: randomUUID(),
    layout,
    hash: layoutHash(layout),
  }
  const row = await book.publish(draft, async () => ({ hash: hex(32) }))
  await assert.rejects(
    book.sync(row, async () => {
      throw Error('Layout hash mismatch')
    }),
    /蓝图/,
  )
  const next = landBook(account, config(), db)
  await assert.rejects(
    next.publish({ ...draft, nonce: randomUUID() }, async () => assert.fail('duplicate signature')),
    /pending/,
  )
  const saved = next.list()[0]
  assert(saved.method === 'setLayout')
  assert.equal(layoutHash(saved.layout), saved.hash)
  assert.equal(
    await next.sync(saved, async (op, p) => {
      assert.equal(op, 'save')
      assert.deepEqual(p, { id: 55, layout })
    }),
    'synced',
  )
  const key = db.key(0)!
  db.setItem(key, db.getItem(key)!.replace('"kind":23', '"kind":22'))
  assert.throws(() => next.list(), /storage/)
})
test('Facility checks prevent unnecessary repairs, invalid enhancements, full listings and unavailable VIP before payment', () => {
  const view = {
    now: 1000,
    me: { id: account, broken: false, durability: 100, repairUntil: 0, weapon: 15, chips: [], items: {} },
    orders: [],
  } as unknown as View
  const check = (k: number, red = false, busy = false) => checkFacility(k, view, red, busy, true)
  assert.match(check(20), /Nothing/)
  view.me.durability = 90
  assert.equal(check(20), '')
  assert.match(check(21), /Maximum/)
  view.me.broken = true
  assert.match(check(21), /Repair/)
  assert.match(check(23), /part/)
  view.me.items.part = 1
  assert.equal(check(23), '')
  view.orders = Array(30).fill({ seller: account })
  assert.match(check(23), /30/)
  assert.match(check(24), /red/)
  assert.match(check(24, true, true), /channeling/)
  assert.equal(check(24, true), '')
  assert.equal(check(22), '')
})
