import { useState } from 'react'
import { ArrowRight, Crown, ShieldCheck, Coins, House, UserPlus, Flag, Flame } from 'lucide-react'
import { type Board, type Currency, type Item } from '../../shared/model'
import { LOOT_KEYS } from '../../shared/world'
import { Action, Art, Count, Stats, Tabs, Tag, charName, currencyName, useUi } from './ui'
import { fmt, ranks, at, zoneName, lootText, goodsName, short, timer } from './lexicon'
import { reportNames } from './Poster'
import { ShareBag } from './Social'
import { HoloMonkeyCard } from './HoloMonkeyCard'

function CurrencyField({ value, set, skip }: { value: Currency; set: (k: Currency) => void; skip?: string }) {
  const { me, en, t } = useUi()
  const units: Currency[] = me.official ? ['crystal'] : ['crystal', 'BEM', 'USDT', 'OKB']
  return (
    <select aria-label={t('币种', 'Currency')} value={value} onChange={(e) => set(e.target.value as Currency)}>
      {units
        .filter((k) => k !== skip)
        .map((k) => (
          <option key={k} value={k}>
            {currencyName(k, en)}
          </option>
        ))}
    </select>
  )
}

export function Bag() {
  const { me, t, en, data, open, frame } = useUi()
  return (
    <>
      <Stats
        values={[
          [t('耐久', 'Durability'), me.durability + '%'],
          [t('晶矿', 'Crystals'), fmt(me.crystal)],
          [t('电池', 'Batteries'), me.battery],
          [t('保护芯', 'Stabilizers'), me.protector],
        ]}
      />
      <div className="sr-line">
        <b>
          {t('维修', 'Repair')} · {timer((me.repairUntil - data.now) / 1000)}
        </b>
        <Action verb="repair" primary>
          {t('立即修复', 'Repair all')} ◇50 {me.repairUntil > data.now ? '+ 1 ⚡' : ''}
        </Action>
        <button onClick={() => open('forge')}>{t('流片与超频', 'Tune chips')}</button>
      </div>
      {frame?.zone !== 'city' && (
        <p>
          {t('本局携带', 'Carried this run')} · {lootText(frame?.bag || {}, en)}
        </p>
      )}
      <h3>{t('仓库', 'Storage')}</h3>
      <Stats values={LOOT_KEYS.slice(1).map((k) => [goodsName(k, en), me.items[k] || 0])} />
      <ShareBag />
      <h3>{t('补给站', 'Supplies')}</h3>
      <div className="row">
        {Object.entries({
          battery: 25,
          protector: 80,
          part: 10,
          blueprint: data.event === 'merchant' ? 50 : 100,
        }).map(([item, cost]) => (
          <Action verb="shop" key={item} params={{ item, qty: 1 }}>
            +1 {goodsName(item, en)} ◇{cost}
          </Action>
        ))}
      </div>
    </>
  )
}

export function Market() {
  const { data, me, en, t, open } = useUi()
  const [tab, set] = useState('orders'),
    [filter, setFilter] = useState('')
  const [item, choose] = useState<Item>(me.official ? 'part' : 'crystal')
  const [qty, quantity] = useState(me.official ? 1 : 100),
    [price, amount] = useState(1),
    [currency, unit] = useState<Currency>(me.official ? 'crystal' : 'BEM')
  const [selection, select] = useState(''),
    [rent, rental] = useState(false)
  const items: Item[] = [...LOOT_KEYS, 'battery', 'protector', 'monkey', 'chip']
  const options =
    item === 'monkey'
      ? me.monkeys
          .filter((m) => !me.team.includes(m.id))
          .map((m) => [m.id, charName(m.art, en) + ' · ' + m.stars + '★ · ' + m.trait])
      : me.chips
          .filter((c) => c.author === me.id && !c.expires && !c.broken)
          .map((c) => [c.id, c.name + ' · ' + short(c.hash)])
  const single = item === 'monkey' || item === 'chip'
  const owned = single
    ? options.length
    : item === 'crystal' || item === 'battery' || item === 'protector'
      ? me[item]
      : me.items[item as keyof typeof me.items] || 0
  const id = options.find((o) => o[0] === selection)?.[0] ?? options[0]?.[0]
  const rows = data.orders.filter((o) =>
    tab === 'mine' ? o.seller === me.id : o.seller !== me.id && (!filter || filter === o.item),
  )
  return (
    <>
      <Stats
        values={(['crystal', 'BEM', 'USDT', 'OKB'] as Currency[]).map((k) => [currencyName(k, en), fmt(me[k])])}
      />
      <Tabs
        options={[
          ['orders', t('买入', 'Buy')],
          ['sell', t('出售', 'Sell')],
          ['mine', t('我的挂单', 'My orders')],
        ]}
        current={tab}
        set={set}
      />
      {me.official && (
        <button onClick={() => open('wallet')}>
          {t('前往链上市场', 'On-chain market')} <ArrowRight size={15} />
        </button>
      )}
      {tab === 'sell' ? (
        <div className="sr-card">
          <div className="row">
            <label>
              {t('商品', 'Asset')}{' '}
              <select
                value={item}
                onChange={(e) => {
                  const k = e.target.value as Item
                  choose(k)
                  quantity(1)
                  if (currency === k) unit('BEM')
                }}
              >
                {items
                  .filter((k) => !me.official || !['monkey', 'crystal'].includes(k))
                  .map((k) => (
                    <option value={k} key={k}>
                      {goodsName(k, en)}
                    </option>
                  ))}
              </select>
            </label>
            <small>
              {t('可用', 'Available')} {fmt(owned)}
            </small>
            {single ? (
              <select aria-label="Lot" value={id ?? ''} onChange={(e) => select(e.target.value)}>
                {options.map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            ) : (
              <label>
                {t('数量', 'Quantity')} <Count value={qty} set={quantity} />
              </label>
            )}
            {item === 'chip' && (
              <label>
                <input type="checkbox" checked={rent} onChange={(e) => rental(e.target.checked)} />
                {t('租用七日', 'Seven-day rental')}
              </label>
            )}
          </div>
          <div className="row">
            <label>
              {t('整单总价', 'Lot price')} <Count value={price} set={amount} />
            </label>
            <CurrencyField value={currency} set={unit} skip={item} />
            <Action
              verb="list"
              primary
              params={{ item, qty: single ? 1 : qty, price, currency, id: single ? id : '', rent }}
              disabled={!price || owned < (single ? 1 : qty) || !qty}
              after={() => set('mine')}
            >
              {t('确认挂单', 'List order')}
            </Action>
          </div>
          <p>
            {t('税后', 'Net')} {fmt(price * 0.96)} {currencyName(currency, en)}
            {item === 'chip'
              ? t('，含作者 10% 版税，仅限本人设计。', ' including 10% creator royalty. Own designs only.')
              : ''}
          </p>
        </div>
      ) : (
        <>
          {tab === 'orders' && (
            <select aria-label="Filter" value={filter} onChange={(e) => setFilter(e.target.value)}>
              <option value="">{t('所有商品', 'All goods')}</option>
              {items.map((item) => (
                <option key={item} value={item}>
                  {goodsName(item, en)}
                </option>
              ))}
            </select>
          )}
          {!rows.length && <p>{t('此处暂无挂单。', 'No open orders here.')}</p>}
          {rows.map((o) => (
            <article className="sr-line" key={o.id}>
              {o.monkey ? (
                <div style={{ width: 75 }}>
                  <HoloMonkeyCard art={o.monkey.art} rarity={o.monkey.rarity} />
                </div>
              ) : (
                <Coins />
              )}
              <span>
                <b>
                  {o.monkey
                    ? charName(o.monkey.art, en) + ' · ' + o.monkey.rarity + ' ' + o.monkey.stars + '★'
                    : o.chip
                      ? o.chip.name + ' · ' + (o.rent ? t('七日租用', '7d rental') : t('永久复制', 'Copy'))
                      : goodsName(o.item, en) + ' × ' + o.qty}
                </b>
                <small>
                  {o.name} {o.seller.startsWith('bot-') ? ' · AI' : ''}{' '}
                  {o.chip ? short(o.chip.hash) : o.monkey?.trait}
                </small>
              </span>
              <strong>
                {fmt(o.price)} {currencyName(o.currency, en)}
              </strong>
              <Action verb={tab === 'mine' ? 'cancel' : 'buy'} params={{ id: o.id }}>
                {tab === 'mine' ? t('撤单', 'Cancel') : t('购买', 'Buy')}
              </Action>
            </article>
          ))}
        </>
      )}
      <small>
        {t('成交税 4% · 奖池 2.5% / 公会 1% / 金库 0.5%。', '4% tax · Season 2.5% / Guild 1% / Treasury 0.5%.')}
      </small>
    </>
  )
}

export function Honor() {
  const { data, me, en, t, open } = useUi()
  const [board, set] = useState<Board>('power'),
    [text, edit] = useState(me.declaration)
  return (
    <>
      <button className="primary" data-testid="live" onClick={() => open('live')}>
        ◉ {t('战区直播与助威', 'Live battles')} · {data.social?.live.length || 0}
      </button>
      <div className="sr-split">
        {(['power', 'profit'] as Board[]).map((k) => {
          const leader = data.ranks[k][0]
          return leader ? (
            <section className="sr-card gold" key={k}>
              <div className="sr-line">
                <Art id={leader.art} />
                <span>
                  <small>
                    <Crown size={15} /> {ranks[k][+en]} #1
                  </small>
                  <b>
                    {leader.name}
                    {leader.bot ? ' · AI' : ''}
                  </b>
                  <small>{leader.declaration}</small>
                </span>
              </div>
              <div className="row">
                <Action
                  verb="worship"
                  params={{ id: leader.id }}
                  disabled={me.worship === Math.floor(data.now / 86400000)}
                  primary
                >
                  {t('膜拜', 'Salute')} +3 ⚡
                </Action>
                <Action verb="egg" params={{ id: leader.id }}>
                  {t('扔电磁臭鸡蛋', 'Throw egg')} ◇5
                </Action>
              </div>
            </section>
          ) : null
        })}
      </div>
      <div className="row">
        <input
          value={text}
          onChange={(e) => edit(e.target.value)}
          maxLength={36}
          placeholder={t('全服宣言', 'Champion message')}
        />
        <Action verb="declare" params={{ text }}>
          {t('保存宣言', 'Save')}
        </Action>
        <button onClick={() => open('bounty')}>{t('我的生死簿', 'Blood ledger')}</button>
      </div>
      <Tabs
        options={(Object.keys(ranks) as Board[]).map((k) => [k, ranks[k][+en]])}
        current={board}
        set={set}
      />
      {board === 'wealth' && !data.pricesLive && (
        <small>{t('采用试玩或配置汇率，非实时报价。', 'Uses configured exchange rates.')}</small>
      )}
      {data.ranks[board].map((r, i) => (
        <div key={r.id} className={'sr-line rank ' + (me.id === r.id ? 'selected' : '')}>
          <b>#{i + 1}</b>
          <Art id={r.art} />
          <span>
            {r.name} {r.bot && <Tag>AI</Tag>}
            <small>{i ? t('距前一名 ', 'Gap ') + fmt(r.gap) : r.declaration}</small>
          </span>
          <strong>{fmt(r.score)}</strong>
          <small>{r.delta ? (r.delta > 0 ? '↑' : '↓') + Math.abs(r.delta) : '—'}</small>
        </div>
      ))}
    </>
  )
}
export function BasePanel() {
  const { data, me, t, en } = useUi()
  const [visit, set] = useState(''),
    [kind, choose] = useState('lamp'),
    [art, select] = useState(me.owned[0]),
    [text, edit] = useState('')
  const visitors = data.visitors
  const other = visitors.find((v) => v.id === visit),
    base = other?.base ?? me.base
  const styles = { lamp: '☀', tree: '♠', stand: '★', remove: '×' }
  const names: Record<string, string> = {
    lamp: t('灯', 'Light'),
    tree: t('树', 'Tree'),
    stand: t('展台', 'Display'),
    remove: t('移除', 'Remove'),
  }
  return (
    <>
      <div className="row">
        <House />
        <select aria-label="Visitor" value={visit} onChange={(e) => set(e.target.value)}>
          <option value="">{t('我的基地', 'My base')}</option>
          {visitors.map((v) => (
            <option value={v.id} key={v.id}>
              {me.friends.includes(v.id) ? '★ ' : ''}
              {v.name}
              {v.bot ? ' · AI' : ''}
            </option>
          ))}
        </select>
        <button
          data-testid="visit"
          disabled={!visitors.length}
          onClick={() => set(visitors[Math.floor(Math.random() * visitors.length)].id)}
        >
          {t('随机串门', 'Visit random')}
        </button>
        {other && (
          <Action verb="friend" params={{ id: visit }}>
            <UserPlus size={18} />
            {me.friends.includes(visit) ? t('取消关注', 'Unfollow') : t('加为好友', 'Add friend')}
          </Action>
        )}
      </div>
      <div className="sr-split">
        <section>
          <div className="sr-home">
            {Array.from({ length: 48 }, (_, i) => {
              const x = i % 8,
                y = Math.floor(i / 8),
                block = base.decor.find((b) => b.x === x && b.y === y)
              return (
                <Action verb="decorate" params={{ kind, x, y, art }} disabled={!!other} key={i}>
                  {block?.kind === 'stand' && block.art !== undefined ? (
                    <Art id={block.art} />
                  ) : block ? (
                    styles[block.kind as keyof typeof styles]
                  ) : (
                    <span aria-label={x + ',' + y}>·</span>
                  )}
                </Action>
              )
            })}
          </div>
          <p>{base.graffiti}</p>
        </section>
        <section className="sr-card">
          <Stats
            values={[
              ['LV', base.level],
              [t('矿', 'Ore'), Math.floor(base.stored)],
              [t('电', 'Power'), Math.floor(base.charge)],
            ]}
          />
          {other ? (
            <>
              <input
                placeholder={t('留下涂鸦', 'Leave graffiti')}
                value={text}
                onChange={(e) => edit(e.target.value)}
                maxLength={36}
              />
              <div className="row">
                <Action verb="steal" params={{ id: visit, text }} primary>
                  {t('偷电', 'Siphon')} 15%
                </Action>
                <Action verb="help" params={{ id: visit }} disabled={!me.guild || me.guild !== other.guild}>
                  {t('同盟加速', 'Boost ally')}
                </Action>
              </div>
              <small>{t('偷电会在对方的生死簿留下记录。', 'Siphoning leaves a record in their ledger.')}</small>
            </>
          ) : (
            <>
              <div className="row">
                <Action verb="collect" primary>
                  {t('一键收取', 'Harvest')}
                </Action>
                <Action verb="upgradeBase">
                  {t('升级', 'Upgrade')} ◇{base.level * 200}
                </Action>
              </div>
              <p>{t('选择装饰，点击地板摆放。', 'Select a prop, then tap a tile.')}</p>
              <Tabs
                options={Object.keys(styles).map((k) => [k, styles[k as keyof typeof styles] + ' ' + names[k]])}
                current={kind}
                set={choose}
              />
              {kind === 'stand' && (
                <select value={art} onChange={(e) => select(+e.target.value)}>
                  {me.owned.map((n) => (
                    <option key={n} value={n}>
                      {charName(n, en)}
                    </option>
                  ))}
                </select>
              )}
            </>
          )}
        </section>
      </div>
    </>
  )
}

export function Bounty() {
  const { data, me, en, t, report } = useUi()
  const [id, set] = useState(''),
    [currency, unit] = useState<Currency>('crystal'),
    [amount, price] = useState(20),
    [text, edit] = useState('')
  const [tab, change] = useState('ledger')
  const victim = me.ledger.find((l) => !l.avenged && l.by === id) ?? me.ledger.find((l) => !l.avenged)
  const location = (key: string) => {
    const user = data.visitors.find((v) => v.id === key)
    return user ? zoneName(user.zone, en) : t('离线', 'Offline')
  }
  return (
    <>
      <Tabs
        options={[
          ['ledger', t('生死簿', 'Blood ledger')],
          ['board', t('全服通缉', 'Bounty board')],
        ]}
        current={tab}
        set={change}
      />
      {tab === 'ledger' ? (
        <>
          {victim && (
            <section className="sr-card">
              <h3>
                <Flame />
                {t('通缉', 'Wanted')} · {victim.name}
              </h3>
              <div className="row">
                <Count value={amount} set={price} />
                <CurrencyField value={currency} set={unit} skip="OKB" />
                <input
                  value={text}
                  onChange={(e) => edit(e.target.value)}
                  maxLength={48}
                  placeholder={t('悬赏留言', 'Message')}
                />
                <Action
                  verb="bounty"
                  params={{ id: victim.by, currency, amount, text }}
                  after={() => change('board')}
                  primary
                >
                  {t('发布悬赏', 'Post bounty')}
                </Action>
              </div>
            </section>
          )}
          {!me.ledger.length && (
            <p>
              {t(
                '没有旧账。电能被盗或野外失利后，可来这里追踪对手。',
                'A clean slate. Track raids and stolen energy here.',
              )}
            </p>
          )}
          {me.ledger.map((l) => (
            <article className="sr-line" key={l.id}>
              <span>
                <b>
                  {l.name} · {location(l.by)}
                </b>
                <small>
                  {at(l.time, en)} ·{' '}
                  {l.reason === 'theft' ? t('偷电', 'Theft') + ' ' + l.amount : lootText(l.items, en)}{' '}
                  {me.nemesis.includes(l.by) ? t('宿敌', 'Nemesis') : ''}
                </small>
                <details>
                  <summary>{t('回放摘要', 'Recap')}</summary>
                  {l.summary.join(' · ')}
                </details>
              </span>
              {l.avenged ? (
                <Tag>{t('已清算', 'Settled')}</Tag>
              ) : (
                <>
                  <button onClick={() => set(l.by)}>{t('通缉此人', 'Target')}</button>
                  <Action verb="revenge" params={{ id: l.by }} after={(r) => report(r.report)}>
                    {t('异步复仇', 'Duel')} ⚡1
                  </Action>
                </>
              )}
            </article>
          ))}
        </>
      ) : (
        <>
          {!data.bounties.length && <p>{t('暂无通缉。', 'No bounties.')}</p>}
          {data.bounties.map((b) => (
            <div key={b.id} className="sr-line">
              <span>
                <b>
                  {b.name} · {location(b.target)}
                </b>
                <small>
                  {b.issuerName} / {b.text} · {b.hunters.length} {t('接单', 'hunters')}
                </small>
              </span>
              <strong>
                {b.amount} {currencyName(b.currency, en)}
              </strong>
              {b.paidTo ? (
                <Tag>{t('已结算', 'Paid')}</Tag>
              ) : b.hunters.includes(me.id) ? (
                <Action verb="revenge" params={{ id: b.target }} after={(r) => report(r.report)}>
                  {t('追击', 'Hunt')} ⚡1
                </Action>
              ) : (
                <Action verb="hunt" params={{ id: b.id }} disabled={b.target === me.id}>
                  {t('接单跟踪', 'Track')}
                </Action>
              )}
            </div>
          ))}
        </>
      )}
    </>
  )
}

export function Guild() {
  const { data, me, t, en, open } = useUi()
  const [name, set] = useState('')
  const guild = data.guilds.find((g) => g.id === me.guild)
  return (
    <>
      <div className="sr-card gold">
        <h3>
          <Flag />
          {t('八族王座争夺战', 'Throne War')}
        </h3>
        <p>
          {t(
            '占领三塔与中央王座积累积分。胜方获得下周交易额 1% 分红权。',
            'Hold three towers and the central throne. Winners share 1% of next week’s trade volume.',
          )}
        </p>
        <p>
          {t('上届冠军', 'Reigning champion')} ·{' '}
          {data.guilds.find((g) => g.id === data.champion)?.name || data.champion || '—'}
        </p>
        <div className="row">
          {data.simulation && data.siegeUntil <= data.now && (
            <Action verb="simulateSiege" primary after={() => open(undefined)}>
              {t('立即开启 3 分钟模拟国战', 'Simulate 3-minute siege')}
            </Action>
          )}
          {data.siegeUntil > data.now && (
            <Action verb="enter" params={{ zone: 'siege' }} after={() => open(undefined)}>
              {t('进入战场', 'Enter war')} {timer((data.siegeUntil - data.now) / 1000)}
            </Action>
          )}
        </div>
      </div>
      {guild ? (
        <div className="sr-line">
          <b>{guild.name}</b>
          <Action verb="guildRegister" disabled={guild.registered}>
            {guild.registered ? t('已报名', 'Registered') : t('报名国战', 'Register')}
          </Action>
          <Action verb="guildLeave">{t('退出公会', 'Leave')}</Action>
        </div>
      ) : (
        <div className="row">
          <input
            placeholder={t('新公会名称', 'Guild name')}
            maxLength={18}
            value={name}
            onChange={(e) => set(e.target.value)}
          />
          <Action verb="guildCreate" params={{ name }}>
            {t('创建公会', 'Create guild')}
          </Action>
        </div>
      )}
      {data.guilds
        .toSorted((a, b) => b.score - a.score)
        .map((g) => (
          <div className="sr-line" key={g.id}>
            <span>
              <b>{g.name}</b>
              <small>
                {g.members.length} {en ? 'members' : '成员'}
              </small>
            </span>
            <strong>{g.score} PT</strong>
            {!guild && (
              <Action verb="guildJoin" params={{ id: g.id }}>
                {t('加入', 'Join')}
              </Action>
            )}
          </div>
        ))}
    </>
  )
}
export function Tower() {
  const { data, me, t, en, open } = useUi()
  return (
    <>
      <div className="sr-line">
        <span>
          <b>
            {t('已攻克', 'Cleared')} {me.tower} / 100
          </b>
          <small>
            {t(
              '每十层挑战新的守关机制。反伤时先停手，激光落地前翻滚。',
              'New boss mechanics every ten floors. Wait out mirrors and roll away from lasers.',
            )}
          </small>
        </span>
        <Action
          verb="enter"
          id="enter-tower"
          params={{ zone: 'tower' }}
          primary
          after={() => open(undefined)}
          disabled={me.tower >= 100}
        >
          {t('挑战第 ', 'Enter ')}
          {Math.min(me.tower + 1, 100)}
          {t(' 层', 'F')}
        </Action>
      </div>
      <h3>
        <ShieldCheck />
        {t('首通留名墙', 'First clear records')}
      </h3>
      <div className="sr-floors">
        {Array.from({ length: 100 }, (_, i) => (
          <b key={i} className={me.tower > i ? 'won' : (i + 1) % 10 === 0 ? 'boss' : ''}>
            {i + 1}
          </b>
        ))}
      </div>
      {data.firsts.map((f) => (
        <div className="sr-line" key={f.level}>
          <span>
            {f.level}F · {f.name}
            <small>{at(f.time, en)}</small>
          </span>
          {f.chips.map((c, slot) => (
            <Action verb="observe" key={slot} params={{ level: f.level, slot }}>
              {c.name} · {short(c.hash)} · {t('租用', 'Rent')} ◇10
            </Action>
          ))}
        </div>
      ))}
    </>
  )
}

export function Mail() {
  const { me, t, en, report, open } = useUi()
  return (
    <>
      <div className="row">
        <button onClick={() => open('bounty')}>{t('生死簿', 'Ledger')}</button>
        <Action verb="read" disabled={!me.notices.length}>
          {t('清除消息', 'Clear messages')}
        </Action>
      </div>
      {me.notices.map((n) => (
        <div key={n.id} className="sr-line">
          <span>{en ? n.en : n.zh}</span>
          <small>{at(n.time, en)}</small>
        </div>
      ))}
      <h3>{t('最近战报', 'Recent reports')}</h3>
      {!me.reports.length && (
        <p>{t('出征后，最新十五场战报保存在这里。', 'The latest 15 reports appear here.')}</p>
      )}
      {me.reports.map((r) => (
        <div className="sr-line" key={r.idKey}>
          <span>
            {zoneName(r.zone, en)} · {reportNames[r.kind][+en]}{' '}
            <small>
              {at(r.time, en)} / {r.targetName}
            </small>
          </span>
          <strong>{fmt(r.value)} ◇</strong>
          <button onClick={() => report(r)}>{t('查看战报', 'View')}</button>
        </div>
      ))}
    </>
  )
}
