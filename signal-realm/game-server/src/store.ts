import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import pg from 'pg'

export interface Database {
  load<T>(domain: string, init: () => T): Promise<T>
  change<T, R>(domain: string, fn: (state: T) => R): Promise<{ state: T; result: R }>
  close(): Promise<void>
}
export const migration =
  'CREATE TABLE IF NOT EXISTS signal_realm_v1 (domain VARCHAR(80) PRIMARY KEY, state TEXT NOT NULL, revision BIGINT NOT NULL DEFAULT 0)'
class SQLite implements Database {
  private db: DatabaseSync
  constructor(path: string) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
    this.db = new DatabaseSync(path)
    this.db.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;' + migration)
  }
  private get<T>(d: string): T {
    const row = this.db.prepare('SELECT state FROM signal_realm_v1 WHERE domain=?').get(d)
    if (!row) throw Error('Realm not initialized')
    return JSON.parse(String(row.state))
  }
  async load<T>(d: string, init: () => T): Promise<T> {
    if (!this.db.prepare('SELECT 1 FROM signal_realm_v1 WHERE domain=?').get(d))
      this.db
        .prepare('INSERT OR IGNORE INTO signal_realm_v1(domain,state) VALUES(?,?)')
        .run(d, JSON.stringify(init()))
    return this.get<T>(d)
  }
  async change<T, R>(d: string, fn: (state: T) => R) {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const state = this.get<T>(d),
        result = fn(state)
      if (result instanceof Promise) throw Error('Transaction callback must be synchronous')
      this.db
        .prepare('UPDATE signal_realm_v1 SET state=?, revision=revision+1 WHERE domain=?')
        .run(JSON.stringify(state), d)
      this.db.exec('COMMIT')
      return { state, result }
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }
  async close() {
    this.db.close()
  }
}
type Queryable = { query: (q: string, args?: any[]) => Promise<{ rows: any[] }> }
type Lease = Queryable & { release: () => void }
export class Postgres implements Database {
  constructor(private pool: Queryable & { connect(): Promise<Lease>; end(): Promise<void> }) {}
  async migrate() {
    await this.pool.query(migration)
  }
  async load<T>(d: string, init: () => T): Promise<T> {
    await this.pool.query(
      'INSERT INTO signal_realm_v1(domain,state) VALUES($1,$2) ON CONFLICT(domain) DO NOTHING',
      [d, JSON.stringify(init())],
    )
    return JSON.parse(
      (await this.pool.query('SELECT state FROM signal_realm_v1 WHERE domain=$1', [d])).rows[0].state,
    )
  }
  async change<T, R>(d: string, fn: (state: T) => R) {
    const c = await this.pool.connect()
    try {
      await c.query('BEGIN')
      const state: T = JSON.parse(
        (await c.query('SELECT state FROM signal_realm_v1 WHERE domain=$1 FOR UPDATE', [d])).rows[0].state,
      )
      const result = fn(state)
      if (result instanceof Promise) throw Error('Transaction callback must be synchronous')
      await c.query('UPDATE signal_realm_v1 SET state=$1,revision=revision+1 WHERE domain=$2', [
        JSON.stringify(state),
        d,
      ])
      await c.query('COMMIT')
      return { state, result }
    } catch (e) {
      await c.query('ROLLBACK')
      throw e
    } finally {
      c.release()
    }
  }
  async close() {
    await this.pool.end()
  }
}
export async function openStore(
  url = process.env.DATABASE_URL,
  path = process.env.GAME_DB || 'game-server/data/realm.sqlite',
): Promise<Database> {
  if (!url) return new SQLite(path)
  const pool = new pg.Pool({ connectionString: url, max: 8, connectionTimeoutMillis: 8000 })
  pool.on('error', (e) => console.error('Database pool', e.message))
  const db = new Postgres(pool)
  await db.migrate()
  return db
}
// One serialized queue per world. Never mutate live state before a durable commit.
export class DocumentStore<T> {
  private pending: Promise<unknown> = Promise.resolve()
  constructor(
    private db: Database,
    private name: string,
    public current: T,
  ) {}
  write<R>(fn: (s: T) => R): Promise<R> {
    const work = this.pending.then(async () => {
      const tx = await this.db.change(this.name, fn)
      this.current = tx.state
      return tx.result
    })
    this.pending = work.catch(() => {})
    return work
  }
  flush() {
    return this.pending
  }
}
