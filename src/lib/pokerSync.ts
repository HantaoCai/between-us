type Seat = 'her' | 'me'

/**
 * 同步时发现牌面自己走不下去：双方都行动完了却没进下一街，或轮到的人已经没筹码。
 * ok = 不用动；deal = 进下一街；runout = 直接比牌；pass = 把行动权交给对方。
 */
export function stuckPokerFix(state: {
  street: string
  folded?: Seat | null
  toAct: Seat
  stacks: Record<Seat, number>
  betThisRound: Record<Seat, number>
  actedThisStreet?: Record<Seat, boolean>
}): 'ok' | 'runout' | 'deal' | 'pass' {
  if (state.street === 'showdown' || state.folded) return 'ok'
  const acted = state.actedThisStreet ?? { her: false, me: false }
  const herBroke = state.stacks.her <= 0
  const meBroke = state.stacks.me <= 0
  const herBet = state.betThisRound.her
  const meBet = state.betThisRound.me
  const betsMatched =
    herBet === meBet ||
    (herBroke && meBet >= herBet) ||
    (meBroke && herBet >= meBet)
  const bothActed = (acted.her || herBroke) && (acted.me || meBroke)
  if (betsMatched && bothActed) return herBroke || meBroke ? 'runout' : 'deal'
  if (state.stacks[state.toAct] <= 0) {
    const opp: Seat = state.toAct === 'her' ? 'me' : 'her'
    if (state.stacks[opp] <= 0) return 'runout'
    return 'pass'
  }
  return 'ok'
}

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
