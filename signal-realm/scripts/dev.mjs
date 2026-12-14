import { spawn } from 'node:child_process'
import { createServer } from 'vite'
import 'dotenv/config'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
if (!process.env.JWT_SECRET && process.env.NODE_ENV !== 'production' && process.env.GAME_DB !== ':memory:') {
  const file = 'game-server/data/.local-session'
  mkdirSync('game-server/data', { recursive: true })
  try {
    writeFileSync(file, randomBytes(48).toString('base64url'), { flag: 'wx', mode: 0o600 })
  } catch (e) {
    if (e.code !== 'EEXIST') throw e
  }
  process.env.JWT_SECRET = readFileSync(file, 'utf8')
}
process.on('message', (message) => {
  if (message === 'shutdown') void stop(0)
})
const api = spawn(process.execPath, ['--import', 'tsx', 'game-server/src/index.ts'], { stdio: 'inherit' })
let web,
  closing = false
async function stop(code) {
  if (closing) return
  closing = true
  if (!api.killed) api.kill()
  await web?.close()
  process.exit(code)
}
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => stop(0))
api.on('exit', (code) => stop(code ?? 1))
try {
  web = await createServer(process.env.REALM_TEST === '1' ? { server: { watch: null, hmr: false } } : {})
  await web.listen()
  web.printUrls()
} catch (err) {
  console.error(err)
  await stop(1)
}
