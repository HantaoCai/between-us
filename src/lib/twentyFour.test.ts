import { describe, expect, it } from 'vitest'
import {
  checkTwentyFourExpr,
  combineTwentyFourTiles,
  dealTwentyFour,
  isTwentyFourCards,
  isTwentyFourValue,
  listTwentyFourCombos,
  pickTwentyFourFinishCombo,
  presentTwentyFourExpr,
  separateTwentyFourStack,
  solveTwentyFour,
  twentyFourTileOverlapRatio,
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

describe('separateTwentyFourStack', () => {
  it('moves two overlapped tiles apart without leaving them stacked', () => {
    const boardW = 360
    const boardH = 400
    const stacked = { x: 40, y: 36 }
    const placed = separateTwentyFourStack(stacked, stacked, boardW, boardH)
    expect(
      twentyFourTileOverlapRatio(placed.a, placed.b, boardW, boardH),
    ).toBe(0)
    expect(placed.a.x).toBeGreaterThanOrEqual(0)
    expect(placed.b.x).toBeGreaterThanOrEqual(0)
    expect(placed.a.y).toBeGreaterThanOrEqual(0)
    expect(placed.b.y).toBeGreaterThanOrEqual(0)
  })

  it('keeps separated tiles inside a short mobile board', () => {
    const boardW = 320
    const boardH = 280
    const placed = separateTwentyFourStack(
      { x: 48, y: 42 },
      { x: 50, y: 44 },
      boardW,
      boardH,
    )
    expect(
      twentyFourTileOverlapRatio(placed.a, placed.b, boardW, boardH),
    ).toBe(0)
    const maxX = 100 - (76 / boardW) * 100
    const maxY = 100 - (96 / boardH) * 100
    for (const spot of [placed.a, placed.b]) {
      expect(spot.x).toBeGreaterThanOrEqual(0)
      expect(spot.y).toBeGreaterThanOrEqual(0)
      expect(spot.x).toBeLessThanOrEqual(maxX + 0.001)
      expect(spot.y).toBeLessThanOrEqual(maxY + 0.001)
    }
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
