import {
  applyMove,
  canMove,
  formatMove,
  initialXiangqiBoard,
  isInCheck,
  legalMoves,
  otherSide,
  pieceAttacks,
  pieceKind,
  pieceSide,
  type XiangqiBoard,
  type XiangqiKind,
  type XiangqiMove,
  type XiangqiPiece,
  type XiangqiPlayed,
  type XiangqiSide,
} from './xiangqi'

type TrickLine = {
  /** 这一局里摆飞刀的一方 */
  owner: XiangqiSide
  moves: string
}

const red = (moves: string): TrickLine => ({ owner: 'red', moves })
const black = (moves: string): TrickLine => ({ owner: 'black', moves })

/** 每套飞刀的主线和常见应法；同一局面有多个走法时取靠前的 */
export const XIANGQI_TRICK_LINES: Record<string, TrickLine[]> = {
  blindDog: [
    // 《韬略元机》弃卒得马一路
    black('兵七进一 卒3进1 兵七进一 象3进5 兵七进一 马2进4 兵七平六 车1平3 相七进五 车3进8 仕六进五 车3平2 马八进六 车2平4'),
    black('兵七进一 卒3进1 兵七进一 象3进5 兵七平六 马2进3 兵六进一 马3进2 炮八进五 炮8平2 兵六平五 车1平3 相三进五 车3进8 马八进七 车3平8'),
    black('兵七进一 卒3进1 兵七进一 象3进5 兵七进一 马2进4 兵七平六 车1平3 相七进五 车3进8 兵六进一 士6进5 炮八退一 车3平8'),
    black('兵七进一 卒3进1 兵七进一 象3进5 兵七进一 马2进4 兵七平六 车1平3 马八进九 车3进6 马二进三 车3平4 兵六平五 马4进5 仕四进五 马5进6 相三进五 马6进8'),
    black('兵七进一 卒3进1 兵七进一 象3进5 兵七进一 马2进4 兵七平八 车1平3 相七进五 车3进8'),
    black('兵七进一 卒3进1 兵七进一 象3进5 马八进七 马2进4 兵七平六 车1平3 相七进五 车3进6 炮八退一 车3平4 仕六进五 车4退2'),
    black('兵七进一 卒3进1 兵七进一 象3进5 炮二平五 马2进4 兵七平六 车1平3 马八进七 车3进6'),
    black('兵七进一 卒3进1 兵七进一 象3进5 炮八平五 马2进4 兵七平六 车1平3 马八进七 车3进6'),
    black('兵七进一 卒3进1 兵七进一 象3进5 马二进三 马2进4 兵七平六 车1平3'),
    black('兵七进一 卒3进1 马二进三 卒3进1'),
  ],
  ironChariot: [
    red('车一进一 炮8进7 炮二平五 马8进7 车一平二 炮8平9 炮八进二 车9平8 车二进八 马7退8 炮五进四 将5进1 车九进一 炮2平6 炮八平五 将5平4 车九平六 炮6平4 车六平一 炮9平6 帅五平四 马8进7 前炮平六 炮4平5 车一平四 车1进2 车四进七 士4进5 炮五平六'),
    red('车一进一 炮8进7 炮二平五 马8进7 车一平二 炮8平9 炮八进二 象3进5 车二退一 炮9退1 车九进一 炮2进7 车九平一 卒9进1 车二进七 马7退5 炮五进四 马2进3 炮五退一 车1平2 炮八平五 车2进4 车二平五 车2平4 车五进一'),
    red('车一进一 炮8进7 炮二平五 马8进7 车一平二 炮8平9 炮八进二 炮2平5 车二退一 马2进3 车二平一'),
    red('车一进一 炮8进7 炮二平五 马8进7 车一平二 炮8平9 炮八进二 炮2平5 车二退一 炮9退1 车九进一 炮5进4 炮五平八 炮5退2 车九平一'),
    red('车一进一 炮8进7 炮二平五 马8进7 车一平二 车9平8 车二进八 马7退8 炮五进四 马2进3 炮五退一 炮2进4 马八进七'),
    red('车一进一 炮8进7 炮二平五 马8进7 车一平二 炮8平6 帅五平四 马2进3 炮八进二'),
    red('车一进一 炮8进7 炮二平五 马8进7 车一平二 炮8平6 帅五平四 象7进5 马八进七'),
    red('车一进一 炮8进7 炮二平五 炮8退7 车一平二'),
    red('车一进一 炮8进7 炮二平五 炮8平9 炮五进四'),
    red('车一进一 炮8进7 炮二平五 马2进3 车一平二'),
    red('车一进一 炮8进7 炮二平五 马8进9 车一平二'),
    red('车一进一 炮8进7 炮二平五 炮2进1 车一平二'),
  ],
  doubleChariot: [
    red('车一进一 炮8进7 车九进一 马8进7 车九平六 炮2进7 车一平四 士6进5 车四进七 马2进3 炮八进五 车9平8 炮二进六 车1平2 炮八平三 炮2退8 车六进七 卒5进1 炮三平五 士5进6 车六平五'),
    red('车一进一 炮8进7 车九进一 炮2进7 车九平六 马2进3 车一平四 马8进7 车四进七 士6进5'),
    red('车一进一 炮8进7 车九进一 马8进7 车九平六 炮2进7 车一平四 士6进5 车四进七 车9进1 炮八进五'),
  ],
  daredevil: [
    red('炮二进二 卒3进1 炮八平二 炮8进5 车九进二 炮8退1 马二进三 炮2平8 车一平二 象3进5 炮二平九 后炮进7 炮九进五 前炮退2 马三退二 后炮进3 车九平二'),
    red('炮二进二 马2进3 炮八平二 炮8进5 车九进二 炮8退1 马二进三 炮2进4 马八进七 卒7进1 车一平二 卒7进1 炮二平一 象7进9 车二进三'),
    red('炮二进二 炮2平5 炮八平二 炮8进5 马二进三 炮8退1 车一平二 炮8平5 马三进五 炮5进4 炮二平五 象7进5 车二进八 马2进3 炮五平一 马8进6 炮一进五'),
    red('炮二进二 炮2平5 炮八平二 炮8进5 马二进三 炮8退1 车一平二 炮8平5 马三进五 炮5进4 炮二平五 士6进5 车二进八 象3进5 炮五平一 炮5平9 炮一进五 炮9退6 车二进一 炮9进2 车九进二 马2进3 车二退二 卒5进1 车九平四'),
    red('炮二进二 炮8平5 炮二平八 炮2进5 马八进七 马2进3 车九平八 车1平2 车八进二'),
    red('炮二进二 马8进7 炮八平二 炮8进5 马二进三 马7退5'),
    red('炮二进二 马8进7 炮八平二 炮8进5 马二进三 炮8退1 车一平二'),
    red('炮二进二 卒3进1 炮八平二 炮8进5 车九进二 炮8退1 马二进三 炮2平5 马八进七'),
    red('炮二进二 卒3进1 炮八平二 炮8进5 车九进二 炮8平5 车九平五'),
  ],
  stacked: [
    black('炮二平五 炮8进1 马二进三 炮2平8 车一进一 卒9进1 车一平六 卒9进1 兵一进一 车9进5 车六进七 车9进4 相三进一 马8进9 车六平八 马9进8 炮八进七 马8进6 马三退五 马6进8 炮五平四 马8进7 炮四退一 车9退2 马五进七 车1进2 车八平六 前炮进6 仕四进五 前炮平9 仕五进四 车9平6 车九进一 炮8进7 帅五进一 车6进1 帅五平四 车1平6 帅四平五 炮8退1'),
    black('炮二平五 炮8进1 马二进三 炮2平8 车一进一 卒9进1 马八进七 马8进9 车一平六 马9进8 车六进七 卒9进1 兵一进一 车9进5 车六平八 车9进4 相三进一 马8进6 马三退五 车9退2 炮五进四 前炮平5 车八平二 马6进4 车九进一 车9平3 车九平六 马4进5 仕四进五 车3平8 炮八平四 车8进2 炮四退二 炮8平5'),
    black('炮二平五 炮8进1 马二进三 炮2平8 马八进七 马2进3 兵五进一 象7进5 马七进五 车1平2 炮八平七 车2进4 车一进一 卒9进1 车一平四 士6进5 车四进三 马8进9 车九进一 马9进8 车四进四 卒9进1 兵一进一 车9进5 车九平六 车9进4 相三进一 马8进7 车四退五 车2平7 车六进七 前炮进3 车四进五 前炮平5 马三进五 马7进9 炮七平一 炮8进7 仕四进五 车7进5 仕五退四 炮8平6 仕六进五 炮6退7 仕五退四 车7平6 帅五进一 车9退1'),
    black('炮二平五 炮8进1 马八进七 炮2平8 炮八进五 后炮退1 马二进三 车9进2'),
    black('炮二平五 炮8进1 车一进一 炮2平8 马二进三 卒9进1'),
    black('炮二平五 炮8进1 兵三进一 炮2平7'),
  ],
  horseSacrifice: [
    red('炮二平五 炮8平5 马二进三 马8进7 车一进一 车9平8 车一平六 车8进6 车六进七 马2进1 车九进一 炮2进7 炮八进五 马7退8 炮五进四 士6进5 车九平六 将5平6 前车进一 士5退4 车六平四 炮5平6 车四进六 将6平5 炮八平五'),
    red('炮二平五 炮8平5 马二进三 马8进7 车一进一 车9平8 车一平六 车8进6 车六进七 马2进1 车九进一 炮2进7 炮八进五 车8退4 车六平三'),
    red('炮二平五 炮8平5 马二进三 马8进7 车一进一 车9平8 车一平六 车8进6 车六进七 马2进1 车九进一 士6进5 车九平四'),
  ],
}

const GLYPH: Record<string, string> = { 帥: '帅', 將: '将', 傌: '马', 馬: '马', 俥: '车', 車: '车', 砲: '炮' }

export function normalizeNotation(text: string): string {
  return [...text]
    .map((ch) => GLYPH[ch] ?? ch)
    .join('')
    .replace(/[１-９]/g, (d) => String(d.charCodeAt(0) - 0xff10))
}

/** 从开局起解析一整串记谱 */
export function parseTrickLine(line: string): Array<{ board: XiangqiBoard; move: XiangqiMove; side: XiangqiSide }> {
  let board = initialXiangqiBoard()
  let side: XiangqiSide = 'red'
  const out: Array<{ board: XiangqiBoard; move: XiangqiMove; side: XiangqiSide }> = []
  for (const text of line.trim().split(/\s+/)) {
    const want = normalizeNotation(text)
    const move = legalMoves(board, side).find((m) => normalizeNotation(formatMove(board, m)) === want)
    if (!move) throw new Error(`无法解析飞刀着法 ${text}`)
    out.push({ board, move, side })
    board = applyMove(board, move)
    side = otherSide(side)
  }
  return out
}

type Oriented = { mirror: boolean; swap: boolean }

function orient(i: number, o: Oriented): number {
  let row = Math.floor(i / 9)
  let col = i % 9
  if (o.swap) {
    row = 9 - row
    col = 8 - col
  }
  if (o.mirror) col = 8 - col
  return row * 9 + col
}

function swapPiece(p: XiangqiPiece, o: Oriented): XiangqiPiece {
  return o.swap ? `${p[0] === 'r' ? 'b' : 'r'}${pieceKind(p)}` : p
}

/** 统一成「飞刀方执红」的局面键 */
function trickKey(board: XiangqiBoard, o: Oriented): string {
  const cells = new Array<string>(90).fill('--')
  for (let i = 0; i < 90; i++) {
    const p = board[i]
    if (p) cells[orient(i, o)] = swapPiece(p, o)
  }
  return cells.join('')
}

const ORIENTS: Oriented[] = [
  { mirror: false, swap: false },
  { mirror: true, swap: false },
]
const SWAPPED: Oriented[] = [
  { mirror: false, swap: true },
  { mirror: true, swap: true },
]

type BookEntry = XiangqiMove
type NormLine = { owner: XiangqiSide; steps: Array<{ move: XiangqiMove; mine: boolean }> }
type Book = { entries: Map<string, BookEntry>; lines: NormLine[] }
const books = new Map<string, Book>()

function trickBook(id: string): Book {
  const cached = books.get(id)
  if (cached) return cached
  const entries = new Map<string, BookEntry>()
  const lines: NormLine[] = []
  for (const line of XIANGQI_TRICK_LINES[id] ?? []) {
    const steps = parseTrickLine(line.moves)
    const start = steps.find((s) => s.side === line.owner)!.move.from
    // 原谱统一摆到菜单那一侧：起点落在红方右半边
    const swap = line.owner === 'black'
    const col = swap ? 8 - (start % 9) : start % 9
    const o = { mirror: col < 4, swap }
    const norm = steps.map(({ board, move, side }) => {
      const m = { from: orient(move.from, o), to: orient(move.to, o) }
      const mine = side === line.owner
      if (mine) {
        const key = trickKey(board, o)
        if (!entries.has(key)) entries.set(key, m)
      }
      return { move: m, mine }
    })
    lines.push({ owner: line.owner, steps: norm })
  }
  const book = { entries, lines }
  books.set(id, book)
  return book
}

const same = (a: XiangqiMove, b: XiangqiMove) => a.from === b.from && a.to === b.to

/** 先后手和原谱相反时，容许对方多走或少走一手，照原谱思路继续 */
function adaptedMove(lines: NormLine[], history: XiangqiMove[], firstByBot: boolean): XiangqiMove | null {
  const mine = history.filter((_, i) => (i % 2 === 0) === firstByBot)
  const theirs = history.filter((_, i) => (i % 2 === 0) !== firstByBot)
  if (mine.length === 0) return null
  for (const line of lines) {
    const lineFirst = line.owner === 'red'
    if (lineFirst === firstByBot) continue
    const lineMine = line.steps.filter((s) => s.mine).map((s) => s.move)
    const lineTheirs = line.steps.filter((s) => !s.mine).map((s) => s.move)
    const next = lineMine[mine.length]
    if (!next || !mine.every((m, i) => same(m, lineMine[i]!))) continue
    // 对方多出的一手放在最前；少走的一手视为当前尚未出现
    const replies = lineFirst ? theirs.slice(1) : theirs
    if (replies.length === mine.length && replies.every((m, i) => lineTheirs[i] && same(m, lineTheirs[i]!))) {
      return next
    }
  }
  return null
}

/** 在变例树里找当前局面的下一手；左右镜像、红黑对调都能命中 */
export function xiangqiTrickMove(
  board: XiangqiBoard,
  side: XiangqiSide,
  id: string,
  history?: readonly XiangqiPlayed[],
): { move: XiangqiMove; exact: boolean } | null {
  const book = trickBook(id)
  for (const o of side === 'red' ? ORIENTS : SWAPPED) {
    const back = (m: XiangqiMove) => ({ from: orient(m.from, o), to: orient(m.to, o) })
    const hit = book.entries.get(trickKey(board, o))
    if (hit) return { move: back(hit), exact: true }
  }
  if (!history?.length) return null
  const firstByBot = pieceSide(history[0]!.piece) === side
  for (const o of side === 'red' ? ORIENTS : SWAPPED) {
    const norm = history.map((m) => ({ from: orient(m.from, o), to: orient(m.to, o) }))
    const hit = adaptedMove(book.lines, norm, firstByBot)
    if (!hit) continue
    const move = { from: orient(hit.from, o), to: orient(hit.to, o) }
    if (canMove(board, side, move)) return { move, exact: false }
  }
  return null
}

const VALUE: Record<XiangqiKind, number> = { k: 0, r: 9, n: 4, c: 4.5, a: 2, b: 2, p: 1 }

function materialBalance(board: XiangqiBoard, side: XiangqiSide): number {
  let sum = 0
  for (const p of board) {
    if (p) sum += (pieceSide(p) === side ? 1 : -1) * VALUE[pieceKind(p)]
  }
  return sum
}

/** 飞刀方是否还在这套布局的展开期 */
export function xiangqiTrickActive(
  board: XiangqiBoard,
  side: XiangqiSide,
  history: readonly XiangqiPlayed[],
  id: string,
): boolean {
  const own = history.filter((m) => pieceSide(m.piece) === side).length
  // 被破解、子力亏得太多就收手
  const limit = id === 'doubleChariot' ? -9 : -5
  return own < 18 && materialBalance(board, side) > limit
}

function forwardOf(side: XiangqiSide, i: number): number {
  const row = Math.floor(i / 9)
  return side === 'red' ? 9 - row : row
}

function targetsOf(board: XiangqiBoard, from: number): number[] {
  const side = pieceSide(board[from]!)
  const out: number[] = []
  for (let to = 0; to < 90; to++) {
    const p = board[to]
    if (p && pieceSide(p) !== side && pieceAttacks(board, from, to)) out.push(to)
  }
  return out
}

function centralCannon(board: XiangqiBoard, i: number, side: XiangqiSide): boolean {
  if (i % 9 !== 4) return false
  const king = board.indexOf(side === 'red' ? 'bk' : 'rk')
  if (king % 9 !== 4) return false
  let screens = 0
  const step = king > i ? 9 : -9
  for (let j = i + step; j !== king; j += step) if (board[j]) screens++
  return screens <= 2
}

/** 全盘己方大子正在攻击的对方大子数 */
function threatsOf(board: XiangqiBoard, side: XiangqiSide): number {
  let n = 0
  const prey: number[] = []
  for (let i = 0; i < 90; i++) {
    const p = board[i]
    if (p && pieceSide(p) !== side && VALUE[pieceKind(p)] >= 4) prey.push(i)
  }
  for (let i = 0; i < 90; i++) {
    const p = board[i]
    if (!p || pieceSide(p) !== side) continue
    const k = pieceKind(p)
    if (k !== 'r' && k !== 'c') continue
    for (const t of prey) if (pieceAttacks(board, i, t)) n++
  }
  return n
}

/** 离开变例树后，按飞刀思路给候选着法加分（单位与搜索评分一致） */
export function xiangqiTrickBias(board: XiangqiBoard, side: XiangqiSide, id: string): (move: XiangqiMove) => number {
  const balance = materialBalance(board, side)
  const weight = balance < -2 ? 0.7 : 1
  const invader = new Set<number>()
  let crossedPawn = -1
  board.forEach((p, i) => {
    if (!p || pieceSide(p) === side) return
    const kind = pieceKind(p)
    const fwd = forwardOf(side, i)
    if (kind === 'c' && fwd <= 3) invader.add(i)
    if (kind === 'p' && fwd <= 4 && (crossedPawn < 0 || fwd < forwardOf(side, crossedPawn))) crossedPawn = i
  })
  const before = id === 'daredevil' ? threatsOf(board, side) : 0

  return (move) => {
    const piece = board[move.from]!
    const kind = pieceKind(piece)
    const victim = board[move.to]
    const after = applyMove(board, move)
    const from = forwardOf(side, move.from)
    const fwd = forwardOf(side, move.to)
    const col = move.to % 9
    let score = 0

    if (victim) score += invader.has(move.to) ? 80 : VALUE[pieceKind(victim)] * 4
    if (isInCheck(after, otherSide(side))) score += 25

    for (const t of targetsOf(after, move.to)) {
      if (pieceAttacks(board, move.from, t)) continue
      const tk = pieceKind(board[t]!)
      if (t === crossedPawn && id === 'blindDog') score += 70
      else if (invader.has(t)) score += kind === 'r' ? 90 : 60
      else if (tk === 'r') score += 25
      else if (tk === 'n' || tk === 'c') score += 14
    }

    switch (id) {
      case 'ironChariot':
      case 'doubleChariot':
      case 'horseSacrifice':
        if (kind === 'c' && centralCannon(after, move.to, side)) score += move.from % 9 === 4 ? 15 : 45
        if (kind === 'c' && fwd === 4) score += 20
        if (kind === 'r' && fwd === 8) score += 45
        if (kind === 'r' && fwd >= 4 && from < 4) score += 20
        break
      case 'daredevil':
        // 巡河炮闪开，让身后的车亮出来
        if (kind === 'c' && fwd === 4 && from === 4) score += 20 + Math.max(0, threatsOf(after, side) - before) * 40
        if (kind === 'r' && fwd >= 6 && from < 6) score += 25
        if (kind === 'n' && from === 0) score += 20
        break
      case 'blindDog':
        if (kind === 'r' && from === 0 && fwd === 0) {
          const blocked = board.some(
            (p, i) => p && i % 9 === col && pieceKind(p) === 'p' && pieceSide(p) === side && forwardOf(side, i) <= 4,
          )
          score += blocked ? 20 : col === 2 || col === 6 ? 55 : 35
        }
        if (kind === 'r' && (fwd === 6 || fwd === 8)) score += 35
        if (kind === 'r' && crossedPawn >= 0 && col === crossedPawn % 9) score += 25
        if (kind === 'c' && fwd >= 6 && from < 6 && !victim) score -= 20
        break
      case 'stacked': {
        const stacked = board.some(
          (p, i) => p && i !== move.from && pieceSide(p) === side && pieceKind(p) === 'c' && i % 9 === col,
        )
        if (kind === 'c' && stacked) score += 35
        if (kind === 'p' && (col === 0 || col === 8)) score += 35
        if (kind === 'n' && (col === 0 || col === 8 || fwd >= 5)) score += 20
        if (kind === 'r' && (col === 0 || col === 8) && fwd >= 5 && from < 5) score += 45
        break
      }
    }
    // 后排大子尽快出动
    if ((kind === 'n' || kind === 'r') && from === 0) score += 15
    if (kind === 'k') score -= 20
    return score * weight
  }
}
