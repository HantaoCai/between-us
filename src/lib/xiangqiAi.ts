import {
  legalMoves,
  pieceKind,
  pieceSide,
  type XiangqiBoard,
  type XiangqiKind,
  type XiangqiMove,
  type XiangqiSide,
} from './xiangqi'

// 内部用整数棋盘原地走子、撤子，速度足够做更深层的搜索
const K = 1
const A = 2
const B = 3
const N = 4
const R = 5
const C = 6
const P = 7
const KIND_CODE: Record<XiangqiKind, number> = { k: K, a: A, b: B, n: N, r: R, c: C, p: P }
const VALUE = [0, 0, 200, 210, 430, 1000, 480, 80]

const MATE = 100_000
const INF = 1_000_000
const MAX_PLY = 64
const DEFAULT_MAX_DEPTH = 12
const DEFAULT_TIME_MS = 1100

const ROW = new Int8Array(90)
const COL = new Int8Array(90)
for (let i = 0; i < 90; i++) {
  ROW[i] = Math.floor(i / 9)
  COL[i] = i % 9
}

const DIRS: Array<[number, number]> = [[-1, 0], [1, 0], [0, -1], [0, 1]]
const DIAGS: Array<[number, number]> = [[-1, -1], [-1, 1], [1, -1], [1, 1]]
const HOPS: Array<[number, number]> = [[-2, -1], [-2, 1], [2, -1], [2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2]]

function inside(r: number, c: number) {
  return r >= 0 && r < 10 && c >= 0 && c < 9
}
function palace(side: number, r: number, c: number) {
  if (c < 3 || c > 5) return false
  return side === 0 ? r >= 7 && r <= 9 : r >= 0 && r <= 2
}

type Jump = { to: number; leg: number }
const kingTo: number[][] = []
const advTo: number[][] = []
const eleTo: Jump[][] = []
const horseTo: Jump[][] = []
const horseFrom: Jump[][] = []
const pawnTo: number[][] = []
const ray: number[][] = []

for (let side = 0; side < 2; side++) {
  for (let i = 0; i < 90; i++) {
    const r = ROW[i]!
    const c = COL[i]!
    const idx = side * 90 + i
    kingTo[idx] = DIRS.filter(([dr, dc]) => palace(side, r + dr, c + dc)).map(([dr, dc]) => (r + dr) * 9 + c + dc)
    advTo[idx] = DIAGS.filter(([dr, dc]) => palace(side, r + dr, c + dc)).map(([dr, dc]) => (r + dr) * 9 + c + dc)
    eleTo[idx] = DIAGS.filter(([dr, dc]) => {
      const tr = r + dr * 2
      return inside(tr, c + dc * 2) && (side === 0 ? tr >= 5 : tr <= 4)
    }).map(([dr, dc]) => ({ to: (r + dr * 2) * 9 + c + dc * 2, leg: (r + dr) * 9 + c + dc }))
    const fwd = side === 0 ? -1 : 1
    const pawns: number[] = []
    if (inside(r + fwd, c)) pawns.push((r + fwd) * 9 + c)
    if (side === 0 ? r <= 4 : r >= 5) {
      if (c > 0) pawns.push(i - 1)
      if (c < 8) pawns.push(i + 1)
    }
    pawnTo[idx] = pawns
  }
}
for (let i = 0; i < 90; i++) {
  const r = ROW[i]!
  const c = COL[i]!
  const hops = HOPS.filter(([dr, dc]) => inside(r + dr, c + dc))
  horseTo[i] = hops.map(([dr, dc]) => ({
    to: (r + dr) * 9 + c + dc,
    leg: Math.abs(dr) === 2 ? (r + dr / 2) * 9 + c : r * 9 + c + dc / 2,
  }))
  horseFrom[i] = hops.map(([dr, dc]) => {
    const fr = r + dr
    const fc = c + dc
    return {
      to: fr * 9 + fc,
      leg: Math.abs(dr) === 2 ? (fr - dr / 2) * 9 + fc : fr * 9 + fc - dc / 2,
    }
  })
  for (let d = 0; d < 4; d++) {
    const [dr, dc] = DIRS[d]!
    const line: number[] = []
    for (let tr = r + dr, tc = c + dc; inside(tr, tc); tr += dr, tc += dc) line.push(tr * 9 + tc)
    ray[i * 4 + d] = line
  }
}

/** 红方视角的位置分：10 行，从上（对方底线）到下（己方底线） */
const PST_RAW: Record<number, number[]> = {
  [P]: [
    0, 3, 6, 9, 12, 9, 6, 3, 0,
    18, 40, 60, 80, 100, 80, 60, 40, 18,
    16, 32, 48, 66, 80, 66, 48, 32, 16,
    14, 24, 32, 44, 50, 44, 32, 24, 14,
    10, 16, 24, 32, 36, 32, 24, 16, 10,
    -4, 0, 10, 0, 14, 0, 10, 0, -4,
    -8, 0, -2, 0, 4, 0, -2, 0, -8,
    0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0,
  ],
  [N]: [
    -10, 6, 14, 14, 8, 14, 14, 6, -10,
    -6, 14, 30, 22, 10, 22, 30, 14, -6,
    0, 18, 24, 34, 30, 34, 24, 18, 0,
    0, 20, 26, 38, 32, 38, 26, 20, 0,
    -2, 18, 22, 30, 30, 30, 22, 18, -2,
    -4, 16, 20, 26, 26, 26, 20, 16, -4,
    -8, 8, 14, 16, 14, 16, 14, 8, -8,
    -10, 0, 14, 8, -6, 8, 14, 0, -10,
    -12, -2, 2, 0, -20, 0, 2, -2, -12,
    -20, -14, -6, -6, -10, -6, -6, -14, -20,
  ],
  [R]: [
    16, 20, 18, 26, 30, 26, 18, 20, 16,
    18, 26, 24, 34, 40, 34, 24, 26, 18,
    14, 22, 20, 30, 34, 30, 20, 22, 14,
    16, 26, 24, 34, 36, 34, 24, 26, 16,
    18, 28, 28, 36, 38, 36, 28, 28, 18,
    12, 24, 22, 30, 32, 30, 22, 24, 12,
    0, 12, 8, 18, 20, 18, 8, 12, 0,
    -4, 8, 4, 14, 14, 14, 4, 8, -4,
    0, 10, 6, 14, 6, 14, 6, 10, 0,
    -14, 10, 4, 16, 0, 16, 4, 10, -14,
  ],
  [C]: [
    14, 10, 0, -6, -10, -6, 0, 10, 14,
    6, 6, 6, 0, -6, 0, 6, 6, 6,
    6, 6, 6, 4, 8, 4, 6, 6, 6,
    2, 4, 4, 6, 12, 6, 4, 4, 2,
    0, 4, 4, 6, 14, 6, 4, 4, 0,
    -2, 2, 6, 4, 14, 4, 6, 2, -2,
    0, 2, 2, 2, 12, 2, 2, 2, 0,
    2, 2, 4, 8, 18, 8, 4, 2, 2,
    0, 2, 4, 4, 6, 4, 4, 2, 0,
    0, 0, 2, 4, 4, 4, 2, 0, 0,
  ],
  [A]: [
    0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, -4, 0, -4, 0, 0, 0,
    0, 0, 0, 0, 12, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0,
  ],
  [B]: [
    0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, -6, 0, 0, 0, -6, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0,
    -8, 0, 0, 0, 14, 0, 0, 0, -8,
    0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 2, 0, 0, 0, 2, 0, 0,
  ],
  [K]: [
    0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, -30, -30, -30, 0, 0, 0,
    0, 0, 0, -14, -14, -14, 0, 0, 0,
    0, 0, 0, 0, 8, 0, 0, 0, 0,
  ],
}

const PST = new Int16Array(16 * 90)
for (let kind = 1; kind <= 7; kind++) {
  for (let i = 0; i < 90; i++) {
    const v = VALUE[kind]! + PST_RAW[kind]![i]!
    PST[kind * 90 + i] = v
    PST[(kind + 8) * 90 + (9 - ROW[i]!) * 9 + COL[i]!] = -v
  }
}

let seed = 0x9e3779b9
function rand32() {
  seed ^= seed << 13
  seed ^= seed >>> 17
  seed ^= seed << 5
  return seed | 0
}
const ZA = new Int32Array(16 * 90).map(() => rand32())
const ZB = new Int32Array(16 * 90).map(() => rand32())
const ZSIDE_A = rand32()
const ZSIDE_B = rand32()

const TT_BITS = 18
const TT_SIZE = 1 << TT_BITS
const ttKey = new Int32Array(TT_SIZE)
const ttScore = new Int32Array(TT_SIZE)
const ttMove = new Int16Array(TT_SIZE)
const ttDepth = new Int8Array(TT_SIZE)
const ttFlag = new Int8Array(TT_SIZE)
const EXACT = 1
const LOWER = 2
const UPPER = 3

const encode = (from: number, to: number) => from | (to << 7)
const fromOf = (m: number) => m & 127
const toOf = (m: number) => m >> 7
const decode = (m: number): XiangqiMove => ({ from: fromOf(m), to: toOf(m) })

class Searcher {
  b = new Int8Array(90)
  side = 0
  king = [0, 0]
  score = 0
  ha = 0
  hb = 0
  nodes = 0
  cap = Infinity
  deadline = Infinity
  aborted = false
  lists = Array.from({ length: MAX_PLY + 1 }, () => new Int16Array(128))
  order = Array.from({ length: MAX_PLY + 1 }, () => new Int32Array(128))
  killers = new Int16Array((MAX_PLY + 1) * 2)
  hist = new Int32Array(16 * 90)
  path = new Int32Array(MAX_PLY + 1)
  evasionLimit = 16
  attacker = -1

  constructor(board: XiangqiBoard, side: XiangqiSide) {
    for (let i = 0; i < 90; i++) {
      const p = board[i]
      if (!p) continue
      const s = pieceSide(p) === 'red' ? 0 : 1
      const k = KIND_CODE[pieceKind(p)]
      const code = k + s * 8
      this.b[i] = code
      if (k === K) this.king[s] = i
      this.toggle(code, i)
      this.score += PST[code * 90 + i]!
    }
    this.side = side === 'red' ? 0 : 1
    if (this.side) this.flip()
  }

  toggle(p: number, sq: number) {
    this.ha ^= ZA[p * 90 + sq]!
    this.hb ^= ZB[p * 90 + sq]!
  }

  flip() {
    this.ha ^= ZSIDE_A
    this.hb ^= ZSIDE_B
  }

  make(m: number): number {
    const f = fromOf(m)
    const t = toOf(m)
    const p = this.b[f]!
    const cap = this.b[t]!
    this.toggle(p, f)
    this.toggle(p, t)
    this.score += PST[p * 90 + t]! - PST[p * 90 + f]!
    if (cap) {
      this.toggle(cap, t)
      this.score -= PST[cap * 90 + t]!
    }
    this.b[t] = p
    this.b[f] = 0
    if ((p & 7) === K) this.king[this.side] = t
    this.side ^= 1
    this.flip()
    return cap
  }

  unmake(m: number, cap: number) {
    this.side ^= 1
    this.flip()
    const f = fromOf(m)
    const t = toOf(m)
    const p = this.b[t]!
    this.b[f] = p
    this.b[t] = cap
    this.toggle(p, f)
    this.toggle(p, t)
    this.score -= PST[p * 90 + t]! - PST[p * 90 + f]!
    if (cap) {
      this.toggle(cap, t)
      this.score += PST[cap * 90 + t]!
    }
    if ((p & 7) === K) this.king[this.side] = f
  }

  inCheck(s: number): boolean {
    const b = this.b
    const k = this.king[s]!
    const e = (s ^ 1) * 8
    for (let d = 0; d < 4; d++) {
      const line = ray[k * 4 + d]!
      let j = 0
      for (; j < line.length; j++) {
        const p = b[line[j]!]!
        if (!p) continue
        if (p === e + R || p === e + K) return true
        break
      }
      for (j++; j < line.length; j++) {
        const p = b[line[j]!]!
        if (!p) continue
        if (p === e + C) return true
        break
      }
    }
    for (const h of horseFrom[k]!) {
      if (b[h.to] === e + N && !b[h.leg]) return true
    }
    const r = ROW[k]!
    const c = COL[k]!
    const pr = s === 0 ? r - 1 : r + 1
    if (b[pr * 9 + c] === e + P) return true
    return b[k - 1] === e + P || b[k + 1] === e + P
  }

  gen(ply: number, capturesOnly: boolean): number {
    const b = this.b
    const out = this.lists[ply]!
    const s = this.side
    const base = s * 8
    let n = 0
    const add = (f: number, t: number) => {
      const q = b[t]!
      if (q ? (q & 8) !== base : !capturesOnly) out[n++] = encode(f, t)
    }
    for (let i = 0; i < 90; i++) {
      const p = b[i]!
      if (!p || (p & 8) !== base) continue
      switch (p & 7) {
        case K: for (const t of kingTo[s * 90 + i]!) add(i, t); break
        case A: for (const t of advTo[s * 90 + i]!) add(i, t); break
        case B: for (const j of eleTo[s * 90 + i]!) if (!b[j.leg]) add(i, j.to); break
        case N: for (const j of horseTo[i]!) if (!b[j.leg]) add(i, j.to); break
        case P: for (const t of pawnTo[s * 90 + i]!) add(i, t); break
        case R:
          for (let d = 0; d < 4; d++) {
            const line = ray[i * 4 + d]!
            for (let j = 0; j < line.length; j++) {
              const t = line[j]!
              if (b[t]) { add(i, t); break }
              if (!capturesOnly) out[n++] = encode(i, t)
            }
          }
          break
        default:
          for (let d = 0; d < 4; d++) {
            const line = ray[i * 4 + d]!
            let j = 0
            for (; j < line.length; j++) {
              const t = line[j]!
              if (b[t]) break
              if (!capturesOnly) out[n++] = encode(i, t)
            }
            for (j++; j < line.length; j++) {
              const t = line[j]!
              if (b[t]) { add(i, t); break }
            }
          }
      }
    }
    return n
  }

  sortScore(ply: number, n: number, tt: number) {
    const list = this.lists[ply]!
    const ord = this.order[ply]!
    const k1 = this.killers[ply * 2]
    const k2 = this.killers[ply * 2 + 1]
    for (let i = 0; i < n; i++) {
      const m = list[i]!
      const f = fromOf(m)
      const t = toOf(m)
      const q = this.b[t]!
      const p = this.b[f]!
      if (m === tt) ord[i] = 1 << 30
      else if (q) ord[i] = (1 << 24) + VALUE[q & 7]! * 16 - VALUE[p & 7]!
      else if (m === k1) ord[i] = 1 << 23
      else if (m === k2) ord[i] = 1 << 22
      else {
        const gain = PST[p * 90 + t]! - PST[p * 90 + f]!
        ord[i] = this.hist[p * 90 + t]! + (p & 8 ? -gain : gain)
      }
    }
  }

  pick(ply: number, i: number, n: number): number {
    const list = this.lists[ply]!
    const ord = this.order[ply]!
    let best = i
    for (let j = i + 1; j < n; j++) if (ord[j]! > ord[best]!) best = j
    const m = list[best]!
    if (best !== i) {
      list[best] = list[i]!
      list[i] = m
      ord[best] = ord[i]!
    }
    return m
  }

  tick(): boolean {
    if (this.aborted) return true
    this.nodes++
    if (this.nodes > this.cap || ((this.nodes & 1023) === 0 && Date.now() >= this.deadline)) {
      this.aborted = true
    }
    return this.aborted
  }

  evaluate(): number {
    let v = this.score
    // 断士少象让防守变弱
    let ra = 0, rb = 0, ba = 0, bb = 0
    for (let r = 0; r < 5; r++) {
      for (let c = 0; c < 9; c++) {
        const top = this.b[r * 9 + c]!
        const bot = this.b[(9 - r) * 9 + c]!
        if (top === 8 + A) ba++
        else if (top === 8 + B) bb++
        if (bot === A) ra++
        else if (bot === B) rb++
      }
    }
    if (ra === 2 && rb === 2) v += 30
    if (ba === 2 && bb === 2) v -= 30
    if (this.attacker >= 0) {
      // 飞刀方：轻子力、重进攻
      const s = this.attacker
      let push = 0
      for (let i = 0; i < 90; i++) {
        const p = this.b[i]!
        if (!p) continue
        const k = p & 7
        if (k !== R && k !== N && k !== C) continue
        const own = (p & 8) === s * 8
        const fwd = s === 0 ? 9 - ROW[i]! : ROW[i]!
        // 轻子力，同时奖励前出和靠近对方九宫
        const near = Math.max(0, 4 - Math.abs(COL[i]! - 4)) * (fwd >= 5 ? 3 : 0)
        push += own ? -VALUE[k]! * 0.1 + fwd * 5 + near + (fwd >= 5 ? 12 : 0) : VALUE[k]! * 0.1
      }
      v += s === 0 ? push : -push
    }
    return this.side === 0 ? v + 8 : -v + 8
  }

  /** 叶节点继续把吃子算完，避免把会被反吃的子当成白赚 */
  quiesce(alpha: number, beta: number, ply: number): number {
    if (this.tick()) return 0
    if (ply >= MAX_PLY) return this.evaluate()
    const checked = ply < this.evasionLimit && this.inCheck(this.side)
    let best = -INF
    if (!checked) {
      best = this.evaluate()
      if (best >= beta) return best
      if (best > alpha) alpha = best
    }
    const n = this.gen(ply, !checked)
    this.sortScore(ply, n, 0)
    for (let i = 0; i < n; i++) {
      const m = this.pick(ply, i, n)
      const cap = this.make(m)
      if (this.inCheck(this.side ^ 1)) {
        this.unmake(m, cap)
        continue
      }
      const v = -this.quiesce(-beta, -alpha, ply + 1)
      this.unmake(m, cap)
      if (this.aborted) return 0
      if (v > best) {
        best = v
        if (v > alpha) {
          alpha = v
          if (v >= beta) break
        }
      }
    }
    return best === -INF ? -MATE + ply : best
  }

  hasAttackers(s: number): boolean {
    const base = s * 8
    for (let i = 0; i < 90; i++) {
      const p = this.b[i]!
      if (p === base + R || p === base + N || p === base + C) return true
    }
    return false
  }

  search(depth: number, alpha: number, beta: number, ply: number, nullOk: boolean): number {
    if (this.tick()) return 0
    for (let j = ply - 2; j >= 0; j -= 2) if (this.path[j] === this.ha) return -10
    if (ply >= MAX_PLY - 1) return this.evaluate()
    this.path[ply] = this.ha

    const checked = this.inCheck(this.side)
    if (checked && depth < 2) depth++
    if (depth <= 0) {
      this.evasionLimit = ply + 4
      return this.quiesce(alpha, beta, ply)
    }

    const slot = this.hb & (TT_SIZE - 1)
    let tt = 0
    if (ttFlag[slot] && ttKey[slot] === this.ha) {
      tt = ttMove[slot]!
      if (ttDepth[slot]! >= depth) {
        const v = fromTT(ttScore[slot]!, ply)
        const fl = ttFlag[slot]
        if (fl === EXACT || (fl === LOWER && v >= beta) || (fl === UPPER && v <= alpha)) return v
      }
    }

    if (nullOk && !checked && depth >= 3 && this.evaluate() >= beta && this.hasAttackers(this.side)) {
      this.side ^= 1
      this.flip()
      const v = -this.search(depth - 3, -beta, -beta + 1, ply + 1, false)
      this.side ^= 1
      this.flip()
      if (this.aborted) return 0
      if (v >= beta) return beta
    }

    const n = this.gen(ply, false)
    this.sortScore(ply, n, tt)
    const alpha0 = alpha
    let best = -INF
    let bestMove = 0
    let legal = 0
    for (let i = 0; i < n; i++) {
      const m = this.pick(ply, i, n)
      const p = this.b[fromOf(m)]!
      const cap = this.make(m)
      if (this.inCheck(this.side ^ 1)) {
        this.unmake(m, cap)
        continue
      }
      legal++
      let v: number
      if (legal === 1) {
        v = -this.search(depth - 1, -beta, -alpha, ply + 1, true)
      } else {
        const quiet = !cap && !checked && m !== tt
        const reduce = quiet && depth >= 3 && legal > 4 && !this.inCheck(this.side) ? 1 : 0
        v = -this.search(depth - 1 - reduce, -alpha - 1, -alpha, ply + 1, true)
        if (v > alpha && (reduce || v < beta)) v = -this.search(depth - 1, -beta, -alpha, ply + 1, true)
      }
      this.unmake(m, cap)
      if (this.aborted) return 0
      if (v > best) {
        best = v
        bestMove = m
        if (v > alpha) {
          alpha = v
          if (v >= beta) {
            if (!cap) {
              if (this.killers[ply * 2] !== m) {
                this.killers[ply * 2 + 1] = this.killers[ply * 2]!
                this.killers[ply * 2] = m
              }
              const h = p * 90 + toOf(m)
              this.hist[h] = Math.min(this.hist[h]! + depth * depth, 1 << 20)
            }
            break
          }
        }
      }
    }
    if (!legal) return -MATE + ply
    ttKey[slot] = this.ha
    ttScore[slot] = toTT(best, ply)
    ttMove[slot] = bestMove
    ttDepth[slot] = depth
    ttFlag[slot] = best >= beta ? LOWER : best <= alpha0 ? UPPER : EXACT
    return best
  }

}

function toTT(v: number, ply: number) {
  return v > MATE - 1000 ? v + ply : v < -MATE + 1000 ? v - ply : v
}
function fromTT(v: number, ply: number) {
  return v > MATE - 1000 ? v - ply : v < -MATE + 1000 ? v + ply : v
}

/** 本地搜索选一步；没有合法着法时返回 null */
export function pickXiangqiMove(
  board: XiangqiBoard,
  side: XiangqiSide,
  opts?: {
    depth?: number
    nodeCap?: number
    timeMs?: number
    avoid?: (move: XiangqiMove) => boolean
    /** 开局库推荐的一步；确认不吃亏就照走 */
    book?: XiangqiMove | null
    /** 开局库这步最多能比最佳着法差多少；飞刀布局允许弃子 */
    bookSlack?: number
    /** 飞刀展开期：给合思路的着法加分，并更看重进攻 */
    bias?: (move: XiangqiMove) => number
    /** 开局库这步被否决后，改用这套加权重新搜索 */
    fallbackBias?: (move: XiangqiMove) => number
  },
): XiangqiMove | null {
  const all = legalMoves(board, side)
  const allowed = opts?.avoid ? all.filter((move) => !opts.avoid!(move)) : all
  const moves = allowed.length > 0 ? allowed : all
  if (moves.length === 0) return null
  if (moves.length === 1) return moves[0]!

  const s = new Searcher(board, side)
  s.path[0] = s.ha
  ttFlag.fill(0)
  const roots = moves.map((m) => encode(m.from, m.to))
  const bonuses = new Map<number, number>()
  if (opts?.bias) {
    s.attacker = s.side
    for (const m of moves) bonuses.set(encode(m.from, m.to), opts.bias(m))
  }
  const scores = new Map<number, number>()

  const book = opts?.book ? encode(opts.book.from, opts.book.to) : -1
  const booked = roots.includes(book)
  const maxDepth = booked ? 3 : (opts?.depth ?? DEFAULT_MAX_DEPTH)
  const start = Date.now()
  const timeMs = opts?.timeMs ?? (opts?.depth != null ? 60_000 : DEFAULT_TIME_MS)
  s.deadline = start + timeMs
  s.cap = opts?.nodeCap ?? Infinity

  let best = roots[0]!
  for (let depth = 1; depth <= maxDepth; depth++) {
    if (depth > 2 && opts?.depth == null && Date.now() - start > timeMs * 0.6) break
    roots.sort((a, b) => (a === best ? -1 : b === best ? 1 : (scores.get(b) ?? 0) - (scores.get(a) ?? 0)))
    let alpha = -INF
    let top = roots[0]!
    const round = new Map<number, number>()
    for (const m of roots) {
      // 开局库的那一步要拿到准确分，才能和最佳着法比较
      const bonus = bonuses.get(m) ?? 0
      const floor = booked && m === book ? -INF : alpha === -INF ? -INF : alpha - bonus
      const cap = s.make(m)
      let v: number
      if (floor === -INF) v = -s.search(depth - 1, -INF, INF, 1, true)
      else {
        v = -s.search(depth - 1, -floor - 1, -floor, 1, true)
        if (v > floor) v = -s.search(depth - 1, -INF, -floor, 1, true)
      }
      s.unmake(m, cap)
      if (s.aborted) break
      if (Math.abs(v) < MATE - 1000) v += bonus
      round.set(m, v)
      if (v > alpha) {
        alpha = v
        top = m
      }
    }
    if (s.aborted) {
      // 上一轮最佳已先搜过，本轮找到更好的也可以换上
      if (round.has(top)) best = top
      break
    }
    best = top
    scores.clear()
    for (const [m, v] of round) scores.set(m, v)
    if (alpha > MATE - 1000) break
  }
  const bookScore = booked ? scores.get(book) : undefined
  const bestScore = scores.get(best)
  const mated = bestScore !== undefined && bestScore > MATE - 1000
  if (mated) return decode(best)
  if (booked && (bookScore === undefined || bestScore === undefined || bookScore >= bestScore - (opts?.bookSlack ?? 120))) {
    return decode(book)
  }
  if (booked && opts?.fallbackBias) {
    return pickXiangqiMove(board, side, { ...opts, book: null, bias: opts.fallbackBias, fallbackBias: undefined })
  }
  return decode(best)
}
