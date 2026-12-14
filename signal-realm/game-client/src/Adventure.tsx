import { useEffect, useMemo, useState } from 'react'
import { Compass, ChevronLeft, ChevronRight, BatteryCharging, Flame, Trophy } from 'lucide-react'
import { catalog, collections, rarity } from '../../shared/catalog'
import { FAMILIES, LOOT_RATE, dropFraction, type Zone } from '../../shared/world'
import { bonusLevel, passReward, type Monkey } from '../../shared/model'
import { stationText, zones, lore, fmt, zoneName, goodsName, timer } from './lexicon'
import { tier } from './art'
import { HoloMonkeyCard } from './HoloMonkeyCard'
import { audio } from './audio'
import { Action, Stats, UnitCard, Tag, Art, useUi, charName, slotName, Tabs } from './ui'
import { Poster } from './Poster'

function Roster() {
  const { me, en, t } = useUi()
  return (
    <div className="sr-team">
      {me.team.map((id, i) => {
        const m = me.monkeys.find((m) => m.id === id)!,
          chip = me.chips.find((c) => c.id === me.equipped[i - 1])
        return (
          <div key={id}>
            <Art id={m.art} />
            <div>
              <small>
                {slotName(i, en)} · {m.family}
              </small>
              <b>{charName(m.art, en)}</b>
              <small>
                {i ? chip?.name || '—' : t('武器', 'Gear')} +{i ? chip?.level : me.weapon}
              </small>
            </div>
          </div>
        )
      })}
    </div>
  )
}

export function Expedition() {
  const { me, en, t, data, open } = useUi()
  const [zone, set] = useState<Zone>('green'),
    [level, diff] = useState(1)
  const wait = Math.max(0, (me.repairUntil - data.now) / 1000)
  const choices = ['green', 'yellow', 'red', 'black'] as const
  const texts = {
    green: t('安全 PvE，练习采矿与撤离。', 'Safe PvE. Learn to mine and extract.'),
    yellow: t('开放 PvP，争夺中阶元件。', 'Open PvP. Contest component deposits.'),
    red: t(
      '高纯晶矿、SSR 碎片和门禁卡。第六分钟出现加密空投。',
      'Pure ore, SSR shards and keycards. Encrypted drop at minute six.',
    ),
    black: t('世界 Boss 失控硅核每 30 分钟苏醒。', 'The world boss awakens every 30 minutes.'),
  }
  return (
    <>
      <Roster />
      <div className="sr-stats">
        <button onClick={() => open('team')}>{t('调整阵容', 'Change squad')}</button>
        <button onClick={() => open('forge')}>{t('副猴芯片', 'Support chips')}</button>
        <button onClick={() => open('bag')}>
          {t('战备', 'Supplies')} · {me.durability}% {wait > 0 ? timer(wait) : ''}
        </button>
      </div>
      <div className="zones">
        {choices.map((z, i) => (
          <button
            key={z}
            data-testid={'zone-' + z}
            onClick={() => set(z)}
            aria-pressed={zone === z}
            style={{ '--accent': zones[z][2] } as React.CSSProperties}
          >
            <span>
              0{i + 1} / {z.toUpperCase()}
            </span>
            <b>{zoneName(z, en)}</b>
            <small>{texts[z]}</small>
            <strong>
              ◇ ×{LOOT_RATE[z]}　{t('战败掉落', 'Loss')} {dropFraction(z) * 100}%
            </strong>
          </button>
        ))}
      </div>
      <div className="sr-line">
        <span>
          <strong>{t('难度', 'Difficulty')}</strong>
          <small>
            {t(
              '高危区战败需维修。站稳绿门 8 秒，即可带出所有物资。',
              'Danger zones may require repairs. Hold a green gate for 8s to extract.',
            )}
          </small>
        </span>
        <div className="row">
          {[1, 2, 3].map((n) => (
            <button key={n} onClick={() => diff(n)} aria-pressed={n === level}>
              {'ⅠⅡⅢ'[n - 1]}
            </button>
          ))}
        </div>
        <Action verb="enter" params={{ zone, level }} primary after={() => open(undefined)}>
          <Compass />
          {t('立即出征', 'Deploy')}
        </Action>
      </div>
      <div className="sr-line">
        <span>
          {t('隐藏地图 · 失落晶圆厂', 'Secret map · Lost Foundry')}
          <small>
            {t('门禁卡', 'Keycards')} × {me.items.key || 0} / 3
          </small>
        </span>
        <Action verb="enter" id="vault" params={{ zone: 'vault' }} after={() => open(undefined)}>
          {t('开启秘境', 'Open foundry')}
        </Action>
      </div>
    </>
  )
}

export function Team() {
  const { me, en, t, frame, open } = useUi()
  const [slot, setSlot] = useState(0),
    [family, setFamily] = useState('')
  const self = frame?.entities.find((e) => e.id === frame.self)
  return (
    <>
      <Roster />
      {me.welcome === 'squad' && (
        <p className="result">
          {t('选择一个位置，点击新队员下方的上阵按钮。', 'Select a slot, then deploy your new recruit below.')}
        </p>
      )}
      <p>
        {t('当前羁绊', 'Bonds')} · {self?.buffs.join(' / ') || '—'}
      </p>
      <div className="row">
        {[0, 1, 2].map((n) => (
          <button key={n} onClick={() => setSlot(n)} aria-pressed={n === slot}>
            {slotName(n, en)}
          </button>
        ))}
        <select aria-label="Family" value={family} onChange={(e) => setFamily(e.target.value)}>
          <option value="">{t('所有家族', 'All families')}</option>
          {FAMILIES.map((f) => (
            <option key={f}>{f}</option>
          ))}
        </select>
        <button onClick={() => open('forge')}>{t('副猴战术', 'Tactics')}</button>
      </div>
      <div className="sr-grid">
        {me.monkeys
          .filter((m) => !family || family === m.family)
          .map((m) => (
            <UnitCard key={m.id} unit={m} active={me.team[slot] === m.id}>
              <small>{lore[m.family][en ? 2 : 1]}</small>
              <Action verb="team" params={{ slot, id: m.id }} disabled={me.team[slot] === m.id}>
                {me.team.includes(m.id) ? t('交换', 'Swap') : t('上阵', 'Deploy')} · {slotName(slot, en)}
              </Action>
            </UnitCard>
          ))}
      </div>
    </>
  )
}

export function Fusion() {
  const { me, t, en, open } = useUi()
  const [main, setMain] = useState(me.team[0]),
    [sub, setSub] = useState('')
  const [result, setResult] = useState<Monkey>()
  const a = me.monkeys.find((m) => m.id === main) || me.monkeys[0]
  const options = me.monkeys.filter((m) => m.stars === a.stars && m.id !== a.id && !me.team.includes(m.id))
  const b = options.find((m) => m.id === sub) || options[0]
  const choice = (items: Monkey[], id: string, set: (s: string) => void) => (
    <select
      aria-label={set === setMain ? t('主材料', 'Primary') : t('副材料', 'Secondary')}
      value={id}
      onChange={(e) => {
        set(e.target.value)
        setResult(undefined)
      }}
    >
      {items.map((m) => (
        <option key={m.id} value={m.id}>
          {charName(m.art, en)} · {m.rarity} · {m.stars}★ · {m.trait}
        </option>
      ))}
    </select>
  )
  return (
    <>
      <div className="sr-split">
        <section>
          {choice(me.monkeys, a.id, setMain)}
          <UnitCard unit={a} />
        </section>
        <section>
          {b ? (
            <>
              {choice(options, b.id, setSub)}
              <UnitCard unit={b} />
            </>
          ) : (
            <p>
              {t('需要一只未上阵、同星级的副材料。', 'Requires an unused monkey with matching stars.')}{' '}
              <button onClick={() => open('summon')}>{t('前往招募', 'Recruit')}</button>
            </p>
          )}
        </section>
      </div>
      <div className="sr-line">
        <span>
          <b>
            {a.stars} ★ → {Math.min(5, a.stars + 1)} ★
          </b>
          <small>
            {t(
              '副材料永久消耗，随机继承词条，可能发生稀有度跃迁或异色变异。',
              'Consumes the second monkey permanently. A trait may transfer or mutate.',
            )}
          </small>
        </span>
        <Action
          verb="fuse"
          params={{ main: a.id, sub: b?.id }}
          primary
          disabled={!b || a.stars >= 5}
          after={(r) => {
            setResult(r.monkey)
            setMain(r.monkey.id)
            audio.play('rare')
          }}
        >
          <Flame />
          {t('确认融合', 'Confirm fusion')} ◇{a.stars * 100}
        </Action>
      </div>
      {result && (
        <div className="result">
          {t('融合成功', 'Fusion complete')} · {charName(result.art, en)} · {result.rarity} ·{' '}
          {'★'.repeat(result.stars)} · {result.trait}
        </div>
      )}
    </>
  )
}

export function Summon() {
  const { me, t, en, open } = useUi()
  const [draws, setDraws] = useState<Monkey[]>([])
  const [reveal, setReveal] = useState(false)
  const [share, setShare] = useState(false)
  useEffect(() => {
    if (share) document.querySelector('.sr-poster')?.scrollIntoView({ block: 'nearest' })
  }, [share])
  const best = draws.toSorted((a, b) => rarity.indexOf(b.rarity) - rarity.indexOf(a.rarity))[0]
  useEffect(() => {
    if (!draws.length) return
    const timeout = window.setTimeout(() => setReveal(true), 2000)
    return () => clearTimeout(timeout)
  }, [draws])
  useEffect(() => {
    if (reveal && best) audio.play(rarity.indexOf(best.rarity) >= 3 ? 'rare' : 'clear')
  }, [reveal, best])
  const draw = (count: number) => (
    <Action
      verb="summon"
      id={'summon-' + count}
      params={{ count }}
      primary={count === 10}
      disabled={!!draws.length && !reveal}
      after={(r) => {
        setShare(false)
        setDraws(r.monkeys)
        setReveal(false)
        audio.play('charge')
      }}
    >
      {count === 10 && me.welcome === 'ticket'
        ? t('迎新券 · 免费十连', 'Welcome · 10 free recruits')
        : (count === 1 ? t('招募一次', 'Recruit one') : t('十连招募', 'Recruit ten')) + ' ◇' + count * 100}
    </Action>
  )
  const gauge = (label: string, value: number, cap: number) => (
    <div className="pity">
      <label>
        {label}
        <span>
          {value} / {cap}
        </span>
      </label>
      <div>
        <i style={{ width: (100 * value) / cap + '%' }} />
      </div>
    </div>
  )
  if (!best)
    return (
      <>
        <div className="host-voice">
          <b>{charName(1021, en)}</b>
          {stationText.summon[en ? 3 : 2]}
        </div>
        <div className="hall-copy">
          <div className="opening-edition">{t('RECRUITMENT', 'TAPEMONKEY')}</div>
          <h2>{t('招募厅', 'Recruitment')}</h2>
          <div className="engraving">{t('八大家族', 'Eight families')}</div>
          <div className="hall-gauges">
            {gauge(t('SSR 及以上保底', 'SSR+ guarantee'), me.pity, 10)}
            {gauge(t('神话保底', 'Mythic guarantee'), me.mythicPity, 80)}
          </div>
          <div className="recruit-actions">
            {draw(1)}
            {draw(10)}
          </div>
          <small className="rarity-rates">N 40%　R 30%　SR 18%　SSR 10%　MYTHIC 2%</small>
        </div>
      </>
    )
  if (!reveal)
    return (
      <button
        className="sr-reveal"
        onClick={() => setReveal(true)}
        style={{ '--accent': tier[best.rarity] } as React.CSSProperties}
      >
        <i />
        <b>TAPEMONKEY</b>
        <span>{t('锁定频带 · 点击跳过', 'Locking frequency · Skip')}</span>
      </button>
    )
  return (
    <div className="crew-results">
      <h2 className="engraving">{t('新伙伴已集结', 'Recruits assembled')}</h2>
      <div className="crew-scroll">
        <div className="sr-grid draws">
          {draws.map((m, i) => (
            <div key={m.id} style={{ animationDelay: i * 0.055 + 's' }}>
              <UnitCard unit={m} />
            </div>
          ))}
        </div>
        {share && <Poster draws={draws} />}
      </div>
      <div className="recruit-actions">
        <button
          onClick={() => {
            setDraws([])
            setReveal(false)
            setShare(false)
          }}
        >
          {t('返回招募厅', 'Back to hall')}
        </button>
        <button data-testid="draw-poster" onClick={() => setShare(!share)}>
          {share ? t('收起预览', 'Hide preview') : t('生成炫耀海报', 'Create poster')}
        </button>
        <button data-testid="draw-team" className="primary" onClick={() => open('team')}>
          {t('编队', 'Squad')}
        </button>
      </div>
    </div>
  )
}

export function Collection() {
  const { me, t, en } = useUi()
  const [search, set] = useState(''),
    [family, setFamily] = useState(''),
    [group, setGroup] = useState(''),
    [page, jump] = useState(0),
    [own, ownedOnly] = useState(false),
    [selected, select] = useState<number>()
  const owned = useMemo(() => new Set(me.owned), [me.owned])
  const pool = catalog.filter(
    (c) => (!family || c.family === family) && (!group || c.collections.includes(group)),
  )
  const list = pool.filter(
    (c) =>
      (!own || owned.has(c.id)) &&
      (c.name + ' ' + c.en + ' ' + c.id + ' ' + c.rarity).toLowerCase().includes(search.trim().toLowerCase()),
  )
  const max = Math.max(0, Math.ceil(list.length / 24) - 1)
  const current = selected === undefined ? undefined : catalog[selected]
  return (
    <>
      <Stats
        values={[
          [t('图鉴', 'Discovered'), owned.size + ' / ' + catalog.length],
          [t('当前系列', 'Subset'), pool.filter((c) => owned.has(c.id)).length + ' / ' + pool.length],
          [t('永久加成', 'Bonus'), (me.bonus * 100).toFixed(1) + '%'],
        ]}
      />
      <div className="row">
        <input
          type="search"
          placeholder={t('查找名字或编号', 'Name or index')}
          value={search}
          onChange={(e) => {
            set(e.target.value)
            jump(0)
          }}
        />
        <select
          aria-label="Family"
          value={family}
          onChange={(e) => {
            setFamily(e.target.value)
            jump(0)
          }}
        >
          <option value="">{t('全部家族', 'All families')}</option>
          {FAMILIES.map((f) => (
            <option key={f}>{f}</option>
          ))}
        </select>
        <select
          aria-label="Collection"
          value={group}
          onChange={(e) => {
            setGroup(e.target.value)
            jump(0)
          }}
        >
          <option value="">{t('全部主题', 'All themes')}</option>
          {collections.map((c) => (
            <option key={c.id} value={c.id}>
              {en ? c.id : c.label}
            </option>
          ))}
        </select>
        <button
          aria-pressed={own}
          onClick={() => {
            ownedOnly(!own)
            jump(0)
          }}
        >
          {t('仅已收集', 'Owned')}
        </button>
      </div>
      {current && (
        <div className="sr-line">
          <Art id={current.id} />
          <span>
            <b>
              {charName(current.id, en)} / {current.family}
            </b>
            <small>{lore[current.family][en ? 2 : 1]}</small>
          </span>
          <Tag color={tier[current.rarity]}>{current.rarity}</Tag>
          <button onClick={() => select(undefined)}>×</button>
        </div>
      )}
      <div className="sr-grid compact">
        {list.slice(page * 24, page * 24 + 24).map((c) => (
          <button
            key={c.id}
            onClick={() => select(c.id)}
            className="sr-profile"
            aria-pressed={c.id === selected}
          >
            <HoloMonkeyCard art={c.id} />
            <span>
              {owned.has(c.id) ? '✓ ' : ''}
              {charName(c.id, en)}
            </span>
            <small style={{ color: tier[c.rarity] }}>
              {c.rarity} · {c.family}
            </small>
          </button>
        ))}
      </div>
      <div className="row">
        <button aria-label="Previous" disabled={page <= 0} onClick={() => jump(page - 1)}>
          <ChevronLeft />
        </button>
        {page + 1} / {max + 1}
        <button aria-label="Next" disabled={page >= max} onClick={() => jump(page + 1)}>
          <ChevronRight />
        </button>
        <small>
          {list.length} {t('结果', 'results')}
        </small>
      </div>
      <p>
        {t(
          '集齐一个家族或主题，获得专属称号与 0.2% 加成。',
          'Complete a family or theme for a title and +0.2%.',
        )}
      </p>
      <div className="row">
        {me.titles.map((title) => (
          <Action key={title} verb="title" params={{ title }} disabled={me.title === title}>
            {title}
          </Action>
        ))}
      </div>
    </>
  )
}

export function Pass() {
  const { me, t, en, data } = useUi()
  const level = bonusLevel(me.passXP)
  const [tab, set] = useState('quests')
  const names: Record<string, string> = {
    extract: t('撤离', 'Extract'),
    trade: t('交易', 'Trade'),
    fuse: t('融合', 'Fuse'),
    revenge: t('复仇', 'Avenge'),
    siege: t('国战', 'Siege'),
    summon: t('招募', 'Recruit'),
    forge: t('流片', 'Forge'),
    tower: t('爬塔', 'Spire'),
  }
  const left = Math.max(0, (data.seasonEnds - data.now) / 1000)
  return (
    <>
      <Stats
        values={[
          ['S' + data.season, Math.floor(left / 3600) + 'h ' + timer(left % 3600)],
          ['LEVEL', level + ' / 50'],
          ['XP', me.passXP],
          ['SP', me.points],
        ]}
      />
      <Tabs
        current={tab}
        set={set}
        options={[
          ['quests', t('任务', 'Quests')],
          ['rewards', t('双轨奖励', 'Reward tracks')],
          ['pool', t('赛季奖池', 'Season pool')],
        ]}
      />
      {tab === 'quests' ? (
        me.quests.map((q) => (
          <div className="sr-line" key={q.key}>
            <span>
              <b>{names[q.key]}</b>
              <small>
                {q.daily ? t('每日', 'Daily') : t('每周', 'Weekly')} · +{q.xp} XP
              </small>
            </span>
            <progress value={q.progress} max={q.goal} />
            {q.progress} / {q.goal}
            <Action verb="quest" params={{ key: q.key }} disabled={q.claimed || q.progress < q.goal}>
              {q.claimed ? t('已领取', 'Claimed') : t('领取', 'Claim')}
            </Action>
          </div>
        ))
      ) : tab === 'pool' ? (
        <>
          <h3>
            <Trophy />
            {t('七天赛季', 'Seven-day season')}
          </h3>
          <Stats values={Object.entries(data.vault).map(([k, v]) => [goodsName(k, en), fmt(v)])} />
          <p>
            {t(
              '撤离收益、战力和公会占领三榜按名次结算。赛季切换保留猴子与芯片。',
              'Extraction, power and guild standings determine rewards. Monkeys and chips persist.',
            )}
          </p>
        </>
      ) : (
        <>
          {!me.premium && (
            <Action verb="premium" primary>
              <BatteryCharging />
              {t('解锁进阶轨', 'Unlock premium')} ◇1,000
            </Action>
          )}
          {Array.from({ length: 50 }, (_, i) => (
            <div className="sr-line" key={i}>
              <b>LV {i + 1}</b>
              {[false, true].map((premium) => {
                const reward = passReward(i + 1, premium)
                const claimed = me.claims.includes((premium ? 'p' : 'f') + (i + 1))
                return (
                  <Action
                    key={+premium}
                    verb="claim"
                    params={{ level: i + 1, premium }}
                    disabled={claimed || i + 1 > level || (premium && !me.premium)}
                  >
                    {claimed ? '✓ ' : premium ? t('进阶 · ', 'Pro · ') : t('免费 · ', 'Free · ')}
                    {goodsName(reward.key, en)} × {reward.amount}
                  </Action>
                )
              })}
            </div>
          ))}
        </>
      )}
    </>
  )
}
