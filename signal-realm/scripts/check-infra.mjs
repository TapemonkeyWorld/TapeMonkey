/** Read-only release checks. Never reads .env or deployment JSON, builds images,
 * starts a daemon or contacts a registry. Optional local CLIs only parse config. */
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { resolve, relative, sep } from 'node:path'
import { spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { parse } from 'yaml'

const cwd = fileURLToPath(new URL('../', import.meta.url))
const text = (name) => readFileSync(resolve(cwd, name), 'utf8')
const compose = text('docker-compose.prod.yml')
const config = parse(compose)
const file = text('Dockerfile')
const proxy = text('Caddyfile')
const dockerIgnore = text('.dockerignore')
  .split(/\r?\n/)
  .filter((v) => v && !v.startsWith('#'))
const app = config.services['game-server'],
  db = config.services.postgres,
  edge = config.services.caddy
assert.deepEqual(Object.keys(config.services).sort(), ['caddy', 'game-server', 'postgres'])
assert(config.networks.database.internal)
assert.deepEqual(db.networks, ['database'])
assert(!app.ports && !db.ports && edge.ports.includes('443:443') && edge.ports.includes('80:80'))
assert.equal(app.depends_on.postgres.condition, 'service_healthy')
assert.equal(edge.depends_on['game-server'].condition, 'service_healthy')
assert(app.read_only && app.volumes.includes('./deployments:/realm/deployments:ro'))
assert.match(app.healthcheck.test.join(' '), /127\.0\.0\.1:8787\/health/)
assert.equal(app.environment.NODE_ENV, 'production')
assert.equal(app.environment.HOST, '0.0.0.0')
assert.equal(app.environment.PORT, '8787')
assert.match(app.environment.DATABASE_URL, /@postgres:5432\/realm/)
assert.match(app.environment.JWT_SECRET, /JWT_SECRET:\?/)
assert.deepEqual(Object.keys(edge.environment), ['GAME_DOMAIN'])
assert.deepEqual(Object.keys(db.environment).sort(), ['POSTGRES_DB', 'POSTGRES_PASSWORD', 'POSTGRES_USER'])
assert(!/env_file:|DEPLOYER_PRIVATE_KEY|REALM_TEST|\.env\b/.test(compose + file))
assert(!/^COPY\s+(?:\.\s|\*|--from=build\s+\/realm\s)/im.test(file))
assert.match(file, /npm ci\s/)
assert.match(file, /npm run build:all/)
assert.match(file, /USER node/)
assert(file.includes('COPY --from=build /realm/game-client/dist/ /srv/realm/'))
assert(file.includes('COPY --from=build /realm/game-server/dist/index.mjs'))
assert(file.includes('AS ' + app.build.target) && file.includes('AS ' + edge.build.target))
assert.match(proxy, /\{\$GAME_DOMAIN\}/)
assert.match(proxy, /path \/api \/api\/\* \/ws \/health/)
assert.match(proxy, /reverse_proxy game-server:8787/)
assert.match(proxy, /try_files \{path\} \/index\.html/)
assert.equal(dockerIgnore[0], '**')
const permitted = dockerIgnore.filter((v) => v.startsWith('!')).map((v) => v.slice(1))
assert(
  permitted.every((v) =>
    /^(shared\/|game-client\/(?:src|public)\/|game-server\/src\/)/.test(v)
      ? /\.(?:ts|tsx|css|svg|webp)$/.test(v) ||
        v === 'shared/roster.json' ||
        v === 'game-client/public/actors/*.glb' ||
        ['game-client/public/expedition.png', 'game-client/public/observatory.png','game-client/public/panoramas.png'].includes(v)
      : [
          'Dockerfile',
          'Caddyfile',
          'package.json',
          'package-lock.json',
          'tsconfig.json',
          'vite.config.ts',
          'game-client/index.html',
        ].includes(v),
  ),
)
assert(dockerIgnore.includes('**/.env*'))
const included = (path) =>
  permitted.some((pattern) => {
    // Only the restricted literal, * and **/ subset above is used in this release.
    const regex = pattern
      .replaceAll('.', '\\.')
      .replaceAll('**/', '#')
      .replaceAll('*', '[^/]*')
      .replaceAll('#', '(?:.*/)?')
    return new RegExp('^' + regex + '$').test(path)
  })
for (const path of [
  '.env',
  'game-client/.env',
  'game-client/src/.env.production',
  'game-server/data/realm.sqlite',
  'tapemonkey-app/src/main.tsx',
  'contracts/deploy.ts',
  'deployments/xlayer-mainnet.json',
  'outputs/private.webp',
  'shared/secret.pem',
  'worklogs/private.md',
  'game-client/src/qa/client-smoke.mjs',
])
  assert(!included(path), path)
let checked = 0
for (const dir of ['game-client/src', 'game-client/public', 'game-server/src', 'shared']) {
  const root = resolve(cwd, dir)
  for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
    const name = relative(cwd, resolve(entry.parentPath, entry.name)).split(sep).join('/')
    if (
      entry.isDirectory() ||
      (name.startsWith('game-client/src/qa/') && name.endsWith('.mjs')) ||
      name.startsWith('shared/tests/') ||
      name.endsWith('.md') ||
      name.endsWith('.test.ts')
    )
      continue
    assert(entry.isFile() && included(name), 'Review unlisted build input: ' + name)
    checked++
  }
}
const outputs = ['game-client/dist/index.html', 'game-server/dist/index.mjs']
const ready = outputs.every((f) => existsSync(resolve(cwd, f)))
if (process.argv.includes('--built')) assert(ready, 'Run npm run build:all before --built')
console.log('Static checks passed. Build inputs:', checked, 'Outputs present:', ready)
// No production accounts or secrets are loaded by these parser checks.
const env = Object.fromEntries(
  ['PATH', 'Path', 'SystemRoot', 'WINDIR', 'TEMP', 'TMP', 'HOME', 'USERPROFILE']
    .filter((k) => process.env[k])
    .map((k) => [k, process.env[k]]),
)
Object.assign(env, {
  GAME_DOMAIN: 'realm.invalid',
  POSTGRES_PASSWORD: 'parser-test',
  JWT_SECRET: 'x'.repeat(48),
  COMPOSE_DISABLE_ENV_FILE: '1',
})
for (const [cli, args] of [
  process.env.COMPOSE_CLI
    ? [process.env.COMPOSE_CLI, ['-f', 'docker-compose.prod.yml', 'config', '--quiet']]
    : ['docker', ['compose', '-f', 'docker-compose.prod.yml', 'config', '--quiet']],
  [process.env.CADDY_CLI || 'caddy', ['adapt', '--config', 'Caddyfile', '--adapter', 'caddyfile']],
]) {
  const result = spawnSync(cli, args, { cwd, env, encoding: 'utf8', windowsHide: true })
  if (result.error?.code === 'ENOENT' && ['docker','caddy'].includes(cli)) {
    console.log(cli + ': unavailable, native validation skipped')
    continue
  }
  assert.equal(result.status, 0, cli + ' parser failed: ' + (result.error || result.stderr))
  console.log(cli + ' syntax passed')
}
