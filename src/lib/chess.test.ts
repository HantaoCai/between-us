import { describe, expect, it } from 'vitest'
import { boardAfterMoves, chessAdvice } from './chessAdvice'
import {
  analyzeTargets,
  applyMove,
  boardOutcome,
  canMove,
  emptyChessBoard,
  formatMove,
  freeCaptureTargets,
  initialChessBoard,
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
  quietDrawWarning,
  quietMoveCount,
  repeatsPosition,
  chessFoulMove,
  chessRepeatVerdict,
  CHESS_QUIET_DRAW,
  soloUndoSteps,
  threatenedPieces,
  chessIndex,
  chessRecord,
  type ChessBoard,
  type ChessPiece,
  type ChessPlayed,
} from './chess'
import { pickChessMove } from './chessAi'
import {
  chooseChessOpening,
  CHESS_OPENINGS,
  chessBookMove,
  chessOpeningForSide,
  chessOpeningPlan,
  chessTrickPlayerSide,
} from './chessOpening'
import { parseTrickLine, CHESS_TRICK_LINES, chessTrickBias, chessTrickMove } from './chessTricks'

function put(board: ChessBoard, row: number, col: number, piece: ChessPiece) {
  board[chessIndex(row, col)] = piece
}

describe('chess opening', () => {
  it('places 32 pieces in the standard start', () => {
    const board = initialChessBoard()
    expect(board.filter(Boolean)).toHaveLength(32)
    expect(board[chessIndex(0, 4)]).toBe('bk')
    expect(board[chessIndex(9, 4)]).toBe('rk')
    expect(board[chessIndex(2, 1)]).toBe('bc')
    expect(board[chessIndex(7, 7)]).toBe('rc')
    expect(board[chessIndex(3, 0)]).toBe('bp')
    expect(board[chessIndex(6, 8)]).toBe('rp')
  })

  it('red has the usual opening moves', () => {
    const board = initialChessBoard()
    const moves = legalMoves(board, 'red')
    expect(moves.length).toBeGreaterThan(30)
    // 炮二平五
    expect(
      canMove(board, 'red', {
        from: chessIndex(7, 7),
        to: chessIndex(7, 4),
      }),
    ).toBe(true)
  })
})

describe('chess piece rules', () => {
  it('blocks the horse when the leg is occupied', () => {
    const board = emptyChessBoard()
    put(board, 9, 4, 'rk')
    put(board, 0, 3, 'bk')
    put(board, 5, 4, 'rn')
    put(board, 4, 4, 'bp')
    const dests = legalMovesFrom(board, 'red', chessIndex(5, 4)).map((m) => m.to)
    expect(dests).not.toContain(chessIndex(3, 3))
    expect(dests).not.toContain(chessIndex(3, 5))
    expect(dests).toContain(chessIndex(4, 2))
  })

  it('blocks the elephant on the eye and forbids crossing the river', () => {
    const board = emptyChessBoard()
    put(board, 9, 4, 'rk')
    put(board, 0, 3, 'bk')
    put(board, 7, 2, 'rb')
    put(board, 6, 3, 'rp')
    const blocked = legalMovesFrom(board, 'red', chessIndex(7, 2)).map((m) => m.to)
    expect(blocked).not.toContain(chessIndex(5, 4))
    expect(blocked).toContain(chessIndex(5, 0))

    const open = emptyChessBoard()
    put(open, 9, 4, 'rk')
    put(open, 0, 3, 'bk')
    put(open, 5, 2, 'rb')
    const dests = legalMovesFrom(open, 'red', chessIndex(5, 2)).map((m) => m.to)
    expect(dests).not.toContain(chessIndex(3, 0))
    expect(dests).not.toContain(chessIndex(3, 4))
    expect(dests).toContain(chessIndex(7, 0))
  })

  it('lets a cannon capture only with exactly one screen', () => {
    const board = emptyChessBoard()
    put(board, 9, 4, 'rk')
    put(board, 0, 3, 'bk')
    put(board, 7, 1, 'rc')
    put(board, 7, 4, 'bp')
    expect(pieceAttacks(board, chessIndex(7, 1), chessIndex(7, 4))).toBe(false)
    put(board, 7, 3, 'rp')
    expect(pieceAttacks(board, chessIndex(7, 1), chessIndex(7, 4))).toBe(true)
    put(board, 7, 2, 'rn')
    expect(pieceAttacks(board, chessIndex(7, 1), chessIndex(7, 4))).toBe(false)
  })

  it('lets a pawn move sideways only after crossing the river', () => {
    const board = emptyChessBoard()
    put(board, 9, 4, 'rk')
    put(board, 0, 3, 'bk')
    put(board, 5, 4, 'rp')
    const before = legalMovesFrom(board, 'red', chessIndex(5, 4)).map((m) => m.to)
    expect(before).toEqual([chessIndex(4, 4)])

    const afterBoard = applyMove(board, {
      from: chessIndex(5, 4),
      to: chessIndex(4, 4),
    })
    const after = legalMovesFrom(afterBoard, 'red', chessIndex(4, 4)).map((m) => m.to)
    expect(after).toContain(chessIndex(4, 3))
    expect(after).toContain(chessIndex(4, 5))
    expect(after).toContain(chessIndex(3, 4))
    expect(after).not.toContain(chessIndex(5, 4))
  })

  it('keeps the king and advisor inside the palace', () => {
    const board = emptyChessBoard()
    put(board, 9, 4, 'rk')
    put(board, 0, 3, 'bk')
    put(board, 9, 3, 'ra')
    const king = legalMovesFrom(board, 'red', chessIndex(9, 4)).map((m) => m.to)
    expect(king).toContain(chessIndex(8, 4))
    expect(king).not.toContain(chessIndex(9, 2))
    const advisor = legalMovesFrom(board, 'red', chessIndex(9, 3)).map((m) => m.to)
    expect(advisor).toEqual([chessIndex(8, 4)])
  })
})

describe('chess check and ending', () => {
  it('forbids a move that leaves the kings facing', () => {
    const board = emptyChessBoard()
    put(board, 9, 4, 'rk')
    put(board, 0, 4, 'bk')
    put(board, 5, 4, 'rr')
    expect(kingsFace(board)).toBe(false)
    expect(
      canMove(board, 'red', {
        from: chessIndex(5, 4),
        to: chessIndex(5, 3),
      }),
    ).toBe(false)
    expect(isInCheck(board, 'red')).toBe(false)
  })

  it('detects checkmate', () => {
    const board = emptyChessBoard()
    put(board, 0, 4, 'bk')
    put(board, 9, 3, 'rk')
    put(board, 0, 8, 'rr')
    put(board, 3, 3, 'rn')
    expect(isInCheck(board, 'black')).toBe(true)
    expect(boardOutcome(board, 'black')).toBe('mate')
  })

  it('detects stalemate as a loss', () => {
    const quiet = emptyChessBoard()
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
    const board = emptyChessBoard()
    put(board, 0, 4, 'bk')
    put(board, 9, 5, 'rk')
    put(board, 4, 4, 'br')
    put(board, 4, 0, 'rr')
    const move = { from: chessIndex(4, 0), to: chessIndex(4, 2) }
    expect(canMove(board, 'red', move)).toBe(true)
    expect(moveLeavesPieceHung(board, 'red', move)).toBe(true)
    expect(isMajorHangMisstep(board, 'red', move)).toBe(true)
    expect(moveHangRisk(board, 'red', move)).toBe('major')
  })

  it('only warns when the exchange on the target square loses material', () => {
    // 开局炮打马：马炮互兑
    const opening = initialChessBoard()
    const trade = { from: chessIndex(7, 7), to: chessIndex(0, 7) }
    expect(moveLeavesPieceHung(opening, 'red', trade)).toBe(true)
    expect(moveTradeLoss(opening, 'red', trade)).toBe(0)
    expect(isMajorHangMisstep(opening, 'red', trade)).toBe(false)
    expect(moveHangRisk(opening, 'red', trade)).toBe('none')

    // 车吃有根兵：亏子
    const board = emptyChessBoard()
    put(board, 0, 3, 'bk')
    put(board, 9, 5, 'rk')
    put(board, 4, 4, 'bp')
    put(board, 0, 4, 'br')
    put(board, 4, 0, 'rr')
    const bad = { from: chessIndex(4, 0), to: chessIndex(4, 4) }
    expect(moveTradeLoss(board, 'red', bad)).toBe(8)
    expect(moveHangRisk(board, 'red', bad)).toBe('major')

    // 己方车保护下走到对方车的攻击范围：互兑
    put(board, 8, 4, 'rr')
    expect(moveTradeLoss(board, 'red', bad)).toBe(0)
  })

  it('treats pawn hangs as minor risk', () => {
    const board = emptyChessBoard()
    put(board, 0, 4, 'bk')
    put(board, 9, 4, 'rk')
    put(board, 3, 4, 'bp')
    put(board, 5, 4, 'rp')
    const move = { from: chessIndex(5, 4), to: chessIndex(4, 4) }
    expect(canMove(board, 'red', move)).toBe(true)
    expect(moveLeavesPieceHung(board, 'red', move)).toBe(true)
    expect(isMajorHangMisstep(board, 'red', move)).toBe(false)
    expect(moveHangRisk(board, 'red', move)).toBe('minor')
  })

  it('restores the captured piece when undoing a move', () => {
    const board = initialChessBoard()
    const from = chessIndex(7, 7)
    const to = chessIndex(0, 7)
    const played = playMove(board, { from, to })
    expect(played).not.toBeNull()
    expect(played!.played.captured).toBe('bn')
    const restored = undoPlayed(played!.board, played!.played)
    expect(restored[from]).toBe('rc')
    expect(restored[to]).toBe('bn')
  })

  it('rewinds the player move together with the bot reply in solo undo', () => {
    const red: ChessPlayed = { from: 58, to: 49, piece: 'rp', captured: null }
    const black: ChessPlayed = { from: 19, to: 82, piece: 'bc', captured: 'rn' }
    expect(soloUndoSteps([], 'red')).toBe(0)
    expect(soloUndoSteps([red], 'red')).toBe(1)
    expect(soloUndoSteps([red, black], 'red')).toBe(2)
    expect(soloUndoSteps([red], 'black')).toBe(0)
    expect(soloUndoSteps([red, black], 'black')).toBe(1)
  })

  it('lists the whole game as red and black notation rows', () => {
    let board = initialChessBoard()
    const history: ChessPlayed[] = []
    for (const move of [
      { from: chessIndex(7, 7), to: chessIndex(7, 4) },
      { from: chessIndex(0, 7), to: chessIndex(2, 6) },
      { from: chessIndex(9, 7), to: chessIndex(7, 6) },
    ]) {
      const res = playMove(board, move)!
      board = res.board
      history.push(res.played)
    }
    expect(chessRecord(board, history)).toEqual([
      { round: 1, red: '炮二平五', black: '馬8进7' },
      { round: 2, red: '傌二进三', black: null },
    ])
    expect(chessRecord(initialChessBoard(), [])).toEqual([])
  })

  it('finds own pieces inside an enemy attack range', () => {
    const board = emptyChessBoard()
    put(board, 0, 3, 'bk')
    put(board, 9, 5, 'rk')
    put(board, 5, 4, 'bn')
    put(board, 7, 3, 'rr')
    put(board, 7, 0, 'rc')
    const threats = threatenedPieces(board, 'red')
    expect(threats.get(chessIndex(7, 3))).toEqual([chessIndex(5, 4)])
    expect(threats.has(chessIndex(7, 0))).toBe(false)
    put(board, 6, 4, 'rp')
    expect(threatenedPieces(board, 'red').has(chessIndex(7, 3))).toBe(false)
  })

  it('skips rooted pieces that can be recaptured', () => {
    expect(threatenedPieces(initialChessBoard(), 'red').size).toBe(0)
    const board = emptyChessBoard()
    put(board, 0, 3, 'bk')
    put(board, 9, 5, 'rk')
    put(board, 5, 4, 'bn')
    put(board, 7, 3, 'rn')
    expect(threatenedPieces(board, 'red').has(chessIndex(7, 3))).toBe(true)
    put(board, 7, 0, 'rr')
    expect(threatenedPieces(board, 'red').has(chessIndex(7, 3))).toBe(false)
  })

  it('counts moves since the last capture for the 80-move draw', () => {
    const quiet: ChessPlayed = { from: 89, to: 80, piece: 'rr', captured: null }
    const capture: ChessPlayed = { from: 70, to: 7, piece: 'rc', captured: 'bn' }
    expect(quietMoveCount([])).toBe(0)
    expect(quietMoveCount([quiet, capture])).toBe(0)
    expect(quietMoveCount([capture, ...Array<ChessPlayed>(80).fill(quiet)])).toBe(CHESS_QUIET_DRAW)
    const after = (n: number) => [capture, ...Array<ChessPlayed>(n).fill(quiet)]
    expect(quietDrawWarning(after(59))).toBeNull()
    expect(quietDrawWarning(after(60))).toBe(60)
    expect(quietDrawWarning(after(62))).toBeNull()
    expect(quietDrawWarning(after(70))).toBe(70)
    expect(quietDrawWarning([...after(69), capture])).toBeNull()
  })

  it('writes JJ-style notation for a cannon shift', () => {
    const board = initialChessBoard()
    expect(
      formatMove(board, {
        from: chessIndex(7, 7),
        to: chessIndex(7, 4),
      }),
    ).toBe('炮二平五')
  })
})

describe('chess repetition', () => {
  function play(spots: Array<[number, number, ChessPiece]>, cycle: number[][]) {
    let board = emptyChessBoard()
    for (const [row, col, piece] of spots) put(board, row, col, piece)
    const history: ChessPlayed[] = []
    for (let n = 0; n < 8; n++) {
      const [r1, c1, r2, c2] = cycle[n % cycle.length]!
      const move = { from: chessIndex(r1!, c1!), to: chessIndex(r2!, c2!) }
      expect(canMove(board, n % 2 === 0 ? 'red' : 'black', move)).toBe(true)
      expect(repeatsPosition(board, history, move)).toBe(n === 7)
      const res = playMove(board, move)!
      board = res.board
      history.push(res.played)
      if (n < 7) expect(chessRepeatVerdict(board, history)).toBeNull()
    }
    return chessRepeatVerdict(board, history)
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

  it('forbids the offending side from continuing a perpetual check', () => {
    let board = emptyChessBoard()
    put(board, 0, 4, 'bk')
    put(board, 9, 3, 'rk')
    put(board, 8, 3, 'ra')
    put(board, 5, 3, 'rr')
    const cycle = [[5, 3, 5, 4], [0, 4, 0, 3], [5, 4, 5, 3], [0, 3, 0, 4]]
    const history: ChessPlayed[] = []
    const step = (n: number) => {
      const [r1, c1, r2, c2] = cycle[n % 4]!
      return { from: chessIndex(r1!, c1!), to: chessIndex(r2!, c2!) }
    }
    for (let n = 0; n < 8; n++) {
      const move = step(n)
      // 被将的一方应着不受限
      expect(chessFoulMove(board, history, move)).toBeNull()
      const res = playMove(board, move)!
      board = res.board
      history.push(res.played)
    }
    expect(chessFoulMove(board, history, step(8))).toBe('longCheck')
    expect(chessFoulMove(board, history, { from: chessIndex(5, 3), to: chessIndex(5, 0) })).toBeNull()
  })

  it('forbids the chasing move that would repeat the position a third time', () => {
    let board = emptyChessBoard()
    put(board, 0, 4, 'bk')
    put(board, 9, 3, 'rk')
    put(board, 4, 0, 'rr')
    put(board, 3, 2, 'bn')
    const seq = [[4, 0, 3, 0], [3, 2, 5, 3], [3, 0, 5, 0], [5, 3, 3, 2], [5, 0, 3, 0], [3, 2, 5, 3], [3, 0, 5, 0], [5, 3, 3, 2]]
    const history: ChessPlayed[] = []
    for (const [r1, c1, r2, c2] of seq) {
      const res = playMove(board, { from: chessIndex(r1!, c1!), to: chessIndex(r2!, c2!) })!
      board = res.board
      history.push(res.played)
    }
    const move = { from: chessIndex(5, 0), to: chessIndex(3, 0) }
    expect(chessFoulMove(board, history, move)).toBe('longChase')
  })

  it('draws a harmless threefold repetition', () => {
    const verdict = play(
      [[0, 4, 'bk'], [9, 3, 'rk'], [9, 0, 'rr']],
      [[9, 0, 8, 0], [0, 4, 1, 4], [8, 0, 9, 0], [1, 4, 0, 4]],
    )
    expect(verdict).toEqual({ kind: 'repeat' })
  })
})

describe('chess ai', () => {
  it('picks a legal opening move quickly', () => {
    const board = initialChessBoard()
    const started = Date.now()
    const move = pickChessMove(board, 'red')
    expect(move).not.toBeNull()
    expect(canMove(board, 'red', move!)).toBe(true)
    expect(Date.now() - started).toBeLessThan(2000)
  })

  it('does not open by trading a cannon for a guarded horse', () => {
    const board = initialChessBoard()
    for (const depth of [1, 3, 5]) {
      const move = pickChessMove(board, 'red', { depth })!
      expect(board[move.to]).toBeNull()
    }
  })

  it('takes a free piece and finds a mate in one', () => {
    const free = initialChessBoard()
    free[chessIndex(0, 0)] = null
    put(free, 5, 1, 'br')
    free[chessIndex(6, 2)] = null
    free[chessIndex(7, 1)] = null
    put(free, 5, 0, 'rr')
    free[chessIndex(9, 0)] = null
    expect(pickChessMove(free, 'red', { depth: 3 })).toEqual({
      from: chessIndex(5, 0),
      to: chessIndex(5, 1),
    })

    const mate = emptyChessBoard()
    put(mate, 0, 4, 'bk')
    put(mate, 9, 5, 'rk')
    put(mate, 1, 0, 'rr')
    put(mate, 6, 8, 'rr')
    const move = pickChessMove(mate, 'red', { depth: 3 })!
    expect(boardOutcome(applyMove(mate, move), 'black')).toBe('mate')
  })

  it('follows a sound book move and rejects a losing one', () => {
    const board = initialChessBoard()
    const book = { from: chessIndex(6, 2), to: chessIndex(5, 2) }
    expect(pickChessMove(board, 'red', { book })).toEqual(book)

    const risky = emptyChessBoard()
    put(risky, 0, 3, 'bk')
    put(risky, 9, 4, 'rk')
    put(risky, 5, 0, 'rr')
    put(risky, 2, 4, 'br')
    put(risky, 1, 4, 'bn')
    const bad = { from: chessIndex(5, 0), to: chessIndex(5, 4) }
    expect(pickChessMove(risky, 'red', { book: bad })).not.toEqual(bad)
  })
})

describe('chess opening book', () => {
  it('starts each opening with its signature move', () => {
    const board = initialChessBoard()
    const notes = CHESS_OPENINGS.map((o) => {
      const move = chessBookMove(board, 'red', [], chooseChessOpening(o.id, 'red'))!
      return formatMove(board, move).replace('傌', '马').replace('俥', '车')
    })
    expect(notes).toEqual(CHESS_OPENINGS.map((o) => o.first))
  })

  it('plays the whole plan out for either side', () => {
    for (const o of CHESS_OPENINGS) {
      for (const side of ['red', 'black'] as const) {
        let board = initialChessBoard()
        const history: ChessPlayed[] = []
        const choice = chooseChessOpening(o.id, side)
        if (o.trick) continue
        const steps = 5
        for (let i = 0; i < steps; i++) {
          const move = chessBookMove(board, side, history, choice)
          expect(move, `${o.name} ${side} #${i}`).not.toBeNull()
          const res = playMove(board, move!)!
          board = res.board
          history.push(res.played)
        }
        expect(chessBookMove(board, side, history, choice)).toBeNull()
      }
    }
  })

  it('varies random openings and keeps going with the one in play', () => {
    const a = chooseChessOpening('random', 'red', [], undefined, () => 0)
    const b = chooseChessOpening('random', 'red', [], a.id, () => 0)
    expect(b.id).not.toBe(a.id)
    const board = initialChessBoard()
    const move = chessBookMove(board, 'red', [], a)!
    const played = playMove(board, move)!.played
    expect(chooseChessOpening('random', 'red', [played])).toEqual(a)
  })

  it('keeps trick openings out of the random pool', () => {
    for (let i = 0; i < 20; i++) {
      const { id } = chooseChessOpening('random', 'red', [], undefined, () => i / 20)
      expect(CHESS_OPENINGS.find((o) => o.id === id)?.trick).toBeFalsy()
    }
  })

  it('follows 瞎眼狗 against the pushed pawn even after losing the pawn', () => {
    let board = initialChessBoard()
    const history: ChessPlayed[] = []
    const go = (r1: number, c1: number, r2: number, c2: number) => {
      const res = playMove(board, { from: chessIndex(r1, c1), to: chessIndex(r2, c2) })!
      board = res.board
      history.push(res.played)
    }
    go(6, 6, 5, 6)
    const choice = chooseChessOpening('blindDog', 'black', history)
    const first = chessBookMove(board, 'black', history, choice)!
    expect(formatMove(board, first)).toBe('卒7进1')
    go(3, 6, 4, 6)
    go(5, 6, 4, 6)
    expect(formatMove(board, chessBookMove(board, 'black', history, choice)!)).toBe('象7进5')
  })

  it('plays 铁滑车 despite giving up a horse', () => {
    const board = initialChessBoard()
    const book = chessBookMove(board, 'red', [], chooseChessOpening('ironChariot', 'red'))
    expect(pickChessMove(board, 'red', { book, bookSlack: 700 })).toEqual(book)
  })

  it('leaves the book after a capture', () => {
    const board = initialChessBoard()
    const choice = chooseChessOpening('central', 'red')
    const history: ChessPlayed[] = [{ from: 0, to: 1, piece: 'br', captured: 'rp' }]
    expect(chessBookMove(board, 'red', history, choice)).toBeNull()
  })
})

describe('chess trick lines', () => {
  const replay = (id: string, n: number, withAi: boolean) => {
    const line = CHESS_TRICK_LINES[id]![n]!
    const steps = parseTrickLine(line.moves)
    const history: ChessPlayed[] = []
    let choice = chooseChessOpening(id, line.owner)
    for (const { board, move, side } of steps) {
      if (side === line.owner) {
        choice = chooseChessOpening(id, side, history)
        const plan = chessOpeningPlan(board, side, history, choice)
        const got = withAi ? pickChessMove(board, side, plan) : plan.book
        expect(got && formatMove(board, got), `${id}#${n} ${formatMove(board, move)}`).toBe(formatMove(board, move))
      }
      history.push(playMove(board, move)!.played)
    }
    const last = steps[steps.length - 1]!
    return applyMove(last.board, last.move)
  }

  it('has lines for every trick opening and follows each branch', () => {
    for (const o of CHESS_OPENINGS.filter((x) => x.trick)) {
      const lines = CHESS_TRICK_LINES[o.id]!
      expect(lines.length).toBeGreaterThan(1)
      lines.forEach((_, n) => replay(o.id, n, false))
    }
  })

  it('finishes each main trick when the opponent falls for it', () => {
    for (const id of Object.keys(CHESS_TRICK_LINES)) replay(id, 0, true)
    for (const id of ['ironChariot', 'doubleChariot', 'horseSacrifice', 'stacked']) {
      const { owner, moves } = CHESS_TRICK_LINES[id]![0]!
      const steps = parseTrickLine(moves)
      const last = steps[steps.length - 1]!
      expect(boardOutcome(applyMove(last.board, last.move), owner === 'red' ? 'black' : 'red'), id).toBe('mate')
    }
  })

  it('finds the mirrored branch', () => {
    let board = initialChessBoard()
    const notes = parseTrickLine('车九进一 炮2进7')
    for (const { move } of notes) board = applyMove(board, move)
    expect(formatMove(board, chessTrickMove(board, 'red', 'ironChariot')!)).toBe('炮八平五')
  })

  it('only allows a trick on the side its original line needs', () => {
    for (const o of CHESS_OPENINGS) {
      const need = chessTrickPlayerSide(o.id)
      if (!o.trick) {
        expect(need).toBeNull()
        expect(chessOpeningForSide(o.id, 'black')).toBe(o.id)
        continue
      }
      const owner = CHESS_TRICK_LINES[o.id]![0]!.owner
      expect(CHESS_TRICK_LINES[o.id]!.every((l) => l.owner === owner)).toBe(true)
      expect(need).toBe(owner === 'red' ? 'black' : 'red')
      expect(chessOpeningForSide(o.id, need!)).toBe(o.id)
      expect(chessOpeningForSide(o.id, owner)).toBe('random')
    }
  })

  it('keeps setting up the sacrifice when the opponent deviates', () => {
    const steps = parseTrickLine('炮二平五 炮8平5 马二进三 马8进7 车一进一 车9平8 车一平六 马2进3 车六进七 车8进6')
    const history: ChessPlayed[] = []
    let board = initialChessBoard()
    for (const { move } of steps) {
      const res = playMove(board, move)!
      board = res.board
      history.push(res.played)
    }
    const plan = chessOpeningPlan(
      steps[8]!.board,
      'red',
      history.slice(0, 8),
      chooseChessOpening('horseSacrifice', 'red', history.slice(0, 8)),
    )
    expect(plan.book).toEqual(steps[8]!.move)
    const next = chessOpeningPlan(board, 'red', history, chooseChessOpening('horseSacrifice', 'red', history))
    expect(formatMove(board, pickChessMove(board, 'red', next)!)).toBe('俥九进一')
  })

  it('keeps attacking after the horse is taken even when the original reply is unsafe', () => {
    const steps = parseTrickLine('炮二平五 炮8平5 马二进三 马8进7 车一进一 车9平8 车一平六 马2进3 车六进七 车8进4 车九进一 炮2进7')
    const history = steps.map(({ board, move }) => playMove(board, move)!.played)
    const last = steps[steps.length - 1]!
    const board = applyMove(last.board, last.move)
    const plan = chessOpeningPlan(board, 'red', history, chooseChessOpening('horseSacrifice', 'red', history))
    expect(formatMove(board, pickChessMove(board, 'red', plan)!)).toBe('俥九平六')
  })

  it('still builds the opening shape when the lure is ignored', () => {
    let board = initialChessBoard()
    const history: ChessPlayed[] = []
    for (const { move } of parseTrickLine('车一进一 马8进7')) {
      const res = playMove(board, move)!
      board = res.board
      history.push(res.played)
    }
    const plan = chessOpeningPlan(board, 'red', history, chooseChessOpening('ironChariot', 'red', history))
    expect(formatMove(board, plan.book!)).toBe('炮二平五')
    expect(plan.fallbackBias).toBeTypeOf('function')
  })

  it('biases search toward chasing the invading cannon', () => {
    const steps = parseTrickLine(CHESS_TRICK_LINES.ironChariot![0]!.moves)
    const { board, move } = steps[4]!
    const bias = chessTrickBias(board, 'red', 'ironChariot')
    const top = Math.max(...legalMoves(board, 'red').map(bias))
    expect(top).toBeGreaterThan(0)
    expect(bias(move)).toBe(top)
    const dog = parseTrickLine(CHESS_TRICK_LINES.blindDog![0]!.moves)[7]!
    const dogBias = chessTrickBias(dog.board, 'black', 'blindDog')
    expect(legalMoves(dog.board, 'black').sort((a, b) => dogBias(b) - dogBias(a))[0]).toEqual(dog.move)
  })

  it('gives up the trick after losing too much material', () => {
    const history: ChessPlayed[] = [{ from: 89, to: 80, piece: 'rr', captured: null }]
    const board = initialChessBoard().slice()
    board[80] = 'rr'
    board[89] = null
    board[81] = null
    board[88] = null
    const plan = chessOpeningPlan(board, 'red', history, chooseChessOpening('ironChariot', 'red', history))
    expect(plan.bias).toBeUndefined()
  })
})

describe('沙盘起点与 AI 支招', () => {
  it('能退回棋谱里任意一手之后的盘面', () => {
    const start = initialChessBoard()
    const a = playMove(start, { from: 70, to: 67 })!
    const b = playMove(a.board, { from: 1, to: 20 })!
    const history = [a.played, b.played]
    expect(boardAfterMoves(b.board, history, 0)).toEqual(start)
    expect(boardAfterMoves(b.board, history, 1)).toEqual(a.board)
    expect(boardAfterMoves(b.board, history, 2)).toEqual(b.board)
  })

  it('支招给出当前一方的合法着法', () => {
    const a = playMove(initialChessBoard(), { from: 70, to: 67 })!
    const move = chessAdvice({ board: a.board, side: 'black', history: [a.played] })
    expect(move && canMove(a.board, 'black', move)).toBe(true)
  })
})

describe('进攻无根棋子识别', () => {
  it('区分可白吃的无根敌子与有根敌子', () => {
    const board = emptyChessBoard()
    board[chessIndex(9, 3)] = 'rk'
    board[chessIndex(0, 5)] = 'bk'
    const rook = chessIndex(5, 4)
    const freeHorse = chessIndex(5, 1)
    const guardedPawn = chessIndex(5, 7)
    board[rook] = 'rr'
    board[freeHorse] = 'bn'
    board[guardedPawn] = 'bp'
    // 用黑车保护 guardedPawn
    board[chessIndex(2, 7)] = 'br'

    const free = freeCaptureTargets(board, 'red', rook)
    expect(free.has(freeHorse)).toBe(true)
    expect(free.has(guardedPawn)).toBe(false)

    const analyzed = analyzeTargets(board, 'red', rook)
    expect(analyzed.targets.has(freeHorse)).toBe(true)
    expect(analyzed.targets.has(guardedPawn)).toBe(true)
    expect(analyzed.freeCaptures).toEqual(free)
  })
})
