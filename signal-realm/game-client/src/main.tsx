import { createRoot } from 'react-dom/client'
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { guestOnly, useGame } from './api'
import { type Point, type Skill, distance, PLOTS } from '../../shared/world'
import type { Report } from '../../shared/model'
import type { RenderState, mountScene } from './scene'
import { phrases } from './lexicon'
import { UiContext, type Panel, type Ui, type Run } from './ui'
import { audio } from './audio'
import { CityStart, Modal, Settings } from './Start'
import { Hud, HubMenu, nearPoint, Radar } from './Hud'
import { Forge } from './Forge'
import { Expedition, Team, Pass, Summon, Collection, Fusion } from './Adventure'
import { Market, Honor, Guild, Bounty, Bag, Mail, Tower, BasePanel } from './City'
import { Poster } from './Poster'
import './styles.css'
import './panels.css'
import './director.css'
import './cinema.css'
import './horizon.css'
import { Chat, Live } from './Social'
import { Opening } from './Opening'

const Chain = lazy(() => import('./Chain'))
const Admin = lazy(() => import('./Admin'))
const LandPanel = lazy(() => import('./LandPanel'))
const panels = {
  expedition: Expedition,
  market: Market,
  forge: Forge,
  fusion: Fusion,
  summon: Summon,
  honor: Honor,
  bounty: Bounty,
  guild: Guild,
  pass: Pass,
  collection: Collection,
  team: Team,
  bag: Bag,
  mail: Mail,
  tower: Tower,
  base: BasePanel,
  menu: HubMenu,
}
const skillKeys: Record<string, Skill> = { Space: 'roll', KeyQ: 'q', KeyE: 'e', KeyR: 'r', KeyJ: 'attack' }
const movement = ['KeyW', 'KeyS', 'KeyA', 'KeyD', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']
const remembered = (key: string, defaultValue: number) =>
  Number(localStorage.getItem('sr:' + key) ?? defaultValue)

function App() {
  const { data, frame, token, online, error, login, logout, act, send, watch, broadcast } = useGame()
  const [cleanFrame, setCleanFrame] = useState(false)
  const [panel, setPanel] = useState<Panel>()
  const [plot, setPlot] = useState<number>()
  const [en, setLang] = useState(() => {
    const lang = new URLSearchParams(location.search).get('lang')
    if (lang === 'en' || lang === 'zh') localStorage.setItem('sr:lang', lang)
    return localStorage.getItem('sr:lang') === 'en'
  })
  const [busy, setBusy] = useState(false)
  const [message, say] = useState('')
  const [notice, setNotice] = useState('')
  const [shake, setShake] = useState(remembered('shake', 0.68))
  const [reduce, setReduce] = useState(
    !!remembered('reduce', Number(matchMedia('(prefers-reduced-motion: reduce)').matches)),
  )
  const [zoom, setZoom] = useState(remembered('zoom', 1))
  const [report, setReport] = useState<Report>()
  const t = phrases(en)
  const me = data?.me
  const keys = useRef(new Set<string>())
  const stick = useRef({ x: 0, y: 0 })
  const aim = useRef<Point | undefined>(undefined)
  const surface = useRef<HTMLDivElement>(null)
  const scene = useRef<Awaited<ReturnType<typeof mountScene>> | undefined>(undefined)
  const sceneState = useRef<RenderState>({ data, frame, en, reduce, shake, zoom })
  const toastTimer = useRef(0)
  const current = useRef({ frame, panel, en, data })
  const previous = useRef({ player: '', report: '', notice: '' })
  const inFlight = useRef(false)
  const state = sceneState.current
  Object.assign(state, {
    data,
    cleanFrame,
    frame: panel === 'live' && broadcast ? broadcast : frame,
    en,
    reduce,
    shake,
    zoom,
  })
  current.current = { frame, panel, en, data }
  const toggle = () => {
    const lang = en ? 'zh' : 'en',
      url = new URL(location.href)
    setLang(!en)
    localStorage.setItem('sr:lang', lang)
    if (url.searchParams.has('lang')) {
      url.searchParams.set('lang', lang)
      history.replaceState(null, '', url)
    }
  }
  const open = (p?: Panel, id?: number) => {
    setCleanFrame(false)
    if (p === 'summon') say('')
    setPanel(p)
    setPlot(id)
  }
  const showReport = (r: Report) => {
    setReport(r)
    open('report')
  }
  const toast = (s: string) => {
    say(s)
    window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => say(''), 3400)
  }
  const run: Run = async (verb, params = {}, after) => {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    try {
      const result = await act(verb, params)
      if (verb === 'egg') {
        state.egg = { id: String(params.id), time: performance.now() }
        open()
      }
      if (verb === 'steal') toast(t('获得电量 +', 'Charge +') + result.amount + ' ⚡')
      else if (verb === 'collect') toast('◇ +' + result.crystal + ' · ⚡ +' + result.battery)
      else if (verb === 'worship') toast(t('膜拜完成', 'Saluted') + ' · ⚡ +3')
      else if (!['intro', 'social', 'enter', 'return', 'simulateSiege', 'summon', 'decorate'].includes(verb))
        toast(t('操作完成', 'Done'))
      after?.(result)
    } catch (e) {
      toast((e as Error).message)
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }
  useEffect(() => {
    if (online && me?.welcome === 'ready' && frame?.zone === 'city') void run('intro')
  }, [online, me?.welcome, frame?.zone])
  async function start(bearer?: string) {
    if (busy) return
    setBusy(true)
    try {
      await login(bearer)
      open()
    } catch (e) {
      toast((e as Error).message)
      if (bearer) throw e
    } finally {
      setBusy(false)
    }
  }
  function movementTick(force = false) {
    const k = keys.current
    const has = (a: string, b: string) => Number(k.has(a) || k.has(b))
    const dx = has('KeyD', 'ArrowRight') - has('KeyA', 'ArrowLeft') + stick.current.x
    const dy = has('KeyS', 'ArrowDown') - has('KeyW', 'ArrowUp') + stick.current.y
    if (dx || dy || force) {
      state.destination = undefined
      send({ dx, dy })
    }
  }
  function move(x: number, y: number) {
    stick.current = { x, y }
    movementTick(true)
  }
  function stop() {
    keys.current.clear()
    stick.current = { x: 0, y: 0 }
    send({ dx: 0, dy: 0, attack: false })
  }
  useEffect(() => {
    document.documentElement.lang = en ? 'en' : 'zh-CN'
    document.title = en ? 'Signal Realm · TapeMonkey' : '信号纪元 · 猴族大远征'
  }, [en])
  useEffect(() => {
    let ended = false
    const parent = surface.current!
    void import('./scene')
      .then((m) => m.mountScene(parent, () => state))
      .then((api) => {
        if (ended) api.destroy()
        else scene.current = api
      })
      .catch((e) => setNotice(String(e)))
    function unlock() {
      audio.unlock()
    }
    function click(e: MouseEvent) {
      if ((e.target as HTMLElement).closest('button')) audio.play('click')
    }
    function down(e: KeyboardEvent) {
      if (e.code === 'Escape') {
        open()
        return
      }
      if (
        current.current.panel ||
        (e.target instanceof HTMLElement && e.target.matches('input,select,textarea,[contenteditable]'))
      )
        return
      const f = current.current.frame
      if (!f) return
      if (movement.includes(e.code)) {
        e.preventDefault()
        if (!e.repeat) {
          keys.current.add(e.code)
          movementTick()
        }
        return
      }
      if (e.repeat) return
      if (e.code === 'F9') {
        say('')
        e.preventDefault()
        setCleanFrame((v) => !v)
        return
      }
      if (skillKeys[e.code]) {
        e.preventDefault()
        send({ skill: skillKeys[e.code], aim: aim.current })
      }
      if (e.code === 'KeyM') open('map')
      if (e.code === 'KeyB') open('bag')
      if (e.code === 'KeyF') {
        const near = nearPoint(f)
        if (near) open(near.panel, near.plot)
        else send({ interact: true })
      }
    }
    function up(e: KeyboardEvent) {
      if (keys.current.delete(e.code)) movementTick(true)
    }
    function hide() {
      audio.visibility()
      if (document.hidden) stop()
    }
    const interval = window.setInterval(() => {
      if (current.current.frame && !current.current.panel) movementTick()
    }, 95)
    window.addEventListener('pointerdown', unlock)
    window.addEventListener('keydown', unlock)
    window.addEventListener('click', click)
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', stop)
    document.addEventListener('visibilitychange', hide)
    return () => {
      ended = true
      scene.current?.destroy()
      audio.dispose()
      window.clearInterval(interval)
      window.clearTimeout(toastTimer.current)
      window.removeEventListener('pointerdown', unlock)
      window.removeEventListener('keydown', unlock)
      window.removeEventListener('click', click)
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', stop)
      document.removeEventListener('visibilitychange', hide)
    }
  }, [])
  useLayoutEffect(() => {
    if (panel) stop()
  }, [panel])
  // Clear the old room's input before presenting the first interactive frame.
  useLayoutEffect(() => {
    aim.current = undefined
    state.destination = undefined
    stop()
  }, [frame?.zone])
  useEffect(() => {
    const latest = me?.reports[0],
      note = me?.notices[0]
    if (me && me.id === previous.current.player) {
      if (
        latest &&
        latest.idKey !== previous.current.report &&
        latest.kind !== 'kill' &&
        latest.kind !== 'boss'
      ) {
        if (latest.kind === 'revenge' && frame?.zone !== 'city')
          toast(t('血仇得报 · 已存入战报', 'Vendetta won · Saved in reports'))
        else if (!panel || panel === 'bounty' || panel === 'report') showReport(latest)
        else toast(t('收到新战报', 'New report'))
        audio.play(latest.kind === 'death' ? 'defeat' : 'clear')
      }
      if (note && note.id !== previous.current.notice) toast(en ? note.en : note.zh)
    }
    previous.current = { player: me?.id || '', report: latest?.idKey || '', notice: note?.id || '' }
  }, [me?.id, me?.reports[0]?.idKey, me?.notices[0]?.id])
  function pointer(e: PointerEvent<HTMLDivElement>) {
    if (!scene.current || !frame || panel) return
    const p = { x: e.clientX, y: e.clientY },
      world = scene.current.world(p)
    aim.current = world
    if (e.type === 'pointermove') return
    const station = scene.current.station(p)
    if (station && frame.zone === 'city') {
      open(station)
      return
    }
    const parcel = PLOTS.find((q) => q.zone === frame.zone && distance(world, q) < 1.3)
    if (parcel && (frame.zone === 'city' || e.button === 2)) {
      open('land', parcel.id)
      return
    }
    const node = frame.objects.find(
      (o) => o.active && (o.kind === 'gate' || o.kind === 'airdrop') && distance(world, o) < o.radius,
    )
    if (node && (node.kind === 'gate' || node.kind === 'airdrop')) {
      send({ navigate: node.kind })
      return
    }
    if (
      e.button === 2 ||
      (frame.zone === 'city' && frame.worldEvent !== 'invasion') ||
      e.pointerType === 'touch'
    ) {
      state.destination = world
      send({ navigate: world })
    } else {
      e.currentTarget.setPointerCapture(e.pointerId)
      send({ attack: true, aim: world, skill: 'attack' })
    }
  }
  const loading = <div className="loading">{t('同步中…', 'Syncing…')}</div>
  const actual = panel && panel in panels ? panels[panel as keyof typeof panels] : undefined
  const ui: Ui | undefined =
    me && data ? { me, data, en, t, frame, send, busy, run, report: showReport, open, toast } : undefined
  const settings = {
    shake,
    reduce,
    zoom,
    setShake,
    setReduce,
    setZoom,
    logout: () => {
      open()
      logout()
    },
  }
  return (
    <main
      className={'realm' + (en ? ' en' : '') + (reduce ? ' reduce' : '') + (cleanFrame ? ' clean-frame' : '')}
    >
      <div
        ref={surface}
        className="surface"
        onPointerDown={(e) => {
          if (cleanFrame && e.pointerType === 'touch') {
            setCleanFrame(false)
            return
          }
          pointer(e)
        }}
        onPointerMove={pointer}
        onLostPointerCapture={() => send({ attack: false })}
        onContextMenu={(e) => e.preventDefault()}
      />
      {!ui || !me || !data ? (
        <CityStart en={en} toggle={toggle} busy={busy} start={start} />
      ) : (
        <UiContext.Provider value={ui}>
          {panel !== 'live' && (
            <Hud
              capture={() => {
                setCleanFrame(true)
                toast(t('F9 或 Esc 恢复界面，触屏轻点返回', 'F9 / Esc or tap the screen to restore'))
              }}
              blocked={!!panel}
              move={move}
              changeLang={toggle}
              online={online}
            />
          )}
          <Opening
            blocked={!!panel}
            freeze={() => {
              if (!reduce) Object.assign(state, { freezeUntil: performance.now() + 70 })
            }}
          />
          <Chat hidden={!!panel || cleanFrame} />
          <Suspense fallback={loading}>
            {panel === 'live' ? (
              <Live watch={watch} broadcast={broadcast} />
            ) : panel === 'land' ? (
              <LandPanel
                data={data}
                frame={frame}
                act={act}
                send={send}
                en={en}
                token={token}
                initial={plot}
                close={() => open()}
              />
            ) : (
              panel && (
                <Modal key={panel} name={panel}>
                  {actual &&
                    (() => {
                      const Contents = actual
                      return <Contents />
                    })()}
                  {panel === 'map' && frame && <Radar frame={frame} large />}
                  {panel === 'report' && report && <Poster report={report} />}
                  {!guestOnly && panel === 'wallet' && (
                    <Chain
                      en={en}
                      onLogin={start}
                      token={me.official ? token : undefined}
                      address={me.official ? me.id : undefined}
                      admin={data.admin}
                    />
                  )}
                  {!guestOnly && panel === 'admin' && data.admin && <Admin en={en} token={token} />}
                  {panel === 'settings' && <Settings {...settings} />}
                </Modal>
              )
            )}
          </Suspense>
        </UiContext.Provider>
      )}
      {(message || error || notice) && (
        <div className="toast" role="status">
          {message || error || notice}
        </div>
      )}
    </main>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
