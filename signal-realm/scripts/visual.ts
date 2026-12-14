import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { setTimeout as wait } from 'node:timers/promises'
import { chromium, type Browser } from 'playwright'
import { preview, type PreviewServer } from 'vite'
import type { Frame } from '../shared/world'
const output = 'preview_screenshots'
mkdirSync(output, { recursive: true })
const url = 'http://127.0.0.1:16649',
  backend = 'http://127.0.0.1:16648'
const server = spawn(process.execPath, ['game-server/dist/index.mjs'], {
  env: {
    ...process.env,
    NODE_ENV: 'development',
    REALM_TEST: '0',
    GAME_URL: url,
    HOST: '127.0.0.1',
    GAME_DB: ':memory:',
    DATABASE_URL: '',
    PORT: '16648',
    BOT_COUNT: '32',
    XLAYER_NETWORK: 'testnet',
  },
  stdio: 'inherit',
})
let web: PreviewServer | undefined, browser: Browser | undefined
try {
  for (let i = 0; i < 120; i++) {
    if (
      await fetch(backend + '/health')
        .then((r) => r.ok)
        .catch(() => false)
    )
      break
    await wait(100)
  }
  assert.ok((await fetch(backend + '/health')).ok)
  web = await preview({
    configFile: false,
    root: 'game-client',
    preview: {
      host: '127.0.0.1',
      port: 16649,
      strictPort: true,
      proxy: { '/api': backend, '/ws': { target: backend, ws: true } },
    },
  })
  browser = await chromium.launch({
    headless: true,
    ...(process.platform === 'win32' ? { channel: 'msedge' } : {}),
    args: [
      '--enable-unsafe-swiftshader',
      '--disable-background-networking',
      '--disable-renderer-backgrounding',
    ],
  })
  const p = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 })
  let frame: Frame | undefined
  const closed = new Promise<void>((resolve) =>
    p.once('websocket', (ws) => ws.once('close', () => resolve())),
  )
  const issues: string[] = [],
    events = new Set<string>()
  p.on('pageerror', (e) => issues.push(e.message))
  p.on('console', (m) => {
    if (m.type() === 'error') issues.push(m.text())
  })
  p.on('response', (r) => {
    if (!r.ok() && r.status() >= 400) issues.push(r.status() + ' ' + r.url())
  })
  p.on('websocket', (ws) =>
    ws.on('framereceived', ({ payload }) => {
      const f = JSON.parse(payload.toString()).frame as Frame | undefined
      if (f) {
        frame = f
        if (f.zone === 'red')
          for (const e of f.events)
            if (e.source === f.self || e.target === f.self)
              events.add(e.kind + (e.skill ? '/' + e.skill : ''))
      }
    }),
  )
  const click = (key: string) => p.getByTestId(key).first().click()
  async function sample() {
    return p.evaluate(async () => {
      const canvas = document.querySelector<HTMLCanvasElement>('.surface canvas')!
      const gl = canvas.getContext('webgl2') || canvas.getContext('webgl')
      const ext = gl?.getExtension('WEBGL_debug_renderer_info')
      const gpu = gl && ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unreported'
      const boxes = Array.from(
        document.querySelectorAll<HTMLElement>('.hud > *, .realm > .chat-tab,.realm>.welcome'),
      )
        .filter((el) => getComputedStyle(el).opacity !== '0')
        .map((el) => el.getBoundingClientRect())
      const covered = boxes.reduce((sum, b) => sum + b.width * b.height, 0)
      const free = +((1 - covered / innerWidth / innerHeight) * 100).toFixed(2)
      const start = performance.now(),
        n = Number(canvas.dataset.frames)
      const frames: number[] = []
      while (performance.now() - start < 6000) {
        await new Promise(requestAnimationFrame)
        frames.push(performance.now())
      }
      const time = performance.now() - start,
        drawn = Number(canvas.dataset.frames) - n
      const durations = frames
        .slice(1)
        .map((t, i) => t - frames[i])
        .sort((a, b) => a - b)
      return {
        gpu,
        familyModels: Number(canvas.dataset.families),
        activeRigs: Number(canvas.dataset.rigs),
        webglStatus: gl?.getError(),
        backend: canvas.dataset.backend,
        canvas: [canvas.width, canvas.height],
        free,
        drawn,
        ms: Math.round(time),
        fps: +((1000 * drawn) / time).toFixed(2),
        rafP95ms: +durations[Math.floor(0.95 * durations.length)].toFixed(2),
      }
    })
  }
  await p.goto(url + '/?lang=zh')
  await p.locator('.surface canvas').waitFor()
  const still = async (name: string, selector: string) => {
    const art = p.locator(selector)
    await art.first().waitFor()
    await art.evaluateAll(async (nodes) => {
      await document.fonts.ready
      await Promise.all(
        nodes.map((node) => (node instanceof HTMLImageElement ? node.decode() : Promise.resolve())),
      )
    })
    await wait(1150)
    await p.screenshot({ path: output + '/' + name + '.png' })
  }
  await still('opening', '.opening-screen .start-backdrop')
  await click('guest')
  await click('skip-intro')
  await click('welcome')
  await still('recruitment', '.recruit-screen .start-backdrop')
  await click('summon-10')
  await still('formation', '.draws .sr-holo img')
  await click('draw-team')
  const teamChange = p.waitForResponse(
    (r) => r.url().endsWith('/api/action') && r.request().postDataJSON()?.type === 'team',
  )
  await p.getByRole('button', { name: '副猴 1', exact: true }).click()
  await p
    .locator(
      '.panel-team .unit:has(.sr-holo:is([data-rarity="SSR"],[data-rarity="MYTHIC"])) [data-testid=team]:enabled',
    )
    .first()
    .click()
  assert.ok((await teamChange).ok())
  await p.waitForSelector('.panel-team .sr-card.selected')
  await p.keyboard.press('Escape')
  await p.getByTestId('welcome').waitFor({ state: 'hidden' })
  await wait(4500)
  assert.equal(frame?.zone, 'city')
  const city = await sample()
  await p.screenshot({ path: output + '/signal-city.png' })
  console.log('CITY', city)
  await click('expedition')
  await click('zone-red')
  await click('enter')
  await p.locator('.battle:not([inert])').waitFor()
  // Give the first region its entrance push, then engage a roaming squad by
  // selecting their actual current coordinates on the in-game tactical map.
  await wait(1250)
  const field = frame!
  const origin = field.entities.find((e) => e.id === field.self)!
  const dist = (pos: { x: number; y: number }) => Math.hypot(pos.x - origin.x, pos.y - origin.y)
  const rival = field.entities
    .filter((e) => e.kind === 'bot' && dist(e) < 24)
    .sort((a, b) => dist(a) - dist(b))[0]
  if (rival && dist(rival) > 5.5) {
    await p.keyboard.press('m')
    const map = p.locator('.radar.large svg')
    const rect = await map.boundingBox()
    assert.ok(rect)
    await map.click({
      position: {
        x: rect.width * (0.5 + (0.47 * rival.x) / field.radius),
        y: rect.height * (0.5 + (0.47 * rival.y) / field.radius),
      },
    })
    await p.locator('.battle:not([inert])').waitFor()
    for (let i = 0; i < 50; i++) {
      const live = frame!
      const me = live.entities.find((e) => e.id === live.self)!
      const foe = live.entities.find((e) => e.id === rival.id)
      if (!foe || Math.hypot(foe.x - me.x, foe.y - me.y) < 5.5) break
      await wait(65)
    }
  }
  await click('go-enemy')
  for (let i = 0; i < 120; i++) {
    const f = frame!,
      hero = f.entities.find((e) => e.id === f.self)!
    if (f.entities.some((e) => e.id !== hero.id && Math.hypot(e.x - hero.x, e.y - hero.y) < 6.9)) break
    await wait(65)
  }
  await p.getByText('自动普攻', { exact: true }).click()
  await p.keyboard.press('e')
  await p.mouse.move(1360, 785)
  await wait(175)
  await p.screenshot({ path: output + '/red-zone.png' })
  const red = await sample()
  console.log('RED', red, [...events])
  assert.equal(String(frame?.zone), 'red')
  await p.locator('.hud .top-actions button[title="游戏设置"]').click()
  await p.getByRole('button', { name: '返回登录页' }).click()
  await p.getByTestId('guest').waitFor()
  await Promise.race([
    closed,
    wait(3500).then(() => {
      throw Error('Game socket still open')
    }),
  ])
  const decoded = await p.evaluate(async () => {
    let count = 0,
      min = Infinity
    for (let i = 0; i < 1048; i += 4) {
      await Promise.all(
        Array.from({ length: 4 }, async (_, j) => {
          const pic = await createImageBitmap(await (await fetch('/hd/' + (i + j) + '.webp')).blob())
          min = Math.min(min, pic.width, pic.height)
          count++
          pic.close()
        }),
      )
    }
    return { count, shortestEdge: min }
  })
  assert.equal(decoded.count, 1048)
  console.log('Decoded originals', decoded)
  const report = {
    time: new Date(),
    browser: browser.version(),
    build: 'dist',
    testClock: false,
    city,
    red,
    combat: [...events],
    decoded,
    issues,
  }
  writeFileSync(output + '/metrics.json', JSON.stringify(report, null, 2))
  assert.deepEqual(issues, [])
  assert.ok(events.has('skill/e') || events.has('hit'))
  for (const v of [city, red]) {
    assert.equal(v.familyModels, 8)
    assert.ok(v.activeRigs >= 3)
    assert.equal(v.webglStatus, 0)
    assert.ok(v.free >= 82)
    assert.ok(v.fps >= 55)
  }
} finally {
  await browser?.close()
  await web?.close()
  server.kill()
}
