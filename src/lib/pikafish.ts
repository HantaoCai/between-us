import { assetUrl } from './assetUrl'
import {
  applyMove,
  canMove,
  legalMoves,
  pieceKind,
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
import { xiangqiLevel, type XiangqiLevel, type XiangqiLevelId } from './xiangqiLevel'

type EngineLine = { depth: number; rank: number; move: string; mate: number; cp: number }
type EngineReply = { id: number; best: string; lines: EngineLine[] }

export type PikafishCandidate = { move: XiangqiMove; cp: number; mate: number }

const MATE_CP = 90_000
const BOOT_TIMEOUT = 45_000

export function toUciSquare(index: number): string {
  return `${String.fromCharCode(97 + (index % 9))}${9 - Math.floor(index / 9)}`
}

export function toUciMove(move: XiangqiMove): string {
  return toUciSquare(move.from) + toUciSquare(move.to)
}

export function fromUciMove(text: string): XiangqiMove | null {
  if (!/^[a-i][0-9][a-i][0-9]$/.test(text)) return null
  const at = (f: string, r: string) => (9 - Number(r)) * 9 + (f.charCodeAt(0) - 97)
  return { from: at(text[0]!, text[1]!), to: at(text[2]!, text[3]!) }
}

export function xiangqiFen(board: XiangqiBoard, side: XiangqiSide, quiet = 0): string {
  const rows: string[] = []
  for (let r = 0; r < 10; r++) {
    let row = ''
    let gap = 0
    for (let c = 0; c < 9; c++) {
      const piece = board[r * 9 + c]
      if (!piece) {
        gap += 1
        continue
      }
      if (gap) row += gap
      gap = 0
      row += pieceSide(piece) === 'red' ? pieceKind(piece).toUpperCase() : pieceKind(piece)
    }
    if (gap) row += gap
    rows.push(row)
  }
  return `${rows.join('/')} ${side === 'red' ? 'w' : 'b'} - - ${quiet} 1`
}

/** 带上整局着法，引擎才认得出长将、长捉和重复局面 */
export function uciPosition(board: XiangqiBoard, side: XiangqiSide, history: readonly XiangqiPlayed[]): string {
  if (history.length === 0) return `position fen ${xiangqiFen(board, side)}`
  let root = board
  for (let i = history.length - 1; i >= 0; i--) root = undoPlayed(root, history[i]!)
  return `position fen ${xiangqiFen(root, pieceSide(history[0]!.piece))} moves ${history.map(toUciMove).join(' ')}`
}

export function xiangqiMoveAvoider(board: XiangqiBoard, history: readonly XiangqiPlayed[]) {
  return (m: XiangqiMove) => {
    if (xiangqiFoulMove(board, history, m)) return true
    if (!repeatsPosition(board, history, m)) return false
    const piece = board[m.from]!
    const verdict = xiangqiRepeatVerdict(applyMove(board, m), [...history, { ...m, piece, captured: null }])
    // 对方要变着时可以照走，其余重复局面避开
    return !verdict || verdict.kind === 'repeat' || verdict.loser === pieceSide(piece)
  }
}

let worker: Worker | null = null
let booting: Promise<Worker> | null = null
let failed = false
let seq = 0
let queue: Promise<unknown> = Promise.resolve()
const pending = new Map<number, { resolve: (r: EngineReply) => void; reject: (e: Error) => void }>()

function shutdown(reason: string) {
  worker?.terminate()
  worker = null
  booting = null
  for (const p of pending.values()) p.reject(new Error(reason))
  pending.clear()
}

function engine(): Promise<Worker> {
  if (booting) return booting
  booting = new Promise<Worker>((resolve, reject) => {
    if (typeof Worker === 'undefined') {
      reject(new Error('Worker unavailable'))
      return
    }
    const w = new Worker(assetUrl('engines/pikafish/worker.js'))
    worker = w
    const fail = (message: string) => {
      window.clearTimeout(timer)
      shutdown(message)
      reject(new Error(message))
    }
    const timer = window.setTimeout(() => fail('皮卡鱼加载超时'), BOOT_TIMEOUT)
    w.onerror = (e) => fail(e.message || '皮卡鱼出错')
    w.onmessage = (event: MessageEvent<EngineReply & { type?: string; message?: string }>) => {
      const data = event.data
      if (data.type === 'ready') {
        window.clearTimeout(timer)
        resolve(w)
      } else if (data.type === 'failed') {
        fail(data.message ?? '皮卡鱼加载失败')
      } else {
        pending.get(data.id)?.resolve(data)
        pending.delete(data.id)
      }
    }
    w.postMessage({ type: 'boot' })
  }).catch((err: unknown) => {
    failed = true
    booting = null
    throw err
  })
  return booting
}

let ready = false

export function isPikafishReady(): boolean {
  return ready && !!worker
}

/** 提前把引擎载入后台 */
export function warmPikafish() {
  if (failed) return
  engine().then(
    () => {
      ready = true
    },
    () => {},
  )
}

function search(position: string, go: string, multipv: number, limitMs: number): Promise<EngineReply> {
  const run = async () => {
    // 加载失败后本次打开页面都改用旧引擎，免得每一步都重下权重
    if (failed) throw new Error('皮卡鱼不可用')
    const w = await engine()
    ready = true
    const id = ++seq
    return new Promise<EngineReply>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        failed = true
        shutdown('皮卡鱼搜索超时')
      }, limitMs + 8_000)
      pending.set(id, {
        resolve: (r) => {
          window.clearTimeout(timer)
          resolve(r)
        },
        reject: (e) => {
          window.clearTimeout(timer)
          reject(e)
        },
      })
      w.postMessage({ id, position, go, multipv })
    })
  }
  const next = queue.then(run)
  queue = next.catch(() => {})
  return next
}

/** 低难度从差距不大的候选里随机挑一手 */
export function chooseCandidate(
  lines: readonly PikafishCandidate[],
  level: XiangqiLevel,
  bias?: (move: XiangqiMove) => number,
  random: () => number = Math.random,
): XiangqiMove | null {
  const top = lines[0]
  if (!top) return null
  if (top.cp > MATE_CP && level.slack === 0) return top.move
  const scored = lines
    .map((l) => ({ move: l.move, value: l.cp + (bias ? bias(l.move) : 0) }))
    .sort((a, b) => b.value - a.value)
  const best = scored[0]!
  if (level.slack <= 0 || best.value > MATE_CP) return best.move
  const pool = scored.filter((s) => s.value >= best.value - level.slack)
  return pool[Math.floor(random() * pool.length)]!.move
}

function candidates(reply: EngineReply, board: XiangqiBoard, side: XiangqiSide): PikafishCandidate[] {
  const out: PikafishCandidate[] = []
  for (const line of reply.lines) {
    const move = fromUciMove(line.move)
    if (move && canMove(board, side, move) && !out.some((c) => c.move.from === move.from && c.move.to === move.to)) {
      out.push({ move, cp: line.cp, mate: line.mate })
    }
  }
  const best = fromUciMove(reply.best)
  if (best && canMove(board, side, best)) {
    const at = out.findIndex((c) => c.move.from === best.from && c.move.to === best.to)
    if (at > 0) out.unshift(out.splice(at, 1)[0]!)
    if (at < 0) out.unshift({ move: best, cp: out[0]?.cp ?? 0, mate: 0 })
  }
  return out
}

export type PikafishPlan = {
  level: XiangqiLevelId
  book?: XiangqiMove | null
  bookSlack?: number
  bias?: (move: XiangqiMove) => number
  fallbackBias?: (move: XiangqiMove) => number
  cancelled?: () => boolean
}

/** 按难度让皮卡鱼走一步；引擎不可用时抛错，由调用方兜底 */
export async function pikafishMove(
  board: XiangqiBoard,
  side: XiangqiSide,
  history: readonly XiangqiPlayed[],
  plan: PikafishPlan,
): Promise<XiangqiMove | null> {
  const all = legalMoves(board, side)
  const avoid = xiangqiMoveAvoider(board, history)
  const allowed = all.filter((m) => !avoid(m))
  const moves = allowed.length ? allowed : all
  if (moves.length === 0) return null
  if (moves.length === 1) return moves[0]!

  const level = xiangqiLevel(plan.level)
  const position = uciPosition(board, side, history)
  const limits = `go depth ${level.depth} movetime ${level.movetime}`
  const same = (a: XiangqiMove, b: XiangqiMove) => a.from === b.from && a.to === b.to
  const within = (list: readonly XiangqiMove[]) =>
    list.length === all.length ? '' : ` searchmoves ${list.map(toUciMove).join(' ')}`

  const look = async (multipv: number, list: readonly XiangqiMove[] = moves) => {
    if (plan.cancelled?.()) throw new Error('cancelled')
    const reply = await search(position, limits + within(list), Math.min(multipv, list.length), level.movetime)
    return candidates(reply, board, side)
  }

  let bias = plan.bias
  const lines = await look(bias ? Math.max(level.multipv, 6) : level.multipv)
  const top = lines[0]
  if (!top) throw new Error('皮卡鱼没有给出着法')

  const book = plan.book && moves.some((m) => same(m, plan.book!)) ? plan.book : null
  if (book) {
    if (top.cp > MATE_CP) return top.move
    if (same(book, top.move)) return book
    const line = lines.find((l) => same(l.move, book)) ?? (await look(1, [book]))[0]
    if (!line || line.cp >= top.cp - (plan.bookSlack ?? 150)) return book
    if (plan.fallbackBias) {
      bias = plan.fallbackBias
      return chooseCandidate(await look(Math.max(level.multipv, 6)), level, bias)
    }
  }
  return chooseCandidate(lines, level, bias)
}
