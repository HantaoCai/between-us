import {
  canMove,
  formatMove,
  initialXiangqiBoard,
  pieceKind,
  pieceSide,
  type XiangqiBoard,
  type XiangqiKind,
  type XiangqiMove,
  type XiangqiPlayed,
  type XiangqiSide,
} from './xiangqi'

/** 红方视角的 [起点行, 起点列, 终点行, 终点列, 棋子] */
type PlanMove = [number, number, number, number, XiangqiKind]

type Opening = {
  id: string
  name: string
  first: string
  plan: PlanMove[]
}

export const XIANGQI_OPENINGS: readonly Opening[] = [
  {
    id: 'central',
    name: '当头炮',
    first: '炮二平五',
    plan: [
      [7, 7, 7, 4, 'c'],
      [9, 7, 7, 6, 'n'],
      [9, 8, 9, 7, 'r'],
      [9, 1, 7, 2, 'n'],
      [6, 2, 5, 2, 'p'],
    ],
  },
  {
    id: 'pawn',
    name: '仙人指路',
    first: '兵七进一',
    plan: [
      [6, 2, 5, 2, 'p'],
      [9, 1, 7, 2, 'n'],
      [9, 7, 7, 6, 'n'],
      [9, 2, 7, 4, 'b'],
      [9, 0, 8, 0, 'r'],
    ],
  },
  {
    id: 'elephant',
    name: '飞相局',
    first: '相三进五',
    plan: [
      [9, 6, 7, 4, 'b'],
      [9, 7, 7, 6, 'n'],
      [9, 1, 7, 2, 'n'],
      [6, 2, 5, 2, 'p'],
      [6, 6, 5, 6, 'p'],
    ],
  },
  {
    id: 'horse',
    name: '起马局',
    first: '马二进三',
    plan: [
      [9, 7, 7, 6, 'n'],
      [6, 6, 5, 6, 'p'],
      [9, 1, 7, 2, 'n'],
      [9, 2, 7, 4, 'b'],
      [9, 8, 8, 8, 'r'],
    ],
  },
  {
    id: 'crossing',
    name: '过宫炮',
    first: '炮二平六',
    plan: [
      [7, 7, 7, 3, 'c'],
      [9, 7, 7, 6, 'n'],
      [9, 8, 9, 7, 'r'],
      [9, 1, 7, 2, 'n'],
      [6, 6, 5, 6, 'p'],
    ],
  },
  {
    id: 'advisor',
    name: '士角炮',
    first: '炮二平四',
    plan: [
      [7, 7, 7, 5, 'c'],
      [9, 7, 7, 6, 'n'],
      [9, 8, 9, 7, 'r'],
      [9, 1, 7, 2, 'n'],
      [9, 2, 7, 4, 'b'],
    ],
  },
]

export type XiangqiOpeningId = string

export type XiangqiOpeningChoice = { id: string; mirror: boolean }

const STORAGE_KEY = 'between-us:xiangqi-opening'
const SIDE_KEY = 'between-us:xiangqi-side'

/** 人机对局玩家选的先后手：red 先手，black 后手 */
export function readXiangqiSoloSide(): XiangqiSide {
  try {
    return localStorage.getItem(SIDE_KEY) === 'black' ? 'black' : 'red'
  } catch {
    return 'red'
  }
}

export function saveXiangqiSoloSide(side: XiangqiSide) {
  try {
    localStorage.setItem(SIDE_KEY, side)
  } catch {
    // 存不下也照样这一局里生效
  }
}

/** 某一方走这套开局的第一手记法 */
export function xiangqiOpeningFirst(id: string, side: XiangqiSide): string {
  const opening = XIANGQI_OPENINGS.find((o) => o.id === id)
  if (!opening) return ''
  if (side === 'red') return opening.first
  const [r1, c1, r2, c2] = opening.plan[0]!
  return formatMove(initialXiangqiBoard(), {
    from: place(r1, c1, side, false),
    to: place(r2, c2, side, false),
  })
}
const BOOK_MOVES = 5

function isXiangqiOpeningId(id: unknown): id is string {
  return id === 'random' || XIANGQI_OPENINGS.some((o) => o.id === id)
}

export function readXiangqiOpening(): XiangqiOpeningId {
  try {
    const id = localStorage.getItem(STORAGE_KEY)
    return isXiangqiOpeningId(id) ? id : 'random'
  } catch {
    return 'random'
  }
}

export function saveXiangqiOpening(id: XiangqiOpeningId) {
  try {
    localStorage.setItem(STORAGE_KEY, id)
  } catch {
    // 存不下也照样这一局里生效
  }
}

export function xiangqiOpeningName(id: XiangqiOpeningId): string {
  return XIANGQI_OPENINGS.find((o) => o.id === id)?.name ?? '随机'
}

/** 指定了开局就照走；随机时每局挑一套并可左右翻转 */
export function chooseXiangqiOpening(
  pref: XiangqiOpeningId,
  side: XiangqiSide,
  history: readonly XiangqiPlayed[] = [],
  previous?: string,
  random: () => number = Math.random,
): XiangqiOpeningChoice {
  if (XIANGQI_OPENINGS.some((o) => o.id === pref)) return { id: pref, mirror: false }
  const first = history.find((m) => pieceSide(m.piece) === side)
  if (first) {
    for (const o of XIANGQI_OPENINGS) {
      const [r1, c1, r2, c2] = o.plan[0]!
      for (const mirror of [false, true]) {
        if (place(r1, c1, side, mirror) === first.from && place(r2, c2, side, mirror) === first.to) {
          return { id: o.id, mirror }
        }
      }
    }
  }
  const pool = XIANGQI_OPENINGS.filter((o) => o.id !== previous)
  const pick = pool[Math.floor(random() * pool.length)]!
  return { id: pick.id, mirror: random() < 0.5 }
}

function place(row: number, col: number, side: XiangqiSide, mirror: boolean): number {
  const r = side === 'red' ? row : 9 - row
  let c = side === 'red' ? col : 8 - col
  if (mirror) c = 8 - c
  return r * 9 + c
}

/** 按开局计划挑下一步；离开计划或计划走完时返回 null */
export function xiangqiBookMove(
  board: XiangqiBoard,
  side: XiangqiSide,
  history: readonly XiangqiPlayed[],
  choice: XiangqiOpeningChoice,
): XiangqiMove | null {
  const opening = XIANGQI_OPENINGS.find((o) => o.id === choice.id)
  if (!opening) return null
  const mine = history.filter((m) => pieceSide(m.piece) === side)
  if (mine.length >= BOOK_MOVES) return null
  if (history.some((m) => m.captured)) return null

  const moves = opening.plan.map(([r1, c1, r2, c2, kind]) => ({
    kind,
    from: place(r1, c1, side, choice.mirror),
    to: place(r2, c2, side, choice.mirror),
  }))
  // 已经不按这套开局走，就交给搜索
  if (!mine.every((m) => moves.some((p) => p.from === m.from && p.to === m.to))) return null

  for (let i = 0; i < moves.length; i++) {
    if (i > 0 && mine.length === 0) return null
    const { kind, from, to } = moves[i]!
    const piece = board[from]
    if (!piece || pieceSide(piece) !== side || pieceKind(piece) !== kind) continue
    if (board[to]) continue
    if (canMove(board, side, { from, to })) return { from, to }
  }
  return null
}
