import type { Frame } from '../../shared/battle-types'

type Batch = Pick<Frame, 'tick' | 'events'>
const backlog = new WeakMap<Frame, Batch[]>()

// A socket can deliver several 20 Hz updates between two paints. Preserve the
// short-lived events, never a chain of whole world snapshots. One per stream.
export class CueWindow {
  private batches: Batch[] = []
  private last?: Frame

  push(frame: Frame) {
    const prev = this.last
    if (!prev || prev.zone !== frame.zone || prev.self !== frame.self || frame.tick <= prev.tick)
      this.batches = []
    else this.batches = this.batches.filter((b) => b.tick > frame.tick - 8)
    this.last = frame
    if (frame.events.length) this.batches.push({ tick: frame.tick, events: frame.events })
    backlog.set(frame, this.batches)
    return frame
  }
}

// UI and renderer have different update rates and independent read positions.
export function eventsSince(frame: Frame, prev?: Frame | null) {
  const after =
    prev && prev.zone === frame.zone && prev.self === frame.self && prev.tick <= frame.tick ? prev.tick : -1
  if (after === frame.tick) return []
  if (after === frame.tick - 1) return frame.events
  const batches = backlog.get(frame)
  return batches ? batches.filter((b) => b.tick > after).flatMap((b) => b.events) : frame.events
}
