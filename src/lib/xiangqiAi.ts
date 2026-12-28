import {
  applyMove,
  isInCheck,
  legalMoves,
  otherSide,
  pieceKind,
  pieceSide,
  type XiangqiBoard,
  type XiangqiMove,
  type XiangqiSide,
  xiangqiRowCol,
} from './xiangqi'

const VALUE: Record<string, number> = {
  k: 100_000,
  r: 900,
  c: 450,
  n: 420,
  b: 180,
  a: 180,
  p: 80,
}

const MATE = 900_000
const STALE = 800_000

type SearchBudget = { nodes: number; cap: number }

function material(board: XiangqiBoard, side: XiangqiSide): number {
  let score = 0
  for (let i = 0; i < board.length; i++) {
    const piece = board[i]
    if (!piece) continue
    const kind = pieceKind(piece)
    let value = VALUE[kind] ?? 0
    if (kind === 'p') {
      const { row, col } = xiangqiRowCol(i)
      const crossed = pieceSide(piece) === 'red' ? row <= 4 : row >= 5
      if (crossed) value += 70
      // 过河后靠近中线更有用
      if (crossed) value += 8 - Math.abs(col - 4)
    }
    if (kind === 'n' || kind === 'c') {
      const { col } = xiangqiRowCol(i)
      value += 6 - Math.abs(col - 4)
    }
    score += pieceSide(piece) === side ? value : -value
  }
  return score
}

function evaluate(board: XiangqiBoard, side: XiangqiSide): number {
  let score = material(board, side)
  if (isInCheck(board, side)) score -= 28
  if (isInCheck(board, otherSide(side))) score += 28
  return score
}

function moveOrder(board: XiangqiBoard, moves: XiangqiMove[]): XiangqiMove[] {
  return moves.slice().sort((a, b) => captureScore(board, b) - captureScore(board, a))
}

function captureScore(board: XiangqiBoard, move: XiangqiMove): number {
  const victim = board[move.to]
  if (!victim) return 0
  return (VALUE[pieceKind(victim)] ?? 0) + 20
}

function search(
  board: XiangqiBoard,
  side: XiangqiSide,
  depth: number,
  alpha: number,
  beta: number,
  root: XiangqiSide,
  budget: SearchBudget,
): number {
  budget.nodes += 1
  if (budget.nodes > budget.cap) return evaluate(board, root)

  const moves = legalMoves(board, side)
  if (moves.length === 0) {
    const losing = isInCheck(board, side) ? MATE : STALE
    return side === root ? -losing + (8 - depth) : losing - (8 - depth)
  }
  if (depth <= 0) return evaluate(board, root)

  const ordered = moveOrder(board, moves)
  if (side === root) {
    let best = -Infinity
    for (const move of ordered) {
      const score = search(
        applyMove(board, move),
        otherSide(side),
        depth - 1,
        alpha,
        beta,
        root,
        budget,
      )
      if (score > best) best = score
      if (score > alpha) alpha = score
      if (beta <= alpha) break
    }
    return best
  }

  let best = Infinity
  for (const move of ordered) {
    const score = search(
      applyMove(board, move),
      otherSide(side),
      depth - 1,
      alpha,
      beta,
      root,
      budget,
    )
    if (score < best) best = score
    if (score < beta) beta = score
    if (beta <= alpha) break
  }
  return best
}

/** 本地搜索选一步；没有合法着法时返回 null */
export function pickXiangqiMove(
  board: XiangqiBoard,
  side: XiangqiSide,
  opts?: { depth?: number; nodeCap?: number },
): XiangqiMove | null {
  const moves = legalMoves(board, side)
  if (moves.length === 0) return null
  if (moves.length === 1) return moves[0]!

  const depth = opts?.depth ?? 3
  const budget: SearchBudget = { nodes: 0, cap: opts?.nodeCap ?? 14_000 }
  const ordered = moveOrder(board, moves)
  let best = ordered[0]!
  let bestScore = -Infinity
  let alpha = -Infinity

  for (const move of ordered) {
    const next = applyMove(board, move)
    const score = search(next, otherSide(side), depth - 1, alpha, Infinity, side, budget)
    // 同分时偏向吃子，避免来回空走
    const ranked = score + captureScore(board, move) * 0.01
    if (ranked > bestScore) {
      bestScore = ranked
      best = move
    }
    if (score > alpha) alpha = score
  }
  return best
}
