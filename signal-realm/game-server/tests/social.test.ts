import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createPlayer, newState, profile, uid } from '../src/domain'
import { trialTeam, square, settlePool, coverage, socialAction } from '../src/social'
import { resolve } from '../src/rewards'
import { action } from '../src/actions'
import { World } from '../src/world'
import type { BattleResult } from '../../shared/world'
const fixture = () => {
  const state = newState(false, 0),
    world = new World({ bots: 0, seed: 737 })
  const players = Array.from({ length: 4 }, () => createPlayer(uid(), false))
  for (const p of players) {
    state.players[p.id] = p
    world.join(profile(p))
  }
  return { state, world, players }
}
test('Pulse Rift isolates loaned team, opens a real treasure and releases a single welcome ticket after 100 ticks', () => {
  const {
    state: s,
    world: w,
    players: [p],
  } = fixture()
  const inventory = JSON.stringify([p.monkeys, p.chips, p.items, p.crystal])
  p.welcome = 'rift'
  w.prologue(p.id, trialTeam(p))
  const view = () => w.snapshot(p.id),
    hero = () => view().entities.find((e) => e.id === p.id)!
  assert.equal(hero().rarity, 'MYTHIC')
  assert.equal(view().intro, 60)
  w.input(p.id, { skill: 'r' })
  w.tick()
  assert.ok(view().events.some((e) => e.kind === 'skill' && e.skill === 'r'))
  const chest = view().objects.find((o) => o.id === 'welcome-chest')!
  assert.ok(chest)
  w.input(p.id, { navigate: chest })
  for (let i = 0; i < 100 && !view().bag.core; i++) w.tick()
  assert.equal(view().bag.core, 1)
  w.tick()
  w.input(p.id, { navigate: 'gate' })
  for (let i = 0; i < 100 && !hero().channel; i++) w.tick()
  assert.equal(hero().channel?.remaining, 5)
  for (let i = 0; i < 99; i++) assert.equal(w.tick().length, 0)
  const result = w.tick()[0]
  assert.ok(result.tutorial)
  assert.equal(result.kind, 'extract')
  resolve(s, result)
  assert.equal(JSON.stringify([p.monkeys, p.chips, p.items, p.crystal]), inventory)
  assert.equal(hero().art, p.monkeys[0].art)
  assert.equal(p.welcome, 'ticket')
  const before = p.crystal
  const summon = () => action(s, p, 'summon', { count: 10 }, [], '') as { monkeys: typeof p.monkeys }
  assert.ok(summon().monkeys.some((m) => m.rarity === 'MYTHIC' || m.rarity === 'SSR'))
  assert.equal(p.crystal, before)
  resolve(s, result)
  summon()
  assert.equal(p.crystal, before - 1000)
})
test('60s autopilot and skipped Rift never convert temporary goods into persistent credits', () => {
  const { state: s, world: w, players } = fixture()
  for (const [i, p] of players.slice(0, 2).entries()) {
    p.welcome = 'rift'
    w.prologue(p.id, trialTeam(p))
    if (i) w.retreat(p.id)
    for (let j = 0; j < 1202 && p.welcome === 'rift'; j++) for (const r of w.tick()) resolve(s, r)
    assert.equal(w.locate(p.id), 'city')
    assert.equal(p.welcome, 'ticket')
    assert.equal(p.crystal, 12500)
    assert.equal(p.durability, 100)
  }
})
test('Guild privacy, authenticated snapshots, scoped bids, atomic sale, expiry and reply replay', () => {
  const {
    state: s,
    world: w,
    players: [a, b, c],
  } = fixture()
  a.guild = b.guild = 'signal'
  const m = a.monkeys[4]
  const send = (p: typeof a, args: object) => socialAction(s, p, w, args)
  assert.throws(() => send(c, { op: 'post', ref: m.id, item: 'monkey' }))
  send(a, { op: 'post', guild: true, item: 'monkey', ref: m.id })
  const id = square(s, b, w).messages[0].id
  assert.equal(square(s, c, w).messages.length, 0)
  const bid = { op: 'quote', amount: 100, id }
  assert.throws(() => send(c, bid))
  send(b, bid)
  const offer = s.social!.offers[0]
  offer.until = 0
  assert.throws(() => send(a, { op: 'respond', id: offer.id, accept: true }))
  send(b, bid)
  const answer = { op: 'respond', id: s.social!.offers[0].id, accept: true }
  assert.throws(() => send(b, answer))
  send(a, answer)
  assert.throws(() => send(a, answer))
  assert.equal(a.crystal, 12596)
  assert.equal(b.crystal, 12400)
  assert.equal(s.tax.crystal, 4)
  assert.ok(b.monkeys.some((n) => n.id === m.id))
  assert.ok(!a.monkeys.includes(m))
})
test('Cheer pool split, single claim, closed window, official isolation and orphan refunds', () => {
  const {
    state: s,
    world: w,
    players: [a, b, c, d],
  } = fixture()
  w.enter(a.id, 'red')
  const { key } = coverage(w, s)[0]
  const cheer = (p: typeof a, choice = 'extract') => socialAction(s, p, w, { op: 'cheer', key, choice })
  s.official = true
  assert.throws(() => cheer(b))
  s.official = false
  cheer(b)
  assert.throws(() => cheer(b))
  cheer(c)
  cheer(d, 'death')
  const r = { id: a.id, streamKey: key, kind: 'extract' } as BattleResult
  settlePool(s, { ...r, streamKey: 'prior-life' })
  assert.equal(b.crystal, 12495)
  settlePool(s, r)
  settlePool(s, r)
  assert.deepEqual([b.crystal, c.crystal, d.crystal], [12503, 12502, 12495])
  cheer(b)
  settlePool(s, undefined, true)
  assert.equal(b.crystal, 12503)
  w.input(a.id, { navigate: 'gate' })
  for (let i = 0; i < 200 && coverage(w, s)[0].open; i++) w.tick()
  assert.throws(() => cheer(c))
})
test('Bot reassignment refunds only its interrupted run. Siege timeout releases the disconnected member without a prize', () => {
  const s = newState(false, 10),
    w = new World({ bots: 10, seed: 81 })
  const p = createPlayer(uid(), false)
  s.players[p.id] = p
  w.join(profile(p))
  const st = coverage(w, s)[0]
  socialAction(s, p, w, { op: 'cheer', key: st.key, choice: 'death' })
  assert.equal(p.crystal, 12495)
  w.setBots(10)
  for (const r of w.tick()) {
    settlePool(s, r)
    resolve(s, r)
  }
  assert.equal(p.crystal, 12500)
  assert.equal(s.social!.stakes.length, 0)
  p.guild = s.guilds[0].id
  w.join(profile(p))
  w.siege(true, true)
  w.enter(p.id, 'siege')
  p.active = 'siege'
  w.leave(p.id)
  for (let i = 0; i < 601; i++) for (const r of w.tick()) resolve(s, r)
  assert.equal(w.locate(p.id), undefined)
  assert.equal(p.active, 'city')
  assert.equal(p.reports.length, 0)
  assert.equal(p.passXP, 0)
  w.join(profile(p))
  w.enter(p.id, 'green')
  assert.equal(w.locate(p.id), 'green')
})
