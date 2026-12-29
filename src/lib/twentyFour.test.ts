import { describe, expect, it } from 'vitest'
import {
  checkTwentyFourExpr,
  combineTwentyFourTiles,
  dealTwentyFour,
  formatTwentyFourRank,
  isTwentyFourCards,
  isTwentyFourFaceTile,
  isTwentyFourHardHand,
  isTwentyFourValue,
  listTwentyFourCombos,
  pickTwentyFourFinishCombo,
  presentTwentyFourExpr,
  solveTwentyFour,
  twentyFourTilesFromCards,
} from './twentyFour'

describe('solveTwentyFour', () => {
  it('solves the classic 8 3 3 3 hand', () => {
    const solution = solveTwentyFour([8, 3, 3, 3])
    expect(solution).toBeTruthy()
    expect(checkTwentyFourExpr([8, 3, 3, 3], solution!)).toBe(true)
  })

  it('returns null when 24 is impossible', () => {
    expect(solveTwentyFour([1, 1, 1, 1])).toBeNull()
  })

  it('rejects malformed card lists', () => {
    expect(isTwentyFourCards([1, 2, 3])).toBe(false)
    expect(solveTwentyFour([1, 2, 3, 14])).toBeNull()
  })
})

describe('checkTwentyFourExpr', () => {
  it('accepts a correct expression that uses each card once', () => {
    expect(checkTwentyFourExpr([8, 8, 3, 3], '8/(3-8/3)')).toBe(true)
    expect(checkTwentyFourExpr([6, 6, 6, 6], '6+6+6+6')).toBe(true)
    expect(checkTwentyFourExpr([8, 3, 3, 3], '3×((8+3)-3)')).toBe(true)
  })

  it('rejects wrong totals, leftover cards, and foreign numbers', () => {
    expect(checkTwentyFourExpr([8, 3, 3, 3], '8*3')).toBe(false)
    expect(checkTwentyFourExpr([8, 3, 3, 3], '8+3+3+3')).toBe(false)
    expect(checkTwentyFourExpr([1, 3, 4, 6], '6/(1-3/4)+1')).toBe(false)
    expect(checkTwentyFourExpr([1, 5, 5, 5], '5*(5-1/5)')).toBe(true)
  })
})

describe('dealTwentyFour', () => {
  it('always deals a solvable hand', () => {
    let seed = 7
    const random = () => {
      seed = (seed * 16807) % 2147483647
      return (seed - 1) / 2147483646
    }
    for (let i = 0; i < 12; i++) {
      const deal = dealTwentyFour(random)
      expect(isTwentyFourCards(deal.cards)).toBe(true)
      expect(checkTwentyFourExpr(deal.cards, deal.solution)).toBe(true)
    }
  })

  it('marks classic fraction hands as hard and integer hands as normal', () => {
    expect(isTwentyFourHardHand([5, 5, 5, 1])).toBe(true)
    expect(isTwentyFourHardHand([8, 8, 3, 3])).toBe(true)
    expect(isTwentyFourHardHand([7, 7, 3, 3])).toBe(true)
    expect(isTwentyFourHardHand([8, 3, 3, 3])).toBe(false)
    expect(isTwentyFourHardHand([6, 6, 6, 6])).toBe(false)
    expect(solveTwentyFour([8, 8, 3, 3], { integersOnly: true })).toBeNull()
  })

  it('deals hard hands that are solvable only with fractions', () => {
    let seed = 11
    const random = () => {
      seed = (seed * 16807) % 2147483647
      return (seed - 1) / 2147483646
    }
    for (let i = 0; i < 8; i++) {
      const deal = dealTwentyFour(random, 'hard')
      expect(isTwentyFourCards(deal.cards)).toBe(true)
      expect(checkTwentyFourExpr(deal.cards, deal.solution)).toBe(true)
      expect(isTwentyFourHardHand(deal.cards)).toBe(true)
    }
  })
})

describe('twentyFourTilesFromCards', () => {
  it('maps A J Q K to 1 11 12 13 and gives each card a suit', () => {
    expect(formatTwentyFourRank(1)).toBe('A')
    expect(formatTwentyFourRank(11)).toBe('J')
    expect(formatTwentyFourRank(12)).toBe('Q')
    expect(formatTwentyFourRank(13)).toBe('K')
    const tiles = twentyFourTilesFromCards([1, 11, 12, 13], () => 0)
    expect(tiles.map((tile) => tile.suit).sort()).toEqual(['♣', '♠', '♥', '♦'].sort())
    expect(tiles.every((tile) => isTwentyFourFaceTile(tile))).toBe(true)
  })
})

describe('combineTwentyFourTiles', () => {
  it('builds a running expression from two tiles', () => {
    const tiles = twentyFourTilesFromCards([8, 3, 3, 3])
    const next = combineTwentyFourTiles(tiles[1]!, '÷', tiles[0]!, 'n1')
    expect(next?.expr).toBe('(3÷8)')
    const stacked = listTwentyFourCombos(
      { id: 'a', n: 7, d: 1, expr: '7' },
      { id: 'b', n: -6, d: 1, expr: '(7-13)' },
      'n2',
    )
    const product = stacked.find((c) => c.n === -42 && c.d === 1)
    expect(product?.tile.expr.includes('(7-13)')).toBe(true)
    expect(next?.n).toBe(3)
    expect(next?.d).toBe(8)
  })
})

describe('listTwentyFourCombos', () => {
  it('lists distinct values from stacking two cards', () => {
    const tiles = twentyFourTilesFromCards([8, 3, 3, 3])
    const combos = listTwentyFourCombos(tiles[0]!, tiles[1]!, 'n1')
    const values = combos.map((c) => `${c.n}/${c.d}`)
    expect(values).toContain('11/1')
    expect(values).toContain('5/1')
    expect(values).toContain('24/1')
    expect(values).toContain('8/3')
    expect(combos.some((c) => c.n === 24 && c.d === 1)).toBe(true)
  })
})

describe('pickTwentyFourFinishCombo', () => {
  it('auto-picks the first 24 combo when two tiles remain', () => {
    const tiles = twentyFourTilesFromCards([8, 3, 3, 3])
    const combos = listTwentyFourCombos(tiles[0]!, tiles[1]!, 'n1')
    const picked = pickTwentyFourFinishCombo(2, combos)
    expect(picked).toBeTruthy()
    expect(isTwentyFourValue(picked!.n, picked!.d)).toBe(true)
    expect(picked).toBe(combos.find((c) => isTwentyFourValue(c.n, c.d)))
    expect(picked!.tile.expr.startsWith('(')).toBe(true)
    expect(picked!.tile.expr.endsWith(')')).toBe(true)
  })

  it('keeps the picker when the last stack cannot make 24', () => {
    const combos = listTwentyFourCombos(
      { id: 'a', n: 5, d: 1, expr: '5' },
      { id: 'b', n: 3, d: 1, expr: '3' },
      'n1',
    )
    expect(combos.some((c) => isTwentyFourValue(c.n, c.d))).toBe(false)
    expect(pickTwentyFourFinishCombo(2, combos)).toBeNull()
  })

  it('does not auto-pick on intermediate stacks', () => {
    const tiles = twentyFourTilesFromCards([8, 3, 3, 3])
    const combos = listTwentyFourCombos(tiles[0]!, tiles[1]!, 'n1')
    expect(combos.some((c) => isTwentyFourValue(c.n, c.d))).toBe(true)
    expect(pickTwentyFourFinishCombo(4, combos)).toBeNull()
    expect(pickTwentyFourFinishCombo(3, combos)).toBeNull()
  })
})

describe('presentTwentyFourExpr', () => {
  it('drops parentheses that do not change the result', () => {
    expect(presentTwentyFourExpr('((11+7)+(10-4))')).toBe('11 + 7 + 10 - 4')
    expect(presentTwentyFourExpr('((6+6)+(6+6))')).toBe('6 + 6 + 6 + 6')
    expect(presentTwentyFourExpr('((8-3)-1)')).toBe('8 - 3 - 1')
  })

  it('keeps parentheses that change meaning', () => {
    expect(presentTwentyFourExpr('(8÷(3-8÷3))')).toBe('8 ÷ (3 - 8 ÷ 3)')
    expect(presentTwentyFourExpr('(12-(2×(7-13)))')).toBe('12 - 2 × (7 - 13)')
    expect(presentTwentyFourExpr('(8-(3-1))')).toBe('8 - (3 - 1)')
    expect(presentTwentyFourExpr('((8+10)÷3)')).toBe('(8 + 10) ÷ 3')
  })
})
