/**
 * 客人是否收下房主这包牌面。
 * forcePull：本机刚发过 need-sync，这包是对应的权威回复。
 * 即便 seq / handId 看起来更旧也要收下，否则双方会各等各的、同步永远盖不掉。
 * 平时仍拒绝更旧的 seq，避免 sendReliable 重发把新牌面盖回上一手。
 */
export function shouldAcceptPokerSnapshot(opts: {
  sync: boolean
  forcePull: boolean
  msgHand: number | null
  handId: number
  msgSeq: number | null
  seen: number
}): 'take' | 'drop' {
  if (opts.forcePull) return 'take'
  if (opts.msgHand != null && opts.msgHand < opts.handId) return 'drop'
  const sameHand = opts.msgHand == null || opts.msgHand === opts.handId
  if (opts.sync) {
    if (sameHand && opts.msgSeq != null && opts.msgSeq <= opts.seen) return 'drop'
    return 'take'
  }
  if (opts.msgSeq != null && opts.msgSeq <= opts.seen) return 'drop'
  return 'take'
}
