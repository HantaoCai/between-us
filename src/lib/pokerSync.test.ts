import { describe, expect, it } from 'vitest'
import { shouldAcceptPokerSnapshot } from './pokerSync'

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
