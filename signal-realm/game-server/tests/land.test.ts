import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PLOTS, type Frame, type Point, type Zone } from '../../shared/world'
import { blocks, controller, layoutHash, plotCost, prosperity, type Block } from '../../shared/land'
import type { LandInfo } from '../../shared/chain'
import type { Player } from '../../shared/model'
import { createPlayer, newState, DAY, GameError, profile, type State } from '../src/domain'
import { land, landArgs, prepareLand, serviceId } from '../src/land'
import { World } from '../src/world'
import { DocumentStore, openStore } from '../src/store'

const makeBlock = (kind: number, cell = kind): Block => ({
  kind,
  x: cell % 8,
  y: Math.floor(cell / 8),
  rotation: cell % 4,
  scale: [0.75, 1, 1.25][cell % 3],
})

test('Lease reserves stationed units and inspection immediately restores the underlying title', () => {
  const { a, c, s, cmd, buy, save } = fixture()
  buy(1)
  buy(3)
  const m = a.monkeys[4],
    guard = { ...makeBlock(11), monkey: m.id, art: m.art }
  save(1, [guard])
  cmd(a, 1, 'lease', { price: 25 })
  cmd(c, 1, 'rent', { price: 25 })
  assert.throws(() => save(3, [guard]), GameError)
  s.plots[0].expires = Date.now() - 1
  cmd(a, 1, 'inspect')
  assert.equal(s.plots[0].tenant, '')
  assert.equal(s.plots[0].layout[0].monkey, m.id)
  assert.equal(s.plots[1].layout.length, 0)
})
function fixture(official = false) {
  const s = newState(official, 0)
  const [a, b, c] = ['owner', 'visitor', 'tenant'].map((id) => (s.players[id] = createPlayer(id, official)))
  const world = new World({ bots: 0, seed: 1234 })
  for (const p of [a, b, c]) world.join(profile(p))
  // Trusted frames: isolate service radius/zone checks from movement. The VIP
  // activation test below also exercises an actual red-room player and timer.
  function frame(p: Player, id: number, delta: Point = { x: 0, y: 0 }, zone?: Zone): Frame {
    const base = world.snapshot(p.id),
      pos = PLOTS[id - 1],
      self = base.entities.find((e) => e.id === p.id)!
    return { ...base, zone: zone || pos.zone, entities: [{ ...self, x: pos.x + delta.x, y: pos.y + delta.y }] }
  }
  function cmd(p: Player, id: number, op: string, args: object = {}, f = frame(p, id)) {
    return land(s, p, landArgs({ ...args, id, op }), f)
  }
  const buy = (id: number, p = a, price = 10000) => cmd(p, id, 'buy', { price })
  const save = (id: number, layout: Block[], p = a) => cmd(p, id, 'save', { layout })
  return { s, a, b, c, frame, world, cmd, buy, save }
}

test('All 128 plots have unique claims, price ceilings, sale limits, and declining auction quotes', (t) => {
  const now = Date.UTC(2026, 11, 12, 0, 10)
  t.mock.timers.enable({ apis: ['Date'], now })
  const { a, b, s, buy } = fixture()
  a.crystal = 1_000_000
  let total = 0
  for (let n = 1; n <= 128; n++) {
    const price = plotCost(n, now, n % 2 === 0)
    const base = n <= 36 ? 1800 : n <= 116 ? 600 : 1300
    assert.equal(price, n % 2 ? base : Math.round(base * 1.775))
    assert.throws(() => buy(n, b, price - 1), GameError)
    assert.deepEqual(buy(n, a, price), { price })
    assert.throws(() => buy(n, b), GameError)
    total += price
  }
  assert.equal(a.crystal, 1_000_000 - total)
  assert.equal(b.crystal, 12500)
  assert.deepEqual(
    s.plots.map((p) => p.id),
    Array.from({ length: 128 }, (_, i) => i + 1),
  )
  assert(s.plots.every((plot) => plot.owner === a.id))
  assert(plotCost(2, now, true) > plotCost(2, now + 20000, true))
})
test('Refuse invalid lot numbers, out-of-grid edits, fees, amounts and unsafe messages', () => {
  for (const id of [0, -1, 129, 1.25, Infinity, NaN, {}, '1', null])
    assert.throws(() => landArgs({ op: 'inspect', id }), GameError)
  for (const value of [-1, 0, 16, 4.8, null])
    assert.throws(() => landArgs({ op: 'rate', id: 1, fee: value }), GameError)
  for (const price of [0, -3, 1e8, 1.1, '20'])
    assert.throws(() => landArgs({ op: 'buy', id: 1, price }), GameError)
  for (const patch of [
    { kind: 28 },
    { x: 8 },
    { y: 8 },
    { x: -1 },
    { rotation: 4 },
    { scale: 4 },
    { art: 1048 },
    { monkey: 'wrong' },
    { text: '<script>' },
  ])
    assert.throws(() => landArgs({ op: 'save', id: 1, layout: [{ ...makeBlock(0), ...patch }] }), GameError)
  assert.throws(() => landArgs({ op: 'save', id: 1, layout: Array(65).fill(makeBlock(1)) }), GameError)
  for (const text of ['a'.repeat(33), '<>', 'a\u0000b', 'a\nb'])
    assert.throws(() => landArgs({ op: 'comment', id: 1, text }), GameError)
  const { a, b, s, buy, cmd } = fixture()
  a.crystal = 0
  assert.throws(() => buy(1), GameError)
  assert.equal(s.plots.length, 0)
  assert.throws(() => cmd(b, 1, 'visit'), GameError)
  assert.throws(() => cmd(b, 1, 'buy'), GameError)
})
test('Authority requires owner, world identity, matching ring, and physical presence for construction and visits', () => {
  const { a, b, s, buy, save, cmd, frame } = fixture()
  buy(1)
  for (const op of ['save', 'lease', 'list', 'rate', 'cancel'])
    assert.throws(() => cmd(b, 1, op, { price: 1, fee: 5, layout: [] }), GameError)
  for (const op of ['save', 'visit', 'like', 'comment', 'use']) {
    const p = op === 'save' ? a : b
    for (const f of [frame(p, 1, { x: 3.001, y: 0 }), frame(p, 1, undefined, 'red'), frame(p === a ? b : a, 1)])
      assert.throws(() => cmd(p, 1, op, { text: 'Test', layout: [], kind: 22 }, f), /Walk to this plot/)
  }
  assert.throws(() => save(1, [makeBlock(24)]), /Red outposts only/)
  assert.throws(() => save(1, [makeBlock(2), makeBlock(4, 2)]), GameError)
  const plot = s.plots[0]
  assert.deepEqual(plot.layout, [])
  cmd(b, 1, 'visit', {}, frame(b, 1, { x: 3, y: 0 }))
  cmd(b, 1, 'visit')
  cmd(a, 1, 'visit')
  assert.equal(plot.visits, 1)
  cmd(b, 1, 'like')
  for (const p of [a, b]) assert.throws(() => cmd(p, 1, 'like'), GameError)
  assert.equal(prosperity(plot), 11)
  for (let j = 0; j < 22; j++) cmd(b, 1, 'comment', { text: 'Test ' + j })
  assert.equal(plot.comments.length, 16)
  assert.equal(plot.comments[0], b.name + ' · Test 21')
})
test('Save all 28 block kinds, move/rotate/scale, dispatch and reclaim distinct monkeys; reject duplicate slots', () => {
  const { a, b, s, buy, save } = fixture()
  buy(123)
  buy(124)
  const layout = blocks.map((_, i) => makeBlock(i))
  for (const k of [11, 12]) {
    const m = a.monkeys[k - 11]
    Object.assign(layout[k], { monkey: m.id, art: m.art })
  }
  layout[10].text = 'Summer festival'
  assert.equal(layout.length, 28)
  const first = layoutHash(layout)
  assert.deepEqual(save(123, layout), { hash: first })
  const plot = s.plots[0]
  assert.deepEqual(plot.layout, layout)
  assert.throws(() => save(124, [layout[11]]), /Already stationed/)
  assert.throws(() => save(123, [layout[11], { ...layout[11], x: 1, y: 7 }]), GameError)
  assert.throws(() => save(123, [{ ...layout[11], monkey: b.monkeys[0].id }]), GameError)
  assert.throws(() => save(123, [{ ...layout[11], art: (a.monkeys[0].art + 1) % 1048 }]), GameError)
  assert.throws(() => save(123, [{ ...layout[11], kind: 1 }]), GameError)
  const moved = layout.slice(1).map((v) => (v.kind === 7 ? { ...v, x: 7, y: 7, rotation: 1, scale: 1.25 } : v))
  save(123, moved)
  assert.notEqual(plot.hash, first)
  assert.equal(plot.hash, layoutHash(moved))
  assert.equal(layoutHash(s.layouts[first]), first)
  save(123, [])
  save(124, [layout[11]])
  assert.deepEqual(s.plots[1].layout, [layout[11]])
  const filled = Array.from({ length: 64 }, (_, i) => makeBlock(1, i))
  save(123, filled)
  assert.equal(plot.layout.length, 64)
})
test('Facilities debit one price, split 1–15%, fulfill actual repairs/tuning/battery/consignment and log earnings', () => {
  const { a, b, s, cmd, buy, save } = fixture()
  buy(1)
  save(
    1,
    [20, 21, 22, 23].map((k) => makeBlock(k)),
  )
  const plot = s.plots[0]
  assert.throws(() => cmd(a, 1, 'use', { kind: 22 }), GameError)
  assert.throws(() => cmd(b, 1, 'use', { kind: 24 }), GameError)
  b.durability = 0
  b.broken = true
  b.repairUntil = Date.now() + 1e5
  const energy = b.battery,
    materials = b.items.part!
  const owner = a.crystal,
    visitor = b.crystal
  let earnings = 0,
    total = 0
  for (const [kind, price, fee] of [
    [20, 50, 1],
    [21, 20, 5],
    [22, 25, 15],
    [23, 10, 10],
  ]) {
    cmd(a, 1, 'rate', { fee })
    const amount = (price * fee) / 100
    assert.deepEqual(cmd(b, 1, 'use', { kind, price: 91 }), { amount, vip: false })
    earnings += amount
    total += price
    assert.equal(a.crystal, owner + earnings)
    assert.equal(b.crystal, visitor - total)
    assert.equal(s.treasury.crystal, total - earnings)
    assert.equal(plot.receipts[0].payer, b.name)
    assert.equal(plot.receipts[0].amount, amount)
    assert.equal(plot.receipts[0].unit, 'crystal')
    assert.equal(a.notices[0].kind, 'income')
  }
  assert.equal(plot.income, earnings)
  assert.equal(b.durability, 100)
  assert(!b.broken)
  assert.equal(b.repairUntil, 0)
  assert.equal(b.weapon, 1)
  assert.equal(b.battery, energy + 1)
  assert.equal(s.orders[0].price, 91)
  assert.equal(s.orders[0].seller, b.id)
  assert.equal(b.items.part, materials - 1)
})
test('Secondary ownership transfer restores default plot controls and pays listed price once', () => {
  const { a, b, s, cmd, buy, save } = fixture()
  buy(1)
  save(1, [makeBlock(22)])
  cmd(a, 1, 'rate', { fee: 15 })
  cmd(a, 1, 'list', { price: 250 })
  assert.throws(() => buy(1, b, 249), GameError)
  assert.throws(() => buy(1, a), GameError)
  cmd(a, 1, 'cancel')
  assert.throws(() => buy(1, b), GameError)
  cmd(a, 1, 'list', { price: 250 })
  const x = a.crystal,
    y = b.crystal
  buy(1, b)
  const p = s.plots[0]
  assert.equal(a.crystal, x + 250)
  assert.equal(b.crystal, y - 250)
  assert.equal(p.owner, b.id)
  assert.equal(p.fee, 5)
  assert.equal(p.price, 0)
  assert.equal(p.layout.length, 0)
  assert.throws(() => save(1, []), GameError)
  save(1, [makeBlock(1)], b)
})
test('24h lease: tenant duties, expiry at boundary, restored landlord configuration, no duplicate rent', (t) => {
  const now = Date.UTC(2026, 11, 12)
  t.mock.timers.enable({ apis: ['Date'], now })
  const { a, b, c, s, cmd, buy, save } = fixture()
  buy(1)
  save(1, [makeBlock(14)])
  cmd(a, 1, 'rate', { fee: 3 })
  const plot = s.plots[0],
    hash = plot.hash
  cmd(a, 1, 'lease', { price: 40 })
  assert.throws(() => cmd(c, 1, 'rent', { price: 39 }), GameError)
  const x = a.crystal,
    y = c.crystal
  cmd(c, 1, 'rent', { price: 40 })
  assert.equal(a.crystal, x + 40)
  assert.equal(c.crystal, y - 40)
  assert.equal(controller(plot, now), c.id)
  assert.equal(plot.expires, now + DAY)
  assert.throws(() => cmd(b, 1, 'rent', { price: 40 }), GameError)
  assert.throws(() => cmd(a, 1, 'list', { price: 99 }), GameError)
  assert.throws(() => save(1, []), GameError)
  save(1, [makeBlock(22)], c)
  cmd(c, 1, 'rate', { fee: 8 })
  t.mock.timers.tick(DAY - 1)
  cmd(b, 1, 'use', { kind: 22 })
  assert.equal(c.crystal, y - 40 + 2)
  t.mock.timers.tick(1)
  assert.equal(controller(plot, Date.now()), a.id)
  cmd(b, 1, 'visit')
  assert.equal(plot.hash, hash)
  assert.equal(plot.fee, 3)
  assert.deepEqual(plot.layout, [makeBlock(14)])
  assert.equal(plot.tenant, '')
  assert(!s.beforeLease[1])
  assert.throws(() => save(1, [], c), GameError)
  assert.throws(() => cmd(b, 1, 'use', { kind: 22 }), GameError)
})
test('VIP paid service links to red outpost only, enforces proximity and a real 160-tick extraction', () => {
  const { b, s, cmd, buy, save, world, frame } = fixture()
  buy(117)
  buy(123)
  assert.throws(() => save(117, [makeBlock(24)]), GameError)
  save(123, [makeBlock(24)])
  assert.throws(() => cmd(b, 123, 'use', { kind: 24 }, frame(b, 123, { x: 2.81, y: 0 })), /Walk to this plot/)
  world.enter(b.id, 'red')
  const actor = world.players.get(b.id)!
  for (const m of actor.room.actors.values()) if (m.mob) actor.room.actors.delete(m.p.id)
  const point = PLOTS[122]
  actor.x = point.x
  actor.y = point.y
  const result = cmd(b, 123, 'use', { kind: 24 }, world.snapshot(b.id))
  assert.deepEqual(result, { amount: 1.5, vip: true })
  assert.equal(s.plots[1].receipts[0].kind, 24)
  world.vipGate(b.id, point)
  for (let i = 0; i < 159; i++) assert(!world.tick().some((r) => r.id === b.id))
  assert.equal(world.locate(b.id), 'red')
  assert.equal(world.tick().find((r) => r.id === b.id)?.kind, 'extract')
  assert.equal(world.locate(b.id), 'city')
})

test('SQLite serializes competing sale claims and rolls back service fees when fulfillment fails', async () => {
  const { a, b, c, s, frame, buy, cmd } = fixture()
  buy(1)
  cmd(a, 1, 'list', { price: 380 })
  const db = await openStore('', ':memory:')
  try {
    const doc = new DocumentStore<State>(db, 'plots', await db.load('plots', () => s))
    function run(who: Player, op: string, data: object = {}) {
      return doc.write((state) =>
        land(state, state.players[who.id], landArgs({ id: 1, op, ...data }), frame(who, 1)),
      )
    }
    const trades = await Promise.allSettled([
      run(b, 'buy', { price: 380 }),
      run(c, 'buy', { price: 380 }),
      run(b, 'buy', { price: 380 }),
    ])
    assert.equal(trades.filter((x) => x.status === 'fulfilled').length, 1)
    assert.equal(doc.current.plots[0].owner, b.id)
    assert.equal(doc.current.players[a.id].crystal, a.crystal + 380)
    assert.equal(doc.current.players[b.id].crystal, b.crystal - 380)
    assert.equal(doc.current.players[c.id].crystal, c.crystal)
    await run(b, 'save', { layout: [makeBlock(21), makeBlock(22)] })
    await doc.write((state) => {
      state.players[c.id].broken = true
      state.players[c.id].crystal = 25
    })
    const before = structuredClone(doc.current)
    await assert.rejects(run(c, 'use', { kind: 21 }), /Repair first/)
    assert.deepEqual(await db.load('plots', () => s), before)
    const services = await Promise.allSettled([run(c, 'use', { kind: 22 }), run(c, 'use', { kind: 22 })])
    assert.equal(services.filter((x) => x.status === 'fulfilled').length, 1)
    assert.equal(doc.current.players[c.id].battery, c.battery + 1)
    assert.equal(doc.current.players[c.id].crystal, 0)
    assert.equal(doc.current.plots[0].income, 1.25)
    assert.equal(doc.current.treasury.crystal, 23.75)
    assert.equal(doc.current.plots[0].receipts.length, 1)
  } finally {
    await db.close()
  }
})
test('Official service requires matched layout and beneficiary; an already verified receipt credits exactly once', async () => {
  const { a, b, s, frame } = fixture(true)
  const layout = [makeBlock(22)]
  const info: LandInfo = {
    id: 1,
    owner: a.id,
    controller: a.id,
    tenant: '',
    expires: 0,
    fee: 10,
    layoutHash: layoutHash(layout),
    priceWei: '0',
    rentWei: '0',
    rentSeconds: 0,
    minted: true,
    auction: false,
  }
  const proof = { info, income: undefined, payment: undefined }
  const request = (op: string, args: object = {}) => landArgs({ id: 1, op, ...args })
  const actor = frame(a, 1),
    visitor = frame(b, 1)
  assert.throws(() => land(s, a, request('save', { layout }), actor), GameError)
  assert.throws(() => land(s, a, request('buy', { price: 999 }), actor, proof), /Wallet required/)
  assert.throws(() => land(s, a, request('save', { layout: [] }), actor, proof), /Layout hash mismatch/)
  land(s, a, request('save', { layout }), actor, proof)
  const service = request('use', { kind: 22 })
  assert.throws(() => land(s, b, service, visitor, proof), GameError)
  const payment = {
    beneficiary: a.id,
    fee: 10,
    grossWei: '22000000000000',
    wei: '2200000000000',
    receipt: 'fixture-receipt',
  }
  assert.throws(
    () => land(s, b, service, visitor, { ...proof, payment: { ...payment, beneficiary: b.id } }),
    GameError,
  )
  const old = b.battery
  land(s, b, service, visitor, { ...proof, payment })
  assert.equal(b.battery, old + 1)
  assert.throws(() => land(s, b, service, visitor, { ...proof, payment }), /Receipt already settled/)
  assert.equal(b.battery, old + 1)
  assert.equal(s.plots[0].receipts[0].unit, 'OKB')
  assert.equal(s.plots[0].receipts[0].amount, 0.0000022)
  assert.equal(s.treasury.crystal, 0)
  assert.notEqual(serviceId(1, 22, b.id, 'a'), serviceId(1, 22, b.id, 'b'))
  assert.equal(await prepareLand(service, { ...b, official: false }), undefined)
})
