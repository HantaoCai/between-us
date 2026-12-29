import { describe, expect, it } from 'vitest'
import {
  applyMove,
  boardOutcome,
  canMove,
  emptyXiangqiBoard,
  formatMove,
  initialXiangqiBoard,
  playMove,
  undoPlayed,
  isInCheck,
  kingsFace,
  legalMoves,
  legalMovesFrom,
  isMajorHangMisstep,
  moveHangRisk,
  moveLeavesPieceHung,
  moveTradeLoss,
  pieceAttacks,
  quietMoveCount,
  repeatsPosition,
  xiangqiRepeatVerdict,
  XIANGQI_QUIET_DRAW,
  soloUndoSteps,
  threatenedPieces,
  xiangqiIndex,
  xiangqiRecord,
  type XiangqiBoard,
  type XiangqiPiece,
  type XiangqiPlayed,
} from './xiangqi'
import { pickXiangqiMove } from './xiangqiAi'

function put(board: XiangqiBoard, row: number, col: number, piece: XiangqiPiece) {
  board[xiangqiIndex(row, col)] = piece
}

describe('xiangqi opening', () => {
  it('places 32 pieces in the standard start', () => {
    const board = initialXiangqiBoard()
    expect(board.filter(Boolean)).toHaveLength(32)
    expect(board[xiangqiIndex(0, 4)]).toBe('bk')
    expect(board[xiangqiIndex(9, 4)]).toBe('rk')
    expect(board[xiangqiIndex(2, 1)]).toBe('bc')
    expect(board[xiangqiIndex(7, 7)]).toBe('rc')
    expect(board[xiangqiIndex(3, 0)]).toBe('bp')
    expect(board[xiangqiIndex(6, 8)]).toBe('rp')
  })

  it('red has the usual opening moves', () => {
    const board = initialXiangqiBoard()
    const moves = legalMoves(board, 'red')
    expect(moves.length).toBeGreaterThan(30)
    // 炮二平五
    expect(
      canMove(board, 'red', {
        from: xiangqiIndex(7, 7),
        to: xiangqiIndex(7, 4),
      }),
    ).toBe(true)
  })
})

describe('xiangqi piece rules', () => {
  it('blocks the horse when the leg is occupied', () => {
    const board = emptyXiangqiBoard()
    put(board, 9, 4, 'rk')
    put(board, 0, 3, 'bk')
    put(board, 5, 4, 'rn')
    put(board, 4, 4, 'bp')
    const dests = legalMovesFrom(board, 'red', xiangqiIndex(5, 4)).map((m) => m.to)
    expect(dests).not.toContain(xiangqiIndex(3, 3))
    expect(dests).not.toContain(xiangqiIndex(3, 5))
    expect(dests).toContain(xiangqiIndex(4, 2))
  })

  it('blocks the elephant on the eye and forbids crossing the river', () => {
    const board = emptyXiangqiBoard()
    put(board, 9, 4, 'rk')
    put(board, 0, 3, 'bk')
    put(board, 7, 2, 'rb')
    put(board, 6, 3, 'rp')
    const blocked = legalMovesFrom(board, 'red', xiangqiIndex(7, 2)).map((m) => m.to)
    expect(blocked).not.toContain(xiangqiIndex(5, 4))
    expect(blocked).toContain(xiangqiIndex(5, 0))

    const open = emptyXiangqiBoard()
    put(open, 9, 4, 'rk')
    put(open, 0, 3, 'bk')
    put(open, 5, 2, 'rb')
    const dests = legalMovesFrom(open, 'red', xiangqiIndex(5, 2)).map((m) => m.to)
    expect(dests).not.toContain(xiangqiIndex(3, 0))
    expect(dests).not.toContain(xiangqiIndex(3, 4))
    expect(dests).toContain(xiangqiIndex(7, 0))
  })

  it('lets a cannon capture only with exactly one screen', () => {
    const board = emptyXiangqiBoard()
    put(board, 9, 4, 'rk')
    put(board, 0, 3, 'bk')
    put(board, 7, 1, 'rc')
    put(board, 7, 4, 'bp')
    expect(pieceAttacks(board, xiangqiIndex(7, 1), xiangqiIndex(7, 4))).toBe(false)
    put(board, 7, 3, 'rp')
    expect(pieceAttacks(board, xiangqiIndex(7, 1), xiangqiIndex(7, 4))).toBe(true)
    put(board, 7, 2, 'rn')
    expect(pieceAttacks(board, xiangqiIndex(7, 1), xiangqiIndex(7, 4))).toBe(false)
  })

  it('lets a pawn move sideways only after crossing the river', () => {
    const board = emptyXiangqiBoard()
    put(board, 9, 4, 'rk')
    put(board, 0, 3, 'bk')
    put(board, 5, 4, 'rp')
    const before = legalMovesFrom(board, 'red', xiangqiIndex(5, 4)).map((m) => m.to)
    expect(before).toEqual([xiangqiIndex(4, 4)])

    const afterBoard = applyMove(board, {
      from: xiangqiIndex(5, 4),
      to: xiangqiIndex(4, 4),
    })
    const after = legalMovesFrom(afterBoard, 'red', xiangqiIndex(4, 4)).map((m) => m.to)
    expect(after).toContain(xiangqiIndex(4, 3))
    expect(after).toContain(xiangqiIndex(4, 5))
    expect(after).toContain(xiangqiIndex(3, 4))
    expect(after).not.toContain(xiangqiIndex(5, 4))
  })

  it('keeps the king and advisor inside the palace', () => {
    const board = emptyXiangqiBoard()
    put(board, 9, 4, 'rk')
    put(board, 0, 3, 'bk')
    put(board, 9, 3, 'ra')
    const king = legalMovesFrom(board, 'red', xiangqiIndex(9, 4)).map((m) => m.to)
    expect(king).toContain(xiangqiIndex(8, 4))
    expect(king).not.toContain(xiangqiIndex(9, 2))
    const advisor = legalMovesFrom(board, 'red', xiangqiIndex(9, 3)).map((m) => m.to)
    expect(advisor).toEqual([xiangqiIndex(8, 4)])
  })
})

describe('xiangqi check and ending', () => {
  it('forbids a move that leaves the kings facing', () => {
    const board = emptyXiangqiBoard()
    put(board, 9, 4, 'rk')
    put(board, 0, 4, 'bk')
    put(board, 5, 4, 'rr')
    expect(kingsFace(board)).toBe(false)
    expect(
      canMove(board, 'red', {
        from: xiangqiIndex(5, 4),
        to: xiangqiIndex(5, 3),
      }),
    ).toBe(false)
    expect(isInCheck(board, 'red')).toBe(false)
  })

  it('detects checkmate', () => {
    const board = emptyXiangqiBoard()
    put(board, 0, 4, 'bk')
    put(board, 9, 3, 'rk')
    put(board, 0, 8, 'rr')
    put(board, 3, 3, 'rn')
    expect(isInCheck(board, 'black')).toBe(true)
    expect(boardOutcome(board, 'black')).toBe('mate')
  })

  it('detects stalemate as a loss', () => {
    const quiet = emptyXiangqiBoard()
    put(quiet, 0, 4, 'bk')
    put(quiet, 9, 3, 'rk')
    put(quiet, 1, 3, 'rn')
    put(quiet, 1, 5, 'rn')
    put(quiet, 2, 4, 'rp')
    expect(isInCheck(quiet, 'black')).toBe(false)
    expect(legalMoves(quiet, 'black')).toHaveLength(0)
    expect(boardOutcome(quiet, 'black')).toBe('stalemate')
  })

  it('detects a major piece landing on a hung square', () => {
    const board = emptyXiangqiBoard()
    put(board, 0, 4, 'bk')
    put(board, 9, 5, 'rk')
    put(board, 4, 4, 'br')
    put(board, 4, 0, 'rr')
    const move = { from: xiangqiIndex(4, 0), to: xiangqiIndex(4, 2) }
    expect(canMove(board, 'red', move)).toBe(true)
    expect(moveLeavesPieceHung(board, 'red', move)).toBe(true)
    expect(isMajorHangMisstep(board, 'red', move)).toBe(true)
    expect(moveHangRisk(board, 'red', move)).toBe('major')
  })

  it('only warns when the exchange on the target square loses material', () => {
    // 开局炮打马：马炮互兑
    const opening = initialXiangqiBoard()
    const trade = { from: xiangqiIndex(7, 7), to: xiangqiIndex(0, 7) }
    expect(moveLeavesPieceHung(opening, 'red', trade)).toBe(true)
    expect(moveTradeLoss(opening, 'red', trade)).toBe(0)
    expect(isMajorHangMisstep(opening, 'red', trade)).toBe(false)
    expect(moveHangRisk(opening, 'red', trade)).toBe('none')

    // 车吃有根兵：亏子
    const board = emptyXiangqiBoard()
    put(board, 0, 3, 'bk')
    put(board, 9, 5, 'rk')
    put(board, 4, 4, 'bp')
    put(board, 0, 4, 'br')
    put(board, 4, 0, 'rr')
    const bad = { from: xiangqiIndex(4, 0), to: xiangqiIndex(4, 4) }
    expect(moveTradeLoss(board, 'red', bad)).toBe(8)
    expect(moveHangRisk(board, 'red', bad)).toBe('major')

    // 己方车保护下走到对方车的攻击范围：互兑
    put(board, 8, 4, 'rr')
    expect(moveTradeLoss(board, 'red', bad)).toBe(0)
  })

  it('treats pawn hangs as minor risk', () => {
    const board = emptyXiangqiBoard()
    put(board, 0, 4, 'bk')
    put(board, 9, 4, 'rk')
    put(board, 3, 4, 'bp')
    put(board, 5, 4, 'rp')
    const move = { from: xiangqiIndex(5, 4), to: xiangqiIndex(4, 4) }
    expect(canMove(board, 'red', move)).toBe(true)
    expect(moveLeavesPieceHung(board, 'red', move)).toBe(true)
    expect(isMajorHangMisstep(board, 'red', move)).toBe(false)
    expect(moveHangRisk(board, 'red', move)).toBe('minor')
  })

  it('restores the captured piece when undoing a move', () => {
    const board = initialXiangqiBoard()
    const from = xiangqiIndex(7, 7)
    const to = xiangqiIndex(0, 7)
    const played = playMove(board, { from, to })
    expect(played).not.toBeNull()
    expect(played!.played.captured).toBe('bn')
    const restored = undoPlayed(played!.board, played!.played)
    expect(restored[from]).toBe('rc')
    expect(restored[to]).toBe('bn')
  })

  it('rewinds the player move together with the bot reply in solo undo', () => {
    const red: XiangqiPlayed = { from: 58, to: 49, piece: 'rp', captured: null }
    const black: XiangqiPlayed = { from: 19, to: 82, piece: 'bc', captured: 'rn' }
    expect(soloUndoSteps([], 'red')).toBe(0)
    expect(soloUndoSteps([red], 'red')).toBe(1)
    expect(soloUndoSteps([red, black], 'red')).toBe(2)
    expect(soloUndoSteps([red], 'black')).toBe(0)
    expect(soloUndoSteps([red, black], 'black')).toBe(1)
  })

  it('lists the whole game as red and black notation rows', () => {
    let board = initialXiangqiBoard()
    const history: XiangqiPlayed[] = []
    for (const move of [
      { from: xiangqiIndex(7, 7), to: xiangqiIndex(7, 4) },
      { from: xiangqiIndex(0, 7), to: xiangqiIndex(2, 6) },
      { from: xiangqiIndex(9, 7), to: xiangqiIndex(7, 6) },
    ]) {
      const res = playMove(board, move)!
      board = res.board
      history.push(res.played)
    }
    expect(xiangqiRecord(board, history)).toEqual([
      { round: 1, red: '炮二平五', black: '馬8进7' },
      { round: 2, red: '傌二进三', black: null },
    ])
    expect(xiangqiRecord(initialXiangqiBoard(), [])).toEqual([])
  })

  it('finds own pieces inside an enemy attack range', () => {
    const board = emptyXiangqiBoard()
    put(board, 0, 3, 'bk')
    put(board, 9, 5, 'rk')
    put(board, 5, 4, 'bn')
    put(board, 7, 3, 'rr')
    put(board, 7, 0, 'rc')
    const threats = threatenedPieces(board, 'red')
    expect(threats.get(xiangqiIndex(7, 3))).toEqual([xiangqiIndex(5, 4)])
    expect(threats.has(xiangqiIndex(7, 0))).toBe(false)
    put(board, 6, 4, 'rp')
    expect(threatenedPieces(board, 'red').has(xiangqiIndex(7, 3))).toBe(false)
  })

  it('skips rooted pieces that can be recaptured', () => {
    expect(threatenedPieces(initialXiangqiBoard(), 'red').size).toBe(0)
    const board = emptyXiangqiBoard()
    put(board, 0, 3, 'bk')
    put(board, 9, 5, 'rk')
    put(board, 5, 4, 'bn')
    put(board, 7, 3, 'rn')
    expect(threatenedPieces(board, 'red').has(xiangqiIndex(7, 3))).toBe(true)
    put(board, 7, 0, 'rr')
    expect(threatenedPieces(board, 'red').has(xiangqiIndex(7, 3))).toBe(false)
  })

  it('counts moves since the last capture for the 80-move draw', () => {
    const quiet: XiangqiPlayed = { from: 89, to: 80, piece: 'rr', captured: null }
    const capture: XiangqiPlayed = { from: 70, to: 7, piece: 'rc', captured: 'bn' }
    expect(quietMoveCount([])).toBe(0)
    expect(quietMoveCount([quiet, capture])).toBe(0)
    expect(quietMoveCount([capture, ...Array<XiangqiPlayed>(80).fill(quiet)])).toBe(XIANGQI_QUIET_DRAW)
  })

  it('writes JJ-style notation for a cannon shift', () => {
    const board = initialXiangqiBoard()
    expect(
      formatMove(board, {
        from: xiangqiIndex(7, 7),
        to: xiangqiIndex(7, 4),
      }),
    ).toBe('炮二平五')
  })
})

describe('xiangqi repetition', () => {
  function play(spots: Array<[number, number, XiangqiPiece]>, cycle: number[][]) {
    let board = emptyXiangqiBoard()
    for (const [row, col, piece] of spots) put(board, row, col, piece)
    const history: XiangqiPlayed[] = []
    for (let n = 0; n < 8; n++) {
      const [r1, c1, r2, c2] = cycle[n % cycle.length]!
      const move = { from: xiangqiIndex(r1!, c1!), to: xiangqiIndex(r2!, c2!) }
      expect(canMove(board, n % 2 === 0 ? 'red' : 'black', move)).toBe(true)
      expect(repeatsPosition(board, history, move)).toBe(n === 7)
      const res = playMove(board, move)!
      board = res.board
      history.push(res.played)
      if (n < 7) expect(xiangqiRepeatVerdict(board, history)).toBeNull()
    }
    return xiangqiRepeatVerdict(board, history)
  }

  it('rules perpetual check against the checking side', () => {
    const verdict = play(
      [[0, 4, 'bk'], [9, 3, 'rk'], [8, 3, 'ra'], [5, 3, 'rr']],
      [[5, 3, 5, 4], [0, 4, 0, 3], [5, 4, 5, 3], [0, 3, 0, 4]],
    )
    expect(verdict).toEqual({ kind: 'longCheck', loser: 'red' })
  })

  it('rules perpetual chase against the chasing side', () => {
    const verdict = play(
      [[0, 4, 'bk'], [9, 3, 'rk'], [5, 0, 'rr'], [3, 2, 'bn']],
      [[5, 0, 3, 0], [3, 2, 5, 3], [3, 0, 5, 0], [5, 3, 3, 2]],
    )
    expect(verdict).toEqual({ kind: 'longChase', loser: 'red' })
  })

  it('draws a harmless threefold repetition', () => {
    const verdict = play(
      [[0, 4, 'bk'], [9, 3, 'rk'], [9, 0, 'rr']],
      [[9, 0, 8, 0], [0, 4, 1, 4], [8, 0, 9, 0], [1, 4, 0, 4]],
    )
    expect(verdict).toEqual({ kind: 'repeat' })
  })
})

describe('xiangqi ai', () => {
  it('picks a legal opening move quickly', () => {
    const board = initialXiangqiBoard()
    const started = Date.now()
    const move = pickXiangqiMove(board, 'red')
    expect(move).not.toBeNull()
    expect(canMove(board, 'red', move!)).toBe(true)
    expect(Date.now() - started).toBeLessThan(2000)
  })
})
