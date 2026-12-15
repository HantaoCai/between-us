/** 在 [0, count) 里抽一格。random 取 [0, 1]。 */
export function pickTonightIndex(count: number, random = Math.random): number {
  if (count <= 1) return 0
  const unit = Math.min(Math.max(random(), 0), 0.999999)
  return Math.floor(unit * count)
}

/** 额外整圈，保证转得够久：4、5 或 6。 */
export function tonightExtraTurns(random = Math.random): number {
  const unit = Math.min(Math.max(random(), 0), 0.999999)
  return 4 + Math.floor(unit * 3)
}

/**
 * 本段要再转多少度，才能让 index 那格的中心停在正上方指针处。
 * 转盘 0° 在正上、顺时针增大，和 conic-gradient 一致。
 */
export function tonightSpinDelta(opts: {
  count: number
  index: number
  prevRotation: number
  extraTurns: number
}): number {
  const turns = Math.max(0, opts.extraTurns)
  if (opts.count <= 0) return turns * 360
  const index = ((opts.index % opts.count) + opts.count) % opts.count
  const slice = 360 / opts.count
  const center = index * slice + slice / 2
  const landing = turns * 360 + (360 - center)
  const mod = ((opts.prevRotation % 360) + 360) % 360
  return landing - mod
}
