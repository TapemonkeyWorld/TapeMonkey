import { plate } from './art'
import type { Plot } from '../../shared/land'
import { rng } from '../../shared/world'

const lime = '#c9ef92',
  ice = '#9ffbed',
  pearl = '#fff9de'
const shades = [
  '#e4dfc7',
  '#99e4ab',
  '#dbb97b',
  '#a0def3',
  '#69d9cb',
  '#d6ad6d',
  '#ffe2a1',
  '#a1e5ff',
  '#1b8980',
  '#fce5a8',
  '#6bf0ed',
  '#82eacc',
  '#b4e8b2',
  '#7aeaff',
  '#ffdd92',
  '#8ee29f',
  '#ffcd72',
  '#fcb090',
  '#deac73',
  '#ffb78e',
  '#5ffae2',
  '#cebffd',
  '#c0ee78',
  '#ffd69a',
  '#f399ad',
  '#93eaf4',
  '#ffda94',
  '#8be6ff',
]
const brass = ['#8b633d', '#fff0ba', '#e6c78a', '#b27b42', '#ecc987', '#926542']
const crystal = ['#152f34', '#376465', '#71bbac', '#2d736b', '#153934', '#398a7c']
type Paint = string | CanvasGradient
function materials(c: CanvasRenderingContext2D) {
  const g = (x: number, y: number, X: number, Y: number, ...tones: string[]) => {
    const color = c.createLinearGradient(x, y, X, Y)
    tones.forEach((t, i) => color.addColorStop(i / (tones.length - 1), t))
    return color
  }
  const gold = g(-30, -35, 29, -20, ...brass)
  const jade = g(-28, -30, 25, -16, ...crystal)
  const stone = g(-27, -21, 19, -3, '#fffae5', '#f3dcb2', '#978063', '#f0c98a')
  const glaze = g(2, -64, -17, 6, '#161f29', '#45827d', '#91d6c9', '#2e7e74', '#164442')
  return { gold, jade, stone, glaze, g }
}

/** A piece is rendered once at 3x. The studio, tool shelf and world then share
 * the same silhouette. The registration point is (52,110) in model space. */
const models = new Map<number, HTMLCanvasElement>()
const previews = new Map<number, string>()
function model(k: number) {
  const known = models.get(k)
  if (known) return known
  const { c, canvas, oval, path, shape, rect, glow, grad } = plate(104, 142, 3)
  c.translate(52, 110)
  const { gold, jade, stone, glaze, g } = materials(c)
  const tint = shades[k]
  const dark = '#102a2e'
  const rnd = rng(190 + k)
  const edge = (x: number, y: number, r: number, h: number, a: number, l: number, color: Paint, size = 1) => {
    c.beginPath()
    c.ellipse(x, y, r, h, 0, a, a + l)
    c.strokeStyle = color
    c.lineWidth = size
    c.stroke()
  }
  const disk = (
    x: number,
    y: number,
    r: number,
    h: number,
    depth: number,
    top: Paint,
    side: Paint = gold,
  ) => {
    oval(x, y + depth, r, h, '#17232b')
    rect(x - r, y, 2 * r, depth, 0, side)
    oval(x, y + depth - 1, r, h, side)
    oval(x, y, r, h, top)
    edge(x, y, r, h, 2.53, 2.1, '#fff6ccde', 0.92)
    edge(x, y + depth, r, h, 0.12, 2.8, '#14303090', 0.95)
  }
  const diamond = (x: number, y: number, r: number, h: number, color: Paint) =>
    shape(color, x - r, y, x, y - h, x + r, y, x, y + h)
  const prism = (r: number, y: number, h: number, cap: Paint, left: Paint, right: Paint) => {
    const v = r * 0.555
    shape(left, -r, y - h, 0, y + v - h, 0, y + v, -r, y)
    shape(right, 0, y + v - h, r, y - h, r, y, 0, y + v)
    diamond(0, y - h, r, v, cap)
    path('#f7eac288', 1, -r, y - h, 0, y + v - h, r, y - h)
    path('#fff9d673', 0.77, 0, y + v - h, 0, y + v)
  }
  const shaft = (x: number, y: number, w: number, h: number) => {
    rect(x - w / 2, y - h, w, h, 1, g(x - w / 2, 0, x + w / 2, 0, ...brass))
    oval(x, y, w * 0.5, w * 0.16, gold)
  }
  const halo = (x: number, y: number, r: number, color: string) => {
    glow(x, y, r, color + '4c')
    glow(x, y, r * 0.5, color + '8f')
  }
  oval(4, 6, 33, 14, '#021e2350')
  oval(0, 1, 30, 12, '#021e236f')
  if (k <= 3) {
    if (k === 3) {
      for (let n = 0; n < 4; n++) {
        const y = 7 - n * 5
        shape(n % 2 ? glaze : jade, -28, y, 0, y + 15, 28, y, 28, y - 5, 0, y + 10, -28, y - 5)
        diamond(0, y - 5, 28, 15, stone)
        path(ice, 1, -27, y - 4, 0, y + 10, 27, y - 4)
      }
    } else {
      prism(35, 0, 5, k === 0 ? stone : jade, gold, dark)
      diamond(0, -5, 29, 16, k === 0 ? '#d5d2b9' : glaze)
      if (k === 0) {
        path('#faf5d2ac', 1, -25, -6, 0, 7, 26, -6)
        for (let i = -2; i <= 2; i++) path('#957f5e6f', 0.7, i * 6 - 9, -9 + i * 3, i * 6 + 9, i * 3)
      }
      if (k === 1) {
        path(lime, 2, -26, -6, -16, -6, -8, -10, 4, -10, 11, -4, 25, -4)
        path(ice, 1.5, -16, -6, -4, 2, 8, 2, 16, 6)
        for (const [x, y] of [
          [-26, -6],
          [25, -4],
          [16, 6],
          [-8, -10],
        ]) {
          halo(x, y, 10, lime)
          oval(x, y, 2.5, 1.7, pearl)
        }
      }
      if (k === 2) {
        for (let i = -3; i <= 3; i++)
          path('#977b51', 2.25, i * 6 - 7, -9 - i * 3.15, i * 6 + 7, -1 - i * 3.15)
        for (const j of [-1, 1]) {
          path('#3c3024', 4, -22 + j * 6, 6 + j * 4, 22 + j * 6, -16 + j * 4)
          path(gold, 3.4, -22 + j * 6, 5 + j * 4, 22 + j * 6, -17 + j * 4)
        }
      }
    }
  } else if (k === 4 || k === 7) {
    prism(30, 0, 5, stone, gold, jade)
    // Two interior storeys under a polished glass curtain wall.
    prism(26, -4, 45, glaze, glaze, jade)
    for (const side of [-1, 1]) {
      c.save()
      c.scale(side, 1)
      for (let i = 0; i < 3; i++) {
        const x = 2 + i * 8,
          y = 9 - x * 0.555
        shape(k === 7 ? '#76dbcc4b' : '#0d363b79', x, y, x + 7, y - 4, x + 7, y - 42, x, y - 38)
        for (let j = 0; j < 3; j++) {
          const a = y - 4 - j * 11
          path(j === 1 ? ice : '#efdda1', 1.5, x + 1, a, x + 6, a - 2.78)
        }
        path(gold, 1.4, x, y, x, y - 41)
      }
      if (k === 7) shape('#c1f8f566', 2, -30, 21, -41, 3, -6, 2, -6)
      if (k === 4) for (const y of [-17, -29]) path(gold, 1.7, 0, y, 26, y - 14.5)
      c.restore()
    }
    shaft(0, 9, 3, 44)
    prism(29, -46, 5, gold, stone, jade)
    diamond(0, -51, 23, 12, glaze)
    path(ice, 1, -18, -51, 0, -42, 18, -51)
    if (k === 4) {
      prism(14, -51, 6, jade, gold, dark)
      for (let i = -1; i <= 1; i++) path(ice, 1.4, -5 + i * 4, -55 + i * 2, 5 + i * 4, -60 + i * 2)
    }
  } else if (k === 5 || k === 16 || k === 25 || k === 26) {
    disk(0, -4, 20, 8, 7, jade)
    disk(0, -9, 14, 6, 6, stone)
    shaft(0, -9, k === 5 ? 17 : 8, 54)
    for (const y of [-14, -19, -53, -57]) disk(0, y, k === 5 ? 11 : 7, 3.5, 2, jade)
    if (k === 5) {
      disk(0, -63, 15, 7, 6, jade)
      disk(0, -69, 19, 8, 7, stone)
      disk(0, -72, 13, 6, 5, glaze)
    } else if (k === 16) {
      rect(-10, -77, 20, 25, 7, grad(-77, -51, '#fff9d2', '#fff399', '#faaa40'))
      for (const x of [-9, 9]) shaft(x, -53, 2, 23)
      disk(0, -78, 13, 5, 4, jade)
      halo(-1, -63, 28, tint)
      rect(-5, -73, 5, 15, 2, pearl)
    } else if (k === 25) {
      shaft(0, -54, 3, 32)
      for (let i = 0; i < 3; i++) disk(0, -58 - i * 8, 17 - i * 4, 5, 3, glaze)
      oval(0, -87, 3, 3, ice)
      halo(0, -87, 15, tint)
      for (const side of [-1, 1])
        for (let i = 0; i < 2; i++)
          edge(0, -87, 10 + i * 6, 9 + i * 5, side > 0 ? -0.85 : 2.29, 1.7, ice, 0.9)
    } else {
      oval(0, -60, 23, 24, gold)
      oval(0, -60, 19, 20, jade)
      oval(0, -60, 17, 18, dark)
      for (let i = 0; i < 12; i++) {
        const a = (i * Math.PI) / 6
        path(
          '#ffe5a5',
          i % 3 === 0 ? 1.8 : 1,
          Math.cos(a) * 13,
          -60 + Math.sin(a) * 14,
          Math.cos(a) * 16,
          -60 + Math.sin(a) * 17,
        )
      }
      path(ice, 2, 0, -70, 0, -60, 9, -56)
      oval(0, -60, 2, 2, pearl)
    }
  } else if (k === 6 || k === 24) {
    disk(0, -2, 31, 12, 6, glaze)
    if (k === 24) {
      oval(0, -32, 22, 33, grad(-65, 0, '#2d225c', '#755b96', '#e998b5', '#d8b5ff'))
      for (let n = 0; n < 4; n++) edge(0, -32, 6 + n * 4, 11 + n * 6, 0.5 + n, 4.2, '#fff5e77d', 0.9)
      halo(1, -30, 29, tint)
    }
    for (const [stroke, width] of [
      [dark, 16],
      [gold, 13],
      [jade, 8],
      [k === 6 ? pearl : tint, 2],
    ] as const) {
      c.beginPath()
      c.moveTo(-24, -3)
      c.lineTo(-24, -39)
      c.bezierCurveTo(-24, -78, 24, -78, 24, -39)
      c.lineTo(24, -3)
      c.strokeStyle = stroke
      c.lineWidth = width
      c.stroke()
    }
    for (const side of [-1, 1]) {
      disk(24 * side, -8, 10, 4.2, 9, stone)
      disk(24 * side, -42, 9, 4, 4, tint)
    }
    diamond(0, -67, 8, 10, gold)
    diamond(0, -67, 4, 6, ice)
  } else if (k === 8) {
    prism(27, 0, 14, gold, stone, jade)
    for (let i = 0; i < 3; i++) {
      const r = 35 - i * 6,
        h = -13 - i * 14
      shape(glaze, -r, h, 0, h - 30, 0, h + 13)
      shape(jade, 0, h + 13, 0, h - 30, r, h)
      path(gold, 2, -r, h, 0, h + 13, r, h)
      for (let j = -2; j <= 2; j++) path('#e9edc750', 0.7, (j * r) / 3, h + 12 - Math.abs(j) * 4, 0, h - 30)
    }
    shaft(0, -64, 3, 13)
    oval(0, -78, 4, 4, gold)
  } else if (k === 9 || k === 10 || k === 19) {
    disk(0, -3, 19, 7, 5, glaze)
    shaft(k === 19 ? -20 : 0, -4, 5, 63)
    if (k === 19) {
      shape('#cc7a50', -19, -64, 21, -70, 31, -62, 31, -28, 19, -35, -19, -29)
      path(gold, 2, -18, -64, 21, -70, 31, -62)
      oval(-20, -71, 4, 4, pearl)
    } else {
      halo(0, -44, 44, tint)
      rect(-36, -67, 72, 43, 6, gold)
      rect(-34, -65, 68, 39, 5, glaze)
      rect(-31, -62, 62, 32, 3, dark, tint, 1.1)
      for (let n = 0; n < 7; n++) path('#caffef20', 0.7, -29, -59 + n * 4, 29, -59 + n * 4)
      path(tint, 1.4, -24, -64, -4, -64)
      if (k === 10) shape(grad(-27, -5, '#5dffee18', '#53eab786'), -29, -27, 29, -27, 5, -5, -5, -5)
      rect(-10, -6, 20, 3, 1, tint)
    }
  } else if (k === 11 || k === 12 || k === 14) {
    disk(0, -4, 27, 11, 7, glaze)
    disk(0, -8, 24, 9, 4, gold, jade)
    disk(0, -12, 21, 8, 5, jade)
    edge(0, -12, 17, 6, 0, Math.PI * 2, tint, 1.4)
    halo(0, -15, 24, tint)
    if (k === 14) {
      shape(gold, -16, -43, 0, -72, 0, -20)
      shape(stone, -16, -43, 0, -72, 15, -43, 0, -20)
      shape('#d3923e', 15, -43, 0, -20, 0, -49)
      shape('#fff8c7', 0, -72, 15, -43, 0, -49)
      path('#fffbce', 1.4, 0, -20, -16, -43, 0, -72)
      edge(0, -42, 25, 9, 0.6, 5.1, gold, 1.7)
    } else {
      shape(grad(-66, -9, '#73ddcb00', '#79eed193'), -27, -67, 27, -67, 16, -10, -16, -10)
      edge(0, -13, 26, 12, 0, 2.2, tint, 1.3)
    }
  } else if (k === 13 || k === 27) {
    disk(0, -3, 33, 14, 8, stone)
    disk(0, -5, 29, 12, 4, grad(-18, 7, '#0f5359', '#42afac', '#86f7e5'), jade)
    for (let i = 0; i < 7; i++)
      edge(rnd() * 24 - 12, -9 + rnd() * 8, 6 + i, 1.9 + i * 0.37, rnd() * 6, 2.7, ice, 0.85)
    if (k === 13) {
      shaft(0, -5, 7, 23)
      disk(0, -28, 15, 6, 5, glaze)
      for (let i = -2; i <= 2; i++) {
        c.beginPath()
        c.moveTo(0, -29)
        c.quadraticCurveTo(i * 10, -89 + Math.abs(i) * 16, i * 13, -6)
        c.strokeStyle = i % 2 === 0 ? '#c5f9ff' : '#49cfdf'
        c.lineWidth = i === 0 ? 2.4 : 1.6
        c.stroke()
      }
    }
    for (let n = 0; n < 13; n++) {
      const x = rnd() * 40 - 20,
        y = -rnd() * (k === 13 ? 51 : 25) - 8
      halo(x, y, 6, tint)
      oval(x, y, 1.2, 1.2, pearl)
    }
  } else if (k === 15 || k === 17) {
    disk(0, -7, 25, 11, 13, jade)
    disk(0, -10, 22, 9, 4, dark)
    const tall = k === 15
    if (tall) shaft(0, -11, 6, 55)
    for (let j = 0; j < (tall ? 5 : 2); j++) {
      const r = tall ? 32 - j * 4 : 25 - j * 4,
        y = tall ? -26 - j * 12 : -16 - j * 8
      for (let n = 0; n < 22; n++) {
        const a = (Math.PI * 2 * n) / 22,
          l = r * (0.62 + rnd() * 0.45)
        const x = Math.cos(a) * l,
          d = y + Math.sin(a) * r * 0.41
        const face = x < 0 ? '#70b883' : '#438b70'
        shape('#205d51', 0, y - (tall ? 21 : 10), x - r * 0.29, d, x, d + 6, x + r * 0.27, d)
        shape(face, 0, y - (tall ? 23 : 11), x - r * 0.28, d, x, d + 3)
        if (x < 0 || j > 2) path('#e8e99e8f', 1, x, d + 2, x * 0.72, d - 6)
        if (!tall && n % 2 === 0) {
          oval(x * 0.83, d - 3, 3.9, 3.4, n % 4 ? '#ffc891' : '#eb9086')
          oval(x * 0.83 - 1, d - 4, 1.7, 1.6, pearl)
        }
      }
    }
  } else if (k === 18) {
    for (const side of [-1, 1]) shaft(side * 21, 4, 5, 21)
    for (const y of [-12, -19, -26]) rect(-28, y, 56, 6, 1, gold)
    for (let i = 0; i < 3; i++) {
      const y = i * 4 - 10
      shape(stone, -27, y, 27, y, 31, y + 3, -31, y + 3)
    }
    for (const side of [-1, 1]) path(jade, 3, side * 28, 6, side * 29, -12, side * 23, -25)
  } else {
    // Four service kiosks share a material family, distinct roof signs and doors.
    prism(31, -1, 6, stone, gold, jade)
    prism(25, -7, 34, glaze, stone, jade)
    for (let i = 0; i < 3; i++) {
      const x = -23 + i * 7,
        y = x * 0.56 - 4
      path(dark, 5, x, y - 21, x, y + 3)
      path(tint, 1.45, x - 1, y - 19, x - 1, y - 2)
    }
    shape(dark, 4, 4, 19, -5, 19, -29, 4, -20)
    path(gold, 1, 4, 4, 4, -20, 19, -29, 19, -4)
    path(ice, 1, 12, -3, 12, -22)
    prism(31, -41, 6, gold, glaze, jade)
    diamond(0, -47, 25, 13, glaze)
    disk(0, -52, 14, 5, 5, jade)
    oval(0, -61, 15, 15, gold)
    oval(0, -61, 13, 13, dark)
    halo(0, -61, 22, tint)
    if (k === 20) {
      path(tint, 5, 0, -68, 0, -54)
      path(tint, 5, -7, -61, 7, -61)
    }
    if (k === 21) {
      for (const y of [-63, -56]) path(tint, 2.6, -6, y + 2, 0, y - 3, 6, y + 2)
    }
    if (k === 22) shape(tint, 3, -71, -7, -60, 0, -60, -3, -51, 7, -63, 1, -63)
    if (k === 23) {
      rect(-7, -65, 14, 10, 2, jade, tint, 1.8)
      path(tint, 2, -3, -65, -2, -69, 2, -69, 3, -65, -3, -65)
    }
  }
  models.set(k, canvas)
  return canvas
}

export function piecePreview(kind: number) {
  let image = previews.get(kind)
  if (!image) {
    image = model(kind).toDataURL('image/png')
    previews.set(kind, image)
  }
  return image
}

/** Shared projection with the town's depth sort and resident overlays. The
 * stage calls this once per layout hash, including one neutral public parcel. */
export function renderParcel(plot?: Plot) {
  const occupied = !!plot && !!plot.hash
  const { canvas, c, shape, path, oval } = plate(320, 300)
  c.translate(160, 176)
  const { g } = materials(c)
  const top = occupied
    ? g(-76, -62, 100, 68, '#47796a', '#1f5556', '#173737')
    : g(-106, -67, 100, 84, '#f3e2bd', '#ebd6b3', '#ceb08b')
  const bevel = g(-150, -14, 140, 14, ...brass)
  oval(7, 15, 143, 65, '#362a2b30')
  shape(occupied ? '#183837' : '#a58966', -148, 0, 0, 83, 148, 0, 148, 11, 0, 94, -148, 11)
  path(bevel, 3.4, -148, 7, 0, 90, 148, 7)
  shape(top, 0, -83, 148, 0, 0, 83, -148, 0)
  if (occupied)
    for (let i = 1; i < 8; i++) {
      path('#d0ffdb3b', 1, -148 + i * 18.5, i * 10.375, 18.5 * i, -83 + i * 10.375)
      path('#d0ffdb3b', 1, -18.5 * i, -83 + i * 10.375, 148 - i * 18.5, i * 10.375)
    }
  path(bevel, 4, -148, 0, 0, -83, 148, 0, 0, 83, -148, 0)
  path(occupied ? ice : '#fff8cf', 1.8, -141, 0, 0, -79, 141, 0, 0, 79, -141, 0)
  for (const [x, y] of [
    [0, -81],
    [144, 0],
    [0, 81],
    [-144, 0],
  ]) {
    oval(x, y, 8, 4, bevel)
    oval(x, y - 1, 4, 2.4, occupied ? ice : pearl)
  }
  if (!occupied || !plot) {
    for (const s of [-1, 1]) {
      path('#946c4180', 2, 78 * s, -26, 123 * s, 0, 78 * s, 26)
      path('#fff9e3c4', 1, 78 * s, -27, 124 * s, 0, 78 * s, 27)
    }
    return canvas
  }
  const sorted = plot.layout.toSorted((a, b) => a.x + a.y - b.x - b.y)
  for (const b of sorted) {
    const x = (b.x - b.y) * 18.5,
      y = (b.x + b.y - 7) * 10.375
    oval(x + 8, y + 4, 18, 6, '#0718196c')
  }
  for (const b of sorted) {
    c.save()
    c.translate((b.x - b.y) * 18.5, (b.x + b.y - 7) * 10.375)
    c.scale((b.rotation > 1 ? -1 : 1) * (b.rotation % 2 === 0 ? 1 : 0.84) * b.scale, b.scale)
    c.drawImage(model(b.kind), -26, -55, 52, 71)
    c.restore()
  }
  return canvas
}
