import { useState, useEffect, useRef } from 'react'
import { formatEther, parseEther, id as digest } from 'ethers'
import {
  MoveRight,
  RefreshCw,
  RotateCw,
  Trash2,
  Minus,
  Plus,
  X,
  Save,
  MapPin,
  Heart,
  Undo2,
  Redo2,
  Box,
  Layers3,
  Landmark,
  PenTool,
} from 'lucide-react'
import { PLOTS, distance, type Frame, type Input } from '../../shared/world'
import type { View } from '../../shared/model'
import {
  blocks,
  controller,
  layoutHash,
  plotCost,
  prosperity,
  serviceCosts,
  type Block,
} from '../../shared/land'
import { catalog } from '../../shared/catalog'
import {
  landTx,
  openLandBook,
  checkFacility,
  pendingRecord,
  type LandBook,
  type LandRecord,
} from './chain/land'
import type { LandInfo } from '../../shared/chain'
import LandGrid, { cellName } from './LandGrid'
import { piecePreview } from './plot'
import { HoloMonkeyCard } from './HoloMonkeyCard'
import './land.css'
type Props = {
  data: View
  frame: Frame | null
  act: (type: string, params?: Record<string, unknown>) => Promise<any>
  send: (input: Input) => void
  en: boolean
  token: string
  initial?: number
  close: () => void
}
const short = (s: string) => (s.length > 17 ? s.slice(0, 7) + '…' + s.slice(-5) : s)
function Exhibit({ pieces, en }: { pieces: Block[]; en: boolean }) {
  const [index, switchTo] = useState(0)
  const gallery = pieces.filter((p) => (p.kind === 11 || p.kind === 12) && p.art !== undefined)
  useEffect(() => {
    if (gallery.length > 1) {
      const id = window.setInterval(() => switchTo((x) => (x + 1) % gallery.length), 4000)
      return () => clearInterval(id)
    }
  }, [gallery.length])
  const art = gallery[index % gallery.length]?.art
  if (art === undefined) return null
  return (
    <section className="ld-exhibit">
      <HoloMonkeyCard art={art} en={en} />
      <div>
        <small>
          {en ? 'Private gallery' : '私人展厅'}　{(index % gallery.length) + 1}/{gallery.length}
        </small>
        <h4>{en ? catalog[art].en : catalog[art].name}</h4>
        {gallery.length > 1 && (
          <button onClick={() => switchTo((x) => (x + 1) % gallery.length)}>
            {en ? 'Next' : '下一张'} →
          </button>
        )}
      </div>
    </section>
  )
}
export default function LandPanel({ data, frame, act, en, send, initial, close }: Props) {
  const { plots, me, now } = data,
    chain = me.official
  const [id, select] = useState(initial || 1),
    [edit, mode] = useState(false),
    [layout, replace] = useState<Block[]>([]),
    [sel, pick] = useState(-1),
    [tool, choose] = useState(4)
  const [message, tell] = useState(''),
    [pending, lock] = useState(false),
    [ad, caption] = useState('TAPE'),
    [resident, assign] = useState(me.monkeys[0].id)
  const [text, write] = useState(''),
    [rate, fee] = useState(5),
    [price, ask] = useState(chain ? '0.01' : '800'),
    [url, link] = useState('')
  const [info, detail] = useState<LandInfo>(),
    [income, balance] = useState('0'),
    [tab, pane] = useState(0)
  const current = useRef(0),
    visited = useRef(0)
  current.current = id
  const t = (cn: string, us: string) => (en ? us : cn)
  const point = PLOTS[id - 1],
    self = frame?.entities.find((x) => x.id === me.id)
  const near = self && frame?.zone === point.zone && distance(self, point) < 2.8
  const plot = plots.find((x) => x.id === id),
    mine = plot && controller(plot, now) === me.id,
    own = plot?.owner === me.id
  const priceNow = plot ? plot.price : plotCost(id, now, id % 2 === 0)
  const pos = layout.find((b) => b.x + b.y * 8 === sel)
  const [past, remember] = useState<Block[][]>([])
  const [future, redo] = useState<Block[][]>([])
  function set(next: Block[]) {
    if (pending) return
    remember([...past.slice(-63), layout])
    redo([])
    replace(next)
  }
  function begin(next: Block[]) {
    remember([])
    redo([])
    replace(next)
    pick(-1)
    mode(true)
    tell('')
    if (id < 123 && tool === 24) choose(4)
  }
  function travel(forward: boolean) {
    if (pending) return
    const from = forward ? future : past
    const next = from.at(-1)
    if (!next) return
    if (forward) {
      redo(future.slice(0, -1))
      remember([...past, layout])
    } else {
      remember(past.slice(0, -1))
      redo([...future, layout])
    }
    replace(next)
    pick(-1)
    tell('')
  }
  const residentMonkey = me.monkeys.find((m) => m.id === resident)
  const label = (v: number) =>
    v <= 36
      ? t('商圈', 'Arcade')
      : v <= 116
        ? t('街区', 'Plaza')
        : v <= 122
          ? t('黄区前哨', 'Amber post')
          : t('红区前哨', 'Red post')
  const action = (op: string, extra?: Record<string, unknown>) => act('land', { id, op, ...extra })
  const view = async () => {
    const r = await action('inspect')
    if (current.current === id) {
      detail(r.info)
      balance(r.income || '0')
      if (r.info) fee(r.info.fee)
    }
  }
  const run = async (fn: () => Promise<any>, ok = t('已更新', 'Updated')) => {
    if (pending) return
    lock(true)
    tell('')
    link('')
    try {
      const status = await fn()
      tell(typeof status === 'string' ? status : ok)
    } catch (e) {
      tell((e as Error).message)
    } finally {
      lock(false)
    }
  }
  useEffect(() => {
    mode(false)
    pick(-1)
    detail(undefined)
    fee(plot?.fee || 5)
    tell('')
    link('')
    if (chain) void run(view, t('已核实地权', 'Title verified'))
  }, [id])
  useEffect(() => {
    if (near && plot && !mine && visited.current !== id) {
      visited.current = id
      void action('visit').catch((e) => tell(e.message))
    }
  }, [near, id, !!plot, mine])

  const [book, setBook] = useState<LandBook>()
  const [history, setHistory] = useState<LandRecord[]>([])
  const [storageWarning, warn] = useState('')
  function refreshRecords(b: LandBook) {
    try {
      setHistory(b.list())
      warn('')
    } catch (error) {
      warn((error as Error).message)
    }
  }
  useEffect(() => {
    if (!chain) return
    let active = true
    let opened: LandBook | undefined
    setBook(undefined)
    setHistory([])
    const read = async () => {
      try {
        const b = await openLandBook(me.id)
        if (active) {
          opened = b
          setBook(b)
          refreshRecords(b)
        }
      } catch (e) {
        if (active) warn((e as Error).message)
      }
    }
    const changed = () => {
      if (opened) refreshRecords(opened)
    }
    void read()
    window.addEventListener('storage', changed)
    return () => {
      active = false
      window.removeEventListener('storage', changed)
    }
  }, [chain, me.id, id])
  const pendingHere = history.filter((r) => r.id === id && pendingRecord(r))
  const eligibility = (k: number) =>
    checkFacility(k, data, frame?.zone === 'red' && point.zone === 'red', !!self?.channel, en)
  const readyBook = () => {
    if (!book || storageWarning)
      throw Error(t('请重新打开地契，确认浏览器允许保存回执', 'Reopen the panel and allow receipt storage'))
    return book
  }
  async function submit(record: LandRecord) {
    const b = readyBook()
    if (record.tx) link(b.url(record.tx))
    try {
      const state = await b.sync(record, action)
      if (record.method === 'setLayout') mode(false)
      if (state === 'already')
        return t('该回执已结算，没有再次扣款', 'Receipt already settled. No further charge.')
      if (record.method === 'useService' && record.k === 24) close()
      return record.method === 'setLayout'
        ? t('蓝图已同步', 'Blueprint synced')
        : t('服务已交付，分账已记录', 'Service delivered and split')
    } finally {
      refreshRecords(b)
    }
  }
  const retry = (r: LandRecord) =>
    run(async () => {
      if (r.id !== id) throw Error(t('请先打开对应地块', 'Select this plot first'))
      if ((await openLandBook(me.id)).scope !== readyBook().scope)
        throw Error(t('网络或合约已变更，请重新打开', 'Deployment changed. Reopen the panel.'))
      return submit(r)
    })

  async function transact(op: Parameters<typeof landTx>[1], args: unknown[], wei = '0') {
    const receipt = await landTx(me.id, op, args, wei, tell, en)
    link(receipt.url)
    return receipt
  }
  async function property(op: 'buy' | 'list' | 'cancel' | 'offerRent' | 'rent' | 'setRate' | 'withdraw') {
    if (chain) {
      if (!info) throw Error(t('请刷新地权', 'Refresh title'))
      const args: unknown[] = op === 'withdraw' ? [] : [id]
      if (op === 'list' || op === 'offerRent') args.push(parseEther(price))
      if (op === 'offerRent') args.push(86400)
      if (op === 'setRate') args.push(rate)
      await transact(op, args, op === 'buy' ? info.priceWei : op === 'rent' ? info.rentWei : '0')
      await view()
    } else {
      const o = op === 'offerRent' ? 'lease' : op === 'setRate' ? 'rate' : op
      const value = op === 'rent' ? plot?.rent : op === 'buy' ? priceNow : Number(price)
      await action(o, op === 'setRate' ? { fee: rate } : op === 'cancel' ? {} : { price: value })
    }
  }
  function patch(delta: Partial<Block>) {
    set(layout.map((b) => (b === pos ? { ...b, ...delta } : b)))
  }
  function place(n: number, source?: number) {
    const x = n % 8,
      y = Math.floor(n / 8),
      item = layout.find((b) => b.x + 8 * b.y === n)
    pick(n)
    if (source !== undefined && source !== n) {
      set(
        layout.map((b) =>
          b.x + 8 * b.y === source
            ? { ...b, x, y }
            : b === item
              ? { ...b, x: source % 8, y: Math.floor(source / 8) }
              : b,
        ),
      )
      return
    }
    if (item) return
    const b: Block = { kind: tool, x, y, rotation: 0, scale: 1 }
    if ([9, 10, 19].includes(tool)) b.text = ad.trim()
    if ([11, 12].includes(tool)) {
      if (!residentMonkey || layout.some((x) => x.monkey === resident)) {
        tell(t('请另选一位猴子', 'Choose an available monkey'))
        return
      }
      b.art = residentMonkey.art
      b.monkey = residentMonkey.id
    }
    set([...layout, b])
  }

  async function publish(draft: Parameters<LandBook['publish']>[0], args: unknown[], wei = '0') {
    const b = readyBook()
    try {
      const record = await b.publish(draft, (track) =>
        landTx(me.id, draft.method, args, wei, tell, en, track),
      )
      return await submit(record)
    } finally {
      refreshRecords(b)
    }
  }
  const save = () =>
    run(
      async () => {
        if (!near || !mine) throw Error(t('请先到达自己经营的地块', 'Visit a plot you manage first'))
        if (layout.some((b) => b.text && /[<>\x00-\x1f]/.test(b.text)))
          throw Error(t('广告含无效字符', 'Invalid sign text'))
        if (chain) {
          const b = readyBook(),
            hash = layoutHash(layout)
          const pending = b
            .list()
            .find((r) => r.id === id && r.method === 'setLayout' && r.hash === hash && pendingRecord(r))
          if (pending) return submit(pending)
          const r = await action('inspect')
          if (r.info?.controller !== me.id) throw Error(t('当前地权已变更', 'Controller changed'))
          if (r.info.layoutHash !== hash) {
            return publish({ id, nonce: crypto.randomUUID(), method: 'setLayout', layout, hash }, [id, hash])
          }
        }
        await action('save', { layout })
        mode(false)
      },
      t('蓝图已保存，全服可见', 'Layout published'),
    )
  const useFacility = (k: number) =>
    run(
      async () => {
        if (!near || !plot || mine) throw Error(t('请先走到他人的设施', 'Visit another host first'))
        if (chain) {
          const reason = eligibility(k)
          if (reason) throw Error(reason)
          const r = await action('inspect')
          if (
            !r.info?.minted ||
            r.info.controller !== controller(plot, now) ||
            r.info.layoutHash !== plot.hash ||
            r.info.fee !== plot.fee
          )
            throw Error(t('地权或费率已更新，请重新核对', 'Terms changed. Review the title again.'))
          const nonce = crypto.randomUUID()
          return publish(
            { method: 'useService', id, k, nonce },
            [id, digest([id, k, me.id, nonce].join('/')), plot.fee],
            String(BigInt(k) * 1000000000000n),
          )
        }
        await action('use', { kind: k })
        if (k === 24) close()
      },
      t('服务已交付，分账已记录', 'Service delivered and split'),
    )
  function receiptCard(r: LandRecord) {
    const live = pendingRecord(r)
    const tx = r.tx
    const name = r.method === 'useService' ? blocks[r.k][+en] : t('布局蓝图', 'Blueprint')
    const status =
      r.status === 'archived'
        ? t('已归档', 'Archived')
        : r.status === 'settled'
          ? t('已结算', 'Settled')
          : r.status === 'signing'
            ? t('待签名', 'Signing')
            : r.status === 'sent'
              ? t('等待确认', 'Confirming')
              : t('已确认，待同步', 'Confirmed, sync pending')
    return (
      <div className="ld-record" key={r.nonce}>
        <b>
          #{r.id} · {name} · {status}
        </b>
        <small>{new Date(r.at).toLocaleString()}</small>
        {tx && book && (
          <a href={book.url(tx)} target="_blank" rel="noreferrer">
            {short(tx)} ↗
          </a>
        )}
        <details>
          <summary>{t('凭证详情', 'Receipt details')}</summary>
          <code style={{ overflowWrap: 'anywhere' }}>{JSON.stringify(r)}</code>
        </details>
        {r.id !== id ? (
          <button disabled={pending || edit} onClick={() => select(r.id)}>
            {t('前往地块', 'Open plot')}
          </button>
        ) : (
          <>
            {r.method === 'setLayout' && mine && (
              <button
                disabled={pending}
                data-testid="land-restore"
                onClick={() => {
                  begin(r.layout)
                  tell(t('已恢复本地蓝图，尚未上链', 'Local design restored. Review before publishing.'))
                }}
              >
                {t('恢复本地蓝图', 'Restore design')}
              </button>
            )}
            {r.status !== 'settled' && tx && (
              <button className="on" data-testid="land-retry" disabled={pending} onClick={() => retry(r)}>
                {r.method === 'setLayout'
                  ? t('仅同步蓝图', 'Sync only')
                  : t('重交回执 · 不扣款', 'Retry · no charge')}
              </button>
            )}
          </>
        )}
        {live && (
          <button
            disabled={pending}
            onClick={() => {
              if (
                !window.confirm(
                  t(
                    '归档会允许再次签名。请先核对交易状态，避免重复支付。旧回执将保留。',
                    'Archiving allows a new payment. Check the transaction first. This receipt will be kept.',
                  ),
                )
              )
                return
              void run(async () => {
                const b = readyBook()
                b.archive(r)
                refreshRecords(b)
              })
            }}
          >
            {t('归档', 'Archive')}
          </button>
        )}
      </div>
    )
  }

  const heading = t('地契事务所', 'Plot exchange')
  return (
    <section className={'ld-root' + (edit ? ' ld-edit' : '')} aria-label={heading}>
      <header>
        <b>
          {edit ? <PenTool /> : <Landmark />} {edit ? t('建筑设计台', 'Building studio') : heading}
        </b>
        <span>
          {edit ? t('蓝图编辑', 'Blueprint editor') : '128 ' + t('块限量土地', 'limited plots')} ·{' '}
          {chain ? 'X LAYER' : 'DEMO'}
        </span>
        <strong>{chain ? formatEther(income) + ' OKB' : '◇ ' + me.crystal.toLocaleString()}</strong>
        <button onClick={close} aria-label="Close land">
          <X />
        </button>
      </header>
      <div className="ld-body">
        <aside className="ld-sidebar">
          {edit ? (
            <div className="ld-inspector">
              <div className="ld-section">
                <Box />
                {t('构件详情', 'Inspector')}
              </div>
              <div className="ld-sample">
                <img
                  className={(pos?.kind ?? tool) < 4 || (pos?.kind ?? tool) === 27 ? 'ld-flat' : ''}
                  src={piecePreview(pos?.kind ?? tool)}
                  alt=""
                />
                <b>{blocks[pos?.kind ?? tool][+en]}</b>
                <small>
                  {pos
                    ? cellName(sel) + '  ·  ' + pos.rotation * 90 + '°  ·  ' + pos.scale * 100 + '%'
                    : t('待放置', 'Ready to place')}
                </small>
              </div>
              <div className="ld-section">
                <Layers3 />
                {t('蓝图构件', 'Pieces')}
                <span>{layout.length} / 64</span>
              </div>
              <progress max="64" value={layout.length} />
              <div className="ld-stack">
                {!layout.length && <p>{t('从构件库选择第一件作品。', 'Select a piece to begin.')}</p>}
                {layout.map((b) => {
                  const cell = b.x + 8 * b.y
                  return (
                    <button
                      key={cell}
                      disabled={pending}
                      className={sel === cell ? 'on' : ''}
                      onClick={() => pick(cell)}
                    >
                      <span>{cellName(cell)}</span>
                      {blocks[b.kind][+en]}
                      <small>{b.rotation * 90}°</small>
                    </button>
                  )
                })}
              </div>
            </div>
          ) : (
            <>
              <div className="ld-line ld-tabs">
                {[t('地块', 'Map'), t('我的', 'Mine'), t('地王', 'Top')].map((name, k) => (
                  <button key={name} className={tab === k ? 'on' : ''} onClick={() => pane(k)}>
                    {name}
                  </button>
                ))}
              </div>
              {tab === 0 ? (
                [1, 37, 117, 123].map((start, j) => (
                  <details key={j} open={id >= start && id < start + [36, 80, 6, 6][j]}>
                    <summary>
                      {label(start)} · {[36, 80, 6, 6][j]}
                    </summary>
                    <div className="ld-tiles">
                      {PLOTS.filter((c) => c.id >= start && c.id < start + [36, 80, 6, 6][j]).map((c) => {
                        const own = plots.find((q) => q.id === c.id)
                        return (
                          <button
                            key={c.id}
                            data-plot={c.id}
                            className={
                              c.id === id
                                ? 'on'
                                : own
                                  ? controller(own, now) === me.id
                                    ? 'mine'
                                    : 'sold'
                                  : ''
                            }
                            disabled={pending || edit}
                            onClick={() => select(c.id)}
                          >
                            {c.id}
                          </button>
                        )
                      })}
                    </div>
                  </details>
                ))
              ) : (
                <>
                  <h4>
                    {tab === 1
                      ? t('地契与租约', 'Titles & leases')
                      : t('繁荣度 · 人气 + 点赞 + 收入', 'Visits + likes + income')}
                  </h4>
                  {!plots.some((p) => tab === 2 || p.owner === me.id || controller(p, now) === me.id) && (
                    <p>
                      {tab === 1
                        ? t('暂无持有或租赁的地块', 'No titles or leases yet')
                        : t('等待第一位地主', 'Waiting for the first owner')}
                    </p>
                  )}
                  {plots
                    .filter((p) => tab === 2 || p.owner === me.id || controller(p, now) === me.id)
                    .sort((a, b) => prosperity(b) - prosperity(a))
                    .map((o) => (
                      <button
                        className="ld-row"
                        key={o.id}
                        disabled={edit || pending}
                        onClick={() => select(o.id)}
                      >
                        #{o.id} · {short(o.owner)} · ✦ {prosperity(o).toFixed(1)}
                      </button>
                    ))}
                </>
              )}
            </>
          )}
        </aside>
        <main>
          <div className="ld-line ld-meta">
            <h3>
              {label(id)} <em>#{String(id).padStart(3, '0')}</em>
            </h3>
            <span>
              <MapPin />
              {near
                ? t('已到达', 'On site')
                : point.zone + ' · ' + Math.round(point.x) + ', ' + Math.round(point.y)}
            </span>
            <i>8 × 8</i>
          </div>
          <div className="ld-stage">
            <LandGrid
              layout={edit ? layout : plot?.layout || []}
              selected={edit ? sel : -1}
              edit={edit && !pending}
              tool={tool}
              place={place}
              en={en}
            />
          </div>
          {!near ? (
            <button
              className="on"
              data-testid="land-walk"
              disabled={point.zone !== frame?.zone}
              onClick={() => {
                send({ navigate: { x: point.x, y: point.y } })
                tell(t('正在前往，可在这里等待', 'Travelling, keep this window open'))
              }}
            >
              <MapPin />
              {point.zone === frame?.zone
                ? t('走到地块', 'Walk to plot')
                : t('请先进入对应战区', 'Enter this region first')}
            </button>
          ) : edit ? (
            <div className="ld-line ld-actions">
              <button
                title={t('撤销', 'Undo')}
                aria-label={t('撤销', 'Undo')}
                disabled={!past.length || pending}
                onClick={() => travel(false)}
              >
                <Undo2 />
              </button>
              <button
                title={t('重做', 'Redo')}
                aria-label={t('重做', 'Redo')}
                disabled={!future.length || pending}
                onClick={() => travel(true)}
              >
                <Redo2 />
              </button>
              <button
                disabled={!pos || pending}
                onClick={() => pos && patch({ rotation: (pos.rotation + 1) % 4 })}
              >
                <RotateCw />
                {t('旋转', 'Rotate')}
              </button>
              <button
                aria-label={t('缩小', 'Scale down')}
                disabled={!pos || pending || pos.scale <= 0.75}
                onClick={() => pos && patch({ scale: Math.max(0.75, pos.scale - 0.25) })}
              >
                <Minus />
              </button>
              <button
                aria-label={t('放大', 'Scale up')}
                disabled={!pos || pending || pos.scale >= 1.25}
                onClick={() => pos && patch({ scale: Math.min(1.25, pos.scale + 0.25) })}
              >
                <Plus />
              </button>
              <button
                aria-label={t('删除构件', 'Remove piece')}
                disabled={!pos || pending}
                onClick={() => {
                  set(layout.filter((b) => b !== pos))
                  pick(-1)
                }}
              >
                <Trash2 />
              </button>
              <button disabled={pending} onClick={() => mode(false)}>
                {t('放弃', 'Discard')}
              </button>
              <button className="on" data-testid="land-save" disabled={pending} onClick={save}>
                <Save />
                {t('保存蓝图', 'Publish')}
              </button>
            </div>
          ) : mine ? (
            <button
              className="on"
              data-testid="land-build"
              onClick={() => {
                begin(plot!.layout)
              }}
            >
              {t('进入建造模式', 'Build mode')}
              <MoveRight />
            </button>
          ) : (
            <span>{t('领地互动已开放', 'Visit enabled')}</span>
          )}
          <div className="ld-note" role="status">
            {pending ? '◌ ' : ''}
            {message ||
              (edit
                ? t('选择空格放置 · 拖动可交换位置', 'Tap an empty tile to place · Drag to swap')
                : null)}{' '}
            {url && (
              <a target="_blank" rel="noreferrer" href={url}>
                OKLink ↗
              </a>
            )}
          </div>
        </main>
        <aside className="ld-library">
          {edit && (
            <div className="ld-section">
              <Layers3 />
              {t('构件库', 'Library')}
              <span>{blocks[tool][+en]}</span>
            </div>
          )}
          <div className="ld-scroll" key={edit ? 'studio' : id}>
            {chain && storageWarning && <p role="alert">{storageWarning}</p>}
            {chain && history.length > 0 && (
              <>
                {history.filter(pendingRecord).map(receiptCard)}
                {history.some((r) => !pendingRecord(r)) && (
                  <details>
                    <summary>{t('已结算及归档记录', 'Settled & archived')}</summary>
                    {history.filter((r) => !pendingRecord(r)).map(receiptCard)}
                  </details>
                )}
              </>
            )}
            {edit ? (
              <>
                {[0, 4, 9, 13, 20, 25].map((first, j) => {
                  const end = [4, 9, 13, 20, 25, 28][j]
                  return (
                    <section key={first} className="ld-shelf">
                      <h4>
                        {
                          [
                            t('地基', 'Foundations'),
                            t('建筑', 'Architecture'),
                            t('展示', 'Displays'),
                            t('庭院', 'Garden'),
                            t('服务', 'Services'),
                            t('装饰', 'Details'),
                          ][j]
                        }
                      </h4>
                      <div className="ld-tools">
                        {blocks.slice(first, end).map((b, i) => {
                          const k = first + i
                          return (
                            <button
                              data-kind={k}
                              key={k}
                              disabled={pending || (k === 24 && id < 123)}
                              className={tool === k ? 'on' : ''}
                              onClick={() => {
                                choose(k)
                                pick(-1)
                                tell('')
                              }}
                              title={k === 24 && id < 123 ? t('仅限红区前哨', 'Red outposts only') : b[+en]}
                            >
                              <img
                                className={k < 4 || k === 27 ? 'ld-flat' : ''}
                                src={piecePreview(k)}
                                alt=""
                              />
                              <span>{b[+en]}</span>
                            </button>
                          )
                        })}
                      </div>
                      {(j === 2 && [9, 10].includes(tool)) || (j === 3 && tool === 19) ? (
                        <label className="ld-caption">
                          {t('招牌文字', 'Sign text')}
                          <input
                            maxLength={32}
                            aria-label="Ad text"
                            value={ad}
                            onChange={(e) => caption(e.target.value)}
                          />
                        </label>
                      ) : null}
                      {j === 2 && [11, 12].includes(tool) && (
                        <label className="ld-caption">
                          {t('选择驻员', 'Select resident')}
                          <select
                            aria-label="Resident"
                            value={resident}
                            onChange={(e) => assign(e.target.value)}
                          >
                            {me.monkeys.map((m) => (
                              <option key={m.id} value={m.id}>
                                {en ? catalog[m.art].en : catalog[m.art].name} · {m.id.slice(0, 4)}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                    </section>
                  )
                })}
              </>
            ) : (
              <>
                {chain && (
                  <button disabled={pending} onClick={() => run(view)}>
                    <RefreshCw />
                    {t('核对链上地权', 'Read title')}
                  </button>
                )}
                <h4>{plot ? short(plot.owner) : t('首次发售', 'Primary sale')}</h4>
                {plot?.tenant && plot.expires > now && (
                  <p>
                    {t('租户', 'Tenant')} · {short(plot.tenant)} · {new Date(plot.expires).toLocaleString()}
                  </p>
                )}
                {(!plot || (!own && (chain ? info?.priceWei !== '0' : plot.price > 0))) && (
                  <>
                    <h3>
                      {!plot && id % 2 === 0 ? t('荷兰拍', 'Dutch auction') : t('一口价', 'Fixed price')}
                    </h3>
                    <button
                      className="on"
                      data-testid="land-buy"
                      disabled={pending || (chain && !info)}
                      onClick={() => run(() => property('buy'), t('购买成功', 'Purchased'))}
                    >
                      {t('购买', 'Buy')} ·{' '}
                      {chain ? (info ? formatEther(info.priceWei) : '—') + ' OKB' : '◇ ' + priceNow}
                    </button>
                  </>
                )}
                {plot && (
                  <>
                    <p>
                      {t('访客', 'Visits')} {plot.visits} · ♥ {plot.likes.length} · {t('收入', 'Income')}{' '}
                      {plot.income} {plot.unit || '◇'}
                    </p>
                    <Exhibit pieces={plot.layout} en={en} />
                    <p>
                      {t('服务费率', 'Service share')} {plot.fee}%
                    </p>
                    {mine && (
                      <>
                        <label>
                          {t('费率', 'Rate')} {rate}%
                          <input
                            type="range"
                            min="1"
                            max="15"
                            value={rate}
                            onChange={(e) => fee(+e.target.value)}
                          />
                        </label>
                        <button disabled={pending} onClick={() => run(() => property('setRate'))}>
                          {t('应用费率', 'Set rate')}
                        </button>
                      </>
                    )}
                    {own && plot.expires <= now && (
                      <>
                        <h4>
                          {t('定价 / 日租', 'Sale / one-day rent')} · {chain ? 'OKB' : '◇'}
                        </h4>
                        <input
                          value={price}
                          type="number"
                          aria-label="List price"
                          onChange={(e) => ask(e.target.value)}
                        />
                        <div className="ld-line">
                          {(['list', 'offerRent', 'cancel'] as const).map((op, k) => (
                            <button key={op} disabled={pending} onClick={() => run(() => property(op))}>
                              {t(['出售', '出租', '撤单'][k], ['List', 'Lease', 'Cancel'][k])}
                            </button>
                          ))}
                        </div>
                      </>
                    )}
                    {!own && (chain ? !!info && info.rentWei !== '0' : plot.rent > 0) && (
                      <button disabled={pending} onClick={() => run(() => property('rent'))}>
                        {t('租用一天', 'Rent for a day')} ·{' '}
                        {chain ? formatEther(info!.rentWei) + ' OKB' : plot.rent + ' ◇'}
                      </button>
                    )}
                    {!mine && (
                      <>
                        <button
                          disabled={!near || pending || plot.likes.includes(me.id)}
                          onClick={() => run(() => action('like'))}
                        >
                          <Heart />
                          {t('点赞打卡', 'Like')}
                        </button>
                        <div className="ld-line">
                          <input
                            maxLength={32}
                            value={text}
                            placeholder={t('留一句话', 'Leave a note')}
                            onChange={(e) => write(e.target.value)}
                          />
                          <button
                            disabled={!near || !text.trim() || pending}
                            onClick={() =>
                              run(async () => {
                                await action('comment', { text })
                                write('')
                              })
                            }
                          >
                            {t('留言', 'Send')}
                          </button>
                        </div>
                        {Array.from(new Set(plot.layout.map((b) => b.kind)))
                          .filter((k) => k >= 20 && k <= 24)
                          .map((k) => (
                            <div key={k}>
                              <button
                                data-service={k}
                                disabled={
                                  !near ||
                                  pending ||
                                  (chain &&
                                    (!book ||
                                      !!storageWarning ||
                                      !!eligibility(k) ||
                                      pendingHere.some((r) => r.method === 'useService' && r.k === k))) ||
                                  (k === 21 && me.weapon >= 15) ||
                                  (k === 23 && !me.items.part)
                                }
                                onClick={() => useFacility(k)}
                              >
                                {blocks[k][+en]} ·{' '}
                                {chain
                                  ? formatEther(BigInt(k) * 1000000000000n) + ' OKB'
                                  : '◇ ' + (k === 21 ? 20 * (me.weapon + 1) : serviceCosts[k - 20])}
                              </button>
                              {chain && pendingHere.some((r) => r.method === 'useService' && r.k === k) ? (
                                <small>{t('已有回执，请先重交', 'Retry the existing receipt first')}</small>
                              ) : (
                                chain && eligibility(k) && <small>{eligibility(k)}</small>
                              )}
                              {k === 23 && (
                                <small>
                                  {t('寄售 1 个元件，售价 10 晶矿', 'List one part at 10 crystals')}
                                </small>
                              )}
                            </div>
                          ))}
                      </>
                    )}
                    {plot.comments.slice(0, 6).map((c, i) => (
                      <p key={i}>{c}</p>
                    ))}
                    {plot.hash && <p title={plot.hash}>SHA-256 · {short(plot.hash)}</p>}
                    {plot.receipts.slice(0, 10).map((r, i) => (
                      <p key={i}>
                        {r.payer} · {blocks[r.kind][+en]} +{r.amount} {r.unit}
                      </p>
                    ))}
                  </>
                )}
                {chain && (
                  <button
                    disabled={pending || income === '0'}
                    onClick={() => run(() => property('withdraw'))}
                  >
                    {t('提取收益', 'Withdraw income')}
                  </button>
                )}
              </>
            )}
          </div>
        </aside>
      </div>
    </section>
  )
}
