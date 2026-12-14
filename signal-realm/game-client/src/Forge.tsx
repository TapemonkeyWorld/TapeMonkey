import { useMemo, useState } from 'react'
import {
  compileChip,
  readChip,
  runChip,
  INPUTS,
  OUTPUTS,
  PRESETS,
  type Tactics,
  type Template,
  type Gate,
} from '../../shared/brain'
import { upgrade } from '../../shared/rules'
import { useUi, Action, Stats, Tabs, Tag } from './ui'
import { short, actions, at } from './lexicon'
import { audio } from './audio'
import { Cpu, ShieldCheck, Activity } from 'lucide-react'

export function Forge() {
  const { me, en, t, open } = useUi()
  const [mode, setMode] = useState('auto')
  const [settings, setSettings] = useState<Tactics>(PRESETS.rage)
  const templates = {
    rage: t('狂暴输出芯', 'Rampage'),
    guard: t('铁壁奶妈芯', 'Guardian'),
    scavenger: t('偷矿拾荒芯', 'Salvage'),
  }
  const [name, setName] = useState(templates.rage)
  const [records, setRecords] = useState('')
  const [hp, setHP] = useState(64)
  const simple = useMemo(() => compileChip(settings), [settings])
  const compiled = useMemo(() => {
    if (mode !== 'gates') return { chip: simple }
    try {
      const raw = JSON.parse(records)
      if (!Array.isArray(raw) || raw.length > 256) throw Error('1–256 NAND / LATCH')
      return { chip: compileChip(raw as Gate[]) }
    } catch (e) {
      return { error: String(e) }
    }
  }, [mode, simple, records])
  const chip = compiled.chip
  const signals = useMemo(() => {
    if (!chip) return []
    let state: number[] | undefined
    return Array.from({ length: 16 }, (_, phase) => {
      const result = runChip(
        chip,
        { enemy: true, weak: phase > 9, close: phase % 2 === 0, drop: phase > 7, hp: hp / 100, phase },
        state,
      )
      state = result.nextState
      return result.action
    })
  }, [chip, hp])
  const template = (id: Template) => {
    setSettings(PRESETS[id])
    setName(templates[id])
    setMode('auto')
  }
  const switchTab = (v: string) => {
    if (v === 'gates' && mode === 'auto') setRecords(JSON.stringify(simple.records, null, 1))
    setMode(v)
  }
  return (
    <>
      <Tabs
        options={[
          ['auto', t('战术滑块', 'Tactics')],
          ['gates', t('极客网表', 'Gate editor')],
          ['chips', t('装备与超频', 'Equip & tune')],
        ]}
        current={mode}
        set={switchTab}
      />
      {mode === 'chips' ? (
        <Upgrade />
      ) : (
        <div className="sr-split">
          <section>
            {mode === 'auto' ? (
              <>
                <div className="row">
                  {(Object.keys(PRESETS) as Template[]).map((k) => (
                    <button key={k} onClick={() => template(k)}>
                      {templates[k]}
                    </button>
                  ))}
                </div>
                {(Object.keys(settings) as (keyof Tactics)[]).map((key) => (
                  <label className="slider" key={key}>
                    <span>
                      {
                        {
                          attack: t('攻击欲望', 'Aggression'),
                          guard: t('护主优先', 'Protect'),
                          retreat: t('撤退阈值', 'Retreat'),
                          greed: t('拾取贪婪', 'Loot'),
                        }[key]
                      }
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={settings[key]}
                      onChange={(e) => setSettings({ ...settings, [key]: +e.target.value })}
                    />
                    <b>{settings[key]}%</b>
                  </label>
                ))}
              </>
            ) : (
              <>
                <p>
                  0 / 1 · {INPUTS.map((v, i) => i + 2 + ' ' + v).join(' · ')} → {OUTPUTS.join(' / ')}
                </p>
                <textarea
                  aria-label="TAPNET gates"
                  className="gates"
                  spellCheck={false}
                  value={records}
                  onChange={(e) => setRecords(e.target.value)}
                />
                <div className="row">
                  <button onClick={() => setRecords(JSON.stringify(simple.records, null, 1))}>
                    {t('重置网表', 'Reset')}
                  </button>
                  <select
                    aria-label={t('载入芯片', 'Load chip')}
                    value=""
                    onChange={(e) => {
                      const item = me.chips.find((c) => c.id === e.target.value)
                      if (item) {
                        setRecords(JSON.stringify(readChip(item.hex).records, null, 1))
                        setName(item.name)
                      }
                    }}
                  >
                    <option disabled value="">
                      {t('载入已有芯片', 'Load existing chip')}
                    </option>
                    {me.chips.map((c) => (
                      <option value={c.id} key={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <small>
                  {t(
                    '14 号起每行定义一个门，末六门为输出。NAND 使用 a、b，LATCH 使用 d。',
                    'Pins from 14 define gates. Last six are outputs. NAND uses a and b, LATCH uses d.',
                  )}
                </small>
              </>
            )}
            <h3>
              <Activity size={17} /> {t('十六拍战术预演', 'Sixteen-tick preview')}
            </h3>
            <label className="slider">
              <span>HP</span>
              <input type="range" min="1" max="100" value={hp} onChange={(e) => setHP(+e.target.value)} />
              <b>{hp}%</b>
            </label>
            <div className="sr-scope">
              {signals.map((s, i) => (
                <span key={i} data-action={s}>
                  {actions[s][+en]}
                </span>
              ))}
            </div>
            <small>
              {t(
                '模拟近敌交替，第九拍起出现掉落，第十一拍敌方残血。',
                'Alternating range. Loot from tick 9, weak enemy from tick 11.',
              )}
            </small>
          </section>
          <section className="sr-card schematic">
            <h3>
              <Cpu /> TAPNET/1
            </h3>
            {chip ? (
              <>
                <Stats
                  values={[
                    [t('门数', 'Gates'), chip.gates + '/256'],
                    ['LATCH', chip.states + '/16'],
                    [t('工艺', 'Grade'), chip.tier],
                  ]}
                />
                <p>netlistHash · SHA-256</p>
                <code data-testid="chip-hash">{chip.netlistHash}</code>
                <details>
                  <summary>{t('门级数据', 'Gate data')}</summary>
                  <code>{chip.hex}</code>
                </details>
                <label>
                  {t('芯片名', 'Name')}{' '}
                  <input maxLength={20} value={name} onChange={(e) => setName(e.target.value)} />
                </label>
                <p>
                  {t('成本 30 晶矿 + 2 元件。持有', '30 crystals + 2 components. Owned')} {me.items.part || 0}
                </p>
                <Action
                  verb="forge"
                  params={{ name, hex: chip.hex }}
                  after={() => {
                    audio.play('clear')
                    setMode('chips')
                  }}
                  primary
                >
                  {t('编译并流片', 'Compile & tape out')}
                </Action>
                <button onClick={() => open('market')}>{t('蓝图交易行', 'Blueprint market')}</button>
              </>
            ) : (
              <p className="warn">{compiled.error}</p>
            )}
          </section>
        </div>
      )}
    </>
  )
}
export function Upgrade() {
  const { me, t, en, toast, open } = useUi()
  const [protect, setProtect] = useState(false)
  const [id, set] = useState(me.chips[0]?.id || 'weapon')
  const selected = me.chips.find((c) => c.id === id)
  const level = selected?.level ?? me.weapon
  const next = level >= 15 ? null : upgrade(level, protect, 0)
  const broken = selected ? selected.broken : me.broken
  return (
    <div className="sr-split">
      <section>
        <h3>{t('双副猴装配', 'Support modules')}</h3>
        {me.chips.map((c) => (
          <article key={c.id} className={'sr-line ' + (c.id === id ? 'selected' : '')}>
            <button onClick={() => set(c.id)}>
              <Cpu size={18} /> {c.name} +{c.level}
            </button>
            <span>
              <small>
                {c.gates} G · {short(c.hash)}
              </small>
              {c.expires && <small>⌛ {at(c.expires, en)}</small>}
              {c.broken && <Tag>{t('损坏', 'Broken')}</Tag>}
            </span>
            <div className="row">
              {[0, 1].map((slot) => (
                <Action
                  verb="equip"
                  id={'equip-' + slot}
                  key={slot}
                  params={{ slot, id: c.id }}
                  disabled={c.broken || me.equipped[slot] === c.id}
                >
                  {me.equipped[slot] === c.id ? '✓ ' : ''}
                  {t('副猴', 'Wing')} {slot + 1}
                </Action>
              ))}
            </div>
          </article>
        ))}
        <button onClick={() => open('market')}>{t('复制或租用蓝图', 'Copy or rent a design')}</button>
      </section>
      <section className="sr-card">
        <h3>
          <ShieldCheck />
          {t('芯片与武器超频', 'Overclock')}
        </h3>
        <select aria-label={t('超频目标', 'Tune target')} value={id} onChange={(e) => set(e.target.value)}>
          {me.chips.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} +{c.level}
            </option>
          ))}
          <option value="weapon">
            {t('信号武器', 'Pulse gear')} +{me.weapon}
          </option>
        </select>
        <div className="sr-number">
          +{level}
          <small>{next ? ' → +' + (level + 1) : ' MAX'}</small>
        </div>
        <p>
          {t(
            '前六级必成。之后失败会掉级或损坏，保护芯可保级防损。',
            'Guaranteed through +6. Further failures may cause downgrades or damage. Stabilizers protect both.',
          )}
        </p>
        <label>
          <input type="checkbox" checked={protect} onChange={(e) => setProtect(e.target.checked)} />
          {t('使用稳压保护芯', 'Use stabilizer')} × {me.protector}
        </label>
        {next && (
          <Action
            verb="enhance"
            primary
            params={{ id, protect }}
            disabled={broken || (protect && me.protector < 1)}
            after={(r) => {
              audio.play(r.success ? 'rare' : 'break')
              toast(
                (r.success
                  ? t('超频成功', 'Overclocked')
                  : r.broken
                    ? t('过载损坏', 'Overload')
                    : t('超频失败', 'Failed')) +
                  ' +' +
                  r.level,
              )
            }}
          >
            {t('超频', 'Tune')} · {Math.round(next.chance * 1000) / 10}% · ◇ {next.cost}
          </Action>
        )}
        <div className="row">
          <Action verb="shop" params={{ item: 'protector', qty: 1 }}>
            {t('保护芯', 'Stabilizer')} ◇80
          </Action>
          <Action verb="repair">{t('修复', 'Repair')} ◇50</Action>
        </div>
      </section>
    </div>
  )
}
