import { useEffect, useRef, useState } from 'react'
import QRCode from 'qrcode'
import { catalog, rarity } from '../../shared/catalog'
import { gameUrl } from '../../shared/game-path'
import { HoloMonkeyCard } from './HoloMonkeyCard'
import { Download, Share2 } from 'lucide-react'
import type { Monkey, Report } from '../../shared/model'
import { useUi, media, charName } from './ui'
import { tier } from './art'
import { fmt, lootText, at, short, zoneName } from './lexicon'

export const reportNames: Record<Report['kind'], [string, string]> = {
  extract: ['成功撤离', 'Extracted'],
  death: ['信号中断', 'Signal lost'],
  revenge: ['血仇得报', 'Vendetta paid'],
  tower: ['攻克信号塔', 'Floor cleared'],
  siege: ['王座战报', 'Siege report'],
  boss: ['硅核战报', 'Core report'],
  vault: ['晶圆厂战报', 'Foundry report'],
  defense: ['守城捷报', 'City defended'],
  kill: ['击杀战报', 'Takedown'],
}
const officialSite = 'https://tapemonkey.world' + gameUrl('')
const ice = '#fffbef',
  muted = '#cfc8df',
  ink = '#15121e'
const code = QRCode.create(officialSite, { errorCorrectionLevel: 'Q' }).modules

function qr(c: CanvasRenderingContext2D, right: number, bottom: number) {
  // Integer module size and four clear modules on every side for reliable scanning.
  const px = Math.floor(190 / (code.size + 8))
  const extent = (code.size + 8) * px
  const left = right - extent,
    top = bottom - extent
  c.fillStyle = '#fff'
  c.beginPath()
  c.roundRect(left, top, extent, extent, 10)
  c.fill()
  c.fillStyle = ink
  for (let y = 0; y < code.size; y++)
    for (let x = 0; x < code.size; x++) {
      if (code.get(y, x)) c.fillRect(left + (x + 4) * px, top + (y + 4) * px, px, px)
    }
}

async function illustration(art: number) {
  const character = catalog[art]
  for (const url of [gameUrl('hd/' + art + '.webp'), character?.image, media[character?.family || 'NAND']]) {
    if (!url) continue
    const img = new Image()
    img.src = url
    try {
      await img.decode()
      return img
    } catch {
      /* Try the local preview or a family figure. */
    }
  }
}
type Showcase = {
  art: number
  rank: string
  headline: string
  subtitle: string
  en: boolean
  demo: boolean
  season: number
  chips: string[]
  battle?: { kills: number; value: number; estimate: string; loot: string; lost: string }
  recruited?: { art: number; rarity: string; stars: number; mutant: boolean }[]
}

function paint(canvas: HTMLCanvasElement, info: Showcase, img?: HTMLImageElement) {
  const { art, rank, headline, subtitle, en, demo, season, chips, battle, recruited } = info
  const t = (zh: string, english: string) => (en ? english : zh)
  const c = canvas.getContext('2d')!
  const accent = tier[rank] || '#ffcf72'
  const font = 'system-ui, "Microsoft YaHei", "PingFang SC", sans-serif'
  const mono = 'Consolas, "Liberation Mono", monospace'
  function text(
    s: string,
    x: number,
    y: number,
    size: number,
    color = ice,
    max = 966,
    weight = 700,
    right = false,
    face = font,
  ) {
    c.font = weight + ' ' + size + 'px ' + face
    c.textAlign = right ? 'right' : 'left'
    c.fillStyle = color
    c.fillText(s, x, y, max)
  }
  function panel(x: number, y: number, width: number, height: number, r: number) {
    c.beginPath()
    c.roundRect(x, y, width, height, r)
  }
  const base = c.createLinearGradient(0, 0, 786, 1350)
  base.addColorStop(0, '#372349')
  base.addColorStop(0.35, '#1d182e')
  base.addColorStop(1, '#100d19')
  c.fillStyle = base
  c.fillRect(0, 0, 1080, 1350)
  const glow = c.createRadialGradient(938, 288, 0, 938, 288, 678)
  glow.addColorStop(0, accent + '80')
  glow.addColorStop(1, accent + '00')
  c.fillStyle = glow
  c.fillRect(0, 0, 1080, 1000)
  c.strokeStyle = accent + '32'
  c.lineWidth = 1.75
  for (let n = 0; n < 14; n++) {
    c.beginPath()
    c.arc(960, 306, 162 + n * 15, 0, 2 * Math.PI)
    c.stroke()
  }
  // Brand glyph, masthead and numbered issue tab
  for (let i = 0; i < 3; i++) {
    const h = [17, 32, 24][i]
    panel(55 + i * 13, 52 - h / 2, 8, h, 4)
    c.fillStyle = accent
    c.fill()
  }
  text('TapeMonkey · Signal Realm', 108, 62, 29, ice, 570, 760)
  panel(788, 30, 236, 45, 22)
  c.fillStyle = accent
  c.fill()
  text(
    (demo ? 'DEMO  /  ' : '') + 'S' + String(season).padStart(2, '0'),
    1001,
    60,
    24,
    ink,
    187,
    900,
    true,
    mono,
  )
  text(headline, 50, 146, 70, ice, 582, 920)
  text(subtitle, 1024, 140, 24, ice, 375, 620, true)
  const frame = c.createLinearGradient(60, 150, 960, 813)
  frame.addColorStop(0, '#fff1d7')
  frame.addColorStop(0.28, accent)
  frame.addColorStop(0.71, '#a492a9')
  frame.addColorStop(1, accent)
  panel(50, 181, 980, 656, 29)
  c.fillStyle = frame
  c.fill()
  c.save()
  panel(56, 187, 968, 644, 24)
  c.clip()
  c.fillStyle = '#ede2d2'
  c.fillRect(56, 187, 968, 644)
  if (img) {
    c.imageSmoothingQuality = 'high'
    const scale = Math.min(968 / img.naturalWidth, 644 / img.naturalHeight)
    const w = img.naturalWidth * scale,
      h = img.naturalHeight * scale
    // Preserve the complete art on wide boards and square collector portraits alike.
    if (w < 966 || h < 642) {
      c.save()
      c.filter = 'blur(36px)'
      c.globalAlpha = 0.56
      c.drawImage(img, 5, 112, 1070, 794)
      c.restore()
      c.shadowColor = '#2215394a'
      c.shadowBlur = 44
    }
    c.drawImage(img, 540 - w / 2, 509 - h / 2, w, h)
  } else text(charName(art, en), 100, 512, 62, ink, 865)
  c.restore()
  text(rank, 56, 899, 37, accent, 151, 900, false, mono)
  const rankWidth = Math.min(151, c.measureText(rank).width)
  text(charName(art, en), 85 + rankWidth, 899, 42, ice, 670 - rankWidth, 900)
  text(
    (catalog[art]?.family || '') + '  /  #' + String(art).padStart(4, '0'),
    1024,
    895,
    25,
    muted,
    255,
    750,
    true,
    mono,
  )
  if (battle) {
    const label = (label: string, value: string, x: number, w: number) => {
      text(label, x, 949, 22, muted, w, 600)
      text(value, x, 995, 40, accent, w, 850)
    }
    label(t('击杀', 'KOs'), String(battle.kills), 56, 147)
    label(t('携出估值 · 晶矿', 'Recovered · Crystals'), fmt(battle.value), 220, 254)
    label(t('参考估值', 'Estimated value'), battle.estimate, 508, 512)
    text(t('携出', 'Recovered'), 56, 1046, 24, muted, 135)
    text(battle.loot, 218, 1046, 26, ice, 806)
    text(t('损失', 'Lost'), 56, 1084, 24, muted, 135)
    text(battle.lost, 218, 1084, 26, ice, 806)
  } else if (recruited?.length === 1) {
    const pick = recruited[0]
    text(t('招募星级', 'Recruit rank'), 56, 970, 27, muted)
    text(
      '★'.repeat(Math.max(1, pick.stars || 1)) + (pick.mutant ? t('   /   异色', '   /   Prism') : ''),
      56,
      1053,
      56,
      accent,
    )
  } else {
    recruited?.slice(0, 10).forEach((m, i) => {
      const x = 56 + (i % 2) * 498,
        y = 948 + Math.floor(i / 2) * 34
      text(m.rarity, x, y, 23, tier[m.rarity], 100, 850, false, mono)
      text(charName(m.art, en), x + 109, y, 24, ice, 355)
    })
  }
  c.fillStyle = accent + '76'
  c.fillRect(56, 1114, 968, 2)
  text(t('芯片哈希', 'CHIP HASHES') + '   /   TAPNET', 56, 1165, 23, accent, 732, 850)
  for (let i = 0; i < 2; i++) {
    text('0' + (i + 1), 56, 1203 + i * 32, 20, accent, 30, 700, false, mono)
    text(chips[i] || '—', 99, 1203 + i * 32, 19, ice, 705, 500, false, mono)
  }
  text('tapemonkey.world', 56, 1300, 34, ice, 400, 870)
  text(t('扫码访问官网', 'Scan to visit'), 804, 1296, 23, muted, 327, 600, true)
  qr(c, 1024, 1320)
}

export function Poster({ report: r, draws }: { report?: Report; draws?: Monkey[] }) {
  const { me, data, en, t, toast } = useUi()
  const ref = useRef<HTMLCanvasElement>(null)
  const [file, set] = useState<File>()
  const [failed, setFailed] = useState(false)
  const lead = me.monkeys.find((m) => m.id === me.team[0]) ?? me.monkeys[0]
  const best = draws?.toSorted((a, b) => rarity.indexOf(b.rarity) - rarity.indexOf(a.rarity))[0]
  const art = r?.art ?? best?.art ?? lead?.art ?? 0
  const rank = best?.rarity ?? catalog[art]?.rarity ?? 'N'
  const headline =
    r?.kind === 'tower'
      ? t('攻克第 ' + r.level + ' 层', 'Floor ' + r.level + ' cleared')
      : r
        ? reportNames[r.kind][+en]
        : t('招募纪念', 'Signal summons')
  const caption =
    (data.simulation ? '[Demo] ' : '') +
    'TapeMonkey · Signal Realm / ' +
    headline +
    ' / ' +
    rank +
    ' ' +
    charName(art, en) +
    (r ? ' / ' + r.kills + ' KO · ' + fmt(r.value) + ' ◇' : '') +
    ' ' +
    officialSite
  const estimateUSD = (r?.value ?? 0) * data.rates.crystal
  const estimate =
    (data.simulation || data.pricesLive) && data.rates.crystal > 0 && data.rates.BEM > 0 && data.rates.USDT > 0
      ? '≈ ' + fmt(estimateUSD / data.rates.USDT) + ' USDT  /  ' + fmt(estimateUSD / data.rates.BEM) + ' BEM'
      : t('暂无报价', 'No quote')
  const chips = r?.chips ?? me.equipped.map((id) => me.chips.find((chip) => chip.id === id)?.hash || '')
  // State snapshots arrive throughout the preview. Repaint only when printed fields change.
  const content = JSON.stringify({
    art,
    rank,
    headline,
    en,
    demo: data.simulation,
    season: data.season,
    chips,
    subtitle: r
      ? (r.name || me.name) + '   /   ' + zoneName(r.zone, en) + '   ·   ' + at(r.time, en)
      : me.name + '   /   ×' + (draws?.length ?? 0),
    battle: r && {
      kills: r.kills,
      value: r.value,
      estimate,
      loot: lootText(r.loot, en),
      lost: lootText(r.lost, en),
    },
    recruited: draws?.map(({ art, rarity, stars, mutant }) => ({ art, rarity, stars, mutant })),
  } satisfies Showcase)
  const filename = 'TapeMonkey-' + (r?.idKey || 'summon-' + art) + '.png'
  useEffect(() => {
    const canvas = ref.current!
    let dead = false
    set(undefined)
    setFailed(false)
    void illustration(art)
      .then((img) => {
        if (dead) return
        paint(canvas, JSON.parse(content), img)
        canvas.toBlob((blob) => {
          if (dead) return
          if (blob) set(new File([blob], filename, { type: 'image/png' }))
          else setFailed(true)
        }, 'image/png')
      })
      .catch(() => {
        if (!dead) setFailed(true)
      })
    return () => {
      dead = true
    }
  }, [content, art, filename])
  function save() {
    if (!file) return
    const a = document.createElement('a')
    a.download = file.name
    a.href = URL.createObjectURL(file)
    a.click()
    window.setTimeout(() => URL.revokeObjectURL(a.href), 20000)
  }
  async function share() {
    if (!file) return
    try {
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ text: caption, files: [file] })
      else {
        save()
        window.open(
          'https://x.com/intent/post?text=' + encodeURIComponent(caption),
          '_blank',
          'noopener,noreferrer',
        )
        toast(t('海报已下载，可在 X 草稿中附图。', 'Attach the downloaded image in your X draft.'))
      }
    } catch (e) {
      if ((e as Error).name !== 'AbortError')
        toast(t('分享不可用，请保存海报。', 'Sharing unavailable. Save the image.'))
    }
  }
  return (
    <div className="sr-poster sr-showcase">
      <canvas ref={ref} width={1080} height={1350} role="img" aria-label={caption} />
      <div className="sr-poster-tools">
        <div className="sr-poster-collector">
          <HoloMonkeyCard art={art} rarity={rank} en={en} />
          <strong>{charName(art, en)}</strong>
        </div>
        <div className="row">
          <button
            type="button"
            data-testid="poster-download"
            disabled={!file}
            onClick={save}
            className="primary"
          >
            <Download size={18} />
            {r ? t('生成炫耀海报', 'Create showcase poster') : t('下载 PNG', 'Download PNG')}
          </button>
          <button type="button" disabled={!file} onClick={share}>
            <Share2 size={18} />
            {t('分享 / X 草稿', 'Share / X draft')}
          </button>
        </div>
        <small role="status">
          {failed
            ? t('导出失败，请重新打开海报。', 'Export failed. Reopen the poster.')
            : file
              ? 'PNG  ·  1080 × 1350'
              : t('正在绘制海报…', 'Rendering poster…')}
        </small>
        {r && (
          <>
            <p>
              {t('携出', 'Recovered')} · {lootText(r.loot, en)}
              <br />
              {t('损失', 'Lost')} · {lootText(r.lost, en)}
            </p>
            <details>
              <summary>{t('逐项记录', 'Run details')}</summary>
              <p>{r.summary.join(' / ')}</p>
              {r.chips.map((s, i) => (
                <p key={i}>
                  TAPNET {i + 1} · <code title={s}>{short(s)}</code>
                </p>
              ))}
            </details>
          </>
        )}
      </div>
    </div>
  )
}
