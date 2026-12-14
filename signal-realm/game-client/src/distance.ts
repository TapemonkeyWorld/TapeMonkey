import { plate, random, tau } from './art'

// A remote mountain range seen across the cloud sea. Its horizontal movement
// is a fraction of the playable plaza's. Never baked into the navigable map.
export function skyline(city: boolean, rift: boolean) {
  const W = 2448,
    H = 612
  const { canvas, c, rect, path, grad, glow, oval } = plate(W, H)
  const rnd = random(city ? 0x6a17 : 0xdec)
  const xSun = 670,
    ySun = 147
  const haze = rift ? '#c45d38' : city ? '#f9bc6d' : '#ffd599'
  const foreground = rift ? '#111424' : '#153240'
  rect(
    0,
    0,
    W,
    H,
    0,
    rift
      ? grad(0, 350, '#10101e', '#3c2233', '#9b4439', '#f58b4c')
      : grad(0, 388, '#294757', '#b78069', '#f3ba76', '#ffe9a8', '#edb66d'),
  )
  glow(xSun, ySun, 810, rift ? '#ff543287' : '#ffe490cd')
  // Wind-sheared fractal cloud banks, strongest over the far ridgeline.
  for (let i = 0; i < 93; i++) {
    const x = rnd() * W,
      y = rnd() * 240
    const n = (1 - Math.min(1, Math.abs(x - xSun) / 850)) * 0.8
    c.save()
    c.translate(x, y)
    c.scale(1, 0.09 + rnd() * 0.16)
    const radius = 51 + rnd() * 333
    for (let j = 0; j < 17; j++) {
      const dx = (rnd() - 0.5) * radius * 1.72,
        dy = (rnd() - 0.5) * radius * 0.48
      const r = radius * (0.22 + rnd() * 0.52)
      glow(dx, dy + r * 0.14, r, rift ? '#ff6b210f' : '#fff4c216')
      glow(dx, dy, r, rift ? '#130f2135' : n > 0.42 ? '#e78e481f' : '#14273725')
    }
    c.restore()
  }
  if (city) {
    c.save()
    c.translate(xSun, ySun + 32)
    const rings = [149, 153, 166, 178, 181]
    for (let i = 0; i < rings.length; i++) {
      const r = rings[i]
      c.lineWidth = i === 2 ? 19 : 2.7
      c.strokeStyle = i === 2 ? '#5f453ec7' : '#ffeba5cc'
      for (const s of [0.21, Math.PI + 0.21]) {
        c.beginPath()
        c.arc(0, 0, r, s, s + Math.PI - 0.42)
        c.stroke()
      }
    }
    for (let j = 0; j < 210; j++) {
      const a = (j * tau) / 210
      if (Math.abs(Math.sin(a)) < 0.22) continue
      const x = Math.cos(a),
        y = Math.sin(a)
      const r = j % 6 === 0 ? 176 : 162
      path(j % 3 ? '#ffc26369' : '#77473b82', j % 6 ? 0.95 : 3, 152 * x, 152 * y, r * x, r * y)
    }
    c.restore()
  }
  glow(xSun, ySun, 218, rift ? '#ff8355c5' : '#fff3a8e6')
  oval(xSun, ySun, 48, 48, rift ? '#ffb86e' : '#fff4c9')
  for (let layer = 0; layer < 5; layer++) {
    const dx = layer * 11 + 2.22
    const opacity = 0.25 + layer * 0.122
    const ridge = (x: number) =>
      180 +
      layer * 40 +
      Math.cos(x * 0.012 + dx) * 26 +
      Math.sin(0.0037 * x + dx) * 49 +
      Math.cos(0.048 * x + dx) * 9 +
      Math.sin(x * 0.099) * 5 -
      19 * Math.abs((x - xSun) / 900)
    c.save()
    c.globalAlpha = opacity
    c.fillStyle = grad(75, 450, rift ? '#27192c' : '#213743', foreground, rift ? '#60353b' : '#91796a')
    c.beginPath()
    c.moveTo(0, H)
    let jitter = 0
    for (let x = 0; x <= W; x += 2) {
      jitter = 0.9 * jitter + (rnd() - 0.5) * 9
      c.lineTo(x, ridge(x) + jitter)
    }
    c.lineTo(W, H)
    c.fill()
    if (city || rift)
      for (let j = 0; j < (city ? 137 : 56); j++) {
        const x = rnd() * W,
          y = ridge(x) + 31
        const w = (city ? 9 : 16) + rnd() * (city ? 22 : 49)
        const group = Math.pow(0.5 + 0.5 * Math.sin(0.009 * x + dx), 5)
        const height = (0.34 + rnd() * 0.93) * (43 + group * (rift ? 131 : 144))
        if (city) {
          rect(x, y - height, w, height + 15, 1, foreground)
          rect(x + 2, y - height - 4, w * 0.69, 9, 1, foreground)
          rect(x, y - height, 1.5, height * 0.87, 0, '#e4a251')
          if (group > 0.61) {
            rect(x + w * 0.35, y - height - 4 - rnd() * 19, 2, 29, 0, foreground)
            rect(x + w * 0.41, y - height * 0.97, w * 0.32, height * 0.88, 0, '#776150')
          }
          for (let s = 0; s < 6; s++)
            if (rnd() > 0.56) rect(x + w * 0.21, y - height + 6 * s + 3, w * 0.16, 1.2, 0, '#ffe8a3')
        } else {
          const tilt = 0.18 * height
          c.fillStyle = foreground
          c.beginPath()
          c.moveTo(x, y + 60)
          c.lineTo(x + tilt, y - height * 0.76)
          c.lineTo(x + w * 0.38 + tilt, y - height)
          c.lineTo(x + w * 0.89 + tilt, y - height * 0.87)
          c.lineTo(x + 1.32 * w, y + 60)
          c.fill()
          path(
            '#ff672580',
            2.3,
            x + w * 0.38 + tilt,
            y - height,
            x + tilt,
            y - height * 0.76,
            x + tilt * 0.5,
            y - height * 0.28,
          )
          if (j % 3 === 0) glow(x, y - 11, w * 1.68, '#ff4f15a7')
        }
      }
    c.restore()
    c.save()
    c.translate(900, 200 + layer * 43)
    c.scale(1, 0.145)
    glow(-156, 0, 989, haze + '8a')
    c.restore()
  }
  // Mist masks the tower foundations before the plaza begins. Keep the
  // distant buildings above the road surface even at the closest zoom.
  const fog = c.createLinearGradient(0, 0, W, 0)
  ;(rift
    ? ['#391824', '#ac4324', '#302335', '#1a202e']
    : ['#b88d63', '#ffdc8f', '#83929a', '#365267']
  ).forEach((col, i) => fog.addColorStop(i / 3, col))
  c.save()
  const film = plate(W, H)
  film.c.fillStyle = fog
  film.c.fillRect(0, 0, W, H)
  film.c.globalCompositeOperation = 'destination-in'
  film.c.fillStyle = film.grad(112, 369, '#ffffff00', '#ffffff25', '#ffffffc9', '#ffffffff')
  film.c.fillRect(0, 0, W, H)
  c.drawImage(film.canvas, 0, 0)
  c.restore()
  c.globalCompositeOperation = 'destination-in'
  rect(
    0,
    0,
    W,
    H,
    0,
    grad(0, H, '#ffffffff', '#ffffffff', '#ffffffcf', '#ffffff6a', '#ffffff14', '#ffffff00'),
  )
  return canvas
}
