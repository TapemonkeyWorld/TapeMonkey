import { useId, useRef, useState, type PointerEvent } from 'react'
import { blocks, type Block } from '../../shared/land'
import { catalog } from '../../shared/catalog'
import { piecePreview } from './plot'
type Props = {
  layout: Block[]
  selected: number
  edit: boolean
  place: (i: number, move?: number) => void
  en: boolean
  tool: number
}
const coords = (k: number) => [
  320 + ((k % 8) - Math.floor(k / 8)) * 37,
  121 + ((k % 8) + Math.floor(k / 8)) * 21,
]
const numbers = Array.from({ length: 64 }, (_, i) => i)
export const cellName = (n: number) => String.fromCharCode(65 + (n % 8)) + (Math.floor(n / 8) + 1)
export default function LandGrid({ layout, selected, edit, place, en, tool }: Props) {
  const key = useId().replace(/[^a-z0-9]/gi, '')
  const paint = (name: string) => 'url(#' + key + name + ')'
  const drag = useRef<number | undefined>(undefined)
  const [hover, highlight] = useState(-1)
  const [focus, moveFocus] = useState(0)
  const cells = new Map(layout.map((b) => [b.x + 8 * b.y, b]))
  function locate(e: PointerEvent<SVGSVGElement>) {
    const svg = e.currentTarget,
      p = svg.createSVGPoint()
    p.x = e.clientX
    p.y = e.clientY
    const t = p.matrixTransform(svg.getScreenCTM()!.inverse())
    const x = Math.round(((t.x - 320) / 37 + (t.y - 121) / 21) / 2)
    const y = Math.round(((t.y - 121) / 21 - (t.x - 320) / 37) / 2)
    return x >= 0 && x < 8 && y >= 0 && y < 8 ? x + y * 8 : -1
  }
  const active = edit && hover >= 0 ? hover : selected
  const ghost = drag.current !== undefined ? cells.get(drag.current)?.kind : tool
  return (
    <svg
      className="ld-grid"
      viewBox="0 0 640 490"
      role="application"
      aria-label={en ? 'Plot editor' : '地块编辑器'}
      tabIndex={edit ? 0 : -1}
      onFocus={() => {
        if (edit) highlight(focus)
      }}
      onBlur={() => highlight(-1)}
      onKeyDown={(e) => {
        if (!edit) return
        const delta = ({ ArrowUp: -8, ArrowDown: 8, ArrowLeft: -1, ArrowRight: 1 } as Record<string, number>)[
          e.key
        ]
        if (delta !== undefined) {
          e.stopPropagation()
          e.preventDefault()
          const n = (focus + 64 + delta) % 64
          moveFocus(n)
          highlight(n)
        } else if (e.key === ' ' || e.key === 'Enter') {
          e.stopPropagation()
          e.preventDefault()
          place(focus)
        }
      }}
      onPointerDown={(e) => {
        if (!edit || !e.isPrimary) return
        const n = locate(e)
        drag.current = cells.has(n) ? n : undefined
        if (n >= 0) {
          moveFocus(n)
          highlight(n)
        }
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={(e) => {
        if (edit && e.isPrimary) highlight(locate(e))
      }}
      onPointerLeave={() => highlight(-1)}
      onPointerUp={(e) => {
        if (!edit || !e.isPrimary) return
        const n = locate(e)
        if (n >= 0) {
          place(n, drag.current)
          moveFocus(n)
        }
        drag.current = undefined
        highlight(-1)
      }}
      onPointerCancel={() => {
        drag.current = undefined
        highlight(-1)
      }}
    >
      <defs>
        <linearGradient id={key + 'rail'} x1="0" y1=".1" x2=".92" y2=".45">
          {['#8d6736', '#f0d398', '#ffedbd', '#ac844a', '#ffe3a8', '#865d33', '#f3dcb0'].map((color, i) => (
            <stop key={i} offset={i / 6} stopColor={color} />
          ))}
        </linearGradient>
        <linearGradient id={key + 'bed'} x1=".13" x2=".87" y1=".1" y2=".93">
          <stop stopColor="#43736b" />
          <stop offset=".47" stopColor="#285353" />
          <stop offset=".88" stopColor="#143839" />
          <stop offset="1" stopColor="#18605b" />
        </linearGradient>
        <linearGradient id={key + 'wall'}>
          {['#1a3a36', '#38645e', '#173833', '#436a57', '#182b29', '#0c2729', '#386b62'].map((color, i) => (
            <stop key={i} offset={i / 6} stopColor={color} />
          ))}
        </linearGradient>
        <linearGradient id={key + 'sweep'} x1=".18" y1="0" x2=".83" y2="1">
          <stop stopColor="#f5ffea" stopOpacity=".18" />
          <stop offset=".4" stopColor="#8ee8c3" stopOpacity=".06" />
          <stop offset="1" stopColor="#1a4f50" stopOpacity=".07" />
        </linearGradient>
        <linearGradient id={key + 'beam'} x1=".5" x2=".5" y1="0" y2="1">
          <stop stopColor="#c6fff5" stopOpacity="0" />
          <stop offset="1" stopColor="#7ff8e5" stopOpacity=".55" />
        </linearGradient>
        <radialGradient id={key + 'shine'}>
          <stop stopColor="#c9fff1" stopOpacity=".85" />
          <stop offset=".36" stopColor="#67fbe8" stopOpacity=".24" />
          <stop offset="1" stopColor="#29c6c4" stopOpacity="0" />
        </radialGradient>
        <clipPath id={key + 'portrait'}>
          <circle cy="-39" r="20" />
        </clipPath>
      </defs>
      <g pointerEvents="none">
        <ellipse cx="320" cy="323" rx="301" ry="164" fill={paint('shine')} opacity=".23" />
        <ellipse
          cx="320"
          cy="281"
          rx="300"
          ry="174"
          stroke="#97edde"
          strokeWidth=".66"
          strokeDasharray="1 5"
          opacity=".52"
          fill="none"
        />
        <ellipse
          cx="320"
          cy="278"
          rx="283"
          ry="159"
          stroke={paint('rail')}
          strokeWidth=".65"
          className="ld-orbit"
          strokeDasharray="113 83 36 95"
          opacity=".63"
          fill="none"
        />
        <path
          d="M13 271 320 97 627 271 320 447Z"
          fill="none"
          stroke="#96faf0"
          strokeDasharray="3 5"
          opacity=".5"
        />
        <path d="M17 270v19l303 172 303-172v-19Z" fill={paint('wall')} stroke="#214941" strokeWidth="1.5" />
        <path d="M17 286l303 172 303-172" stroke={paint('rail')} strokeWidth="3" fill="none" />
        <path d="M21 279l299 170 299-170" stroke="#81f7ea" opacity=".8" strokeWidth="1.6" fill="none" />
        <path
          d="M17 269l303-172 303 172-303 172Z"
          stroke={paint('rail')}
          strokeWidth="3.2"
          fill={paint('bed')}
          strokeLinejoin="round"
        />
        <path d="M24 268l296-168 296 168-296 168Z" stroke="#a2f6de" strokeWidth="1.15" fill="none" />
        {Array.from({ length: 8 }, (_, i) =>
          [1, -1].map((side) => (
            <g
              key={side + '/' + i}
              transform={
                'translate(' +
                (320 + side * (i + 0.5) * 37) +
                ' ' +
                (444 - i * 21) +
                ') skewY(' +
                -side * 29.5 +
                ')'
              }
            >
              <rect
                x="-14"
                y="-3"
                width="28"
                height="8"
                rx="1"
                fill="#173d37"
                stroke={paint('rail')}
                strokeWidth=".7"
              />
              <path stroke="#86e0c4" strokeWidth="1.3" d="M-9 1 H9" />
            </g>
          )),
        )}
        {[
          [18, 268],
          [622, 268],
          [320, 97],
          [320, 440],
        ].map(([x, y], i) => (
          <g key={i} transform={'translate(' + x + ' ' + y + ')'}>
            <path d="M-9 0v11l9 6 9-6V0Z" fill={paint('rail')} />
            <path d="M-9 0 0-5 9 0 0 5Z" fill="#ceffed" stroke="#8ffbea" />
            <path className="ld-beacon" d="M-6 0 -11-74 H11 L6 0Z" fill={paint('beam')} opacity=".59" />
            <ellipse rx="26" ry="21" fill={paint('shine')} />
          </g>
        ))}
        {Array.from({ length: 8 }, (_, i) =>
          [1, -1].map((side) => (
            <text
              key={side + ':' + i}
              x={320 + side * (i + 0.5) * 37 + side * 14}
              y={96 + i * 21}
              textAnchor="middle"
              fill="#dde8cb"
              opacity=".71"
              fontSize="9"
              fontFamily="monospace"
            >
              {side === 1 ? String.fromCharCode(65 + i) : i + 1}
            </text>
          )),
        )}
      </g>
      {numbers.map((n) => {
        const [x, y] = coords(n),
          b = cells.get(n)
        return (
          <g
            key={n}
            transform={'translate(' + x + ' ' + y + ')'}
            data-cell={n}
            aria-label={cellName(n) + (b ? ' ' + blocks[b.kind][+en] : '')}
          >
            <path
              d="M0 -21 37 0 0 21 -37 0Z"
              stroke={n === selected ? '#ffe5aa' : n === active ? '#a8fff0' : '#96cfb378'}
              strokeWidth={n === selected || n === active ? 1.6 : 0.66}
              fill={
                n === selected ? '#a5975a7c' : n === active ? '#83e4d168' : b ? '#80bea44a' : paint('sweep')
              }
            />
            <circle cx="0" cy="-20.5" r=".92" fill="#fff3c788" pointerEvents="none" />
          </g>
        )
      })}
      <g pointerEvents="none">
        {layout.map((b) => {
          const n = b.x + b.y * 8,
            [x, y] = coords(n)
          const size = b.kind < 4 || b.kind === 27 ? 0.31 : b.scale
          return (
            <ellipse
              key={n}
              transform={'translate(' + x + ' ' + y + ') rotate(22)'}
              cx={size * 16}
              cy="2"
              rx={size * 37}
              ry="11"
              fill="#04181f71"
            />
          )
        })}
        {layout
          .slice()
          .sort((a, b) => a.x + a.y - b.x - b.y)
          .map((b) => {
            const n = b.x + b.y * 8,
              [x, y] = coords(n)
            return (
              <g key={n} transform={'translate(' + x + ' ' + y + ') scale(' + b.scale + ')'}>
                {n === selected && <ellipse rx="38" ry="21" fill={paint('shine')} />}
                <image
                  href={piecePreview(b.kind)}
                  x="-52"
                  y="-110"
                  width="104"
                  height="142"
                  transform={'scale(' + (b.rotation > 1 ? -1 : 1) * (b.rotation % 2 ? 0.84 : 1) + ' 1)'}
                />
                {b.art !== undefined && catalog[b.art] && (
                  <>
                    <circle cy="-39" r="22" fill="#54af9f" stroke={paint('rail')} strokeWidth="2" />
                    <image
                      href={catalog[b.art].image}
                      x="-21"
                      y="-60"
                      width="42"
                      height="42"
                      preserveAspectRatio="xMidYMid slice"
                      clipPath={paint('portrait')}
                    />
                    <path d="M-18 -51Q-10 -65 5 -60" stroke="#ffffe8" fill="none" strokeWidth="1.2" />
                  </>
                )}
                {[9, 10, 19].includes(b.kind) && (
                  <text
                    fill={b.kind === 19 ? '#2f4137' : '#c7fff4'}
                    fontWeight="700"
                    textAnchor="middle"
                    y="-42"
                    fontSize={(b.text || '').length > 5 ? 7 : 10}
                  >
                    {(b.text || 'TAPE').slice(0, 8)}
                  </text>
                )}
                {n === selected && (
                  <path
                    d="M-5 15l5 6 5-6Z"
                    fill="#fff0bf"
                    transform={'scale(1 .56) rotate(' + b.rotation * 90 + ') translate(0 14)'}
                  />
                )}
              </g>
            )
          })}
        {edit && hover >= 0 && !cells.has(hover) && ghost !== undefined && (
          <image
            href={piecePreview(ghost)}
            x={coords(hover)[0] - 52}
            y={coords(hover)[1] - 110}
            width={104}
            height={142}
            opacity=".55"
          />
        )}
      </g>
    </svg>
  )
}
