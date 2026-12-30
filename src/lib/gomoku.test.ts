import { describe, expect, it } from 'vitest'
import {
  canPlace,
  emptyGomokuBoard,
  findRunMarks,
  getBlackForbiddenKind,
  gomokuIndex,
  type GomokuBoard,
  type Stone,
} from './gomoku'

function place(board: GomokuBoard, cells: Array<[number, number]>, stone: Stone) {
  for (const [r, c] of cells) board[gomokuIndex(r, c)] = stone
}

describe('findRunMarks three', () => {
  it('marks live three .XXX.', () => {
    const board = emptyGomokuBoard()
    place(board, [
      [7, 5],
      [7, 6],
      [7, 7],
    ], 'white')
    const marks = findRunMarks(board, 'white')
    expect([...marks.three].sort()).toEqual(
      [gomokuIndex(7, 5), gomokuIndex(7, 6), gomokuIndex(7, 7)].sort(),
    )
  })

  it('does not mark blocked three OXXX.', () => {
    const board = emptyGomokuBoard()
    place(board, [[7, 4]], 'black')
    place(board, [
      [7, 5],
      [7, 6],
      [7, 7],
    ], 'white')
    const marks = findRunMarks(board, 'white')
    expect(marks.three.size).toBe(0)
  })

  it('marks live jump three .XX.X.', () => {
    const board = emptyGomokuBoard()
    place(board, [
      [7, 5],
      [7, 6],
      [7, 8],
    ], 'white')
    const marks = findRunMarks(board, 'white')
    expect([...marks.three].sort()).toEqual(
      [gomokuIndex(7, 5), gomokuIndex(7, 6), gomokuIndex(7, 8)].sort(),
    )
  })

  it('does not mark blocked jump three OXX.X.', () => {
    const board = emptyGomokuBoard()
    place(board, [[7, 4]], 'black')
    place(board, [
      [7, 5],
      [7, 6],
      [7, 8],
    ], 'white')
    const marks = findRunMarks(board, 'white')
    expect(marks.three.size).toBe(0)
  })
})

describe('renju black forbidden rules', () => {
  it('blocks double-three with blocked three + live three + jump live three', () => {
    const board = emptyGomokuBoard()
    // 横线有阻碍眠三: (7,4)=white, (7,5)=black, (7,6)=black
    place(board, [[7, 4]], 'white')
    place(board, [[7, 5], [7, 6]], 'black')
    // 竖线连活三: (6,7), (8,7)
    place(board, [[6, 7], [8, 7]], 'black')
    // 斜线跳活三: (5,5), (8,8) -> 落 (7,7) 成 . X . [X] X .
    place(board, [[5, 5], [8, 8]], 'black')

    expect(getBlackForbiddenKind(board, 7, 7, true)).toBe('double-three')
    expect(canPlace(board, 7, 7, 'black', true).ok).toBe(false)
  })

  it('blocks same-line double-four (X.X[X]X.X)', () => {
    const board = emptyGomokuBoard()
    place(board, [
      [7, 4],
      [7, 6],
      [7, 8],
      [7, 10],
    ], 'black')

    expect(getBlackForbiddenKind(board, 7, 7, true)).toBe('double-four')
    expect(canPlace(board, 7, 7, 'black', true).ok).toBe(false)
  })

  it('does not treat overline-tainted jump three as live three (false live three)', () => {
    const board = emptyGomokuBoard()
    // 横线: col 4=black, col 5=., col 7=[X], col 8=., col 9=black, col 10=black
    // 填 col 8 成 7..10 四连时，左端 col 6 一旦填上会连上 col 4? 不，用 col 5=black:
    // col 5=black, col 6=., col 7=[X], col 8=., col 9=black, col 10=black -> 填 col 8 后填左端 col 6 变 5..10 六连长连禁手！
    place(board, [
      [7, 5],
      [7, 9],
      [7, 10],
      [6, 7],
      [8, 7],
    ], 'black')

    expect(getBlackForbiddenKind(board, 7, 7, true)).toBeNull()
    expect(canPlace(board, 7, 7, 'black', true).ok).toBe(true)
  })
})
