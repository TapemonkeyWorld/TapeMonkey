// A cycle runs from right strike to right strike. The transfer between the
// two feet is a short double support in a walk, a ballistic arc at a run.
export const support = (run: number) => 0.546 - 0.236 * run
export const reach = (run: number) => 0.72 + run * 0.415
export const stride = (height: number, run: number) => Math.min(2.65, Math.max(1.6, height)) * reach(run)
export function rise(phase: number, run: number) {
  const off = support(run)
  const span = 0.5 - off
  if (span <= 0) return 0
  const t = Math.max(0, (phase - Math.floor(phase * 2) * 0.5 - off) / span)
  return 0.033 * run * (span / 0.19) * 4 * t * (1 - t)
}
