import { describe, expect, it } from 'vitest'
import { shouldAcceptPokerSnapshot, stuckPokerFix } from './pokerSync'

describe('shouldAcceptPokerSnapshot', () => {
  it('drops an older seq on the same hand', () => {
    expect(
      shouldAcceptPokerSnapshot({
        sync: true,
        forcePull: false,
        msgHand: 4,
        handId: 4,
        msgSeq: 8,
        seen: 8,
      }),
    ).toBe('drop')
  })

  it('takes a newer seq', () => {
    expect(
      shouldAcceptPokerSnapshot({
        sync: false,
        forcePull: false,
        msgHand: 4,
        handId: 4,
        msgSeq: 9,
        seen: 8,
      }),
    ).toBe('take')
  })

  it('drops a stale hand without an explicit pull', () => {
    expect(
      shouldAcceptPokerSnapshot({
        sync: true,
        forcePull: false,
        msgHand: 3,
        handId: 5,
        msgSeq: 20,
        seen: 4,
      }),
    ).toBe('drop')
  })

  it('leaves a normal turn alone', () => {
    expect(
      stuckPokerFix({
        street: 'preflop',
        toAct: 'her',
        stacks: { her: 90, me: 80 },
        betThisRound: { her: 10, me: 20 },
        actedThisStreet: { her: false, me: false },
      }),
    ).toBe('ok')
  })

  it('deals the next street once both have acted and bets match', () => {
    expect(
      stuckPokerFix({
        street: 'flop',
        toAct: 'me',
        stacks: { her: 80, me: 80 },
        betThisRound: { her: 0, me: 0 },
        actedThisStreet: { her: true, me: true },
      }),
    ).toBe('deal')
  })

  it('passes the turn when the actor is already all-in', () => {
    expect(
      stuckPokerFix({
        street: 'turn',
        toAct: 'her',
        stacks: { her: 0, me: 40 },
        betThisRound: { her: 20, me: 0 },
        actedThisStreet: { her: true, me: false },
      }),
    ).toBe('pass')
  })

  it('force-pull accepts the host snapshot even if seq and hand look old', () => {
    expect(
      shouldAcceptPokerSnapshot({
        sync: true,
        forcePull: true,
        msgHand: 3,
        handId: 5,
        msgSeq: 4,
        seen: 20,
      }),
    ).toBe('take')
  })
})
