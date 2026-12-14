import { type Zone } from '../../shared/battle-types'

export const tier: Record<string, string> = {
  N: '#c5cfce',
  R: '#54c9ff',
  SR: '#c195ff',
  SSR: '#ffce58',
  MYTHIC: '#ff656a',
}
export const palettes: Record<Zone, string[]> = {
  city: ['#dacdb7', '#ede3cf', '#fff4dc', '#aba393', '#aab766', '#c9ff58'],
  green: ['#517d68', '#709765', '#8fa950', '#324d47', '#a0cb68', '#a7ffae'],
  yellow: ['#a56943', '#b6804d', '#cc955a', '#674438', '#f0b33b', '#ffd578'],
  red: ['#5b2843', '#76364c', '#924c4e', '#3b213b', '#ffa158', '#ff616e'],
  black: ['#201937', '#282044', '#3d3261', '#100f26', '#7660ce', '#a284ff'],
  siege: ['#53484e', '#715d5a', '#866e61', '#392f36', '#fdce6c', '#f4ee7f'],
  tower: ['#312f49', '#413e59', '#544760', '#1f2034', '#9b8dde', '#b6efff'],
  vault: ['#284257', '#315766', '#3c6873', '#151c31', '#51aac1', '#61fff7'],
}
type Paint = string | CanvasGradient
export const tau = Math.PI * 2
export function random(seed: number) {
  return () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
}

export function plate(w: number, h: number, res = 1) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(w * res)
  canvas.height = Math.round(h * res)
  const c = canvas.getContext('2d')!
  c.scale(res, res)
  c.lineJoin = 'round'
  c.lineCap = 'round'
  function fill(color: Paint, stroke?: Paint, width = 1) {
    c.fillStyle = color
    c.fill()
    if (stroke) {
      c.strokeStyle = stroke
      c.lineWidth = width
      c.stroke()
    }
  }
  function oval(x: number, y: number, r: number, s: number, color: Paint, line?: Paint, width = 1) {
    c.beginPath()
    c.ellipse(x, y, r, s, 0, 0, tau)
    fill(color, line, width)
  }
  function rect(x: number, y: number, w: number, h: number, r: number, color: Paint, line?: Paint, width = 1) {
    c.beginPath()
    c.roundRect(x, y, w, h, r)
    fill(color, line, width)
  }
  function path(color: Paint, width: number, ...p: number[]) {
    c.beginPath()
    c.moveTo(p[0], p[1])
    for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1])
    c.strokeStyle = color
    c.lineWidth = width
    c.stroke()
  }
  function shape(color: Paint, ...p: number[]) {
    c.beginPath()
    c.moveTo(p[0], p[1])
    for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1])
    c.closePath()
    fill(color)
  }
  function grad(top: number, bottom: number, ...colors: string[]) {
    const gr = c.createLinearGradient(0, top, 0, bottom)
    colors.forEach((color, i) => gr.addColorStop(i / (colors.length - 1), color))
    return gr
  }
  function glow(x: number, y: number, r: number, color: string) {
    const gr = c.createRadialGradient(x, y, 0, x, y, r)
    gr.addColorStop(0, color)
    gr.addColorStop(1, color.slice(0, 7) + '00')
    oval(x, y, r, r, gr)
  }
  return { canvas, c, oval, rect, path, shape, grad, glow }
}
