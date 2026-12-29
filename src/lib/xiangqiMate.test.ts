import { describe, expect, it } from 'vitest'
import {
  boardOutcome,
  emptyXiangqiBoard,
  xiangqiIndex,
  XIANGQI_CELLS,
  type XiangqiBoard,
  type XiangqiPiece,
} from './xiangqi'
import { xiangqiMateName } from './xiangqiMate'

type Spot = [number, number, XiangqiPiece]

function setup(pieces: Spot[]): XiangqiBoard {
  const board = emptyXiangqiBoard()
  for (const [row, col, piece] of pieces) board[xiangqiIndex(row, col)] = piece
  return board
}

function mirror(board: XiangqiBoard): XiangqiBoard {
  const next = emptyXiangqiBoard()
  board.forEach((piece, at) => {
    if (!piece) return
    next[XIANGQI_CELLS - 1 - at] = `${piece[0] === 'r' ? 'b' : 'r'}${piece[1]}` as XiangqiPiece
  })
  return next
}

const CASES: Array<[string, Spot[]]> = [
  ['双将', [[0, 4, 'bk'], [9, 3, 'rk'], [0, 0, 'rr'], [5, 4, 'rr']]],
  ['马后炮', [[0, 4, 'bk'], [9, 3, 'rk'], [2, 4, 'rn'], [4, 4, 'rc']]],
  ['重炮', [[0, 4, 'bk'], [9, 3, 'rk'], [0, 3, 'ba'], [0, 5, 'ba'], [3, 4, 'rc'], [5, 4, 'rc']]],
  ['双车错', [[0, 4, 'bk'], [9, 3, 'rk'], [1, 0, 'rr'], [0, 8, 'rr']]],
  ['双马饮泉', [[0, 4, 'bk'], [9, 3, 'rk'], [0, 3, 'ba'], [0, 5, 'ba'], [1, 2, 'rn'], [3, 3, 'rn']]],
  ['卧槽马', [[0, 4, 'bk'], [9, 3, 'rk'], [0, 3, 'ba'], [0, 5, 'ba'], [1, 2, 'rn'], [1, 8, 'rr']]],
]

describe('xiangqi mate names', () => {
  for (const [name, spots] of CASES) {
    it(`names ${name} for both sides`, () => {
      const board = setup(spots)
      expect(boardOutcome(board, 'black')).toBe('mate')
      expect(xiangqiMateName(board, 'red')).toBe(name)
      const flipped = mirror(board)
      expect(boardOutcome(flipped, 'red')).toBe('mate')
      expect(xiangqiMateName(flipped, 'black')).toBe(name)
    })
  }
})
