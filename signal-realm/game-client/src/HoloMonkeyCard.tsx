import type { CSSProperties, PointerEvent } from 'react'
import { catalog } from '../../shared/catalog'
import { tier } from './art'
import './HoloMonkeyCard.css'

const placeholders = import.meta.glob('./media/*.webp', { eager: true, import: 'default' }) as Record<
  string,
  string
>
const tiltProperties = ['--hx', '--hy', '--hrx', '--hry']

function tilt(e: PointerEvent<HTMLSpanElement>) {
  const card = e.currentTarget
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const box = card.getBoundingClientRect()
  if (!box.width || !box.height) return
  const x = Math.max(0, Math.min(1, (e.clientX - box.left) / box.width))
  const y = Math.max(0, Math.min(1, (e.clientY - box.top) / box.height))
  card.style.setProperty('--hx', x * 100 + '%')
  card.style.setProperty('--hy', y * 100 + '%')
  card.style.setProperty('--hrx', (0.5 - y) * 20 + 'deg')
  card.style.setProperty('--hry', (x - 0.5) * 24 + 'deg')
}
function reset(e: PointerEvent<HTMLSpanElement>) {
  for (const key of tiltProperties) e.currentTarget.style.removeProperty(key)
}

/** All content is passive. The surrounding button keeps its own click and focus semantics. */
export function HoloMonkeyCard({ art, rarity, en = false }: { art: number; rarity?: string; en?: boolean }) {
  const character = catalog[art]
  const rank = rarity ?? character?.rarity ?? 'N'
  const accent = tier[rank] || tier.N
  const fallback = placeholders['./media/' + (character?.family || 'NAND') + '.webp']
  return (
    <span
      className="sr-holo"
      data-rarity={rank}
      data-art={art}
      style={{ '--foil': accent } as CSSProperties}
      onPointerMove={tilt}
      onPointerLeave={reset}
      onPointerCancel={reset}
      onPointerUp={(e) => {
        if (e.pointerType !== 'mouse') reset(e)
      }}
    >
      <span className="sr-holo-face">
        <img
          key={art}
          alt={(en ? character?.en : character?.name) || '#' + art}
          src={character?.image || fallback}
          loading="lazy"
          decoding="async"
          draggable={false}
          onError={(e) => {
            const img = e.currentTarget
            if (img.getAttribute('src') !== fallback) img.src = fallback
            else img.hidden = true
          }}
        />
        <span className="sr-holo-glass" aria-hidden="true" />
        <span className="sr-holo-rank">{rank}</span>
        <span className="sr-holo-gem" aria-hidden="true" />
      </span>
    </span>
  )
}
