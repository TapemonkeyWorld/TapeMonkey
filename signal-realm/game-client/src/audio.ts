export type Sound =
  | 'click'
  | 'pulse'
  | 'crit'
  | 'break'
  | 'pickup'
  | 'charge'
  | 'clear'
  | 'defeat'
  | 'rare'
  | 'heart'
  | 'skill'
  | 'egg'

/** All times are AudioContext times. Use a short look-ahead so frame stalls do not smear the beat. */
class SignalAudio {
  private context?: AudioContext
  private fx?: GainNode
  private grit?: AudioBuffer
  private music?: GainNode
  private next = 0
  private tick = 0
  private last = new Map<string, number>()
  private clock?: number
  combat = false
  sfx = localStorage.getItem('sr:fx') !== 'off'
  bgm = localStorage.getItem('sr:music') !== 'off'

  unlock() {
    if (!window.AudioContext) return
    if (!this.context) {
      const a = (this.context = new AudioContext())
      const master = a.createDynamicsCompressor()
      master.threshold.value = -12
      master.ratio.value = 8
      master.connect(a.destination)
      this.fx = a.createGain()
      this.music = a.createGain()
      this.music.connect(master)
      this.fx.connect(master)
      this.updateVolume()
      this.clock = window.setInterval(() => this.sequence(), 60)
    }
    if (this.context.state === 'suspended' && !document.hidden)
      void this.context.resume().catch(() => undefined)
  }
  dispose() {
    window.clearInterval(this.clock)
    this.grit = undefined
    void this.context?.close()
    this.context = undefined
    this.last.clear()
  }
  visibility() {
    if (document.hidden) void this.context?.suspend()
    else if (this.context) this.unlock()
  }
  toggle(key: 'sfx' | 'bgm') {
    this[key] = !this[key]
    localStorage.setItem(key === 'sfx' ? 'sr:fx' : 'sr:music', this[key] ? 'on' : 'off')
    this.updateVolume()
  }
  private updateVolume() {
    if (!this.context) return
    this.music?.gain.setTargetAtTime(this.bgm ? 0.42 : 0, this.context.currentTime, 0.04)
    this.fx?.gain.setTargetAtTime(this.sfx ? 0.77 : 0, this.context.currentTime, 0.02)
  }
  private note(
    hz: number,
    end: number,
    time: number,
    span: number,
    volume: number,
    type: OscillatorType = 'sine',
    music = false,
    attack = 0.005,
  ) {
    const a = this.context!
    const tone = a.createOscillator(),
      gain = a.createGain()
    tone.type = type
    tone.frequency.setValueAtTime(hz, time)
    tone.frequency.exponentialRampToValueAtTime(end, time + span)
    gain.gain.setValueAtTime(0.0001, time)
    gain.gain.exponentialRampToValueAtTime(volume, time + attack)
    gain.gain.exponentialRampToValueAtTime(0.0001, time + span)
    tone.connect(gain).connect(music ? this.music! : this.fx!)
    tone.start(time)
    tone.stop(time + span + 0.01)
  }
  private sequence() {
    const a = this.context
    if (!a || a.state !== 'running' || !this.bgm || document.hidden) return
    if (this.next < a.currentTime) this.next = a.currentTime + 0.015
    while (this.next < a.currentTime + 0.16) {
      const t = this.next,
        fast = this.combat
      const i = this.tick % 16
      const bass = [110, 87.307, 130.813, 98][Math.floor(this.tick / 16) % 4]
      const chord = [bass * 2, bass * 2.5, bass * 3, bass * 3.75]
      if (!i) for (const f of chord) this.note(f, f + 0.6, t, fast ? 1.3 : 4.1, 0.052, 'sine', true, 0.16)
      if (i % 4 === 0 || (fast && i % 8 === 6)) this.note(148, 36, t, 0.29, 0.28, 'sine', true)
      if (i % 8 === 4) this.note(332, 95, t, 0.16, 0.085, 'triangle', true)
      if (fast || i % 2 === 0) {
        this.note(5200, 3720, t, 0.043, 0.014, 'triangle', true)
        const f = bass * (fast ? [1, 1.5, 1, 2][i % 4] : 1)
        this.note(f, f, t, 0.37, 0.1, fast ? 'triangle' : 'sine', true)
      }
      if ((fast ? 0x9edb : 0x4491) & (1 << i)) {
        const f =
          chord[[0, 2, 3, 1, 0, 2, 1, 3][(this.tick + Math.floor(this.tick / 16)) % 8]] *
          (i % 3 === 0 ? 2 : 1)
        this.note(f, f, t, 0.58, 0.075, 'triangle', true, 0.02)
        this.note(f * 1.002, f, t + 0.24, 0.75, 0.025, 'sine', true, 0.025)
      }
      this.tick++
      this.next += 60 / (fast ? 138 : 78) / 4
    }
  }
  /** A very short heel transient and the quieter tail of the sole scraping
   * stone. Time it from the same contact marker that emits the dust. */
  footfall(left: boolean, effort: number) {
    const a = this.context
    if (!a || !this.sfx || !this.fx || a.state !== 'running' || document.hidden) return
    if (!this.grit) {
      this.grit = a.createBuffer(1, Math.ceil(a.sampleRate * 0.14), a.sampleRate)
      const channel = this.grit.getChannelData(0)
      let seed = 913
      for (let i = 0; i < channel.length; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
        channel[i] = seed / 2147483648 - 1
      }
    }
    const when = a.currentTime,
      noise = a.createBufferSource(),
      filter = a.createBiquadFilter(),
      amp = a.createGain()
    const pan = a.createStereoPanner()
    noise.buffer = this.grit
    pan.pan.value = left ? -0.14 : 0.14
    filter.type = 'lowpass'
    filter.frequency.setValueAtTime(this.combat ? 1750 : 2680, when)
    filter.frequency.exponentialRampToValueAtTime(320, when + 0.097)
    amp.gain.setValueAtTime(0.0001, when)
    amp.gain.exponentialRampToValueAtTime(0.047 + 0.046 * effort, when + 0.003)
    amp.gain.exponentialRampToValueAtTime(0.0001, when + 0.118)
    noise.connect(filter).connect(amp).connect(pan).connect(this.fx)
    noise.start(when)
    this.note(left ? 138 : 152, 48, when, 0.111, 0.051 + 0.032 * effort)
  }
  play(id: Sound) {
    const a = this.context
    if (!a || !this.sfx || a.state !== 'running') return
    const now = a.currentTime
    const rate = id === 'heart' ? 1.8 : id === 'charge' ? 1.1 : id === 'pulse' ? 0.095 : 0.07
    if (now - (this.last.get(id) ?? -5) < rate) return
    this.last.set(id, now)
    const n = (
      from: number,
      to: number,
      duration: number,
      amp: number,
      type: OscillatorType = 'sine',
      delay = 0,
    ) => this.note(from, to, now + delay, duration, amp, type)
    switch (id) {
      case 'click':
        n(940, 640, 0.075, 0.09)
        break
      case 'pulse':
        n(860, 95, 0.16, 0.12, 'triangle')
        n(290, 72, 0.14, 0.14)
        break
      case 'crit':
        n(240, 32, 0.37, 0.38)
        n(2080, 180, 0.13, 0.12, 'sawtooth')
        break
      case 'break':
        ;[2800, 2280, 3200, 1070].forEach((f, i) => n(f, f * 0.38, 0.2, 0.08, 'triangle', i * 0.035))
        break
      case 'pickup':
        ;[878, 1320, 1756].forEach((f, i) => n(f, f, 0.23, 0.085, 'sine', i * 0.036))
        break
      case 'charge':
        n(110, 220, 0.88, 0.12)
        n(333, 550, 0.78, 0.08, 'triangle')
        break
      case 'clear':
      case 'rare':
        ;(id === 'rare' ? [440, 554, 660, 880, 1108, 1320, 1760] : [330, 494, 660, 740, 988]).forEach(
          (f, i) => {
            n(f, f, 1.25, 0.16, 'sine', i * 0.075)
            n(f / 2, f / 2, 0.9, 0.07, 'triangle', i * 0.075)
          },
        )
        break
      case 'defeat':
        ;[349, 277, 196].forEach((f, i) => n(f, f * 0.87, 0.53, 0.13, 'triangle', i * 0.19))
        break
      case 'heart':
        n(100, 45, 0.22, 0.23)
        n(87, 49, 0.22, 0.2, 'sine', 0.27)
        break
      case 'skill':
        n(170, 1380, 0.36, 0.14, 'triangle')
        n(150, 80, 0.58, 0.14)
        break
      case 'egg':
        n(237, 95, 0.16, 0.18, 'square')
        n(280, 88, 0.15, 0.13, 'triangle', 0.04)
    }
  }
}
export const audio = new SignalAudio()
