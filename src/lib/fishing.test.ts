import { describe, expect, it } from 'vitest'
import {
  applyFishingCatch,
  applyFishingDiscard,
  applyFishingResign,
  canFishingCatch,
  dealFishing,
  fishingFreshDeck,
  fishingRankValue,
  fishingScore,
  FISHING_HAND,
  FISHING_TABLE,
  listFishingCatches,
  pickFishingMove,
  type FishingCard,
  type FishingState,
} from './fishing'

function card(rank: FishingCard['rank'], suit: FishingCard['suit']): FishingCard {
  return { rank, suit }
}

function stacked(partial: Partial<FishingState> & Pick<FishingState, 'hands' | 'table'>): FishingState {
  return {
    deck: partial.deck ?? [],
    hands: partial.hands,
    table: partial.table,
    caught: partial.caught ?? { her: [], me: [] },
    turn: partial.turn ?? 'me',
    first: partial.first ?? 'me',
    winner: null,
    draw: false,
    resignedBy: null,
    last: null,
  }
}

describe('fishing ranks', () => {
  it('counts A as 1 and K as 13', () => {
    expect(fishingRankValue(card('A', '♠'))).toBe(1)
    expect(fishingRankValue(card('J', '♥'))).toBe(11)
    expect(fishingRankValue(card('Q', '♦'))).toBe(12)
    expect(fishingRankValue(card('K', '♣'))).toBe(13)
  })

  it('pairs to 14', () => {
    expect(canFishingCatch([card('A', '♠')], card('K', '♥'))).toBe(true)
    expect(canFishingCatch([card('7', '♠')], card('7', '♥'))).toBe(true)
    expect(canFishingCatch([card('2', '♠'), card('3', '♥')], card('9', '♣'))).toBe(true)
    expect(canFishingCatch([card('K', '♠')], card('K', '♥'))).toBe(false)
  })
})

describe('dealFishing', () => {
  it('deals 3 each, 4 on the table, 42 left', () => {
    const state = dealFishing('me', () => 0.3)
    expect(state.hands.me).toHaveLength(FISHING_HAND)
    expect(state.hands.her).toHaveLength(FISHING_HAND)
    expect(state.table).toHaveLength(FISHING_TABLE)
    expect(state.deck).toHaveLength(52 - FISHING_HAND * 2 - FISHING_TABLE)
    expect(state.turn).toBe('me')
    const ids = [
      ...state.deck,
      ...state.hands.me,
      ...state.hands.her,
      ...state.table,
    ].map((c) => `${c.rank}${c.suit}`)
    expect(new Set(ids).size).toBe(52)
    expect(fishingFreshDeck()).toHaveLength(52)
  })
})

describe('applyFishingCatch', () => {
  it('takes matching cards, scores by suit, then refills', () => {
    const state = stacked({
      hands: {
        me: [card('A', '♠'), card('5', '♣'), card('9', '♦')],
        her: [card('2', '♥'), card('3', '♥'), card('4', '♥')],
      },
      table: [card('K', '♠'), card('8', '♣'), card('6', '♦'), card('Q', '♥')],
      deck: [card('J', '♣'), card('10', '♠')],
    })
    const next = applyFishingCatch(state, 'me', [card('A', '♠')], card('K', '♠'))
    expect(next).toBeTruthy()
    expect(next!.caught.me.map((c) => `${c.rank}${c.suit}`).sort()).toEqual(['A♠', 'K♠'])
    expect(fishingScore(next!.caught.me)).toBe(8)
    expect(next!.hands.me).toHaveLength(3)
    expect(next!.table).toHaveLength(4)
    expect(next!.turn).toBe('her')
  })

  it('allows several hand cards plus one table card', () => {
    const state = stacked({
      hands: {
        me: [card('2', '♣'), card('3', '♣'), card('8', '♥')],
        her: [card('A', '♦')],
      },
      table: [card('9', '♠')],
    })
    const next = applyFishingCatch(
      state,
      'me',
      [card('2', '♣'), card('3', '♣')],
      card('9', '♠'),
    )
    expect(next).toBeTruthy()
    expect(next!.caught.me).toHaveLength(3)
    expect(fishingScore(next!.caught.me)).toBe(1 + 1 + 4)
  })

  it('rejects a sum that is not 14', () => {
    const state = stacked({
      hands: { me: [card('5', '♠')], her: [card('2', '♥')] },
      table: [card('6', '♥')],
    })
    expect(applyFishingCatch(state, 'me', [card('5', '♠')], card('6', '♥'))).toBeNull()
  })
})

describe('applyFishingDiscard', () => {
  it('puts one hand card on the table and draws back to 3', () => {
    const state = stacked({
      hands: {
        me: [card('5', '♠'), card('6', '♥'), card('8', '♣')],
        her: [card('A', '♦')],
      },
      table: [card('K', '♣')],
      deck: [card('2', '♦')],
    })
    const next = applyFishingDiscard(state, 'me', card('5', '♠'))
    expect(next).toBeTruthy()
    expect(next!.table.map((c) => `${c.rank}${c.suit}`)).toEqual(['K♣', '5♠'])
    expect(next!.hands.me.map((c) => `${c.rank}${c.suit}`).sort()).toEqual([
      '2♦',
      '6♥',
      '8♣',
    ])
    expect(next!.turn).toBe('her')
  })
})

describe('endgame', () => {
  it('finishes when both hands are empty and scores the winner', () => {
    const state = stacked({
      hands: { me: [card('7', '♠')], her: [] },
      table: [card('7', '♥')],
      caught: { me: [card('A', '♣')], her: [card('K', '♣')] },
    })
    const next = applyFishingCatch(state, 'me', [card('7', '♠')], card('7', '♥'))
    expect(next).toBeTruthy()
    expect(next!.hands.me).toHaveLength(0)
    expect(next!.winner).toBe('me')
    expect(next!.resignedBy).toBeNull()
    expect(fishingScore(next!.caught.me)).toBe(4 + 3 + 1)
  })

  it('lets the other player continue if one hand is empty', () => {
    const state = stacked({
      hands: { me: [card('4', '♣')], her: [card('9', '♦'), card('2', '♠')] },
      table: [card('K', '♠')],
    })
    const next = applyFishingDiscard(state, 'me', card('4', '♣'))
    expect(next!.turn).toBe('her')
    const afterHer = applyFishingDiscard(next!, 'her', card('9', '♦'))
    expect(afterHer!.turn).toBe('her')
  })

  it('records who resigned', () => {
    const state = stacked({
      hands: { me: [card('4', '♣')], her: [card('9', '♦')] },
      table: [card('K', '♠')],
    })
    const next = applyFishingResign(state, 'me')
    expect(next!.winner).toBe('her')
    expect(next!.resignedBy).toBe('me')
  })
})

describe('pickFishingMove', () => {
  it('catches when a 14 is available', () => {
    const state = stacked({
      hands: { me: [card('A', '♠'), card('5', '♣')], her: [] },
      table: [card('K', '♥'), card('8', '♦')],
    })
    const move = pickFishingMove(state, 'me')
    expect(move?.kind).toBe('catch')
    if (move?.kind === 'catch') {
      expect(canFishingCatch(move.hand, move.table)).toBe(true)
    }
    expect(listFishingCatches(state.hands.me, state.table).length).toBeGreaterThan(0)
  })
})
