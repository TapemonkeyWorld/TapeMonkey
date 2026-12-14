/** Run only against a freshly initialized loopback cluster.
 * Set PG_BIN to the directory containing initdb, postgres and pg_ctl.
 * This smoke test never uses a caller's DATABASE_URL or PGDATA. */
import assert from 'node:assert/strict'
import { hexlify } from 'ethers'
import { randomBytes, randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, basename, dirname, isAbsolute } from 'node:path'
import { realpathSync, mkdtempSync, writeFileSync, rmSync, unlinkSync } from 'node:fs'
import pg from 'pg'
import { openStore, type Database } from '../game-server/src/store.ts'

const bin = process.env.PG_BIN
if (!bin || !isAbsolute(bin)) throw Error('Set PG_BIN to a PostgreSQL server binary directory')
const parent = realpathSync(tmpdir())
const dir = mkdtempSync(join(parent, 'signal-realm-setup-'))
const cluster = join(dir, 'data')
const pgEnv = { ...process.env }
for (const key of Object.keys(pgEnv)) {
  if (key.startsWith('PG') || key === 'DATABASE_URL') delete pgEnv[key]
}
function run(name: string, ...args: string[]) {
  return execFileSync(join(bin!, name + (process.platform === 'win32' ? '.exe' : '')), args, {
    windowsHide: true,
    cwd: dir,
    encoding: 'utf8',
    env: pgEnv,
    timeout: 60000,
    stdio: name === 'pg_ctl' ? 'ignore' : ['ignore', 'pipe', 'pipe'],
  })
}
async function freePort() {
  const s = createServer()
  await new Promise<void>((ok, fail) => s.once('error', fail).listen(0, '127.0.0.1', ok))
  const a = s.address()
  assert(a && typeof a === 'object')
  await new Promise<void>((ok, fail) => s.close((err) => (err ? fail(err) : ok())))
  return a.port
}
type Balance = { stock: number; receipts: string[]; sales: number; counter: number }
const create = (): Balance => ({ stock: 100, receipts: [], sales: 0, counter: 0 })
const tests: Database[] = []
const old = process.env.DATABASE_URL
let live = false
let client: pg.Client | undefined
try {
  const port = await freePort()
  const password = randomBytes(32).toString('hex')
  const secret = join(dir, 'one-use')
  writeFileSync(secret, password + '\n', { mode: 0o600, flag: 'wx' })
  try {
    run(
      'initdb',
      '-D',
      cluster,
      '-U',
      'realmsmoke',
      '--no-locale',
      '--encoding=UTF8',
      '--auth=scram-sha-256',
      '--pwfile=' + secret,
    )
  } finally {
    unlinkSync(secret)
  }
  run(
    'pg_ctl',
    '-D',
    cluster,
    '-w',
    '-l',
    join(dir, 'postgres.log'),
    '-o',
    '-h 127.0.0.1 -p ' + port + ' -c max_connections=64',
    'start',
  )
  live = true
  const url = 'postgresql://realmsmoke:' + password + '@127.0.0.1:' + port + '/postgres'
  process.env.DATABASE_URL = url
  client = new pg.Client({ connectionString: url })
  await client.connect()
  const {
    rows: [env],
  } = await client.query(
    "SELECT current_setting('server_version') AS version, inet_server_addr()::text AS addr, current_setting('data_directory') AS dir",
  )
  assert.equal(env.addr, '127.0.0.1/32')
  assert.equal(realpathSync(env.dir), realpathSync(cluster))
  const id = 'smoke-' + randomUUID()
  for (let i = 0; i < 4; i++) tests.push(await openStore())
  await Promise.all(tests.map((db) => db.load(id, create)))
  // Four independent pools must see the same locked row. At most ten purchases fit.
  const buy = async (i: number) =>
    tests[i % 4].change<Balance, void>(id, (s) => {
      if (s.stock < 10) throw Error('insufficient')
      s.stock -= 10
      s.sales++
    })
  const buys = await Promise.allSettled(Array.from({ length: 40 }, (_, i) => buy(i)))
  assert.equal(buys.filter((x) => x.status === 'fulfilled').length, 10)
  assert(buys.every((x) => x.status === 'fulfilled' || x.reason.message === 'insufficient'))
  // A duplicated receipt can finalize once even when all requests arrive together.
  const deliveries = await Promise.allSettled(
    Array.from({ length: 48 }, (_, i) =>
      tests[i % 4].change<Balance, void>(id, (s) => {
        if (s.receipts.includes('unique')) throw Error('already delivered')
        s.receipts.push('unique')
        s.stock += 7
      }),
    ),
  )
  assert.equal(deliveries.filter((x) => x.status === 'fulfilled').length, 1)
  assert(deliveries.every((x) => x.status === 'fulfilled' || x.reason.message === 'already delivered'))
  await Promise.all(
    Array.from({ length: 192 }, (_, i) => tests[i % 4].change<Balance, number>(id, (s) => ++s.counter)),
  )
  await assert.rejects(
    tests[0].change<Balance, never>(id, (s) => {
      s.stock = 9999
      throw Error('force rollback')
    }),
    /force rollback/,
  )
  await assert.rejects(
    tests[1].change<Balance, Promise<void>>(id, async (s) => {
      s.counter = 0
    }),
    /synchronous/,
  )
  const check = await openStore()
  tests.push(check)
  const state = await check.load(id, create)
  assert.deepEqual(state, { stock: 7, receipts: ['unique'], sales: 10, counter: 192 })
  const {
    rows: [row],
  } = await client.query('SELECT revision FROM signal_realm_v1 WHERE domain=$1', [id])
  assert.equal(Number(row.revision), 203)
  // Run the actual wallet bridge inside the same isolated database.
  process.env.NODE_ENV = 'test'
  process.env.XLAYER_NETWORK = 'testnet'
  process.env.BOT_COUNT = '0'
  const { openRealm } = await import('../game-server/src/realm.ts')
  const { chip, program } = await import('../game-server/src/domain.ts')
  const official = await openRealm(check, true)
  const demo = await openRealm(check, false)
  const sender = await official.account(hexlify(randomBytes(20)))
  const recipient = await official.account(hexlify(randomBytes(20)))
  const lockId = hexlify(randomBytes(32))
  const receipt = ['1952', hexlify(randomBytes(20)), lockId].join(':')
  const design = chip(program[0], sender, 'Ruby')
  await official.store.write((s) => {
    s.players[sender].crystal = 75
    s.players[sender].chips.push(design)
  })
  const bridge = official.bridge()
  await Promise.all([bridge.lock(sender, lockId, 10), bridge.lock(sender, lockId, 10)])
  assert.equal(official.state.players[sender].crystal, 65)
  await assert.rejects(bridge.lock(recipient, lockId, 10))
  await assert.rejects(bridge.lock(sender, lockId, 11))
  await assert.rejects(demo.bridge().lock(sender, lockId, 10))
  assert.equal((await bridge.list(sender)).length, 1)
  const twice = await Promise.allSettled([
    bridge.deliver(recipient, 10, receipt),
    bridge.deliver(recipient, 10, receipt),
  ])
  assert.equal(twice.filter((x) => x.status === 'fulfilled').length, 1)
  assert.equal(official.state.players[recipient].crystal, 10)
  assert.equal((await bridge.list(sender)).length, 0)
  const expires = Date.now() + 86400000
  assert(bridge.license)
  await bridge.license(recipient, sender, design.hash, expires)
  await bridge.license(recipient, sender, design.hash, expires)
  assert.equal(
    official.state.players[recipient].chips.filter((c) => c.expires && c.hash === design.hash).length,
    1,
  )
  const restarted = await openRealm(check, true)
  await assert.rejects(restarted.bridge().deliver(recipient, 10, receipt))
  assert.equal(restarted.state.players[recipient].crystal, 10)
  console.log(
    JSON.stringify(
      {
        ok: true,
        engine: 'PostgreSQL',
        version: env.version,
        loopback: true,
        connections: '4 pools x 8 + independent reconnect',
        migrations: 5,
        attemptedPurchases: 40,
        settledPurchases: 10,
        attemptedRedemptions: 48,
        settledRedemptions: 1,
        serialIncrements: 192,
        explicitRollback: true,
        asyncRejected: true,
        walletBridge: {
          demoIsolated: true,
          quantityLockedOnce: true,
          receiptRedeemedOnce: true,
          duplicateLicenceMerged: true,
          deliveryReplayRejectedAfterReopen: true,
        },
        reopenedState: state,
        revision: Number(row.revision),
      },
      null,
      2,
    ),
  )
} finally {
  if (old === undefined) delete process.env.DATABASE_URL
  else process.env.DATABASE_URL = old
  await Promise.allSettled(tests.map((x) => x.close()))
  await client?.end().catch(() => {})
  if (live) run('pg_ctl', '-D', cluster, '-w', '-m', 'fast', 'stop')
  const actual = realpathSync(dir)
  if (
    actual === dir &&
    dirname(actual) === parent &&
    /^signal-realm-setup-[A-Za-z0-9]+$/.test(basename(actual))
  ) {
    rmSync(actual, { recursive: true, maxRetries: 3, retryDelay: 300 })
  } else throw Error('Unrecognized temporary cluster path')
}
