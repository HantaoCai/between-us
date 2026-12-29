import {
  applyMove,
  pieceSide,
  repeatsPosition,
  undoPlayed,
  xiangqiFoulMove,
  xiangqiRepeatVerdict,
  type XiangqiBoard,
  type XiangqiMove,
  type XiangqiPlayed,
  type XiangqiSide,
} from './xiangqi'
import { pickXiangqiMove } from './xiangqiAi'
import { chooseXiangqiOpening, xiangqiBookMove } from './xiangqiOpening'

export type XiangqiAdviceRequest = {
  id: number
  board: XiangqiBoard
  side: XiangqiSide
  history: readonly XiangqiPlayed[]
}

export type XiangqiAdviceReply = { id: number; move: XiangqiMove | null }

/** 给当前行棋方荐一手，避开长将长捉和重复判和 */
export function xiangqiAdvice({ board, side, history }: Omit<XiangqiAdviceRequest, 'id'>): XiangqiMove | null {
  const started = history.some((m) => pieceSide(m.piece) === side)
  const opening = started
    ? chooseXiangqiOpening('random', side, history, undefined, () => 0)
    : { id: side === 'red' ? 'central' : 'horse', mirror: false }
  return pickXiangqiMove(board, side, {
    timeMs: 1200,
    // 开局阶段按正统布局出子
    book: xiangqiBookMove(board, side, history, opening),
    avoid: (m) => {
      if (xiangqiFoulMove(board, history, m)) return true
      if (!repeatsPosition(board, history, m)) return false
      const piece = board[m.from]!
      const verdict = xiangqiRepeatVerdict(applyMove(board, m), [...history, { ...m, piece, captured: null }])
      return !verdict || verdict.kind === 'repeat' || verdict.loser === pieceSide(piece)
    },
  })
}

/** 从当前局面退回到走完第 count 手时的盘面 */
export function boardAfterMoves(board: XiangqiBoard, history: readonly XiangqiPlayed[], count: number): XiangqiBoard {
  let next = board
  for (let i = history.length - 1; i >= count; i--) next = undoPlayed(next, history[i]!)
  return next
}
