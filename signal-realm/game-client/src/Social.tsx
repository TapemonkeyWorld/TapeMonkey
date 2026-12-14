import { useState, useEffect, type FormEvent } from 'react'
import { Action, charName, useUi } from './ui'
import { MessageCircle, Send, X, RadioTower } from 'lucide-react'
import { goodsName, zoneName } from './lexicon'
import { cheerCost, type Message, type Trophy } from '../../shared/social'
import type { Frame } from '../../shared/world'
import { HoloMonkeyCard } from './HoloMonkeyCard'
function caption(c: Trophy, en: boolean) {
  return c.monkey
    ? charName(c.art, en) + ' · ' + c.monkey.rarity
    : c.chip
      ? c.chip.name + ' +' + c.chip.level
      : goodsName(c.item, en) + ' ×' + c.quantity
}
function Compose({ room = '', guild = false }: { room?: string; guild?: boolean }) {
  const { t, run, busy } = useUi()
  const [text, set] = useState('')
  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (text.trim()) void run('social', { op: 'post', text, room, guild }, () => set(''))
  }
  return (
    <form onSubmit={onSubmit}>
      <input
        maxLength={100}
        value={text}
        onChange={(e) => set(e.target.value)}
        placeholder={room ? t('发送弹幕', 'Live comment') : t('输入消息', 'Write a message')}
      />
      <button disabled={busy || !text.trim()} aria-label="Send">
        <Send size={15} />
      </button>
    </form>
  )
}
export function ShareBag() {
  const { me, t, en, run, busy, open } = useUi()
  const [guild, set] = useState(false)
  const [page, flip] = useState(0)
  const [mode, toggle] = useState('monkey')
  const [selected, pick] = useState('')
  const cards: Trophy[] =
    mode === 'monkey'
      ? me.monkeys.map((m) => ({ item: 'monkey', ref: m.id, art: m.art, monkey: m, quantity: 1 }))
      : mode === 'chip'
        ? me.chips.map((c) => ({ item: 'chip', ref: c.id, art: me.owned[0], chip: c, quantity: 1 }))
        : me.reports
            .filter((r) => r.kind === 'extract')
            .flatMap((r) =>
              Object.entries(r.loot)
                .filter(([k, n]) => n && (k === 'crystal' ? me.crystal : me.items[k as keyof typeof me.items]))
                .map(([k, n]) => ({
                  item: k as Trophy['item'],
                  ref: r.idKey,
                  art: r.art ?? me.owned[0],
                  quantity: n!,
                })),
            )
  const last = Math.max(0, Math.ceil(cards.length / 12) - 1)
  const view = Math.min(page, last)
  return (
    <section className="bag-social">
      <div className="row">
        {[
          [t('猴子', 'Monkeys'), 'monkey'],
          [t('芯片', 'Chips'), 'chip'],
          [t('撤离战利品', 'Extraction loot'), 'loot'],
        ].map(([label, id]) => (
          <button
            key={id}
            aria-pressed={mode === id}
            onClick={() => {
              toggle(id)
              flip(0)
            }}
          >
            {label}
          </button>
        ))}
        <select
          aria-label="Channel"
          value={guild ? 'guild' : 'world'}
          onChange={(e) => set(e.target.value === 'guild')}
        >
          <option value="world">{t('世界频道', 'World')}</option>
          <option value="guild" disabled={!me.guild}>
            {t('公会', 'Guild')}
          </option>
        </select>
      </div>
      <div className="bag-cards">
        {cards.slice(view * 12, view * 12 + 12).map((c) => {
          const key = c.item + c.ref
          return (
            <article key={key}>
              <HoloMonkeyCard art={c.art} rarity={c.monkey?.rarity} />
              <b>{caption(c, en)}</b>
              <button
                data-testid={'share-' + c.item}
                disabled={busy}
                onClick={() =>
                  void run('social', { op: 'post', guild, ref: c.ref, item: c.item }, () => {
                    pick(key)
                    open()
                    window.dispatchEvent(new CustomEvent('sr-chat', { detail: guild }))
                  })
                }
              >
                {selected === key ? '✓ ' : ''}
                {t('炫耀', 'Show off')}
              </button>
            </article>
          )
        })}
      </div>
      {!cards.length && <p>{t('尚未带回战利品', 'No recovered loot yet')}</p>}
      {!!last && (
        <div className="row">
          <button disabled={!view} onClick={() => flip(view - 1)}>
            ‹
          </button>
          {view + 1} / {last + 1}
          <button disabled={view === last} onClick={() => flip(view + 1)}>
            ›
          </button>
        </div>
      )}
    </section>
  )
}
export function Chat({ hidden }: { hidden: boolean }) {
  const { me, data, t, en, open, frame } = useUi()
  const [expanded, expand] = useState(false),
    [guild, group] = useState(false),
    [target, pick] = useState<Message>(),
    [amount, bid] = useState(50)
  useEffect(() => {
    function show(e: Event) {
      expand(true)
      group((e as CustomEvent<boolean>).detail)
      pick(undefined)
    }
    window.addEventListener('sr-chat', show)
    return () => window.removeEventListener('sr-chat', show)
  }, [])
  const square = data.social
  if (!square || hidden || frame?.intro !== undefined) return null
  const messages = square.messages.filter((m) => !m.room && !!m.guild === guild)
  const card = target?.card
  const linked =
    card &&
    data.orders.find((o) => o.seller === target?.from && (o.monkey?.id === card.ref || o.chip?.id === card.ref))
  const city = frame?.zone === 'city'
  if (!expanded)
    return (
      <button data-testid="chat" className="chat-tab" onClick={() => expand(true)}>
        <MessageCircle size={17} />
        {t('频道', 'Chat')}
        {square.offers.length || ''}
      </button>
    )
  return (
    <aside className="sr-chat">
      <div className="row">
        <button
          aria-pressed={!guild}
          onClick={() => {
            group(false)
            pick(undefined)
          }}
        >
          {t('世界', 'World')}
        </button>
        <button
          aria-pressed={guild}
          disabled={!me.guild}
          onClick={() => {
            group(true)
            pick(undefined)
          }}
        >
          {t('公会', 'Guild')}
        </button>
        <button onClick={() => open('bag')}>{t('炫耀', 'Share')}</button>
        <button aria-label="Fold chat" onClick={() => expand(false)}>
          <X size={16} />
        </button>
      </div>
      <div className="thread">
        {square.offers.map((o) => (
          <div key={o.id}>
            {o.buyer} · {caption(o.card, en)} · ◇{o.amount} / 1
            {o.to === me.id && (
              <Action
                verb="social"
                id="accept-quote"
                disabled={!city}
                params={{ op: 'respond', id: o.id, accept: true }}
              >
                {t('成交', 'Sell')}
              </Action>
            )}
            <Action verb="social" disabled={!city} params={{ op: 'respond', id: o.id, accept: false }}>
              {t('关闭报价', 'Close offer')}
            </Action>
          </div>
        ))}
        {target && card ? (
          <div className="card-read">
            <button onClick={() => pick(undefined)}>← {target.name}</button>
            <div style={{ width: 145, margin: '6px auto' }}>
              <HoloMonkeyCard art={card.art} rarity={card.monkey?.rarity} />
            </div>
            <b>{caption(card, en)}</b>
            <p>
              {card.monkey
                ? card.monkey.family + ' · ' + '★'.repeat(card.monkey.stars) + ' ' + card.monkey.trait
                : card.chip
                  ? card.chip.gates + ' gates · ' + card.chip.hash
                  : goodsName(card.item, en)}
            </p>
            {card.chip && (
              <small>
                {linked?.rent
                  ? t('交付 +0 副本 · 租期 7 天', 'Level 0 copy · 7 days')
                  : t('交付 +0 永久副本，仅限原创蓝图', 'Permanent level 0 copy · original blueprints only')}
              </small>
            )}
            {city &&
              target.from !== me.id &&
              (linked ? (
                <Action verb="buy" params={{ id: linked.id }} after={() => pick(undefined)}>
                  {linked.rent ? t('租用', 'Rent') : t('购买', 'Buy')} ×{linked.qty} · {linked.price}{' '}
                  {linked.currency}
                </Action>
              ) : (
                card.item !== 'crystal' &&
                !(me.official && card.monkey) && (
                  <div className="row">
                    <input
                      type="number"
                      value={amount}
                      min={1}
                      max={100000}
                      onChange={(e) => bid(+e.target.value)}
                    />
                    <Action
                      verb="social"
                      id="quote"
                      params={{ op: 'quote', id: target.id, amount }}
                      after={() => pick(undefined)}
                    >
                      {t('求购 1 件', 'Bid for 1')} ◇
                    </Action>
                  </div>
                )
              ))}
            <button onClick={() => open(me.official && card.monkey ? 'wallet' : 'market')}>
              {t('交易行', 'Market')} ↗
            </button>
          </div>
        ) : (
          messages.map((m) => (
            <div key={m.id}>
              <b>{m.name}　</b>
              {m.text}
              {m.card && (
                <button data-testid="chat-card" onClick={() => pick(m)}>
                  ✦ {caption(m.card, en)}
                </button>
              )}
            </div>
          ))
        )}
        {!messages.length && <small>{t('可以从背包分享藏品。', 'Share a collectible from your bag.')}</small>}
      </div>
      <Compose guild={guild} />
    </aside>
  )
}
export function Live({ watch, broadcast }: { watch: (id: string) => void; broadcast: Frame | null }) {
  const { data, en, t, open } = useUi()
  const [id, choose] = useState('')
  const live = data.social?.live || []
  const target = live.find((v) => v.target === id)
  useEffect(() => {
    watch(target?.target || '')
    return () => watch('')
  }, [target?.target, watch])
  const msgs = data.social?.messages
    .filter((m) => m.room === target?.key && data.now - m.time < 8300)
    .slice(0, 5)
  const title = (s: string) =>
    s === 'extract'
      ? t('成功撤离', 'Extract')
      : s === 'death'
        ? t('未能撤离', 'Fall')
        : data.guilds.find((g) => g.id === s)?.name || s
  return (
    <>
      <div className="barrage">
        {msgs?.map((m, i) => (
          <span style={{ top: 32 * i }} key={m.id}>
            {m.name}　{m.text}
          </span>
        ))}
      </div>
      <aside className="sr-live">
        <div className="row">
          <RadioTower color="#b8ff2c" />
          <b>{t('战区直播', 'Battle feed')}</b>
          <button aria-label="Close live" onClick={() => open()}>
            <X />
          </button>
        </div>
        {!target ? (
          <>
            {id && <p>{t('本局已结束', 'Stream ended')}</p>}
            <small>{t('按随身战利品估值排列', 'Ranked by loot in play')}</small>
            {live.map((x) => (
              <button data-testid="watch" key={x.target} onClick={() => choose(x.target)}>
                {zoneName(x.zone, en)} · {x.name} · ◇{x.value}
              </button>
            ))}
            {!live.length && <p>{t('等待红区、黑区或国战开局', 'Waiting for a raid or siege')}</p>}
          </>
        ) : (
          <>
            <button onClick={() => choose('')}>
              ← {target.name} · {zoneName(target.zone, en)} · ◇{target.value}
            </button>
            <p data-testid="broadcast">
              {broadcast?.self === target.target
                ? 'LIVE · ' + broadcast.kills + ' KO · ' + Math.ceil(broadcast.left) + 's'
                : '…'}
            </p>
            {Object.entries(broadcast?.scores || {}).map(([g, n]) => (
              <span key={g}>
                {title(g)} {n}
              </span>
            ))}
            {data.simulation && (
              <>
                <b>
                  {t('助威池', 'Cheer pool')} ◇{target.pool}
                </b>
                <small>
                  {t(
                    '每局一次，猜中均分。无人猜中退还。',
                    'One cheer per round. Winners split the pool. No winner earns a refund for everyone.',
                  )}
                </small>
                {target.mine ? (
                  <p>✓ {title(target.mine)}</p>
                ) : target.open ? (
                  target.choices.map((choice) => (
                    <Action
                      key={choice}
                      id="cheer"
                      verb="social"
                      params={{ op: 'cheer', key: target.key, choice }}
                    >
                      {title(choice)} · ◇{cheerCost}
                    </Action>
                  ))
                ) : (
                  <small>{t('已封盘', 'Closed')}</small>
                )}
              </>
            )}
            <Compose room={target.key} />
          </>
        )}
      </aside>
    </>
  )
}
