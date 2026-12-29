export const XIANGQI_COLS = 9
export const XIANGQI_ROWS = 10
export const XIANGQI_CELLS = XIANGQI_COLS * XIANGQI_ROWS

export type XiangqiSide = 'red' | 'black'
export type XiangqiKind = 'k' | 'a' | 'b' | 'n' | 'r' | 'c' | 'p'
/** 红方 r 开头，黑方 b 开头，如 rk 帅、bc 炮 */
export type XiangqiPiece = `${'r' | 'b'}${XiangqiKind}`
export type XiangqiBoard = Array<XiangqiPiece | null>

export type XiangqiMove = { from: number; to: number }

export type XiangqiPlayed = XiangqiMove & {
  piece: XiangqiPiece
  captured: XiangqiPiece | null
}

export type XiangqiOutcome = 'check' | 'mate' | 'stalemate' | null

const KINDS = new Set<XiangqiKind>(['k', 'a', 'b', 'n', 'r', 'c', 'p'])

export const PIECE_LABEL: Record<XiangqiPiece, string> = {
  rk: '帥',
  ra: '仕',
  rb: '相',
  rn: '傌',
  rr: '俥',
  rc: '炮',
  rp: '兵',
  bk: '將',
  ba: '士',
  bb: '象',
  bn: '馬',
  br: '車',
  bc: '砲',
  bp: '卒',
}

const RED_NUM = ['九', '八', '七', '六', '五', '四', '三', '二', '一'] as const
const BLACK_NUM = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const

export function xiangqiIndex(row: number, col: number): number {
  return row * XIANGQI_COLS + col
}

export function xiangqiRowCol(index: number): { row: number; col: number } {
  return { row: Math.floor(index / XIANGQI_COLS), col: index % XIANGQI_COLS }
}

export function inXiangqiBounds(row: number, col: number): boolean {
  return row >= 0 && row < XIANGQI_ROWS && col >= 0 && col < XIANGQI_COLS
}

export function isXiangqiPiece(value: unknown): value is XiangqiPiece {
  if (typeof value !== 'string' || value.length !== 2) return false
  const side = value[0]
  const kind = value[1] as XiangqiKind
  return (side === 'r' || side === 'b') && KINDS.has(kind)
}

export function pieceSide(piece: XiangqiPiece): XiangqiSide {
  return piece[0] === 'r' ? 'red' : 'black'
}

export function pieceKind(piece: XiangqiPiece): XiangqiKind {
  return piece[1] as XiangqiKind
}

export function otherSide(side: XiangqiSide): XiangqiSide {
  return side === 'red' ? 'black' : 'red'
}

export function sideCode(side: XiangqiSide): 'r' | 'b' {
  return side === 'red' ? 'r' : 'b'
}

export function emptyXiangqiBoard(): XiangqiBoard {
  return Array.from({ length: XIANGQI_CELLS }, () => null)
}

/** 红在下、黑在上的标准开局 */
export function initialXiangqiBoard(): XiangqiBoard {
  const board = emptyXiangqiBoard()
  const back: XiangqiKind[] = ['r', 'n', 'b', 'a', 'k', 'a', 'b', 'n', 'r']
  for (let col = 0; col < XIANGQI_COLS; col++) {
    board[xiangqiIndex(0, col)] = `b${back[col]}`
    board[xiangqiIndex(9, col)] = `r${back[col]}`
  }
  board[xiangqiIndex(2, 1)] = 'bc'
  board[xiangqiIndex(2, 7)] = 'bc'
  board[xiangqiIndex(7, 1)] = 'rc'
  board[xiangqiIndex(7, 7)] = 'rc'
  for (const col of [0, 2, 4, 6, 8]) {
    board[xiangqiIndex(3, col)] = 'bp'
    board[xiangqiIndex(6, col)] = 'rp'
  }
  return board
}

export function cloneXiangqiBoard(board: XiangqiBoard): XiangqiBoard {
  return board.slice()
}

export function boardFromFlat(cells: unknown): XiangqiBoard | null {
  if (!Array.isArray(cells) || cells.length !== XIANGQI_CELLS) return null
  const next = emptyXiangqiBoard()
  for (let i = 0; i < cells.length; i++) {
    const v = cells[i]
    if (v !== null && !isXiangqiPiece(v)) return null
    next[i] = v
  }
  return next
}

function inPalace(side: XiangqiSide, row: number, col: number): boolean {
  if (col < 3 || col > 5) return false
  return side === 'red' ? row >= 7 && row <= 9 : row >= 0 && row <= 2
}

function crossedRiver(side: XiangqiSide, row: number): boolean {
  return side === 'red' ? row <= 4 : row >= 5
}

function findKing(board: XiangqiBoard, side: XiangqiSide): number {
  const king: XiangqiPiece = side === 'red' ? 'rk' : 'bk'
  return board.indexOf(king)
}

/** 将帅同一直线且中间无子 */
export function kingsFace(board: XiangqiBoard): boolean {
  const red = findKing(board, 'red')
  const black = findKing(board, 'black')
  if (red < 0 || black < 0) return false
  const rc = red % XIANGQI_COLS
  const bc = black % XIANGQI_COLS
  if (rc !== bc) return false
  const r1 = Math.floor(red / XIANGQI_COLS)
  const r2 = Math.floor(black / XIANGQI_COLS)
  const lo = Math.min(r1, r2)
  const hi = Math.max(r1, r2)
  for (let row = lo + 1; row < hi; row++) {
    if (board[xiangqiIndex(row, rc)]) return false
  }
  return true
}

function blockersBetween(
  board: XiangqiBoard,
  row: number,
  col: number,
  tr: number,
  tc: number,
): number {
  const dr = Math.sign(tr - row)
  const dc = Math.sign(tc - col)
  let r = row + dr
  let c = col + dc
  let n = 0
  while (r !== tr || c !== tc) {
    if (board[xiangqiIndex(r, c)]) n++
    r += dr
    c += dc
  }
  return n
}

/** 某子能否攻击到目标格（不含将帅照面，照面单独算） */
export function pieceAttacks(
  board: XiangqiBoard,
  from: number,
  target: number,
): boolean {
  const piece = board[from]
  if (!piece || from === target) return false
  const side = pieceSide(piece)
  const kind = pieceKind(piece)
  const { row, col } = xiangqiRowCol(from)
  const { row: tr, col: tc } = xiangqiRowCol(target)
  const dr = tr - row
  const dc = tc - col
  const adr = Math.abs(dr)
  const adc = Math.abs(dc)

  if (kind === 'k') {
    return inPalace(side, tr, tc) && adr + adc === 1
  }
  if (kind === 'a') {
    return inPalace(side, tr, tc) && adr === 1 && adc === 1
  }
  if (kind === 'b') {
    if (adr !== 2 || adc !== 2) return false
    if (side === 'red' && tr < 5) return false
    if (side === 'black' && tr > 4) return false
    return board[xiangqiIndex(row + dr / 2, col + dc / 2)] == null
  }
  if (kind === 'n') {
    if (!((adr === 2 && adc === 1) || (adr === 1 && adc === 2))) return false
    const lr = adr === 2 ? row + Math.sign(dr) : row
    const lc = adc === 2 ? col + Math.sign(dc) : col
    return board[xiangqiIndex(lr, lc)] == null
  }
  if (kind === 'r') {
    if (dr !== 0 && dc !== 0) return false
    return blockersBetween(board, row, col, tr, tc) === 0
  }
  if (kind === 'c') {
    if (dr !== 0 && dc !== 0) return false
    const dest = board[target]
    const blocks = blockersBetween(board, row, col, tr, tc)
    if (!dest) return blocks === 0
    return blocks === 1
  }
  // 兵 / 卒
  const forward = side === 'red' ? -1 : 1
  if (dc === 0 && dr === forward) return true
  if (crossedRiver(side, row) && dr === 0 && adc === 1) return true
  return false
}

function squareAttacked(
  board: XiangqiBoard,
  target: number,
  by: XiangqiSide,
): boolean {
  for (let i = 0; i < board.length; i++) {
    const piece = board[i]
    if (!piece || pieceSide(piece) !== by) continue
    if (pieceAttacks(board, i, target)) return true
  }
  return false
}

export function isInCheck(board: XiangqiBoard, side: XiangqiSide): boolean {
  const king = findKing(board, side)
  if (king < 0) return true
  if (kingsFace(board)) return true
  return squareAttacked(board, king, otherSide(side))
}

function pushIfEmptyOrEnemy(
  board: XiangqiBoard,
  side: XiangqiSide,
  from: number,
  row: number,
  col: number,
  out: XiangqiMove[],
) {
  if (!inXiangqiBounds(row, col)) return
  const to = xiangqiIndex(row, col)
  const dest = board[to]
  if (dest && pieceSide(dest) === side) return
  out.push({ from, to })
}

function genPseudoFrom(board: XiangqiBoard, from: number, out: XiangqiMove[]) {
  const piece = board[from]
  if (!piece) return
  const side = pieceSide(piece)
  const kind = pieceKind(piece)
  const { row, col } = xiangqiRowCol(from)

  if (kind === 'k') {
    for (const [dr, dc] of [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
    ] as const) {
      const tr = row + dr
      const tc = col + dc
      if (inPalace(side, tr, tc)) pushIfEmptyOrEnemy(board, side, from, tr, tc, out)
    }
    return
  }

  if (kind === 'a') {
    for (const [dr, dc] of [
      [-1, -1],
      [-1, 1],
      [1, -1],
      [1, 1],
    ] as const) {
      const tr = row + dr
      const tc = col + dc
      if (inPalace(side, tr, tc)) pushIfEmptyOrEnemy(board, side, from, tr, tc, out)
    }
    return
  }

  if (kind === 'b') {
    for (const [dr, dc] of [
      [-2, -2],
      [-2, 2],
      [2, -2],
      [2, 2],
    ] as const) {
      const tr = row + dr
      const tc = col + dc
      if (!inXiangqiBounds(tr, tc)) continue
      if (side === 'red' && tr < 5) continue
      if (side === 'black' && tr > 4) continue
      if (board[xiangqiIndex(row + dr / 2, col + dc / 2)]) continue
      pushIfEmptyOrEnemy(board, side, from, tr, tc, out)
    }
    return
  }

  if (kind === 'n') {
    const hops: Array<[number, number, number, number]> = [
      [-2, -1, -1, 0],
      [-2, 1, -1, 0],
      [2, -1, 1, 0],
      [2, 1, 1, 0],
      [-1, -2, 0, -1],
      [-1, 2, 0, 1],
      [1, -2, 0, -1],
      [1, 2, 0, 1],
    ]
    for (const [dr, dc, lr, lc] of hops) {
      if (board[xiangqiIndex(row + lr, col + lc)]) continue
      pushIfEmptyOrEnemy(board, side, from, row + dr, col + dc, out)
    }
    return
  }

  if (kind === 'r' || kind === 'c') {
    for (const [dr, dc] of [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
    ] as const) {
      let r = row + dr
      let c = col + dc
      let jumped = false
      while (inXiangqiBounds(r, c)) {
        const to = xiangqiIndex(r, c)
        const dest = board[to]
        if (kind === 'r') {
          if (!dest) out.push({ from, to })
          else {
            if (pieceSide(dest) !== side) out.push({ from, to })
            break
          }
        } else if (!jumped) {
          if (!dest) out.push({ from, to })
          else jumped = true
        } else if (dest) {
          if (pieceSide(dest) !== side) out.push({ from, to })
          break
        }
        r += dr
        c += dc
      }
    }
    return
  }

  const forward = side === 'red' ? -1 : 1
  pushIfEmptyOrEnemy(board, side, from, row + forward, col, out)
  if (crossedRiver(side, row)) {
    pushIfEmptyOrEnemy(board, side, from, row, col - 1, out)
    pushIfEmptyOrEnemy(board, side, from, row, col + 1, out)
  }
}

export function applyMove(board: XiangqiBoard, move: XiangqiMove): XiangqiBoard {
  const next = board.slice()
  next[move.to] = next[move.from]
  next[move.from] = null
  return next
}

export function playMove(
  board: XiangqiBoard,
  move: XiangqiMove,
): { board: XiangqiBoard; played: XiangqiPlayed } | null {
  const piece = board[move.from]
  if (!piece) return null
  if (move.from < 0 || move.from >= XIANGQI_CELLS) return null
  if (move.to < 0 || move.to >= XIANGQI_CELLS) return null
  const captured = board[move.to]
  if (captured && pieceSide(captured) === pieceSide(piece)) return null
  return {
    board: applyMove(board, move),
    played: { from: move.from, to: move.to, piece, captured },
  }
}

export function undoPlayed(board: XiangqiBoard, played: XiangqiPlayed): XiangqiBoard {
  const next = board.slice()
  next[played.from] = played.piece
  next[played.to] = played.captured
  return next
}

/** 人机悔棋要退回的步数：自己上一手，外加对方随后的应着 */
export function soloUndoSteps(history: readonly XiangqiPlayed[], side: XiangqiSide): number {
  const last = history[history.length - 1]
  if (!last) return 0
  if (pieceSide(last.piece) === side) return 1
  const prev = history[history.length - 2]
  return prev && pieceSide(prev.piece) === side ? 2 : 0
}

export const XIANGQI_QUIET_DRAW = 80

const QUIET_WARNINGS = [60, 70] as const

/** 连续未吃子到 60、70 步时的提醒，多留一步以免被对方应着盖掉 */
export function quietDrawWarning(history: readonly XiangqiPlayed[]): number | null {
  const quiet = quietMoveCount(history)
  return QUIET_WARNINGS.find((mark) => quiet === mark || quiet === mark + 1) ?? null
}

/** 自上一次吃子以来连续走了多少步（双方各算一步） */
export function quietMoveCount(history: readonly XiangqiPlayed[]): number {
  let count = 0
  for (let i = history.length - 1; i >= 0 && history[i]!.captured == null; i--) count++
  return count
}

function isLegalMove(board: XiangqiBoard, side: XiangqiSide, move: XiangqiMove): boolean {
  const piece = board[move.from]
  if (!piece || pieceSide(piece) !== side) return false
  const pseudo: XiangqiMove[] = []
  genPseudoFrom(board, move.from, pseudo)
  if (!pseudo.some((m) => m.to === move.to)) return false
  return !isInCheck(applyMove(board, move), side)
}

export function legalMoves(board: XiangqiBoard, side: XiangqiSide): XiangqiMove[] {
  const pseudo: XiangqiMove[] = []
  for (let i = 0; i < board.length; i++) {
    const piece = board[i]
    if (piece && pieceSide(piece) === side) genPseudoFrom(board, i, pseudo)
  }
  return pseudo.filter((move) => !isInCheck(applyMove(board, move), side))
}

export function legalMovesFrom(
  board: XiangqiBoard,
  side: XiangqiSide,
  from: number,
): XiangqiMove[] {
  const piece = board[from]
  if (!piece || pieceSide(piece) !== side) return []
  const pseudo: XiangqiMove[] = []
  genPseudoFrom(board, from, pseudo)
  return pseudo.filter((move) => !isInCheck(applyMove(board, move), side))
}

export function canMove(
  board: XiangqiBoard,
  side: XiangqiSide,
  move: XiangqiMove,
): boolean {
  return isLegalMove(board, side, move)
}

/** 落子后这步走的子是否会被对方下一步吃到 */
export function moveLeavesPieceHung(
  board: XiangqiBoard,
  side: XiangqiSide,
  move: XiangqiMove,
): boolean {
  if (!isLegalMove(board, side, move)) return false
  const next = applyMove(board, move)
  return squareAttacked(next, move.to, otherSide(side))
}

const MAJOR_HANG_KINDS = new Set<XiangqiKind>(['r', 'n', 'c'])

/** 兑子估值：马炮同价、士象同价，互兑不亏 */
const TRADE_VALUE: Record<XiangqiKind, number> = {
  k: 1000,
  r: 9,
  n: 4.5,
  c: 4.5,
  a: 2,
  b: 2,
  p: 1,
}

function cheapestCapture(board: XiangqiBoard, side: XiangqiSide, to: number): number {
  let best = -1
  for (let from = 0; from < board.length; from++) {
    const piece = board[from]
    if (!piece || pieceSide(piece) !== side) continue
    if (best >= 0 && TRADE_VALUE[pieceKind(piece)] >= TRADE_VALUE[pieceKind(board[best]!)]) continue
    if (!pieceAttacks(board, from, to)) continue
    if (isInCheck(applyMove(board, { from, to }), side)) continue
    best = from
  }
  return best
}

/** side 在 to 这一格继续吃子、双方各自算清后能拿到的子力 */
function exchangeGain(board: XiangqiBoard, side: XiangqiSide, to: number): number {
  const victim = board[to]
  if (!victim || pieceSide(victim) === side) return 0
  const from = cheapestCapture(board, side, to)
  if (from < 0) return 0
  const next = applyMove(board, { from, to })
  const gain = TRADE_VALUE[pieceKind(victim)] - exchangeGain(next, otherSide(side), to)
  return Math.max(0, gain)
}

/** 落子后在落点上兑完子，这步净亏了多少；不亏为 0 */
export function moveTradeLoss(board: XiangqiBoard, side: XiangqiSide, move: XiangqiMove): number {
  if (!isLegalMove(board, side, move)) return 0
  const captured = board[move.to]
  const next = applyMove(board, move)
  const enemy = otherSide(side)
  const lost = exchangeGain(next, enemy, move.to)
  if (lost === 0) return 0
  if (isInCheck(next, enemy) && legalMoves(next, enemy).length === 0) return 0
  const won = captured ? TRADE_VALUE[pieceKind(captured)] : 0
  return Math.max(0, lost - won)
}

/** 车马炮等大子走到亏子位，属于明显误点 */
export function isMajorHangMisstep(
  board: XiangqiBoard,
  side: XiangqiSide,
  move: XiangqiMove,
): boolean {
  const piece = board[move.from]
  if (!piece || pieceSide(piece) !== side) return false
  if (!MAJOR_HANG_KINDS.has(pieceKind(piece))) return false
  return moveTradeLoss(board, side, move) > 0
}

export type MoveHangRisk = 'none' | 'minor' | 'major'

export function moveHangRisk(
  board: XiangqiBoard,
  side: XiangqiSide,
  move: XiangqiMove,
): MoveHangRisk {
  if (moveTradeLoss(board, side, move) <= 0) return 'none'
  return MAJOR_HANG_KINDS.has(pieceKind(board[move.from]!)) ? 'major' : 'minor'
}

export function hangRiskByTargets(
  board: XiangqiBoard,
  side: XiangqiSide,
  from: number,
): Map<number, MoveHangRisk> {
  const out = new Map<number, MoveHangRisk>()
  for (const move of legalMovesFrom(board, side, from)) {
    const risk = moveHangRisk(board, side, move)
    if (risk !== 'none') out.set(move.to, risk)
  }
  return out
}

/** 从 from 出发可白吃的无根敌子（吃掉后对方无法在落点吃回） */
export function freeCaptureTargets(
  board: XiangqiBoard,
  side: XiangqiSide,
  from: number,
): Set<number> {
  const out = new Set<number>()
  const enemy = otherSide(side)
  for (const move of legalMovesFrom(board, side, from)) {
    if (!board[move.to]) continue
    const next = applyMove(board, move)
    if (cheapestCapture(next, enemy, move.to) < 0) out.add(move.to)
  }
  return out
}

export type XiangqiTargetHints = {
  targets: Set<number>
  freeCaptures: Set<number>
  hangRisks: Map<number, 'minor' | 'major'>
}

/** 一次遍历合法走法，同时得出可走格、可白吃无根敌子与送吃风险 */
export function analyzeTargets(
  board: XiangqiBoard,
  side: XiangqiSide,
  from: number,
): XiangqiTargetHints {
  const targets = new Set<number>()
  const freeCaptures = new Set<number>()
  const hangRisks = new Map<number, 'minor' | 'major'>()
  const enemy = otherSide(side)
  for (const move of legalMovesFrom(board, side, from)) {
    targets.add(move.to)
    if (board[move.to]) {
      const next = applyMove(board, move)
      if (cheapestCapture(next, enemy, move.to) < 0) freeCaptures.add(move.to)
    }
    const risk = moveHangRisk(board, side, move)
    if (risk !== 'none') hangRisks.set(move.to, risk)
  }
  return { targets, freeCaptures, hangRisks }
}

/** side 一方正被攻击且无根的棋子（将帅除外）：被攻击格 → 攻击它的子所在格 */
export function threatenedPieces(board: XiangqiBoard, side: XiangqiSide): Map<number, number[]> {
  const out = new Map<number, number[]>()
  const enemy = otherSide(side)
  for (let from = 0; from < board.length; from++) {
    const attacker = board[from]
    if (!attacker || pieceSide(attacker) !== enemy) continue
    const moves: XiangqiMove[] = []
    genPseudoFrom(board, from, moves)
    for (const move of moves) {
      const target = board[move.to]
      if (!target || pieceKind(target) === 'k') continue
      if (isInCheck(applyMove(board, move), enemy)) continue
      const list = out.get(move.to)
      if (list) list.push(from)
      else out.set(move.to, [from])
    }
  }
  // 有根：对方用最便宜的子吃过来后，己方还能吃回
  for (const [to] of out) {
    const from = cheapestCapture(board, enemy, to)
    if (cheapestCapture(applyMove(board, { from, to }), side, to) >= 0) out.delete(to)
  }
  return out
}

export function isMajorPiece(piece: XiangqiPiece): boolean {
  return MAJOR_HANG_KINDS.has(pieceKind(piece))
}

export type XiangqiRepeatVerdict =
  | { kind: 'longCheck' | 'longChase'; loser: XiangqiSide }
  | { kind: 'repeat' }

/** side 能靠吃子获利的对方棋子；将帅和兵卒去捉、捉未过河兵都不算 */
function chaseTargets(board: XiangqiBoard, side: XiangqiSide): Set<number> {
  const out = new Set<number>()
  for (let to = 0; to < board.length; to++) {
    const target = board[to]
    if (!target || pieceSide(target) === side || pieceKind(target) === 'k') continue
    const from = cheapestCapture(board, side, to)
    if (from < 0) continue
    const attacker = pieceKind(board[from]!)
    if (attacker === 'k' || attacker === 'p') continue
    if (pieceKind(target) === 'p' && !crossedRiver(pieceSide(target), xiangqiRowCol(to).row)) continue
    // 互吃同值子算兑
    if (nextLoss(board, from, to, side) <= 0) continue
    out.add(to)
  }
  return out
}

function nextLoss(board: XiangqiBoard, from: number, to: number, side: XiangqiSide): number {
  const next = applyMove(board, { from, to })
  return TRADE_VALUE[pieceKind(board[to]!)] - exchangeGain(next, otherSide(side), to)
}

function isChase(before: XiangqiBoard, played: XiangqiPlayed, after: XiangqiBoard): boolean {
  const side = pieceSide(played.piece)
  const had = chaseTargets(before, side)
  return [...chaseTargets(after, side)].some((to) => !had.has(to))
}

function boardKey(board: XiangqiBoard): string {
  return board.map((p) => p ?? '--').join('')
}

/** 同一局面第三次出现时判定长将、长捉或重复和棋 */
export function xiangqiRepeatVerdict(
  board: XiangqiBoard,
  history: readonly XiangqiPlayed[],
): XiangqiRepeatVerdict | null {
  const quiet = quietMoveCount(history)
  if (quiet < 8) return null
  const key = boardKey(board)
  const boards: XiangqiBoard[] = [board]
  let hits = 1
  for (let i = 0; i < quiet; i++) {
    const before = undoPlayed(boards[i]!, history[history.length - 1 - i]!)
    boards.push(before)
    if (i % 2 === 1 && boardKey(before) === key && ++hits === 3) break
  }
  if (hits < 3) return null

  const span = boards.length - 1
  const tally = {
    red: { moves: 0, checks: 0, attacks: 0 },
    black: { moves: 0, checks: 0, attacks: 0 },
  }
  for (let i = 0; i < span; i++) {
    const played = history[history.length - 1 - i]!
    const side = pieceSide(played.piece)
    const t = tally[side]
    t.moves++
    const after = boards[i]!
    if (isInCheck(after, otherSide(side))) {
      t.checks++
      t.attacks++
    } else if (isChase(boards[i + 1]!, played, after)) {
      t.attacks++
    }
  }
  for (const side of ['red', 'black'] as const) {
    const me = tally[side]
    const them = tally[otherSide(side)]
    if (me.checks === me.moves && them.checks < them.moves) return { kind: 'longCheck', loser: side }
  }
  for (const side of ['red', 'black'] as const) {
    const me = tally[side]
    const them = tally[otherSide(side)]
    if (me.attacks === me.moves && them.attacks < them.moves) return { kind: 'longChase', loser: side }
  }
  return { kind: 'repeat' }
}

/** 这一步走完，局面是否第三次重复 */
export function repeatsPosition(
  board: XiangqiBoard,
  history: readonly XiangqiPlayed[],
  move: XiangqiMove,
): boolean {
  if (board[move.to]) return false
  const quiet = quietMoveCount(history)
  if (quiet < 7) return false
  const key = boardKey(applyMove(board, move))
  let prev = board
  let hits = 0
  for (let i = 0; i < quiet; i++) {
    prev = undoPlayed(prev, history[history.length - 1 - i]!)
    if (i % 2 === 0 && boardKey(prev) === key && ++hits === 2) return true
  }
  return false
}

export type XiangqiFoul = 'longCheck' | 'longChase'

// 同一局面要逐个检查候选着法，记住最近一次结论
let verdictCache: {
  board: XiangqiBoard
  history: readonly XiangqiPlayed[]
  length: number
  verdict: XiangqiRepeatVerdict | null
} | null = null

function cachedVerdict(board: XiangqiBoard, history: readonly XiangqiPlayed[]) {
  if (
    verdictCache &&
    verdictCache.board === board &&
    verdictCache.history === history &&
    verdictCache.length === history.length
  ) {
    return verdictCache.verdict
  }
  const verdict = xiangqiRepeatVerdict(board, history)
  verdictCache = { board, history, length: history.length, verdict }
  return verdict
}

function foulKind(verdict: XiangqiRepeatVerdict | null, side: XiangqiSide): XiangqiFoul | null {
  return verdict && verdict.kind !== 'repeat' && verdict.loser === side ? verdict.kind : null
}

/** 这一步因长将、长捉被禁止；无路可变时放行 */
export function xiangqiFoulMove(
  board: XiangqiBoard,
  history: readonly XiangqiPlayed[],
  move: XiangqiMove,
): XiangqiFoul | null {
  const foul = rawFoulMove(board, history, move)
  if (!foul) return null
  const side = pieceSide(board[move.from]!)
  const other = legalMoves(board, side).some(
    (m) => (m.from !== move.from || m.to !== move.to) && !rawFoulMove(board, history, m),
  )
  return other ? foul : null
}

/** 这一步是否会构成己方的长将、长捉违例 */
function rawFoulMove(
  board: XiangqiBoard,
  history: readonly XiangqiPlayed[],
  move: XiangqiMove,
): XiangqiFoul | null {
  const piece = board[move.from]
  if (!piece || board[move.to]) return null
  const side = pieceSide(piece)

  // 对方刚走成第三次重复时，违例方必须变着
  const pending = foulKind(cachedVerdict(board, history), side)
  if (pending) return repeatsOnce(board, history, applyMove(board, move)) ? pending : null

  if (!repeatsPosition(board, history, move)) return null
  const verdict = xiangqiRepeatVerdict(applyMove(board, move), [
    ...history,
    { ...move, piece, captured: null },
  ])
  return foulKind(verdict, side)
}

function repeatsOnce(board: XiangqiBoard, history: readonly XiangqiPlayed[], after: XiangqiBoard): boolean {
  const key = boardKey(after)
  const quiet = quietMoveCount(history)
  let prev = board
  for (let i = 0; i < quiet; i++) {
    prev = undoPlayed(prev, history[history.length - 1 - i]!)
    if (i % 2 === 0 && boardKey(prev) === key) return true
  }
  return false
}

/** 当前行棋方的局面：将军 / 将死 / 困毙 */
export function boardOutcome(
  board: XiangqiBoard,
  side: XiangqiSide,
): XiangqiOutcome {
  const moves = legalMoves(board, side)
  const check = isInCheck(board, side)
  if (moves.length === 0) return check ? 'mate' : 'stalemate'
  return check ? 'check' : null
}

function fileLabel(side: XiangqiSide, col: number): string {
  // 红方从右往左数一到九；黑方从自己右侧（棋盘左侧）数 1 到 9
  return side === 'red' ? RED_NUM[col]! : BLACK_NUM[col]!
}

function destFileLabel(side: XiangqiSide, col: number): string {
  return fileLabel(side, col)
}

function stepLabel(side: XiangqiSide, steps: number): string {
  const n = Math.abs(steps)
  return side === 'red' ? RED_NUM[9 - n]! : String(n)
}

function sameKindOnFile(
  board: XiangqiBoard,
  piece: XiangqiPiece,
  col: number,
): number[] {
  const rows: number[] = []
  for (let row = 0; row < XIANGQI_ROWS; row++) {
    if (board[xiangqiIndex(row, col)] === piece) rows.push(row)
  }
  return rows
}

/** JJ 风格记谱，如「炮二平五」「马8进7」 */
export function formatMove(
  board: XiangqiBoard,
  move: XiangqiMove,
): string {
  const piece = board[move.from]
  if (!piece) return ''
  const side = pieceSide(piece)
  const kind = pieceKind(piece)
  const from = xiangqiRowCol(move.from)
  const to = xiangqiRowCol(move.to)
  const name = PIECE_LABEL[piece]
  const twins = sameKindOnFile(board, piece, from.col)
  let prefix = name + fileLabel(side, from.col)
  if (twins.length >= 2) {
    const ordered =
      side === 'red'
        ? twins.slice().sort((a, b) => a - b)
        : twins.slice().sort((a, b) => b - a)
    const rank = ordered.indexOf(from.row)
    if (twins.length === 2) prefix = (rank === 0 ? '前' : '后') + name
    else if (rank === 0) prefix = '前' + name
    else if (rank === twins.length - 1) prefix = '后' + name
    else prefix = '中' + name
  }

  const forward = side === 'red' ? to.row < from.row : to.row > from.row
  const backward = side === 'red' ? to.row > from.row : to.row < from.row
  if (to.row === from.row) {
    return `${prefix}平${destFileLabel(side, to.col)}`
  }
  const verb = forward ? '进' : backward ? '退' : '平'
  if (kind === 'n' || kind === 'b' || kind === 'a') {
    return `${prefix}${verb}${destFileLabel(side, to.col)}`
  }
  return `${prefix}${verb}${stepLabel(side, to.row - from.row)}`
}

export type XiangqiRecordRow = { round: number; red: string | null; black: string | null }

/** 从当前局面倒推整局棋谱，按回合排成红黑两列 */
export function xiangqiRecord(
  board: XiangqiBoard,
  history: readonly XiangqiPlayed[],
): XiangqiRecordRow[] {
  const notes: string[] = []
  let before = board
  for (let i = history.length - 1; i >= 0; i--) {
    const played = history[i]!
    before = undoPlayed(before, played)
    notes[i] = formatMove(before, played)
  }
  const rows: XiangqiRecordRow[] = []
  history.forEach((played, i) => {
    const side = pieceSide(played.piece)
    let row = rows[rows.length - 1]
    if (!row || side === 'red' || row.black != null) {
      row = { round: rows.length + 1, red: null, black: null }
      rows.push(row)
    }
    row[side] = notes[i]!
  })
  return rows
}

export function sideForPlayer(
  redPlayer: 'her' | 'me',
  who: 'her' | 'me',
): XiangqiSide {
  return who === redPlayer ? 'red' : 'black'
}
