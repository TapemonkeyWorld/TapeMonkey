import { type PointerEvent, useRef, useState } from 'react'
import { guestOnly } from './api'
import {
  BatteryCharging,
  ChevronRight,
  Settings,
  Sparkles,
  Crosshair,
  ChevronsRight,
  Orbit,
  Wind,
  Backpack,
  Mail,
  Map,
  Camera,
  Flag,
  Gem,
  PackageOpen,
  DoorOpen,
  Crown,
  X,
  ShieldPlus,
} from 'lucide-react'
import {
  PLOTS,
  QUAY,
  STATIONS,
  distance,
  bagCount,
  CD,
  ENERGY,
  type Frame,
  type Input,
  type Skill,
  type Point,
} from '../../shared/world'
import { type Panel, Art, icons, media, slotName, title, useUi, Action } from './ui'
import { timer, fmt, zoneName, zones, actions, stationName } from './lexicon'
import { activeEntity, minimap } from './motion'
import { radarTarget } from './radar'
import { catalog } from '../../shared/catalog'
import type { Unit } from '../../shared/battle-types'

function PilotArt({ unit }: { unit: Unit }) {
  if (unit.art !== undefined && !catalog[unit.art]?.collections.includes('signal'))
    return <Art id={unit.art} />
  return <img className="family-headshot" src={media[unit.family]} alt={unit.family} />
}

export function nearPoint(frame: Frame) {
  const hero = activeEntity(frame)
  if (!hero) return
  const plot = PLOTS.find((v) => v.zone === frame.zone && distance(hero, v) < 1.95)
  if (plot) return { panel: 'land' as const, plot: plot.id }
  const station = frame.objects.find(
    (o) => (o.kind === 'station' || o.kind === 'statue') && distance(hero, o) < o.radius + 2.3,
  )
  return station ? { panel: station.station || ('honor' as const) } : undefined
}

const skillBar: [Skill, string, typeof Orbit, string, string][] = [
  ['attack', 'LMB', Crosshair, '脉冲', 'Pulse'],
  ['roll', 'Space', Wind, '翻滚', 'Roll'],
  ['q', 'Q', ChevronsRight, '突进', 'Dash'],
  ['e', 'E', Orbit, '爆发', 'Burst'],
  ['r', 'R', Sparkles, '终极信号', 'Surge'],
]
const tint: Record<string, string> = {
  ore: '#a8efff',
  airdrop: '#ffaf3e',
  gate: '#91ff81',
  station: '#ecddb2',
  tower: '#ffd24b',
  throne: '#fff2be',
  statue: '#fdd164',
  drop: '#c58eff',
}
export function Radar({ frame, large = false }: { frame: Frame; large?: boolean }) {
  const { en, t, open, send, data } = useUi()
  const r = frame.radius
  const hero = activeEntity(frame)
  const pos = (p: Point) => {
    const { x, y } = minimap(p, r)
    return { cx: x, cy: y }
  }
  return (
    <div className={'radar ' + (large ? 'large' : '')}>
      <svg
        viewBox="0 0 100 100"
        role="img"
        aria-label={t('信号雷达', 'Signal radar')}
        onClick={(e) => {
          if (!large) {
            open('map')
            return
          }
          const b = e.currentTarget.getBoundingClientRect()
          const p = radarTarget({ x: e.clientX, y: e.clientY }, b, r)
          if (p) {
            send({ navigate: p })
            open(undefined)
          }
        }}
      >
        <circle cx="50" cy="50" r="49" fill="#1a1827" stroke="#e1d7b0" strokeWidth=".7" />
        <circle cx="50" cy="50" r="47" fill={zones[frame.zone][2]} opacity=".14" />
        <g opacity=".25" stroke="#f8efd2" strokeWidth=".5" fill="none">
          <path d="M50 4V96M4 50H96M17 17L83 83 M17 83L83 17" />
          {[15, 30, 45].map((v) => (
            <circle cx={50} cy={50} key={v} r={v} />
          ))}
        </g>
        {frame.zone === 'city' && (
          <circle
            cx="50"
            cy="50"
            r={(47 * QUAY) / r}
            stroke="#8deccf"
            strokeWidth=".55"
            fill="none"
            opacity=".65"
          />
        )}
        {large &&
          frame.objects
            .filter((o) => o.kind === 'rock')
            .map((o) => (
              <circle
                {...pos(o)}
                r={((o.radius + 0.4) * 47) / r}
                key={o.id}
                fill="#111421"
                stroke="#b5ad99"
                opacity=".75"
                strokeWidth=".24"
              />
            ))}
        {frame.storm < r && (
          <circle
            cx="50"
            cy="50"
            r={(47 * frame.storm) / r}
            stroke="#bd82ff"
            strokeWidth="1.3"
            fill="#7055ff26"
          />
        )}
        {PLOTS.filter((p) => p.zone === frame.zone).map((p) => (
          <circle
            {...pos(p)}
            r={large ? 1.13 : 0.48}
            fill={data.plots.some((q) => q.id === p.id) ? '#fff9a1' : '#baa68c'}
            opacity={large ? 0.8 : 0.55}
            key={'p' + p.id}
          />
        ))}
        {frame.objects
          .filter((o) => o.kind !== 'rock' && o.active !== false)
          .map((o) => (
            <circle
              key={o.id}
              {...pos(o)}
              r={o.kind === 'gate' || o.kind === 'airdrop' ? 2.75 : o.kind === 'ore' ? 1.25 : 1.8}
              fill={
                o.id.startsWith('promenade-')
                  ? '#7affe1'
                  : o.kind === 'gate' && Math.hypot(o.x, o.y) > frame.storm
                    ? '#ac89ae'
                    : tint[o.kind]
              }
              stroke={o.kind === 'gate' ? 'white' : '#181323'}
              strokeWidth=".5"
            >
              <title>
                {o.id.startsWith('promenade-') ? t('外环 · ', 'Promenade · ') : ''}
                {o.station ? stationName(o.station, en) : o.kind} · {o.x.toFixed()} / {o.y.toFixed()}
              </title>
            </circle>
          ))}
        {frame.entities
          .filter((e) => e.id !== frame.self)
          .map((e) => (
            <circle
              key={e.id}
              {...pos(e)}
              r={e.nemesis || e.kind === 'boss' ? 3 : e.kind === 'mob' ? 1 : 1.5}
              fill={
                e.red || e.nemesis || e.kind === 'boss' ? '#ff453e' : e.kind === 'mob' ? '#ff9a84' : '#bd8dff'
              }
              stroke={e.nemesis || e.channel ? '#ffd342' : '#14121f'}
              strokeWidth={e.nemesis || e.channel ? 1.5 : 0.4}
            >
              <title>{e.name}</title>
            </circle>
          ))}
        {hero && <circle {...pos(hero)} r="2.5" fill="#b8ff2c" stroke="#161121" strokeWidth=".65" />}
      </svg>
      {large && (
        <p>
          {frame.zone === 'city'
            ? t(
                '点地图移动 · 青色为外环分站，金色为主城建筑。',
                'Tap to walk. Teal marks promenade branches, gold marks city buildings.',
              )
            : t(
                '点地图移动 · 浅蓝矿点，绿门撤离，橙色空投，紫线风暴，红点强敌。',
                'Tap to move. Ice-blue mines, green exits, amber drops, purple storm, red threats.',
              )}
        </p>
      )}
    </div>
  )
}
export function HubMenu() {
  const { open, en } = useUi()
  return (
    <div className="sr-grid compact">
      {([...STATIONS, 'land', 'team', 'bag', 'mail', 'wallet', 'settings', 'map'] as Panel[]).map((k) => {
        if (guestOnly && k === 'wallet') return null
        const Icon = icons[k]
        return (
          <button type="button" key={k} onClick={() => open(k)} data-testid={'menu-' + k}>
            <Icon />
            {title(k, en)}
          </button>
        )
      })}
    </div>
  )
}
export function Hud({
  online,
  capture,
  changeLang,
  move,
  blocked,
}: {
  online: boolean
  capture: () => void
  changeLang: () => void
  move: (x: number, y: number) => void
  blocked: boolean
}) {
  const { data, me, t, en, open, frame: f, send } = useUi()
  const stick = useRef<HTMLDivElement>(null)
  const [auto, setAuto] = useState(false)
  const [folded, fold] = useState(() => localStorage.getItem('sr:fold') === '1')
  const [zone, setZone] = useState(f?.zone)
  if (zone !== f?.zone) {
    setZone(f?.zone)
    setAuto(false)
  }
  const hero = f && activeEntity(f)
  if (!f || !hero)
    return (
      <div className="loading">
        {t('正在接收主城信号…', 'Tuning in…')}{' '}
        <button onClick={() => open('settings')}>
          <Settings />
        </button>
      </div>
    )
  const near = nearPoint(f)
  const city = f.zone === 'city'
  const goto = (p: Panel) => <Shortcut key={p} panel={p} blocked={blocked} />
  function steer(e: PointerEvent<HTMLElement>) {
    const r = e.currentTarget.getBoundingClientRect(),
      x = e.clientX - r.left - r.width / 2,
      y = e.clientY - r.top - r.height / 2
    const d = Math.max(Math.hypot(x, y), r.width * 0.33)
    if (stick.current)
      stick.current.style.transform = 'translate(' + (x / d) * 32 + 'px,' + (y / d) * 32 + 'px)'
    move(x / d, y / d)
  }
  const bag = f.bag
  const amount =
    (bag.crystal || 0) +
    (bag.part || 0) * 10 +
    (bag.shard || 0) * 65 +
    (bag.core || 0) * 220 +
    (bag.blueprint || 0) * 100
  const usdt = (amount * data.rates.crystal) / (data.rates.USDT || 1)
  const event =
    f.worldEvent &&
    {
      merchant: t('黑市商人 · 蓝图半价', 'Blueprints 50% off'),
      double: t('双倍晶矿潮', 'Double ore'),
      invasion: t('黑潮围城', 'City invasion'),
    }[f.worldEvent]
  const drop = f.objects.find((o) => o.kind === 'airdrop' && o.active)
  const eventText = data.feed[0]
  const travel = (dest: Input['navigate'], name: string) => (
    <button data-testid={'go-' + dest} onClick={() => send({ navigate: dest })}>
      {dest === 'enemy' ? (
        <Crosshair />
      ) : dest === 'ore' ? (
        <Gem />
      ) : dest === 'gate' ? (
        <DoorOpen />
      ) : dest === 'airdrop' ? (
        <PackageOpen />
      ) : dest === 'throne' ? (
        <Crown />
      ) : (
        <Flag />
      )}{' '}
      {name}
    </button>
  )
  const buttons: Panel[] = ['market', 'forge', 'fusion', 'summon', 'guild', 'honor', 'bounty', 'land']
  return (
    <div className={'hud ' + (city ? 'peace' : 'battle')} inert={blocked}>
      <div className="pilot">
        <button aria-label={title('team', en)} className="face" onClick={() => open('team')}>
          <PilotArt unit={hero} />
        </button>
        <div>
          <strong>
            {me.name}　<small>⚔ {me.power}</small>
          </strong>
          <div className="vitals">
            <i style={{ width: (100 * hero.hp) / hero.maxHp + '%' }} />
            <span>
              {hero.hp} / {hero.maxHp}
              {hero.shield ? ' +' + hero.shield : ''}
            </span>
          </div>
          <div className="vitals ep">
            <i style={{ width: hero.energy + '%' }} />
          </div>
          <div className="row">
            <BatteryCharging size={16} />
            {me.battery}
            <b>◇ {fmt(me.crystal)}</b>
          </div>
        </div>
      </div>
      <div className="top-actions">
        {guestOnly ? (
          <span className="mode" role="status">
            <i className={online ? 'on' : ''} />
            {online ? t('联机测试', 'Playtest') : t('连接中', 'Connecting')}
          </span>
        ) : (
          <button className="mode" data-testid="wallet" onClick={() => open('wallet')}>
            <i className={online ? 'on' : ''} />
            {data.simulation ? t('免钱包试玩', 'Demo') : 'X LAYER'}
          </button>
        )}
        <button onClick={changeLang} aria-label="Language">
          {en ? '中' : 'EN'}
        </button>
        <button data-testid="mail" onClick={() => open('mail')} title={title('mail', en)}>
          <Mail />
          {!!me.notices.length && <i className="ping" />}
        </button>
        <button title={t('隐藏界面 · F9', 'Hide interface · F9')} data-testid="capture" onClick={capture}>
          <Camera />
        </button>
        <button onClick={() => open('settings')} title={title('settings', en)}>
          <Settings />
        </button>
      </div>
      <div className="location">
        {city ? (
          <button data-testid="map" title={t('地图 · M', 'Map · M')} onClick={() => open('map')}>
            <Map size={16} />
            {zoneName(f.zone, en)} <small>{data.online + t(' 在线', ' online')}</small>
          </button>
        ) : (
          <>
            <Radar frame={f} />
            <small>
              {hero.x.toFixed(1)} , {hero.y.toFixed(1)}
            </small>
          </>
        )}
        {event && (
          <button className="event" onClick={() => open(f.worldEvent === 'merchant' ? 'bag' : 'pass')}>
            {event} {timer(f.eventLeft ?? 0)}
          </button>
        )}
      </div>
      {city ? (
        <>
          <nav className="citynav">{buttons.map(goto)}</nav>
          <nav className={'sidetray' + (folded ? ' folded' : '')}>
            {goto('menu')}
            {!folded && (['base', 'tower', 'pass', 'collection'] as Panel[]).map(goto)}
            <button
              aria-label={t('折叠侧栏', 'Toggle sidebar')}
              aria-expanded={!folded}
              data-testid="fold"
              onClick={() => {
                localStorage.setItem('sr:fold', folded ? '0' : '1')
                fold(!folded)
              }}
            >
              <ChevronRight style={{ transform: folded ? '' : 'rotate(180deg)' }} />
            </button>
          </nav>
        </>
      ) : (
        <div className="combat-title">
          <b>
            {f.intro !== undefined ? t('脉冲裂谷', 'Pulse Rift') : zoneName(f.zone, en)}{' '}
            <time>{timer(f.intro ?? f.left)}</time>
          </b>
          <span>
            {f.level} LV · {f.kills} KO
          </span>
          {f.zone === 'red' && (
            <span>
              {t('空投', 'Supply drop')} ·{' '}
              {drop ? t('已抵达', 'Active') : f.airdropIn ? timer(f.airdropIn) : t('已领取', 'Claimed')}
            </span>
          )}
          {f.zone === 'black' && <span>Boss · {timer(f.bossIn || 0)}</span>}
          {f.zone === 'siege' && (
            <span>
              {Object.entries(f.scores || {})
                .map(([g, n]) => (data.guilds.find((x) => x.id === g)?.name || g) + ' ' + n)
                .join('  ')}
            </span>
          )}
        </div>
      )}
      {eventText && f.intro === undefined && (
        <div className="news" key={eventText.id}>
          <span>{en ? eventText.en : eventText.zh}</span>
        </div>
      )}
      {!city && (
        <div className="nav-actions">
          {f.zone === 'siege'
            ? travel('throne', t('王座', 'Throne'))
            : f.objects.some((o) => o.kind === 'ore') && travel('ore', t('采矿', 'Mine'))}
          {travel('enemy', t('追敌', 'Chase'))}
          {drop && travel('airdrop', t('抢空投', 'Airdrop'))}
          {f.objects.some((o) => o.kind === 'gate') && travel('gate', t('撤离门', 'Exit'))}
          <button
            aria-pressed={auto}
            onClick={() => {
              send({ attack: !auto })
              setAuto(!auto)
            }}
          >
            {t('自动普攻', 'Auto fire')}
          </button>
          {f.intro === undefined && (
            <Action
              verb="return"
              confirm={t('确定放弃出征？将按战败规则结算。', 'Abandon the run with defeat penalties?')}
            >
              {t('放弃', 'Abandon')}
            </Action>
          )}
        </div>
      )}
      <div className="squad">
        {hero.sides.map((s, i) => (
          <button
            key={i}
            data-testid={'side-' + i}
            data-action={s.action}
            onClick={() => open(city ? 'forge' : 'bag')}
          >
            <PilotArt unit={s} />
            <span>
              {slotName(i + 1, en)} · {s.family}
              <small>
                <i className={s.pulse >= 0.75 ? 'on' : ''} /> {actions[s.action][+en]}
              </small>
            </span>
          </button>
        ))}
        {hero.buffs.length > 0 && (
          <div className="bonds">
            <ShieldPlus size={13} /> {hero.buffs.join(' · ')}
          </div>
        )}
      </div>
      <div
        className="joystick"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          steer(e)
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) steer(e)
        }}
        onLostPointerCapture={() => {
          move(0, 0)
          if (stick.current) stick.current.style.transform = ''
        }}
      >
        <div ref={stick} />
      </div>
      {(!city || f.worldEvent === 'invasion') && (
        <div className="skillbar">
          {skillBar.map(([skill, key, Icon, zh, english]) => {
            const left = f.cds[skill]
            return (
              <button
                key={skill}
                aria-label={en ? english : zh}
                data-testid={'skill-' + skill}
                data-cd={left}
                type="button"
                disabled={hero.energy < ENERGY[skill] || left > 0}
                style={{ '--cd': (left / CD[skill]) * 360 + 'deg' } as React.CSSProperties}
                onClick={() => send({ skill })}
              >
                <Icon />
                <strong>{left > 0 ? left.toFixed(1) : ''}</strong>
                <kbd>{key}</kbd>
                <small>{en ? english : zh}</small>
              </button>
            )
          })}
        </div>
      )}
      <div className="cargo">
        <button data-testid="bag" onClick={() => open('bag')}>
          <Backpack />
          {city ? t('战备背包', 'Inventory') : bagCount(bag) + ' / ' + f.capacity}
        </button>
        {city ? (
          <button className="primary" data-testid="expedition" onClick={() => open('expedition')}>
            {t('开始远征', 'Expedition')}
            <ChevronRight />
          </button>
        ) : (
          <>
            <small>
              {t('携出估值', 'Loot estimate')} · {data.pricesLive ? 'LIVE' : 'REF'}
            </small>
            <strong>{fmt(usdt / (data.rates.BEM || 1))} BEM</strong>
            <small>≈ {fmt(usdt)} USDT</small>
          </>
        )}
      </div>
      {near ? (
        <button className="interact" onClick={() => open(near.panel, near.plot)}>
          <kbd>F</kbd> {title(near.panel, en)} {near.plot && '#' + near.plot}
        </button>
      ) : (
        !city &&
        f.objects.some(
          (o) => (o.kind === 'gate' || o.kind === 'airdrop') && o.active && distance(hero, o) <= o.radius,
        ) &&
        !hero.channel && (
          <button className="interact" onClick={() => send({ interact: true })}>
            F · {t('激活', 'Activate')}
          </button>
        )
      )}
      {hero.channel && (
        <div className="channel" data-testid="channel">
          <b>
            {hero.channel.kind === 'gate'
              ? t('撤离信号已点亮', 'Extracting')
              : t('解密空投中', 'Opening drop')}{' '}
            · {hero.channel.remaining.toFixed(1)}s
          </b>
          <progress
            value={
              1 -
              hero.channel.remaining / (hero.channel.kind === 'gate' ? (f.intro !== undefined ? 5 : 8) : 10)
            }
            max={1}
          />
          <button aria-label="Cancel" onClick={() => send({ cancel: true })}>
            <X size={16} />
          </button>
        </div>
      )}
    </div>
  )
}
function Shortcut({ panel, blocked }: { panel: Panel; blocked: boolean }) {
  const { me, en, open } = useUi()
  const Icon = icons[panel]
  return (
    <button
      data-testid={blocked ? undefined : panel}
      aria-label={title(panel, en)}
      onClick={() => open(panel)}
    >
      <Icon />
      <span>{title(panel, en)}</span>
      {panel === 'bounty' && me.ledger.some((l) => !l.avenged) && <i className="ping" />}
    </button>
  )
}
