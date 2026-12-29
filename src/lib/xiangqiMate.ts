import {
  kingsFace,
  otherSide,
  pieceAttacks,
  pieceKind,
  pieceSide,
  sideCode,
  xiangqiIndex,
  xiangqiRowCol,
  type XiangqiBoard,
  type XiangqiKind,
  type XiangqiSide,
} from './xiangqi'

type Attacker = { at: number; kind: XiangqiKind; depth: number; col: number }

const SINGLE_MATE: Partial<Record<XiangqiKind, string>> = {
  r: '单车绝杀',
  c: '单炮绝杀',
  n: '单马绝杀',
  p: '小兵绝杀',
}

/** 识别将死局面的杀招名；winnerSide 是将死对方的一方 */
export function xiangqiMateName(board: XiangqiBoard, winnerSide: XiangqiSide): string {
  const loser = otherSide(winnerSide)
  const king = board.indexOf(`${sideCode(loser)}k`)
  const ownKing = board.indexOf(`${sideCode(winnerSide)}k`)
  if (king < 0) return '绝杀'
  const k = xiangqiRowCol(king)
  // depth：从被将死一方的底线往外数，底线为 0
  const depthOf = (row: number) => (loser === 'black' ? row : 9 - row)
  const rowOf = (depth: number) => (loser === 'black' ? depth : 9 - depth)
  const kd = depthOf(k.row)

  const attackers: Attacker[] = []
  board.forEach((piece, at) => {
    if (!piece || pieceSide(piece) !== winnerSide) return
    const { row, col } = xiangqiRowCol(at)
    attackers.push({ at, kind: pieceKind(piece), depth: depthOf(row), col })
  })

  const checkers = attackers.filter((a) => pieceAttacks(board, a.at, king))
  if (checkers.length > 1) return '双将'
  const checker = checkers[0]
  if (!checker) return '对面笑'

  const escapes: number[] = []
  for (const [dd, dc] of [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ]) {
    const d = kd + dd
    const c = k.col + dc
    if (d >= 0 && d <= 2 && c >= 3 && c <= 5) escapes.push(xiangqiIndex(rowOf(d), c))
  }
  const isLoserPiece = (at: number) => {
    const piece = board[at]
    return !!piece && pieceSide(piece) === loser
  }
  const openEscapes = escapes.filter((at) => !isLoserPiece(at))

  /** 对方将挪到 to 后，a 是否打得到 */
  const covers = (a: Attacker, to: number) => {
    if (a.at === to || isLoserPiece(to)) return false
    const next = board.slice()
    next[to] = board[king]
    next[king] = null
    return pieceAttacks(next, a.at, to)
  }
  const defendsChecker = (a: Attacker) => pieceAttacks(board, a.at, checker.at)
  const helpers = attackers.filter(
    (a) =>
      a.at !== checker.at &&
      a.kind !== 'k' &&
      (defendsChecker(a) || openEscapes.some((to) => covers(a, to))),
  )
  const helper = (kind: XiangqiKind) => helpers.find((a) => a.kind === kind)

  let screen = -1
  if (checker.kind === 'c') {
    const c = xiangqiRowCol(checker.at)
    const dr = Math.sign(k.row - c.row)
    const dc = Math.sign(k.col - c.col)
    for (let r = c.row + dr, col = c.col + dc; r !== k.row || col !== k.col; r += dr, col += dc) {
      const at = xiangqiIndex(r, col)
      if (board[at]) screen = at
    }
  }
  const screenKind = screen >= 0 && !isLoserPiece(screen) ? pieceKind(board[screen]!) : null
  const smothered = escapes.length > 0 && openEscapes.length === 0

  if (checker.kind === 'c' && screenKind === 'n') return '马后炮'
  if (checker.kind === 'c' && screenKind === 'c') return '重炮'
  if (checker.kind === 'r' && helper('r')) return '双车错'
  if (checker.kind === 'n' && helper('n')) return '双马饮泉'

  const pawns = attackers.filter(
    (a) => a.kind === 'p' && a.depth <= 2 && a.col >= 2 && a.col <= 6,
  )
  if (checker.kind === 'p' && pawns.length >= 3) return '三进兵'
  if (
    checker.kind === 'p' &&
    checker.col !== k.col &&
    pawns.some((p) => Math.sign(p.col - k.col) === -Math.sign(checker.col - k.col))
  ) {
    return '二鬼拍门'
  }

  if (
    (checker.kind === 'r' || checker.kind === 'p') &&
    checker.col === k.col &&
    kd === 0 &&
    attackers.some((a) => a.kind === 'c' && a.col === 4 && a.depth >= 2) &&
    // 中炮牵制对方中路士象
    centerDefenderPinned(board, loser, rowOf)
  ) {
    return '铁门栓'
  }

  if (checker.kind === 'c' && smothered) return '闷宫'

  if (checker.kind === 'r' && ownKing >= 0) {
    const moon = helpers.find(
      (a) => a.kind === 'c' && a.depth === 0 && a.col === xiangqiRowCol(ownKing).col,
    )
    if (moon) return '海底捞月'
  }

  if (checker.kind === 'r' && checker.depth === 1 && checker.col === 4 && kd === 0) {
    return '大刀剜心'
  }

  if (checker.kind === 'n') {
    if (checker.depth === 1 && (checker.col === 2 || checker.col === 6)) return '卧槽马'
    if (checker.depth === 2 && (checker.col === 3 || checker.col === 5)) return '挂角马'
    if (checker.depth === 2 && (checker.col === 2 || checker.col === 6)) return '钓鱼马'
    if (checker.depth === 3) return '高钓马'
  }

  if (smothered) return '闷杀'

  if (checker.kind === 'c') {
    const other = attackers.find((a) => a.kind === 'c' && a.at !== checker.at)
    if (other && helper('c') && [checker, other].some((a) => a.depth === 0)) return '天地炮'
    if (checker.col === 4 && k.col === 4) return '当头炮'
  }

  if (ownKing >= 0) {
    const faceBlocks = openEscapes.some((to) => {
      const next = board.slice()
      next[to] = board[king]
      next[king] = null
      return to !== ownKing && kingsFace(next)
    })
    if (faceBlocks) return '白脸将'
  }

  const pair = (x: XiangqiKind, y: XiangqiKind) =>
    (checker.kind === x && !!helper(y)) || (checker.kind === y && !!helper(x))
  if (pair('r', 'c')) {
    const cannons = attackers.filter((a) => a.kind === 'c').length
    return cannons > 1 ? '夹车炮' : '车炮联杀'
  }
  if (pair('r', 'n')) return '车马联杀'
  if (pair('n', 'c')) return '马炮联杀'
  const pawn = winnerSide === 'red' ? '兵' : '卒'
  if (pair('r', 'p')) return `车${pawn}联杀`
  if (pair('n', 'p')) return `马${pawn}联杀`
  if (pair('c', 'p')) return `炮${pawn}联杀`

  if (checker.kind === 'p' && winnerSide === 'black') return '小卒绝杀'
  return SINGLE_MATE[checker.kind] ?? '绝杀'
}

function centerDefenderPinned(
  board: XiangqiBoard,
  loser: XiangqiSide,
  rowOf: (depth: number) => number,
): boolean {
  for (const depth of [1, 2]) {
    const piece = board[xiangqiIndex(rowOf(depth), 4)]
    if (piece && pieceSide(piece) === loser) {
      const kind = pieceKind(piece)
      if (kind === 'a' || kind === 'b') return true
    }
  }
  return false
}
