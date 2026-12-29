import {
  applyMove,
  pieceSide,
  repeatsPosition,
  undoPlayed,
  chessFoulMove,
  chessRepeatVerdict,
  type ChessBoard,
  type ChessMove,
  type ChessPlayed,
  type ChessSide,
} from './chess'
import { pickChessMove } from './chessAi'
import { chooseChessOpening, chessBookMove } from './chessOpening'

export type ChessAdviceRequest = {
  id: number
  board: ChessBoard
  side: ChessSide
  history: readonly ChessPlayed[]
}

export type ChessAdviceReply = { id: number; move: ChessMove | null }

/** 给当前行棋方荐一手，避开长将长捉和重复判和 */
export function chessAdvice({ board, side, history }: Omit<ChessAdviceRequest, 'id'>): ChessMove | null {
  const started = history.some((m) => pieceSide(m.piece) === side)
  const opening = started
    ? chooseChessOpening('random', side, history, undefined, () => 0)
    : { id: side === 'red' ? 'central' : 'horse', mirror: false }
  return pickChessMove(board, side, {
    timeMs: 1200,
    // 开局阶段按正统布局出子
    book: chessBookMove(board, side, history, opening),
    avoid: (m) => {
      if (chessFoulMove(board, history, m)) return true
      if (!repeatsPosition(board, history, m)) return false
      const piece = board[m.from]!
      const verdict = chessRepeatVerdict(applyMove(board, m), [...history, { ...m, piece, captured: null }])
      return !verdict || verdict.kind === 'repeat' || verdict.loser === pieceSide(piece)
    },
  })
}

/** 从当前局面退回到走完第 count 手时的盘面 */
export function boardAfterMoves(board: ChessBoard, history: readonly ChessPlayed[], count: number): ChessBoard {
  let next = board
  for (let i = history.length - 1; i >= count; i--) next = undoPlayed(next, history[i]!)
  return next
}
