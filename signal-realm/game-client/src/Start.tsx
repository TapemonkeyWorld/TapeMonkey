import { lazy, Suspense, useState, type ReactNode } from 'react'
import { ArrowRight, Wallet, X, Globe2, Music2, VolumeX, AudioLines, ChevronLeft } from 'lucide-react'
import { title, icons, isStation, type Panel, useUi, charName } from './ui'
import { stationText, phrases } from './lexicon'
import { STATIONS } from '../../shared/world'
import { audio } from './audio'
import { gameUrl } from '../../shared/game-path'
import { guestOnly } from './api'

const Chain = lazy(() => import('./Chain'))
export function CityStart({
  en,
  toggle,
  busy,
  start,
}: {
  en: boolean
  toggle: () => void
  busy: boolean
  start: (bearer?: string) => Promise<void>
}) {
  const t = phrases(en)
  const [wallet, set] = useState(false)
  const [music, setMusic] = useState(audio.bgm)
  return (
    <section className="opening-screen">
      <img className="start-backdrop" src={gameUrl('expedition.png')} alt="" fetchPriority="high" />
      <Embers />
      <header>
        <strong className="realm-brand">
          <SignalSeal /> TAPEMONKEY
        </strong>
        <nav>
          <button
            onClick={() => {
              audio.unlock()
              audio.toggle('bgm')
              setMusic(audio.bgm)
            }}
            aria-label={t('背景音乐', 'Music')}
            aria-pressed={music}
          >
            {music ? <Music2 size={19} /> : <VolumeX size={19} />}
          </button>
          <button onClick={toggle} aria-label="Language">
            <Globe2 size={17} />
            {en ? '中文' : 'EN'}
          </button>
        </nav>
      </header>
      {!guestOnly && wallet ? (
        <div className="sr-wallet">
          <button onClick={() => set(false)}>
            <ChevronLeft size={17} />
            {t('返回', 'Back')}
          </button>
          <Suspense fallback="…">
            <Chain en={en} onLogin={start} />
          </Suspense>
        </div>
      ) : (
        <div className="start-copy">
          <span className="opening-edition">{t('SIGNAL REALM', '猴族大远征')}</span>
          <h1>{t('信号纪元', 'Signal Realm')}</h1>
          <p className="engraving">{t('猴族大远征', 'The Great Expedition')}</p>
          <div className="start-controls">
            <button className="ingot" data-testid="guest" disabled={busy} onClick={() => void start()}>
              {busy ? t('连接中…', 'Connecting…') : t('启程', 'Start journey')}
              <ArrowRight size={21} />
            </button>
            {!guestOnly && (
              <button className="wallet-link" disabled={busy} onClick={() => set(true)}>
                <Wallet size={17} />
                {t('连接钱包', 'Connect wallet')}
              </button>
            )}
          </div>
          <small>
            {guestOnly
              ? t(
                  '联机测试 · 免钱包试玩，含系统陪练。测试资产无现金价值。',
                  'Multiplayer test with bots. No wallet required. Test items have no cash value.',
                )
              : t(
                  '直接启程可免钱包试玩，含系统陪练。试玩资产独立。',
                  'Guest play includes bots and a separate inventory.',
                )}
          </small>
        </div>
      )}
    </section>
  )
}
export function SignalSeal() {
  return (
    <svg
      viewBox="0 0 48 40"
      aria-hidden="true"
      width="40"
      height="34"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.1"
    >
      <path d="M4 5 24 20 44 5v30L24 20 4 35z" />
      <path d="M9 15v10l7-5zM39 15v10l-7-5z" fill="currentColor" stroke="none" />
      <path d="m14 5 10 7 10-7M14 35l10-7 10 7" strokeWidth="1.4" />
    </svg>
  )
}
export function Embers() {
  return (
    <div className="sun-dust" aria-hidden="true">
      {Array.from({ length: 34 }, (_, i) => (
        <i
          key={i}
          style={{
            left: ((i * 37.67) % 100) + '%',
            bottom: ((i * 13.1) % 88) + '%',
            animationDelay: -i * 1.83 + 's',
            animationDuration: 7 + (i % 9) + 's',
          }}
        />
      ))}
    </div>
  )
}
const hosts: Partial<Record<Panel, number>> = {
  market: 1015,
  forge: 1014,
  fusion: 1016,
  bounty: 1017,
  tower: 1019,
  summon: 1021,
}
export function Modal({ name, children }: { name: Panel; children: ReactNode }) {
  const { en, t, open, me } = useUi()
  const host = hosts[name]
  if (name === 'summon')
    return (
      <section className="recruit-screen" role="dialog" aria-modal="true" aria-label={title(name, en)}>
        <img className="start-backdrop" src={gameUrl('observatory.png')} alt={charName(host!, en)} />
        <Embers />
        <header>
          <button
            type="button"
            data-testid="close"
            aria-label={t('关闭', 'Close')}
            autoFocus
            onClick={() => open()}
          >
            <ChevronLeft size={21} />
            {t('返回', 'Back')}
          </button>
          <span>◇　{Math.floor(me.crystal).toLocaleString('en-US')}</span>
        </header>
        {children}
      </section>
    )
  const Icon = icons[name]
  return (
    <div
      className="sr-shade"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) open()
      }}
    >
      <section
        className={'sr-modal panel-' + name}
        role="dialog"
        aria-modal="true"
        aria-label={title(name, en)}
      >
        <header>
          <span className="sr-mark">
            <Icon />
          </span>
          <h2>{title(name, en)}</h2>
          <small>
            ◇ {Math.floor(me.crystal).toLocaleString('en-US')}　⚡{me.battery}
          </small>
          {name !== 'menu' && name !== 'report' && (
            <button className="sr-return" onClick={() => open('menu')}>
              {t('全部站点', 'All stations')}
            </button>
          )}
          <button
            autoFocus
            type="button"
            data-testid="close"
            aria-label={t('关闭', 'Close')}
            onClick={() => open()}
          >
            <X size={21} />
          </button>
        </header>
        <div className={'sr-interior' + (host ? ' attended' : '')}>
          {host && isStation(name) && (
            <aside className="director-host">
              <img src={gameUrl('hd/' + host + '.webp')} alt={charName(host, en)} />
              <div>
                <small>TM　/　{String(host).padStart(4, '0')}</small>
                <h3>{charName(host, en)}</h3>
                <p>{stationText[name][en ? 3 : 2]}</p>
              </div>
            </aside>
          )}
          <div className="sr-content">
            {!host && isStation(name) && (
              <section className="sr-host">
                <img
                  src={gameUrl('town/' + STATIONS.indexOf(name) + '.webp')}
                  alt=""
                  onError={(e) => {
                    e.currentTarget.hidden = true
                  }}
                />
                <span>{stationText[name][en ? 3 : 2]}</span>
              </section>
            )}
            {children}
          </div>
        </div>
      </section>
    </div>
  )
}
type Prefs = {
  shake: number
  zoom: number
  reduce: boolean
  setShake: (n: number) => void
  setReduce: (v: boolean) => void
  setZoom: (n: number) => void
  logout: () => void
}
export function Settings({ shake, zoom, reduce, setShake, setReduce, setZoom, logout }: Prefs) {
  const { data, t, open } = useUi()
  const [, update] = useState(0)
  const sound = (key: 'sfx' | 'bgm') => (
    <button
      aria-pressed={audio[key]}
      onClick={() => {
        audio.toggle(key)
        update((v) => v + 1)
      }}
    >
      <AudioLines />
      {key === 'sfx' ? t('音效', 'SFX') : t('音乐', 'Music')} · {audio[key] ? 'ON' : 'OFF'}
    </button>
  )
  return (
    <>
      <div className="row">
        {sound('bgm')}
        {sound('sfx')}
        <button
          aria-pressed={reduce}
          onClick={() => {
            setReduce(!reduce)
            localStorage.setItem('sr:reduce', String(Number(!reduce)))
          }}
        >
          {t('减少闪光与动态', 'Reduce flashes & motion')}
        </button>
      </div>
      <label className="slider">
        {t('镜头震动', 'Shake')}
        <input
          type="range"
          min="0"
          max="100"
          value={Math.round(shake * 100)}
          onChange={(e) => {
            setShake(+e.target.value / 100)
            localStorage.setItem('sr:shake', String(+e.target.value / 100))
          }}
        />
        {Math.round(shake * 100)}%
      </label>
      <label className="slider">
        {t('镜头缩放', 'Zoom')}
        <input
          type="range"
          min="75"
          max="150"
          value={Math.round(zoom * 100)}
          onChange={(e) => {
            setZoom(+e.target.value / 100)
            localStorage.setItem('sr:zoom', String(+e.target.value / 100))
          }}
        />
        {Math.round(zoom * 100)}%
      </label>
      <p>
        {t(
          'WASD 或方向键移动，右键寻路。长按左键普攻，Space 翻滚，Q 冲刺，E 爆发，R 终极技。',
          'Move with WASD / arrows. Right-click to walk, hold left for pulse. Space rolls, Q dashes, E bursts, R surges.',
        )}
      </p>
      <p>
        {t(
          '靠近后按 F 交互，M 打开地图，B 打开背包，F9 切换取景。触屏用左摇杆和技能键，点地图自动行走。',
          'Use F nearby, M for the map and B for supplies and F9 for a clean view. On touch, use the left stick and action keys or tap the map to walk.',
        )}
      </p>
      <div className="row">
        {data.admin && <button onClick={() => open('admin')}>{t('运营面板', 'Admin')}</button>}
        {!guestOnly && <button onClick={() => open('wallet')}>{t('钱包与账户', 'Wallet')}</button>}
        <button onClick={logout}>{t('返回登录页', 'Sign out')}</button>
      </div>
    </>
  )
}
