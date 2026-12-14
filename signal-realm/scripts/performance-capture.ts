/**
 * Record the playable client using only regular controls. Run after build:all:
 * npx tsx scripts/performance-capture.ts [output-directory]
 * Add --wide to capture all 1920 × 1080 instead of the central 1280 × 720. DOM overlays and
 * menus are excluded. There are no synthetic poses, frame repeats or speedups.
 */
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync, statSync } from 'node:fs'
import { spawn, spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { chromium, type Browser } from 'playwright'
import { preview, type PreviewServer } from 'vite'
import type { Frame, Skill } from '../shared/world'

const out = process.argv[2] || 'work/realm-capture-20261213'
mkdirSync(out, { recursive: true })
const wide = process.argv.includes('--wide')
const url = 'http://127.0.0.1:16749'
const backend = 'http://127.0.0.1:16748'
const server = spawn(process.execPath, ['game-server/dist/index.mjs'], {
  env: {
    ...process.env,
    NODE_ENV: 'development',
    REALM_TEST: '0',
    GAME_URL: url,
    HOST: '127.0.0.1',
    GAME_DB: ':memory:',
    DATABASE_URL: '',
    PORT: '16748',
    BOT_COUNT: '32',
    XLAYER_NETWORK: 'testnet',
  },
  stdio: 'inherit',
})

let web: PreviewServer | undefined
let browser: Browser | undefined
try {
  for (let i = 0; i < 120; i++) {
    assert.equal(server.exitCode, null, 'isolated game server stopped')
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
      port: 16749,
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
  const viewport = { width: 1920, height: 1080 }
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1 })
  page.setDefaultTimeout(8500)
  const issues: string[] = []
  const events: string[] = []
  let frame: Frame | undefined
  let recording = false
  let cityDistance = 0
  page.on('pageerror', (e) => issues.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') issues.push(m.text())
  })
  page.on('response', (r) => {
    if (r.status() >= 400) issues.push(r.status() + ' ' + r.url())
  })
  page.on('websocket', (ws) =>
    ws.on('framereceived', ({ payload }) => {
      const f = JSON.parse(payload.toString()).frame as Frame | undefined
      if (!f) return
      if (recording) {
        if (f.zone === 'city' && frame?.zone === 'city') {
          const last = frame.entities.find((e) => e.id === f.self)
          const now = f.entities.find((e) => e.id === f.self)
          if (last && now) cityDistance += Math.hypot(now.x - last.x, now.y - last.y)
        }
        if (f.zone === 'red' || f.intro !== undefined)
          for (const ev of f.events) {
            if (ev.source === f.self) events.push(ev.kind === 'skill' && ev.skill ? ev.skill : ev.kind)
            if (ev.target === f.self && ev.kind === 'hit') events.push('struck')
          }
      }
      frame = f
    }),
  )
  const click = (id: string) => page.getByTestId(id).first().click()
  const key = (button: string) => page.keyboard.press(button)
  const zoom = async () => {
    await page.locator('button[title="游戏设置"]').click()
    await page.getByLabel('镜头缩放').press('End')
    await key('Escape')
    await key('F9')
    await page.locator('.clean-frame').waitFor()
  }
  // Record only the in-game Web Audio master in this isolated test page.
  // No microphone, OS output or other tabs are accessed.
  await page.addInitScript(() => {
    const state = window as Window & { realmSound?: MediaStream }
    const make = AudioContext.prototype.createDynamicsCompressor
    AudioContext.prototype.createDynamicsCompressor = function () {
      const master = make.call(this)
      const output = this.createMediaStreamDestination()
      master.connect(output)
      state.realmSound = output.stream
      return master
    }
  })
  await page.goto(url + '/?lang=zh')
  const stage = page.locator('.surface canvas')
  await stage.waitFor()
  await click('guest')
  await page.getByTestId('rift').waitFor()
  await zoom()
  const trim = !!process.env.FFMPEG
  const camera = await page.evaluateHandle(
    ({ wide, trim }) => {
      const original = document.querySelector<HTMLCanvasElement>('.surface canvas')!
      const surface = document.createElement('canvas')
      const width = (surface.width = wide ? 1920 : 1280)
      const height = (surface.height = wide ? 1080 : 720)
      const ctx = surface.getContext('2d', { alpha: false })!
      const cropX = (original.width - width) / 2
      const cropY = (original.height - height) / 2
      const track = (wide ? original : surface).captureStream()
      const sound = (window as Window & { realmSound?: MediaStream }).realmSound
      if (!sound) throw Error('No game audio bus')
      track.addTrack(sound.getAudioTracks()[0])
      const mimeType = 'video/webm;codecs=vp8,opus'
      const encoder = new MediaRecorder(track, {
        mimeType,
        videoBitsPerSecond: wide ? 24_000_000 : 16_000_000,
      })
      const chunks: Blob[] = []
      const photos: Record<string, HTMLCanvasElement> = {}
      const clips: Array<{
        scene: string
        ms: number
        clientFPS: number
        maxFrameMs: number
        gapAtMs: number
        captureFPS: number
        rigRange: number[]
        actions: string[]
      }> = []
      let count = 0,
        first = 0,
        initial = 0,
        marker = '',
        scene = ''
      let min = Infinity,
        max = 0
      const seen = new Set<string>()
      encoder.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data)
      }
      let failed = false
      encoder.onerror = () => {
        failed = true
      }
      // The game updates this public counter in Pixi's ticker. Read only complete
      // render passes in that same rAF task, before WebGL clears its backbuffer.
      let lastFrame = 0,
        maxFrameMs = 0,
        gapAtMs = 0,
        warmStart = 0,
        preRoll = 0
      const sourceFrames = new MutationObserver(() => {
        if (!scene) return
        const time = performance.now()
        if (time - lastFrame > maxFrameMs) {
          maxFrameMs = time - lastFrame
          gapAtMs = time - first
        }
        lastFrame = time
        if (!wide || marker) ctx.drawImage(original, cropX, cropY, width, height, 0, 0, width, height)
        if (scene === 'warm') return
        count++
        const { rigs, action } = original.dataset
        min = Math.min(min, Number(rigs ?? 0))
        max = Math.max(max, Number(rigs ?? 0))
        if (action) seen.add(action)
        if (marker) {
          const still = document.createElement('canvas')
          still.width = width
          still.height = height
          still.getContext('2d')!.drawImage(surface, 0, 0)
          photos[marker] = still
          marker = ''
        }
      })
      sourceFrames.observe(original, { attributes: true, attributeFilter: ['data-frames'] })
      return {
        warm() {
          if (!trim) return
          scene = 'warm'
          warmStart = performance.now()
          encoder.start(500)
        },
        begin(name: string) {
          initial = Number(original.dataset.frames)
          first = performance.now()
          if (scene === 'warm') preRoll = (first - warmStart) / 1000
          lastFrame = first
          maxFrameMs = gapAtMs = 0
          count = 0
          min = Infinity
          max = 0
          seen.clear()
          scene = name
          if (encoder.state === 'inactive') encoder.start(500)
          else if (encoder.state === 'paused') encoder.resume()
        },
        mark(name: string) {
          marker = name
        },
        end() {
          encoder.pause()
          const ms = Math.round(performance.now() - first)
          clips.push({
            scene,
            ms,
            maxFrameMs: +maxFrameMs.toFixed(2),
            gapAtMs: +gapAtMs.toFixed(2),
            clientFPS: +(((Number(original.dataset.frames) - initial) * 1000) / ms).toFixed(2),
            captureFPS: +((count * 1000) / ms).toFixed(2),
            rigRange: [min, max],
            actions: [...seen],
          })
          scene = ''
        },
        async finish() {
          sourceFrames.disconnect()
          if (failed || encoder.state === 'inactive') throw Error('Video capture failed')
          await new Promise<void>((resolve) => {
            encoder.onstop = () => resolve()
            encoder.stop()
          })
          track.getTracks().forEach((t) => t.stop())
          const film = new Blob(chunks, { type: mimeType })
          const playback = document.createElement('video')
          playback.src = URL.createObjectURL(film)
          playback.muted = true
          await playback.play()
          playback.pause()
          URL.revokeObjectURL(playback.src)
          const movie = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader()
            reader.onerror = () => reject(reader.error)
            reader.onload = () => resolve(String(reader.result).split(';base64,').at(-1)!)
            reader.readAsDataURL(film)
          })
          const images = Object.entries(photos).map(
            ([key, canvas]) => [key, canvas.toDataURL('image/png').split(',')[1]] as const,
          )
          return {
            movie,
            preRoll,
            images,
            clips,
            codec: encoder.mimeType,
            width: playback.videoWidth,
            height: playback.videoHeight,
            duration: Number.isFinite(playback.duration)
              ? playback.duration - preRoll
              : clips.reduce((a, c) => a + c.ms, 0) / 1000,
          }
        },
      }
    },
    { wide, trim },
  )
  const mark = (name: string) => camera.evaluate((c, n) => c.mark(n), name)
  const start = async (name: string) => {
    recording = true
    await camera.evaluate((c, n) => c.begin(n), name)
  }
  const stop = async () => {
    await camera.evaluate((c) => c.end())
    recording = false
  }
  const down = (button: string) => page.keyboard.down(button)
  const up = (button: string) => page.keyboard.up(button)
  // The intro adds a wave nine seconds into the playable demo. Frame its
  // arrival and the trial captain's first strike using the actual room clock.
  await camera.evaluate((c) => c.warm())
  for (let i = 0; i < 240 && (frame?.intro ?? 0) > 51.5; i++) await wait(50)
  assert.ok(frame?.intro)
  await start('prologue')
  await wait(690)
  await key('j')
  await wait(190)
  await mark('opening-strike')
  await wait(510)
  await key('r')
  await wait(1420)
  await stop()
  await key('F9')
  await click('skip-intro')
  await page.getByTestId('welcome').waitFor()
  await key('F9')
  await page.locator('.clean-frame').waitFor()
  await wait(1950)
  assert.equal(frame?.zone, 'city')
  await start('city')
  await wait(wide ? 1820 : 660)
  await down('d')
  await wait(630)
  await mark('stride')
  await wait(390)
  await down('s')
  await wait(365)
  await up('d')
  await wait(240)
  await down('a')
  await wait(290)
  await up('s')
  await wait(640)
  await down('w')
  await wait(390)
  await up('a')
  await wait(310)
  await down('d')
  await wait(350)
  await up('w')
  await wait(450)
  await up('d')
  if (wide) {
    // Real 180 degree redirect and a full stop, independent of the earlier
    // banked turns. No teleport or test clock is involved.
    await wait(380)
    await down('a')
    await wait(990)
    await up('a')
    await down('d')
    await wait(90)
    await mark('pivot')
    await wait(540)
    await up('d')
    await wait(870)
  } else await wait(770)
  await stop()
  await key('F9')
  await click('expedition')
  await click('zone-red')
  await click('enter')
  await page.locator('.battle:not([inert])').waitFor()
  await key('F9')
  await page.locator('.clean-frame').waitFor()
  await wait(160)
  assert.equal(String(frame?.zone), 'red')
  const cast = async (skill: Skill, offset: number, rest: number) => {
    const from = events.length
    await key(skill === 'roll' ? 'Space' : skill === 'attack' ? 'j' : skill)
    for (let i = 0; i < 100 && !events.includes(skill, from); i++) await wait(15)
    assert.ok(events.includes(skill, from), 'unconfirmed skill ' + skill)
    await wait(offset)
    await mark(skill)
    await wait(rest)
  }
  await start('red')
  await wait(60)
  await cast('attack', 145, 450)
  if (wide) {
    await down('s')
    await wait(155)
    await cast('attack', 135, 380)
    await up('s')
    // Allow the 550 ms cooldown and the next authoritative room tick.
    await wait(205)
    await cast('attack', 143, 420)
  }
  await down('a')
  await wait(220)
  await cast('roll', 165, 150)
  await up('a')
  await wait(510)
  await page.mouse.move(1350, 650)
  await cast('q', 145, 630)
  await cast('e', 250, 670)
  await down('d')
  await wait(520)
  await up('d')
  await cast('r', 280, 1380)
  await stop()
  const { movie, images, ...film } = await camera.evaluate((c) => c.finish())
  await key('F9')
  await page.locator('.hud .top-actions button[title="游戏设置"]').click()
  await page.getByRole('button', { name: '返回登录页' }).click()
  await page.getByTestId('guest').waitFor()
  const bytes = Buffer.from(movie, 'base64')
  assert.ok(bytes.length > 100_000, 'empty recording ' + bytes.length + ' ' + JSON.stringify(film))
  assert.equal(film.width, wide ? 1920 : 1280)
  assert.equal(film.height, wide ? 1080 : 720)
  assert.equal(images.length, wide ? 8 : 7)
  assert.ok(cityDistance > 12)
  assert.ok(events.includes('hit'), 'no combat hits')
  assert.deepEqual(issues, [])
  // A local FFmpeg transcodes without resampling the original VFR timing.
  // A browser-only run emits playable WebM.
  const ffmpeg = process.env.FFMPEG
  const file = ffmpeg ? 'performance.mp4' : 'performance.webm'
  if (ffmpeg) {
    const result = spawnSync(
      ffmpeg,
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-i',
        'pipe:0',
        '-ss',
        film.preRoll.toFixed(5),
        '-map',
        '0:v:0',
        '-map',
        '0:a:0',
        '-c:a',
        'aac',
        '-b:a',
        '160k',
        '-codec:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '16',
        '-pix_fmt',
        'yuv420p',
        '-fps_mode',
        'vfr',
        '-movflags',
        '+faststart',
        '-y',
        join(out, file),
      ],
      { input: bytes, timeout: 90000 },
    )
    assert.equal(result.status, 0, String(result.error ?? result.stderr))
  } else writeFileSync(join(out, file), bytes)
  for (const [name, b64] of images) writeFileSync(join(out, name + '.png'), Buffer.from(b64, 'base64'))
  const report = {
    time: new Date(),
    browser: browser.version(),
    viewport,
    hud: 'F9',
    zoom: 1.5,
    wide,
    build: 'dist',
    testClock: false,
    file,
    bytes: statSync(join(out, file)).size,
    ...film,
    codec: ffmpeg ? 'video/mp4;codecs=avc1,mp4a.40.2' : film.codec,
    cityDistance: +cityDistance.toFixed(2),
    events,
    issues,
  }
  writeFileSync(join(out, 'performance.json'), JSON.stringify(report, null, 2) + '\n')
  console.log(report)
} finally {
  await browser?.close()
  await web?.close()
  server.kill()
}
