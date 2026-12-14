import { useState, useEffect, useRef } from 'react'
import { gameUrl } from '../../shared/game-path'
import { useUi, charName } from './ui'
import type { Family } from '../../shared/world'
import { eventsSince } from './cues'
const lines: Record<Family, [string, string]> = {
  NAND: ['不许熄灯！', 'Keep the lights on!'],
  CMP: ['胜负只差一拍。', 'One beat decides it.'],
  LATCH: ['这一刻，锁定！', 'Lock the moment!'],
  SHIFT: ['追上我的残影吧！', 'Catch my afterimage!'],
  COUNTER: ['倒数，到零！', 'Count down to zero!'],
  DIVIDER: ['让世界慢下来。', 'Slow the world.'],
  MUX: ['千路归一！', 'A thousand paths, one pulse!'],
  DECODER: ['密钥已解，开门！', 'Code cracked. Open up!'],
}
export function Opening({ freeze, blocked }: { freeze: () => void; blocked: boolean }) {
  const { frame: f, me, run, t, en, open, send, busy } = useUi()
  const [cut, show] = useState<{ art: number; family: Family; at: number; rival: boolean }>()
  const hero = f?.entities.find((e) => e.id === f.self),
    last = useRef<typeof f>(null),
    prev = useRef(me.reports[0]?.idKey)
  const art = hero?.art ?? me.owned[0]
  useEffect(() => {
    const img = new Image()
    img.src = gameUrl('hd/' + art + '.webp')
  }, [art])
  useEffect(() => {
    const report = me.reports[0]
    const revenge = report?.kind === 'revenge' && prev.current !== report.idKey
    prev.current = report?.idKey
    const events = f ? eventsSince(f, last.current) : []
    last.current = f
    const impact = events.find(
      (e) =>
        e.source === f?.self &&
        (e.kind === 'revenge' || e.label === 'revenge' || (e.kind === 'skill' && e.skill === 'r')),
    )
    if (!hero || (!revenge && !impact)) return
    freeze()
    show({ art, family: hero.family, at: performance.now(), rival: revenge || impact?.skill !== 'r' })
  }, [f, me.reports[0]?.idKey])
  useEffect(() => {
    if (cut) {
      const timer = window.setTimeout(() => show(undefined), 900)
      return () => clearTimeout(timer)
    }
  }, [cut])
  const chest = f?.objects.find((o) => o.id === 'welcome-chest')
  const gate = f?.objects.some((o) => o.kind === 'gate')
  return (
    <>
      {cut && (
        <div className="cutin" key={cut.at} data-testid="cutin">
          <span className="cutin-portrait">
            <img
              src={gameUrl('hd/' + cut.art + '.webp')}
              alt=""
              onLoad={({ currentTarget: img }) => {
                img.dataset.sheet = String(img.naturalWidth > img.naturalHeight * 1.23)
              }}
            />
          </span>
          <div>
            <small>
              {cut.rival ? t('血仇得报', 'VENDETTA') : 'R / ' + cut.family}　{charName(cut.art, en)}
            </small>
            <strong>{lines[cut.family][+en]}</strong>
          </div>
        </div>
      )}
      {!blocked && f?.intro !== undefined && (
        <div className="rift" data-testid="rift">
          <b>
            {t('脉冲裂谷', 'Pulse Rift')} · {Math.ceil(f.intro)}s
          </b>
          <small>{t('神话试用队 · 战利品仅供体验', 'Mythic trial · Practice loot')}</small>
          {chest ? (
            <button
              className="primary"
              data-testid="take-chest"
              onClick={() => send({ navigate: { x: chest.x, y: chest.y } })}
            >
              {t('拾取金光宝箱', 'Collect gold chest')}
            </button>
          ) : gate ? (
            <button className="primary" data-testid="rift-gate" onClick={() => send({ navigate: 'gate' })}>
              {t('极速撤离 · 5 秒', 'Extract · 5s')}
            </button>
          ) : (
            <button className="primary" onClick={() => send({ skill: 'r' })}>
              {t('按 R 释放大招', 'Press R for ultimate')}
            </button>
          )}
          <button data-testid="skip-intro" disabled={busy} onClick={() => void run('return')}>
            {t('跳过序章', 'Skip prologue')}
          </button>
        </div>
      )}
      {!blocked && f?.zone === 'city' && (me.welcome === 'ticket' || me.welcome === 'squad') && (
        <button
          className="welcome primary"
          data-testid="welcome"
          onClick={() => open(me.welcome === 'ticket' ? 'summon' : 'team')}
        >
          {me.welcome === 'ticket'
            ? t('迎新十连券 · 免费招募', 'Welcome ticket · 10 free recruits')
            : t('新成员报到 · 调整编队', 'New arrivals · Form squad')}{' '}
          →
        </button>
      )}
    </>
  )
}
