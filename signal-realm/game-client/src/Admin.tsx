import { useState, useEffect } from 'react'
import { gameUrl } from '../../shared/game-path'
type Totals = {
  online: number
  bots: number
  season: number
  siege: number
  vault: object
  tax: object
  dividends: object
  treasury: object
  chainVault: object | null
}
export default function Admin({ token, en }: { token: string; en: boolean }) {
  const [info, set] = useState<Totals>(),
    [error, tell] = useState(''),
    [mode, switchMode] = useState('official'),
    [n, count] = useState(32),
    [busy, lock] = useState(false)
  const t = (zh: string, other: string) => (en ? other : zh)
  async function load(command: string, signal?: AbortSignal) {
    if (command !== 'read') lock(true)
    try {
      const response = await fetch(gameUrl('api/admin'), {
        method: 'POST',
        signal,
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ command, mode, amount: n }),
      })
      const r = await response.json()
      if (!response.ok) throw Error(r.error)
      if (!signal?.aborted) {
        set(r)
        tell(command === 'read' ? '' : t('已更新', 'Updated'))
      }
    } catch (e) {
      if (!signal?.aborted) tell((e as Error).message)
    } finally {
      if (command !== 'read') lock(false)
    }
  }
  useEffect(() => {
    const ctrl = new AbortController()
    void load('read', ctrl.signal)
    const timer = setInterval(() => void load('read', ctrl.signal), 6000)
    return () => {
      ctrl.abort()
      clearInterval(timer)
    }
  }, [mode, token])
  return (
    <section style={{ padding: 16, display: 'grid', gap: 14 }}>
      <h2>{t('运营中枢', 'Operations')}</h2>
      <select
        value={mode}
        onChange={(e) => {
          switchMode(e.target.value)
          set(undefined)
        }}
      >
        <option value="official">{t('钱包服', 'Wallet')}</option>
        <option value="demo">{t('试玩服', 'Practice')}</option>
      </select>
      {info && (
        <>
          <b>
            {t('在线', 'Online')} {info.online} / AI {info.bots} · S{info.season} · {t('国战', 'Siege')}{' '}
            {info.siege > Date.now() ? 'ON' : 'OFF'}
          </b>
          {(
            [
              ['vault', '赛季池'],
              ['chainVault', '链上金库总余额'],
              ['tax', '本季税收'],
              ['dividends', '公会托管'],
              ['treasury', '协议金库'],
            ] as const
          ).map(([k, name]) => (
            <div key={k}>
              {t(name, k)} ·{' '}
              {info[k]
                ? Object.entries(info[k]!)
                    .map(([unit, v]) => unit + ' ' + v)
                    .join(' / ')
                : '—'}
            </div>
          ))}
          <div>
            {(['bossOn', 'bossOff', 'siegeOn', 'siegeOff'] as const).map((cmd, i) => (
              <button key={cmd} disabled={busy} onClick={() => load(cmd)}>
                {t(['开启首领', '结束首领', '开启国战', '结束国战'][i], cmd)}
              </button>
            ))}
          </div>
          <label>
            AI {n} <input type="range" min="0" max="40" value={n} onChange={(e) => count(+e.target.value)} />
          </label>
          <button disabled={busy} onClick={() => load('bots')}>
            {t('应用 AI 数量', 'Set bot count')}
          </button>
          <p>
            {t(
              '合约暂停与恢复在钱包的「紧急暂停」页单独签名。',
              'Use Emergency in Wallet to sign a pause or resume.',
            )}
          </p>
        </>
      )}
      <output>{error}</output>
    </section>
  )
}
