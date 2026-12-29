import {
  applyMove,
  canMove,
  formatMove,
  initialXiangqiBoard,
  isInCheck,
  legalMoves,
  moveTradeLoss,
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
    red('炮二平五 炮8平5 马二进三 马8进7 车一进一 车9平8 车一平六 车8进6 车六进七 马2进1 车九进一 炮2进7 炮八进五 车8退4 车六平三 车1平2 炮八平三 象7进9 炮五进四 士4进5 车九平六 卒3进1 车六进七 马1进3 炮三平一'),
    red('炮二平五 炮8平5 马二进三 马8进7 车一进一 车9平8 车一平六 车8进6 车六进七 马2进1 车九进一 士6进5 车九平四 车8平7 车四进七 炮2平4 炮五平六 车1平2 炮八进六 车7进1 相三进五 车7退1 炮八平五 炮4进7 帅五平六 士4进5 炮六进五 炮5进4 炮六平五 炮5退4 车四平五 马7退5 车六进一'),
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

type Step = { board: XiangqiBoard; move: XiangqiMove; mine: boolean }
type Book = { entries: Map<string, XiangqiMove>; lines: Array<{ owner: XiangqiSide; steps: Step[] }> }
const books = new Map<string, Book>()

function trickBook(id: string): Book {
  const cached = books.get(id)
  if (cached) return cached
  const book: Book = { entries: new Map(), lines: [] }
  for (const line of XIANGQI_TRICK_LINES[id] ?? []) {
    const steps = parseTrickLine(line.moves)
    book.lines.push({
      owner: line.owner,
      steps: steps.map(({ board, move, side }) => ({ board, move, mine: side === line.owner })),
    })
    const start = steps.find((s) => s.side === line.owner)!.move.from
    // 原谱统一摆到菜单那一侧：起点落在红方右半边
    const swap = line.owner === 'black'
    const col = swap ? 8 - (start % 9) : start % 9
    const o = { mirror: col < 4, swap }
    for (const { board, move, side } of steps) {
      if (side !== line.owner) continue
      const key = trickKey(board, o)
      if (!book.entries.has(key)) book.entries.set(key, { from: orient(move.from, o), to: orient(move.to, o) })
    }
  }
  books.set(id, book)
  return book
}

/** 在变例树里找当前局面的下一手，左右镜像都能命中 */
export function xiangqiTrickMove(board: XiangqiBoard, side: XiangqiSide, id: string): XiangqiMove | null {
  const book = trickBook(id)
  for (const o of side === 'red' ? ORIENTS : SWAPPED) {
    const hit = book.entries.get(trickKey(board, o))
    if (hit) return { from: orient(hit.from, o), to: orient(hit.to, o) }
  }
  return null
}

const flip = (i: number, mirror: boolean) => (mirror ? i - (i % 9) * 2 + 8 : i)
const turn = (m: XiangqiMove, mirror: boolean): XiangqiMove => ({ from: flip(m.from, mirror), to: flip(m.to, mirror) })
const same = (a: XiangqiMove, b: XiangqiMove) => a.from === b.from && a.to === b.to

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
  const limit = id === 'doubleChariot' ? -11 : -9
  return own < 20 && materialBalance(board, side) > limit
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
    if (isInCheck(after, otherSide(side))) score += 40

    for (const t of targetsOf(after, move.to)) {
      if (pieceAttacks(board, move.from, t)) continue
      const tk = pieceKind(board[t]!)
      if (t === crossedPawn && id === 'blindDog') score += 70
      else if (invader.has(t)) score += kind === 'r' ? 90 : 60
      else if (tk === 'r') score += 35
      else if (tk === 'n' || tk === 'c') score += 22
    }

    switch (id) {
      case 'ironChariot':
      case 'doubleChariot':
      case 'horseSacrifice':
        if (kind === 'c' && centralCannon(after, move.to, side)) score += move.from % 9 === 4 ? 30 : 70
        if (kind === 'c' && fwd === 4 && from < 4) score += 45
        if (kind === 'c' && fwd >= 7 && from < 7) score += 50
        if (kind === 'r' && fwd === 8 && from < 8) score += 90
        if (kind === 'r' && fwd > from && fwd >= 4) score += 35
        if (kind === 'r' && fwd === 1 && from === 0) score += 40
        if ((kind === 'r' || kind === 'c') && fwd < from && !victim) score -= id !== 'ironChariot' && balance < 0 ? 80 : 40
        break
      case 'daredevil':
        // 巡河炮闪开，让身后的车亮出来
        if (kind === 'c' && from === 4 && fwd === 4) score += Math.max(0, threatsOf(after, side) - before) * 60
        if (kind === 'r' && fwd === 0 && from === 0) score += 45
        if (kind === 'r' && fwd >= 6 && from < 6) score += 50
        if (kind === 'n' && from === 0) score += 40
        break
      case 'blindDog':
        if (kind === 'r' && from === 0 && fwd === 0) {
          const blocked = board.some(
            (p, i) => p && i % 9 === col && pieceKind(p) === 'p' && pieceSide(p) === side && forwardOf(side, i) <= 4,
          )
          score += blocked ? 30 : col === 2 || col === 6 ? 80 : 50
        }
        if (kind === 'r' && from < fwd && (fwd === 6 || fwd === 8)) score += 60
        if (kind === 'r' && crossedPawn >= 0 && col === crossedPawn % 9) score += 25
        if (kind === 'c' && fwd >= 6 && from < 6 && !victim) score -= 20
        break
      case 'stacked': {
        const stacked = board.some(
          (p, i) => p && i !== move.from && pieceSide(p) === side && pieceKind(p) === 'c' && i % 9 === col,
        )
        if (kind === 'c' && stacked) score += 55
        if (kind === 'c' && !stacked && move.from % 9 !== col) score -= 40
        if (kind === 'p' && (col === 0 || col === 8)) score += 60
        if (kind === 'n' && (col === 0 || col === 8 || fwd >= 5)) score += 40
        if (kind === 'r' && (col === 0 || col === 8) && fwd >= 5 && from < 5) score += 70
        if (kind === 'r' && (col === 0 || col === 8) && fwd > from && fwd < 5) score += 30
        break
      }
    }
    // 后排大子尽快出动
    if ((kind === 'n' || kind === 'r') && from === 0) score += 15
    if (kind === 'k') score -= 20
    return score * weight
  }
}

/** 偏离原谱时，沿最接近的一条线继续己方的同一套走法 */
export function xiangqiTrickFollow(
  board: XiangqiBoard,
  side: XiangqiSide,
  id: string,
  history: readonly XiangqiPlayed[],
): XiangqiMove | null {
  const mine = history.filter((m) => pieceSide(m.piece) === side)
  const theirs = history.filter((m) => pieceSide(m.piece) !== side)
  if (!mine.length) return null
  const bait = id === 'blindDog' ? 1 : 4
  const lost = (m: XiangqiPlayed) => !!m.captured && VALUE[pieceKind(m.captured)] >= bait
  const enemyLost = theirs.some(lost)

  const options: Array<{ move: XiangqiMove; score: number }> = []
  for (const line of trickBook(id).lines) {
    if (line.owner !== side) continue
    const own = line.steps.filter((s) => s.mine)
    const other = line.steps.filter((s) => !s.mine)
    const next = own[mine.length]
    if (!next) continue
    for (const mirror of [false, true]) {
      if (!mine.every((m, i) => same(m, turn(own[i]!.move, mirror)))) continue
      const before = line.steps.slice(0, line.steps.indexOf(next))
      // 原谱这一步建立在已经弃子的前提上，现实里也得已经弃过子
      const gaveUp = before.some((s) => !s.mine && s.board[s.move.to] && VALUE[pieceKind(s.board[s.move.to]!)] >= bait)
      if (gaveUp && !enemyLost) continue
      // 已经弃子时，不去套对方拒吃的那条线
      if (!gaveUp && enemyLost && id !== 'stacked' && id !== 'blindDog') continue
      const move = turn(next.move, mirror)
      const piece = board[move.from]
      if (!piece || piece !== next.board[next.move.from] || !canMove(board, side, move)) continue
      const want = next.board[next.move.to]
      const got = board[move.to]
      if (want && (!got || VALUE[pieceKind(got)] < VALUE[pieceKind(want)])) continue
      const recorded = applyMove(next.board, next.move)
      const after = applyMove(board, move)
      const enemy = otherSide(side)
      if (isInCheck(recorded, enemy) && !isInCheck(after, enemy)) continue
      if (moveTradeLoss(board, side, move) > moveTradeLoss(next.board, side, next.move)) continue
      // 原谱这一手威胁的大子，现在也得威胁得到
      const threats = (b: XiangqiBoard, at: number) =>
        targetsOf(b, at).filter((t) => VALUE[pieceKind(b[t]!)] >= 4).length
      if (threats(recorded, next.move.to) > 0 && threats(after, move.to) === 0 && mine.length > 3) continue
      const matched = theirs.filter((m, i) => other[i] && same(m, turn(other[i]!.move, mirror))).length
      const last = theirs.length - 1
      const replied = !!other[last] && same(theirs[last]!, turn(other[last]!.move, mirror))
      // 对方上一手也对得上就跟那条线，否则沿主线走
      options.push({ move, score: replied ? 10 + matched : 0 })
    }
  }
  options.sort((a, b) => b.score - a.score)
  if (options[0]) return options[0].move
  return bait === 4 && enemyLost ? attackAfterSacrifice(board, side, id, mine) : null
}

// 起手在右半边的红方视角 [棋子, 起点行, 起点列, 目标行, 目标列]
type Aim = [XiangqiKind, number, number, number, number]

/** 弃子之后原谱走不下去时，依次尝试的进攻着法 */
const AIMS: Record<string, Aim[]> = {
  horseSacrifice: [
    ['c', 7, 1, 2, 1],
    ['r', 8, 0, 8, 3],
    ['r', 8, 3, 2, 3],
    ['c', 7, 1, 1, 1],
    ['r', 1, 3, 1, 6],
    ['c', 7, 4, 3, 4],
  ],
  ironChariot: [
    ['r', 8, 8, 8, 7],
    ['c', 7, 1, 5, 1],
    ['r', 9, 0, 8, 0],
    ['c', 7, 4, 3, 4],
    ['c', 5, 1, 5, 4],
    ['r', 9, 7, 1, 7],
    ['r', 8, 7, 1, 7],
  ],
  doubleChariot: [
    ['r', 8, 0, 8, 3],
    ['r', 8, 8, 8, 5],
    ['r', 8, 5, 1, 5],
    ['c', 7, 1, 2, 1],
    ['c', 7, 7, 1, 7],
    ['r', 8, 3, 1, 3],
  ],
  daredevil: [
    ['r', 9, 0, 7, 0],
    ['n', 9, 7, 7, 6],
    ['r', 9, 8, 9, 7],
    ['c', 5, 7, 5, 0],
    ['r', 9, 7, 1, 7],
  ],
}

function attackAfterSacrifice(
  board: XiangqiBoard,
  side: XiangqiSide,
  id: string,
  mine: readonly XiangqiPlayed[],
): XiangqiMove | null {
  const aims = AIMS[id]
  if (!aims || side !== 'red' || mine.length > 12) return null
  const mirror = mine[0]!.from % 9 < 4
  for (const [kind, r1, c1, r2, c2] of aims) {
    const move = turn({ from: r1 * 9 + c1, to: r2 * 9 + c2 }, mirror)
    if (board[move.from] !== `r${kind}` || mine.some((m) => same(m, move))) continue
    if (canMove(board, side, move) && moveTradeLoss(board, side, move) === 0) return move
  }
  return null
}
