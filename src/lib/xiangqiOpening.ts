import {
  canMove,
  formatMove,
  initialXiangqiBoard,
  pieceKind,
  legalMoves,
  moveTradeLoss,
  pieceSide,
  type XiangqiBoard,
  type XiangqiKind,
  type XiangqiMove,
  type XiangqiPlayed,
  type XiangqiSide,
} from './xiangqi'
import {
  XIANGQI_TRICK_LINES,
  xiangqiTrickActive,
  xiangqiTrickBias,
  xiangqiTrickFollow,
  xiangqiTrickMove,
} from './xiangqiTricks'

/** 红方视角的 [起点行, 起点列, 终点行, 终点列, 棋子] */
type PlanMove = [number, number, number, number, XiangqiKind]

type Opening = {
  id: string
  name: string
  first: string
  plan: PlanMove[]
  /** 飞刀布局：可以弃子，随机开局时不选 */
  trick?: boolean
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
  {
    id: 'blindDog',
    name: '瞎眼狗',
    first: '兵三进一',
    trick: true,
    plan: [
      [6, 6, 5, 6, 'p'],
      [9, 6, 7, 4, 'b'],
      [9, 7, 8, 5, 'n'],
    ],
  },
  {
    id: 'ironChariot',
    name: '铁滑车',
    first: '车一进一',
    trick: true,
    plan: [
      [9, 8, 8, 8, 'r'],
      [7, 7, 7, 4, 'c'],
      [8, 8, 8, 7, 'r'],
    ],
  },
  {
    id: 'doubleChariot',
    name: '双铁滑车',
    first: '车一进一',
    trick: true,
    plan: [
      [9, 8, 8, 8, 'r'],
      [9, 0, 8, 0, 'r'],
      [8, 0, 8, 3, 'r'],
    ],
  },
  {
    id: 'daredevil',
    name: '敢死炮',
    first: '炮二进二',
    trick: true,
    plan: [
      [7, 7, 5, 7, 'c'],
      [7, 1, 7, 7, 'c'],
    ],
  },
  {
    id: 'stacked',
    name: '叠炮',
    first: '炮二进一',
    trick: true,
    plan: [
      [7, 7, 6, 7, 'c'],
      [7, 1, 7, 7, 'c'],
    ],
  },
  {
    id: 'horseSacrifice',
    name: '弃马十三着',
    first: '炮二平五',
    trick: true,
    plan: [
      [7, 7, 7, 4, 'c'],
      [9, 7, 7, 6, 'n'],
      [9, 8, 8, 8, 'r'],
      [8, 8, 8, 3, 'r'],
    ],
  },
]

export function isXiangqiTrick(id: string): boolean {
  return !!XIANGQI_OPENINGS.find((o) => o.id === id)?.trick
}

export type XiangqiOpeningId = string

/** 玩家要执哪一方，电脑才能按原谱走出这套飞刀 */
export function xiangqiTrickPlayerSide(id: string): XiangqiSide | null {
  const owner = isXiangqiTrick(id) ? XIANGQI_TRICK_LINES[id]?.[0]?.owner : undefined
  if (!owner) return null
  return owner === 'red' ? 'black' : 'red'
}

/** 先后手对不上的飞刀退回随机 */
export function xiangqiOpeningForSide(id: XiangqiOpeningId, playerSide: XiangqiSide): XiangqiOpeningId {
  const need = xiangqiTrickPlayerSide(id)
  return need && need !== playerSide ? 'random' : id
}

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
/** 飞刀布局抛出诱饵需要的步数 */
/** 对方不理诱饵时，照样摆出这套布局的架子 */
const TRICK_DECLINED: Record<string, PlanMove[]> = {
  ironChariot: [
    [7, 7, 7, 4, 'c'],
    [9, 7, 7, 6, 'n'],
    [8, 8, 8, 3, 'r'],
    [7, 1, 5, 1, 'c'],
  ],
  doubleChariot: [
    [9, 0, 8, 0, 'r'],
    [8, 0, 8, 3, 'r'],
    [7, 7, 7, 4, 'c'],
  ],
  blindDog: [
    [9, 6, 7, 4, 'b'],
    [9, 7, 7, 6, 'n'],
    [9, 1, 7, 2, 'n'],
  ],
}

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
  const chosen = XIANGQI_OPENINGS.find((o) => o.id === pref)
  if (chosen) {
    const mine = history.find((m) => pieceSide(m.piece) === side)
    if (mine && chosen.trick) {
      const [r1, c1, r2, c2] = chosen.plan[0]!
      const mirror = place(r1, c1, side, true) === mine.from && place(r2, c2, side, true) === mine.to
      return { id: pref, mirror }
    }
    // 瞎眼狗对着对方挺起的兵卒走
    const first = history[0]
    if (pref === 'blindDog' && first && pieceSide(first.piece) !== side && pieceKind(first.piece) === 'p') {
      const [r1, c1] = chosen.plan[0]!
      return { id: pref, mirror: place(r1, c1, side, true) % 9 === first.to % 9 }
    }
    // 叠炮架在对方当头炮原来的那一侧
    if (pref === 'stacked' && first && pieceSide(first.piece) !== side && pieceKind(first.piece) === 'c') {
      const [r1, c1] = chosen.plan[0]!
      return { id: pref, mirror: place(r1, c1, side, true) % 9 === first.from % 9 }
    }
    return { id: pref, mirror: false }
  }
  const classic = XIANGQI_OPENINGS.filter((o) => !o.trick)
  const first = history.find((m) => pieceSide(m.piece) === side)
  if (first) {
    for (const o of classic) {
      const [r1, c1, r2, c2] = o.plan[0]!
      for (const mirror of [false, true]) {
        if (place(r1, c1, side, mirror) === first.from && place(r2, c2, side, mirror) === first.to) {
          return { id: o.id, mirror }
        }
      }
    }
  }
  const pool = classic.filter((o) => o.id !== previous)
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
  if (opening.trick && mine.length > 0) {
    const trick = xiangqiTrickMove(board, side, opening.id)
    if (trick) return trick
    if (xiangqiTrickActive(board, side, history, opening.id)) {
      const follow = xiangqiTrickFollow(board, side, opening.id, history)
      if (follow) return follow
    }
  }
  if (mine.length >= BOOK_MOVES) return null
  if (!opening.trick && history.some((m) => m.captured)) return null

  const sacrificed = history.some((m) => m.captured && pieceSide(m.captured) === side)
  const declined = opening.trick && mine.length > 0 && !sacrificed ? TRICK_DECLINED[opening.id] : undefined
  const plan = declined ? [opening.plan[0]!, ...declined] : opening.plan
  const moves = plan.map(([r1, c1, r2, c2, kind]) => ({
    kind,
    from: place(r1, c1, side, choice.mirror),
    to: place(r2, c2, side, choice.mirror),
  }))
  // 已经不按这套开局走，就交给搜索
  const planned = (m: XiangqiPlayed) =>
    moves.some((p) => p.from === m.from && p.to === m.to) || (!!opening.trick && !!m.captured)
  if (!mine.every(planned)) return null

  // 敢死炮送出去没人吃，就交给搜索决定怎么收
  if (opening.id === 'daredevil' && mine.length >= 2 && !sacrificed) return null

  if (opening.trick && sacrificed) {
    const regain = legalMoves(board, side).find((m) => {
      const victim = board[m.to]
      return (
        !!victim &&
        pieceKind(board[m.from]!) !== 'c' &&
        ['r', 'n', 'c'].includes(pieceKind(victim)) &&
        moveTradeLoss(board, side, m) === 0
      )
    })
    // 弃子之后能把侵入的大子吃回来，先吃再回到计划
    if (regain) return regain
  }

  for (let i = 0; i < moves.length; i++) {
    if (i > 0 && mine.length === 0) return null
    const { kind, from, to } = moves[i]!
    const piece = board[from]
    if (!piece || pieceSide(piece) !== side || pieceKind(piece) !== kind) continue
    if (mine.some((m) => m.from === from && m.to === to)) continue
    if (board[to] && !(opening.trick && canMove(board, side, { from, to }) && moveTradeLoss(board, side, { from, to }) === 0)) {
      continue
    }
    if (canMove(board, side, { from, to })) return { from, to }
  }
  return null
}

/** 电脑这一手要用的开局库与飞刀思路 */
export function xiangqiOpeningPlan(
  board: XiangqiBoard,
  side: XiangqiSide,
  history: readonly XiangqiPlayed[],
  choice: XiangqiOpeningChoice,
): {
  book: XiangqiMove | null
  bookSlack?: number
  bias?: (move: XiangqiMove) => number
  fallbackBias?: (move: XiangqiMove) => number
} {
  const opening = XIANGQI_OPENINGS.find((o) => o.id === choice.id)
  const book = xiangqiBookMove(board, side, history, choice)
  if (!opening?.trick) return { book }
  if (book) {
    // 原谱上的着法放手去走，仿照原谱或兜底的着法收紧一些
    if (xiangqiTrickMove(board, side, opening.id)) return { book, bookSlack: 1200 }
    const active = xiangqiTrickActive(board, side, history, opening.id)
    return { book, bookSlack: 500, fallbackBias: active ? xiangqiTrickBias(board, side, opening.id) : undefined }
  }
  const first = history.find((m) => pieceSide(m.piece) === side)
  const [r1, c1, r2, c2] = opening.plan[0]!
  const started =
    !!first &&
    [false, true].some((mirror) => place(r1, c1, side, mirror) === first.from && place(r2, c2, side, mirror) === first.to)
  if (!started || !xiangqiTrickActive(board, side, history, opening.id)) return { book }
  return { book, bias: xiangqiTrickBias(board, side, opening.id) }
}
