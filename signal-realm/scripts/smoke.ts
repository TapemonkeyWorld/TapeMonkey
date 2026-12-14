import { chromium, type Page, type Browser } from 'playwright'
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'
import assert from 'node:assert/strict'
import type { Frame } from '../shared/world'
import type { View } from '../shared/model'
const origin = process.env.SMOKE_URL || 'http://127.0.0.1:16549'
assert.equal(new URL(origin).hostname, '127.0.0.1')
const output = process.env.EVIDENCE || 'evidence/e2e'
mkdirSync(output, { recursive: true })
const child = process.env.SMOKE_URL
  ? null
  : spawn(process.execPath, ['scripts/dev.mjs'], {
      env: {
        ...process.env,
        PORT: '16548',
        CLIENT_PORT: '16549',
        GAME_URL: origin,
        REALM_TEST: '1',
        BOT_COUNT: '32',
        HOST: '127.0.0.1',
        GAME_DB: ':memory:',
        DATABASE_URL: '',
        NODE_ENV: 'development',
        XLAYER_NETWORK: 'testnet',
      },
      stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
    })
const issues: string[] = [],
  done: { step: string; info: unknown }[] = []
function pass(step: string, info: unknown = true) {
  done.push({ step, info })
  console.log('PASS', step, info)
}
async function until(fn: () => unknown, why: string, ms = 16000) {
  const deadline = Date.now() + ms
  while (Date.now() < deadline) {
    if (await fn()) return
    await sleep(80)
  }
  throw Error('Timeout: ' + why)
}
let browser: Browser | undefined
class Visitor {
  p!: Page
  data!: View
  f!: Frame
  fields = new Set<string>()
  events = new Set<string>()
  actions = new Set<string>()
  channels: Record<string, number[]> = {}
  get me() {
    return this.data.me
  }
  get hero() {
    return this.f?.entities.find((q) => q.id === this.f.self)
  }
  async open(w = 1440, h = 900, touch = false, play = false) {
    assert.ok(browser)
    this.p = await browser.newPage({
      viewport: { width: w, height: h },
      hasTouch: touch,
      isMobile: touch,
      deviceScaleFactor: 1,
    })
    const p = this.p
    p.setDefaultTimeout(11500)
    p.on('pageerror', (e) => issues.push((e.stack || e.message).slice(0, 950)))
    p.on('console', (m) => {
      if (m.type() === 'error') issues.push(m.text().slice(0, 200))
    })
    p.on('dialog', (d) => d.accept())
    p.on('response', (r) => {
      if (r.status() >= 400) issues.push(r.url() + ' ' + r.status())
    })
    p.on('websocket', (ws) => {
      if (!ws.url().endsWith('/ws')) return
      this.connected = true
      ws.once('close', () => {
        this.connected = false
      })
      ws.on('framereceived', ({ payload }) => {
        const m = JSON.parse(payload.toString())
        if (m.data) this.data = m.data
        if (m.frame) {
          this.f = m.frame
          for (const ev of this.f.events)
            if (ev.source === this.f.self || ev.target === this.f.self)
              this.events.add(ev.kind + ':' + (ev.skill || ''))
          const a = this.hero
          if (a?.channel) (this.channels[a.channel.kind] ??= []).push(a.channel.remaining)
          if (this.f.zone === 'red')
            a?.sides.forEach((s, i) => {
              if (s.action !== 'follow') this.actions.add(i + ':' + s.action)
            })
          this.fields.add(this.f.zone)
        }
      })
    })
    await p.goto(origin)
    await p.locator('.surface canvas').waitFor({ timeout: 35000 })
    if (touch) {
      await p.locator('.start-backdrop').evaluate((el) => (el as HTMLImageElement).decode())
      await sleep(820)
      await this.snap('16-mobile-opening')
    }
    await this.click('guest')
    await until(() => this.data && this.f?.intro !== undefined, 'pulse rift')
    if (!play) {
      await this.click('skip-intro')
      await until(() => this.f.zone === 'city' && this.me.welcome === 'ticket', 'return from prologue')
    }
    await p.locator('.pilot').first().waitFor()
  }
  async snap(name: string) {
    await sleep(280)
    await this.p.screenshot({ path: output + '/' + name + '.jpg', type: 'jpeg', quality: 89, timeout: 15000 })
  }
  async click(id: string) {
    await this.p.getByTestId(id).first().click()
  }
  async close() {
    await this.p.keyboard.press('Escape')
    await sleep(150)
  }
  async signOut() {
    await this.close()
    await this.p
      .locator('.hud .top-actions button[title="游戏设置"], .hud .top-actions button[title="Settings"]')
      .click()
    await this.p.getByRole('button', { name: /^(返回登录页|Sign out)$/ }).click()
    await this.p.getByTestId('guest').waitFor()
    // Wait for the client's real WebSocket close handshake before draining the browser.
    await until(() => !this.connected, 'WebSocket disconnect', 4500)
  }
  connected = false
  async intent(id: string, expected = id, selector?: string, op?: string) {
    const r = this.p.waitForResponse((response) => {
      if (!response.url().endsWith('/api/action')) return false
      const request = response.request().postDataJSON()
      return request?.type === expected && (!op || request.params?.op === op)
    })
    const [resp] = await Promise.all([
      r,
      selector
        ? this.p.locator(selector).first().click()
        : ['forge', 'bounty'].includes(id)
          ? this.p.locator('[role="dialog"]').getByTestId(id).first().click()
          : this.click(id),
    ])
    const x = await resp.json()
    assert.equal(resp.ok(), true, expected + ' ' + x.error)
    this.data = x.data
    return x.result
  }
  async land() {
    await this.click('land')
    await this.p.locator('.ld-root').waitFor()
  }
  async walk() {
    if (await this.p.getByTestId('land-walk').isVisible()) await this.click('land-walk')
    await this.p.getByTestId('land-walk').waitFor({ state: 'hidden', timeout: 11500 })
  }
}
const a = new Visitor(),
  b = new Visitor()
async function retention() {
  const c = new Visitor(),
    d = new Visitor()
  try {
    await c.open(1440, 900, false, true)
    assert.equal(c.hero?.rarity, 'MYTHIC')
    assert.equal(c.hero?.stars, 5)
    await c.snap('19-rift')
    await c.p.keyboard.press('r')
    await c.p.getByTestId('cutin').waitFor({ timeout: 4000 })
    assert.ok(c.events.has('skill:r'), 'authoritative ultimate')
    await c.snap('20-ultimate')
    // A loot-programmed companion can reach the chest during the cut-in.
    await c.p.getByTestId('take-chest').or(c.p.getByTestId('rift-gate')).waitFor()
    if (!c.f.bag.core) await c.click('take-chest')
    await until(() => c.f.bag.core, 'gold chest')
    assert.ok(c.events.has('loot:'), 'party received loot')
    await c.click('rift-gate')
    await until(() => c.f.zone === 'city' && c.me.welcome === 'ticket', 'welcome ticket')
    assert.ok(Math.max(...c.channels.gate) >= 4.85 && Math.max(...c.channels.gate) <= 5)
    const before = c.me.crystal
    await c.click('welcome')
    const drawn = await c.intent('summon-10', 'summon')
    assert.equal(c.me.crystal, before)
    assert.equal(drawn.monkeys.length, 10)
    assert.equal(c.me.welcome, 'squad')
    await c.p.locator('.draws .sr-holo').first().waitFor()
    assert.equal(await c.p.locator('.draws .sr-holo').count(), 10)
    await c.snap('21-holo')
    await c.click('draw-poster')
    const [dl] = await Promise.all([c.p.waitForEvent('download'), c.click('poster-download')])
    await dl.saveAs(output + '/22-poster.png')
    const bytes = readFileSync(output + '/22-poster.png')
    assert.equal(bytes.readUInt32BE(16), 1080)
    assert.equal(bytes.readUInt32BE(20), 1350)
    await c.click('draw-team')
    await c.intent('team', 'team', '[role="dialog"] [data-testid=team]:enabled')
    assert.equal(c.me.welcome, 'done')
    await c.close()
    await c.click('bag')
    const msg = await c.intent('share-monkey', 'social', '[data-testid=share-monkey] >> nth=4')
    await c.p.getByTestId('chat-card').first().waitFor()
    await c.snap('23-chat')
    await d.open()
    await d.click('chat')
    await d.click('chat-card')
    await d.snap('24-quote')
    await d.intent('quote', 'social')
    await c.intent('accept-quote', 'social')
    await until(() => d.me.monkeys.some((m) => m.id === msg.message.card.ref), 'quoted item delivered')
    assert.equal(d.me.crystal, 12450)
    await d.p.getByLabel('Fold chat').click()
    await c.p.getByLabel('Fold chat').click()
    await c.click('expedition')
    await c.click('zone-red')
    await c.intent('enter')
    await until(() => c.f.zone === 'red', 'red skill')
    await c.p.locator('.hud.battle:not([inert])').waitFor()
    await c.p.keyboard.press('r')
    await c.p.getByTestId('cutin').waitFor({ timeout: 3500 })
    await c.snap('25-red-r')
    await d.click('honor')
    await d.click('live')
    await d.p.getByTestId('watch').filter({ hasText: c.me.name }).first().click()
    await d.p.getByTestId('broadcast').filter({ hasText: 'LIVE' }).waitFor()
    await d.intent('cheer', 'social')
    await d.p.locator('.sr-live input').fill('信号已接通')
    await d.p.getByLabel('Send', { exact: true }).click()
    await d.p.locator('.barrage span').first().waitFor()
    await d.snap('26-live')
    await c.click('go-gate')
    await until(() => c.f.zone === 'city' && d.me.crystal === 12450, 'cheer settlement', 22000)
    await Promise.all([c.signOut(), d.signOut()])
    pass(
      'prologue / 5s gate / welcome 10 / squad / cut-in / PNG / chat / offer / spectate + payout',
      bytes.length,
    )
  } catch (e) {
    for (const v of [c, d])
      if (v.p) await v.snap(v === c ? 'failure-retention' : 'failure-viewer').catch(() => {})
    throw e
  } finally {
    await c.p?.close()
    await d.p?.close()
  }
}
async function city() {
  await a.open()
  assert.ok(a.me && !a.me.official && a.data.botCount === 32)
  await a.snap('01-city')
  await a.p.keyboard.press('F9')
  await a.p.locator('.clean-frame').waitFor()
  assert.equal(await a.p.locator('.hud').isVisible(), false)
  await a.p.keyboard.press('F9')
  await a.p.locator('.hud').waitFor()
  await a.click('map')
  await a.p.locator('.radar.large').waitFor()
  await a.close()
  pass('guest / 32 AI / Pixi', a.data.botCount)
  await a.click('honor')
  const before = a.me.battery,
    ore = a.me.crystal
  await a.intent('worship')
  assert.equal(a.me.battery, before + 3)
  await a.intent('egg')
  assert.equal(a.me.crystal, ore - 5)
  pass('statues')
  await a.click('base')
  await a.p.getByLabel('Visitor').selectOption('bot-3')
  await a.intent('steal')
  assert.ok(a.me.ledger.some((l) => l.by === 'bot-3'))
  await a.snap('02-base')
  await a.close()
  pass('theft + AI counter-visit')
  await a.click('summon')
  const draws = await a.intent('summon-10', 'summon')
  assert.equal(draws.monkeys.length, 10)
  assert.ok(draws.monkeys.some((m: any) => ['SSR', 'MYTHIC'].includes(m.rarity)))
  await a.p.locator('.sr-reveal').waitFor({ state: 'hidden', timeout: 7000 })
  await a.snap('03-summon')
  await a.close()
  await a.click('fusion')
  const { monkey } = await a.intent('fuse')
  assert.equal(monkey.stars, 2)
  await a.close()
  pass('ten-pull + fusion')
  await a.click('forge')
  const hash = await a.p.getByTestId('chip-hash').textContent()
  const { chip } = await a.intent('forge')
  assert.equal(chip.hash, hash)
  const tune = await a.intent('enhance')
  assert.ok(tune.success && tune.level === 1)
  await a.snap('04-forge')
  await a.close()
  pass('forge TAPNET / +1', hash)
}
async function red() {
  await a.click('expedition')
  await a.click('zone-red')
  const pre = a.me.crystal
  await a.intent('enter')
  await until(() => a.f.zone === 'red', 'red deployment')
  await a.p.locator('.hud.battle:not([inert])').waitFor()
  const x = a.hero!.x
  await a.p.keyboard.down('d')
  try {
    await until(() => Math.abs(a.hero!.x - x) > 0.12, 'server movement', 4000)
  } finally {
    await a.p.keyboard.up('d')
  }
  await a.p.keyboard.press('e')
  await sleep(100)
  await a.p.keyboard.press('j')
  await until(() => a.events.has('skill:e') || a.f.cds.e > 0, 'skill E')
  await until(
    () =>
      a.actions.size >= 2 && [0, 1].every((i) => Array.from(a.actions).some((s) => s.startsWith(i + ':'))),
    'both circuits',
    7000,
  )
  await a.click('go-airdrop')
  await until(() => a.hero?.channel?.kind === 'airdrop', 'airdrop channel', 10000)
  // Rift guards can drop a key or blueprint before the crate opens.
  // Require both increments, the crystal payload and channel completion.
  const beforeCrate = { ...a.f.bag }
  await a.snap('05-red')
  await until(
    () =>
      a.hero?.channel?.kind !== 'airdrop' &&
      (a.f.bag.key ?? 0) > (beforeCrate.key ?? 0) &&
      (a.f.bag.blueprint ?? 0) > (beforeCrate.blueprint ?? 0) &&
      (a.f.bag.crystal ?? 0) >= (beforeCrate.crystal ?? 0) + 240,
    'airdrop pickup',
    15000,
  )
  assert.ok(a.f.bag.blueprint)
  assert.ok(a.f.bag.key)
  await a.click('go-gate')
  await until(() => a.hero?.channel?.kind === 'gate', 'gate channel')
  await a.snap('06-gate')
  await until(
    () => a.f.zone === 'city' && a.me.reports.some((r) => r.zone === 'red' && r.kind === 'extract'),
    'safe return',
    19000,
  )
  assert.ok(a.me.crystal >= pre + 240)
  for (const [k, n] of [
    ['airdrop', 10],
    ['gate', 8],
  ] as const) {
    const values = a.channels[k]
    assert.ok(Math.max(...values) >= n - 0.25 && Math.min(...values) < 0.25)
  }
  const [poster] = await Promise.all([a.p.waitForEvent('download'), a.click('poster-download')])
  await poster.saveAs(output + '/07-battle.png')
  const bytes = readFileSync(output + '/07-battle.png')
  assert.equal(bytes.readUInt32BE(16), 1080)
  assert.equal(bytes.readUInt32BE(20), 1350)
  await a.snap('07-extracted')
  await a.close()
  pass('red / manual movement / skill / both VMs / 10s crate / 8s extraction', {
    actions: [...a.actions],
    gain: a.me.crystal - pre,
  })
}
async function market() {
  await a.click('market')
  await a.intent('buy')
  await a.p.getByText('出售', { exact: true }).first().click()
  const before = a.me.BEM
  const { order } = await a.intent('list')
  await a.snap('08-market')
  await a.close()
  await until(
    () => !a.data.orders.some((o) => o.id === order.id) && a.me.BEM > before,
    'AI order matching',
    30000,
  )
  pass('buy / post crystal / AI purchase / tax', a.me.BEM - before)
  await a.click('bounty')
  await a.intent('bounty')
  await a.snap('09-bounty')
  await until(
    () =>
      a.me.notices.some((n) => n.zh.includes('血仇得报')) && a.me.reports.some((r) => r.kind === 'revenge'),
    'bounty settlement',
    105000,
  )
  await a.snap('10-revenge')
  await a.close()
  pass('bounty payout', a.data.bounties[0]?.paidTo)
}
async function parcels() {
  await a.land()
  await a.intent('land-buy', 'land')
  await a.walk()
  await a.click('land-build')
  for (const [kind, cell] of [
    [4, 25],
    [10, 18],
    [11, 37],
    [22, 21],
    [13, 43],
    [1, 42],
  ]) {
    await a.p.locator('[data-kind="' + kind + '"]').click()
    if (kind === 10) await a.p.getByLabel('Ad text').fill('MINT')
    await a.p.locator('[data-cell="' + cell + '"] path').click()
  }
  await a.snap('11-builder')
  await a.intent('land-save', 'land')
  assert.equal(a.data.plots[0].layout.length, 6)
  await a.p.getByRole('button', { name: 'Close land' }).click()
  await a.snap('12-plot-street')
  await b.open()
  await until(
    () => b.data.plots.some((p) => p.layout.some((block) => block.text === 'MINT')),
    'public layout seen',
  )
  await b.land()
  await b.walk()
  // Crossing the threshold sends a simultaneous land/visit, which is not
  // the purchase receipt. Await the use response before checking the split.
  await b.intent('', 'land', '[data-service="22"]', 'use')
  assert.equal(b.me.battery, 13)
  assert.equal(b.me.crystal, 12475)
  await until(() => a.data.plots[0].income > 0, 'owner credited')
  assert.equal(a.data.plots[0].income, 1.25)
  assert.equal(a.data.plots[0].receipts[0].payer, b.me.name)
  await b.snap('13-receipt')
  await b.signOut()
  await b.p.close()
  pass('two sessions: parcel / six blocks / sentry / display / battery split', a.data.plots[0].income)
}
async function endgame() {
  await a.click('tower')
  await a.intent('enter-tower', 'enter')
  await until(() => a.f.zone === 'tower', 'spire entry')
  await a.click('go-enemy')
  await a.p.keyboard.press('r')
  await a.snap('14-tower')
  for (let i = 0; i < 70 && a.f.zone === 'tower'; i++) {
    if (i % 6 === 0)
      await a.p
        .getByTestId('go-enemy')
        .click({ timeout: 900 })
        .catch(() => {})
    await a.p.keyboard.press(['j', 'e', 'q', 'j'][i % 4])
    await sleep(160)
  }
  await until(() => a.f.zone === 'city' && a.me.tower >= 1, 'floor 1')
  await a.close()
  pass('floor 1', a.me.tower)
  await a.click('guild')
  await a.intent('simulateSiege')
  await until(() => a.f.zone === 'siege', 'simulation')
  assert.ok(a.f.siegeLeft! > 150 && a.f.siegeLeft! <= 180)
  await a.click('go-throne')
  await a.snap('15-siege')
  pass('siege', a.f.siegeLeft)
}
async function responsive() {
  const mobile = new Visitor()
  await mobile.open(844, 390, true)
  await mobile.snap('16-mobile')
  await mobile.click('welcome')
  await mobile.p
    .locator('.recruit-screen .start-backdrop')
    .evaluate((el) => (el as HTMLImageElement).decode())
  await sleep(840)
  await mobile.snap('16-mobile-hall')
  await mobile.close()
  await mobile.click('capture')
  await mobile.p.locator('.clean-frame').waitFor()
  await mobile.p.touchscreen.tap(120, 165)
  await mobile.p.locator('.clean-frame').waitFor({ state: 'hidden' })
  await mobile.p.getByText('EN', { exact: true }).first().click()
  await mobile.snap('17-mobile-en')
  await mobile.p.setViewportSize({ width: 390, height: 844 })
  await mobile.snap('17-portrait')
  await mobile.click('welcome')
  await sleep(820)
  await mobile.snap('17-portrait-hall')
  await mobile.close()
  await mobile.p.setViewportSize({ width: 1920, height: 1080 })
  await mobile.snap('18-wide-en')
  await mobile.p.setViewportSize({ width: 844, height: 390 })
  await mobile.click('expedition')
  await mobile.click('zone-red')
  await mobile.click('enter')
  await until(() => mobile.f?.zone === 'red', 'touch into rift')
  await sleep(970)
  await mobile.snap('18-mobile-red')
  await mobile.signOut()
  await mobile.p.close()
  pass('touch / English / desktop')
}
try {
  if (child)
    await until(
      () =>
        fetch('http://127.0.0.1:16548/health')
          .then((r) => r.ok)
          .catch(() => false),
      'server ready',
      60000,
    )
  await until(
    () =>
      fetch(origin + '/api/chain/config')
        .then((r) => r.ok)
        .catch(() => false),
    'API ready',
    60000,
  )
  browser = await chromium.launch({
    headless: true,
    ...(process.platform === 'win32' ? { channel: 'msedge' } : {}),
    args: [
      '--enable-unsafe-swiftshader',
      '--disable-background-networking',
      '--disable-renderer-backgrounding',
    ],
  })
  const parts = (process.env.SUITES || 'city,red,market,land,endgame,responsive,retention').split(',')
  if (!parts.includes('city') && parts.some((p) => !['retention', 'responsive'].includes(p))) await a.open()
  for (const [id, fn] of Object.entries({ city, red, market, land: parcels, endgame, responsive, retention }))
    if (parts.includes(id)) await fn()
  if (a.p && !a.p.isClosed()) await a.signOut()
  pass('session return / graceful WebSocket close')
  assert.deepEqual(issues, [])
  pass('zero page/console/network errors')
  writeFileSync(output + '/passed.json', JSON.stringify({ time: new Date(), done, issues }, null, 2))
} catch (e) {
  console.error(e, issues)
  if (a.p)
    console.log(
      (
        await a.p
          .locator('body')
          .innerText()
          .catch(() => '')
      ).slice(-550),
    )
  for (const v of [a, b])
    if (v.p && !v.p.isClosed()) await v.snap(v === a ? 'failure' : 'failure-other').catch(() => {})
  process.exitCode = 1
} finally {
  await browser?.close()
  if (child?.connected) child.send('shutdown')
}
