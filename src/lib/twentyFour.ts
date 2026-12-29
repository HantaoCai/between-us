/** 24 点：四张牌、每张用一次，用加减乘除算出 24 */

export const TWENTY_FOUR_TARGET = 24
export const TWENTY_FOUR_WIN = 7
export const TWENTY_FOUR_CARD_MIN = 1
export const TWENTY_FOUR_CARD_MAX = 13

export type TwentyFourOp = '+' | '-' | '×' | '÷'

export type TwentyFourDeal = {
  cards: [number, number, number, number]
  solution: string
}

export type TwentyFourSuit = '♠' | '♥' | '♦' | '♣'

export type TwentyFourTile = {
  id: string
  n: number
  d: number
  expr: string
  suit?: TwentyFourSuit
}

const TWENTY_FOUR_SUITS: TwentyFourSuit[] = ['♠', '♥', '♦', '♣']

type FracItem = {
  n: number
  d: number
  expr: string
}

const OPS: TwentyFourOp[] = ['+', '-', '×', '÷']
const FALLBACK_DEAL: TwentyFourDeal = {
  cards: [8, 3, 3, 3],
  solution: '8÷(3−8÷3)',
}
const FALLBACK_HARD_DEAL: TwentyFourDeal = {
  cards: [8, 8, 3, 3],
  solution: '8÷(3−8÷3)',
}

export type TwentyFourDifficulty = 'normal' | 'hard'

export function isTwentyFourDifficulty(
  value: unknown,
): value is TwentyFourDifficulty {
  return value === 'normal' || value === 'hard'
}

function gcd(a: number, b: number): number {
  let x = Math.abs(a)
  let y = Math.abs(b)
  while (y) {
    const t = y
    y = x % y
    x = t
  }
  return x || 1
}

function makeFrac(n: number, d = 1): { n: number; d: number } | null {
  if (!Number.isInteger(n) || !Number.isInteger(d) || d === 0) return null
  let nn = n
  let dd = d
  if (dd < 0) {
    nn = -nn
    dd = -dd
  }
  const g = gcd(nn, dd)
  return { n: nn / g, d: dd / g }
}

function itemFromCard(card: number): FracItem {
  return { n: card, d: 1, expr: String(card) }
}

export function formatTwentyFourValue(n: number, d: number): string {
  if (d === 1) return String(n)
  return `${n}/${d}`
}

/** 24 点里 A=1、J=11、Q=12、K=13 */
export function formatTwentyFourRank(n: number): string {
  if (n === 1) return 'A'
  if (n === 11) return 'J'
  if (n === 12) return 'Q'
  if (n === 13) return 'K'
  return String(n)
}

export function twentyFourSuitColor(
  suit: TwentyFourSuit,
): 'red' | 'black' {
  return suit === '♥' || suit === '♦' ? 'red' : 'black'
}

export function isTwentyFourFaceTile(tile: TwentyFourTile): boolean {
  return (
    !!tile.suit &&
    tile.d === 1 &&
    tile.n >= TWENTY_FOUR_CARD_MIN &&
    tile.n <= TWENTY_FOUR_CARD_MAX &&
    tile.expr === String(tile.n)
  )
}

function shuffledTwentyFourSuits(
  random: () => number = Math.random,
): TwentyFourSuit[] {
  const suits = [...TWENTY_FOUR_SUITS]
  for (let i = suits.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[suits[i], suits[j]] = [suits[j]!, suits[i]!]
  }
  return suits
}

export function twentyFourTilesFromCards(
  cards: readonly number[],
  random: () => number = Math.random,
): TwentyFourTile[] {
  const suits = shuffledTwentyFourSuits(random)
  return cards.map((card, i) => ({
    id: `c${i}-${card}`,
    n: card,
    d: 1,
    expr: String(card),
    suit: suits[i % suits.length],
  }))
}

export function isTwentyFourCard(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= TWENTY_FOUR_CARD_MIN &&
    value <= TWENTY_FOUR_CARD_MAX
  )
}

export function isTwentyFourCards(
  value: unknown,
): value is [number, number, number, number] {
  return (
    Array.isArray(value) &&
    value.length === 4 &&
    value.every(isTwentyFourCard)
  )
}

export function applyTwentyFourOp(
  left: { n: number; d: number },
  op: TwentyFourOp,
  right: { n: number; d: number },
): { n: number; d: number } | null {
  if (op === '+') return makeFrac(left.n * right.d + right.n * left.d, left.d * right.d)
  if (op === '-') return makeFrac(left.n * right.d - right.n * left.d, left.d * right.d)
  if (op === '×') return makeFrac(left.n * right.n, left.d * right.d)
  if (right.n === 0) return null
  return makeFrac(left.n * right.d, left.d * right.n)
}

function groupedExpr(expr: string): string {
  if (!/[+\-×÷]/.test(expr)) return expr
  if (expr.startsWith('(') && expr.endsWith(')')) return expr
  return `(${expr})`
}

export function combineTwentyFourTiles(
  left: TwentyFourTile,
  op: TwentyFourOp,
  right: TwentyFourTile,
  nextId: string,
): TwentyFourTile | null {
  const value = applyTwentyFourOp(left, op, right)
  if (!value) return null
  return {
    id: nextId,
    n: value.n,
    d: value.d,
    expr: `(${groupedExpr(left.expr)}${op}${groupedExpr(right.expr)})`,
  }
}

function combineItems(
  left: FracItem,
  op: TwentyFourOp,
  right: FracItem,
): FracItem | null {
  const value = applyTwentyFourOp(left, op, right)
  if (!value) return null
  return {
    n: value.n,
    d: value.d,
    expr: `(${left.expr}${op}${right.expr})`,
  }
}

function isTarget(item: FracItem): boolean {
  return item.d !== 0 && item.n === TWENTY_FOUR_TARGET * item.d
}

function searchSolution(
  items: FracItem[],
  integersOnly = false,
): string | null {
  if (items.length === 1) {
    return isTarget(items[0]!) ? items[0]!.expr : null
  }
  for (let i = 0; i < items.length; i++) {
    for (let j = 0; j < items.length; j++) {
      if (i === j) continue
      const left = items[i]!
      const right = items[j]!
      const rest = items.filter((_, idx) => idx !== i && idx !== j)
      for (const op of OPS) {
        if ((op === '+' || op === '×') && i > j) continue
        const next = combineItems(left, op, right)
        if (!next) continue
        if (integersOnly && next.d !== 1) continue
        const found = searchSolution([...rest, next], integersOnly)
        if (found) return found
      }
    }
  }
  return null
}

function stripOuterParens(expr: string): string {
  if (!(expr.startsWith('(') && expr.endsWith(')'))) return expr
  let depth = 0
  for (let i = 0; i < expr.length; i++) {
    const ch = expr[i]
    if (ch === '(') depth += 1
    if (ch === ')') depth -= 1
    if (depth === 0 && i < expr.length - 1) return expr
  }
  return expr.slice(1, -1)
}

function tidyExpr(expr: string): string {
  let next = expr
  while (next !== stripOuterParens(next)) next = stripOuterParens(next)
  return next
}

type ExprAst =
  | { kind: 'num'; value: number }
  | { kind: 'bin'; op: TwentyFourOp; left: ExprAst; right: ExprAst }

function opPrec(op: TwentyFourOp): number {
  return op === '+' || op === '-' ? 1 : 2
}

function parseExprAst(tokens: Token[]): ExprAst | null {
  let pos = 0

  function peek(): Token | undefined {
    return tokens[pos]
  }

  function eat(): Token | undefined {
    const tok = tokens[pos]
    pos += 1
    return tok
  }

  function parseFactor(): ExprAst | null {
    const tok = peek()
    if (!tok) return null
    if (tok.kind === 'num') {
      eat()
      return { kind: 'num', value: tok.value }
    }
    if (tok.kind === 'lp') {
      eat()
      const inner = parseAdd()
      const close = eat()
      if (!inner || !close || close.kind !== 'rp') return null
      return inner
    }
    return null
  }

  function parseMul(): ExprAst | null {
    let left = parseFactor()
    if (!left) return null
    while (peek()?.kind === 'op') {
      const op = (peek() as { kind: 'op'; value: TwentyFourOp }).value
      if (op !== '×' && op !== '÷') break
      eat()
      const right = parseFactor()
      if (!right) return null
      left = { kind: 'bin', op, left, right }
    }
    return left
  }

  function parseAdd(): ExprAst | null {
    let left = parseMul()
    if (!left) return null
    while (peek()?.kind === 'op') {
      const op = (peek() as { kind: 'op'; value: TwentyFourOp }).value
      if (op !== '+' && op !== '-') break
      eat()
      const right = parseMul()
      if (!right) return null
      left = { kind: 'bin', op, left, right }
    }
    return left
  }

  const result = parseAdd()
  if (!result || pos !== tokens.length) return null
  return result
}

function printExprAst(
  node: ExprAst,
  parentOp?: TwentyFourOp,
  side?: 'left' | 'right',
): string {
  if (node.kind === 'num') return String(node.value)
  const inner = `${printExprAst(node.left, node.op, 'left')} ${node.op} ${printExprAst(node.right, node.op, 'right')}`
  if (!parentOp) return inner
  const childPrec = opPrec(node.op)
  const parentPrec = opPrec(parentOp)
  const needParens =
    childPrec < parentPrec ||
    (childPrec === parentPrec &&
      side === 'right' &&
      (parentOp === '-' || parentOp === '÷'))
  return needParens ? `(${inner})` : inner
}

/** 把过程算式整理成可读形式，只保留会改变运算顺序的括号 */
export function presentTwentyFourExpr(expr: string): string {
  const tokens = tokenize(expr)
  const ast = tokens ? parseExprAst(tokens) : null
  if (ast) return printExprAst(ast)
  return tidyExpr(expr).replace(/([+\-×÷])/g, ' $1 ').replace(/\s+/g, ' ').trim()
}

export function isTwentyFourValue(n: number, d: number): boolean {
  return d !== 0 && n === TWENTY_FOUR_TARGET * d
}

export type TwentyFourCombo = {
  key: string
  n: number
  d: number
  formula: string
  tile: TwentyFourTile
}

/** 两张牌叠在一起后，列出能得到的不同数字 */
export function listTwentyFourCombos(
  a: TwentyFourTile,
  b: TwentyFourTile,
  nextId: string,
): TwentyFourCombo[] {
  const seen = new Set<string>()
  const out: TwentyFourCombo[] = []
  const pairs: Array<[TwentyFourTile, TwentyFourTile]> = [
    [a, b],
    [b, a],
  ]
  for (const [left, right] of pairs) {
    for (const op of OPS) {
      if ((op === '+' || op === '×') && left.id > right.id) continue
      const tile = combineTwentyFourTiles(left, op, right, nextId)
      if (!tile) continue
      const stamp = `${tile.n}/${tile.d}`
      if (seen.has(stamp)) continue
      seen.add(stamp)
      out.push({
        key: `${left.id}${op}${right.id}`,
        n: tile.n,
        d: tile.d,
        formula: tidyExpr(`(${left.expr}${op}${right.expr})`),
        tile,
      })
    }
  }
  out.sort((x, y) => {
    const xv = x.n / x.d
    const yv = y.n / y.d
    const xi = x.d === 1 ? 0 : 1
    const yi = y.d === 1 ? 0 : 1
    if (xi !== yi) return xi - yi
    if (xv >= 0 && yv < 0) return -1
    if (xv < 0 && yv >= 0) return 1
    return xv - yv
  })
  return out
}

/** 只剩两张时，若叠出 24 则直接选用该组合（取列表中第一个 24） */
export function pickTwentyFourFinishCombo(
  tileCount: number,
  options: readonly TwentyFourCombo[],
): TwentyFourCombo | null {
  if (tileCount !== 2) return null
  return options.find((option) => isTwentyFourValue(option.n, option.d)) ?? null
}

export const TWENTY_FOUR_TILE_W = 76
export const TWENTY_FOUR_TILE_H = 96

type TileSpot = { x: number; y: number }

/** 两张牌在牌桌上的重叠面积占单张牌的比例 */
export function twentyFourTileOverlapRatio(
  a: TileSpot,
  b: TileSpot,
  boardW: number,
  boardH: number,
  tileW = TWENTY_FOUR_TILE_W,
  tileH = TWENTY_FOUR_TILE_H,
) {
  const ax = (a.x / 100) * boardW
  const ay = (a.y / 100) * boardH
  const bx = (b.x / 100) * boardW
  const by = (b.y / 100) * boardH
  const left = Math.max(ax, bx)
  const top = Math.max(ay, by)
  const right = Math.min(ax + tileW, bx + tileW)
  const bottom = Math.min(ay + tileH, by + tileH)
  const w = right - left
  const h = bottom - top
  if (w <= 0 || h <= 0) return 0
  return (w * h) / (tileW * tileH)
}

/** 找出一种可行解；无解返回 null。integersOnly 时中间结果必须是整数 */
export function solveTwentyFour(
  cards: readonly number[],
  opts?: { integersOnly?: boolean },
): string | null {
  if (!isTwentyFourCards(cards)) return null
  const found = searchSolution(
    cards.map(itemFromCard),
    !!opts?.integersOnly,
  )
  return found ? tidyExpr(found) : null
}

/** 有解，但没有任何全程整数解，必须用到分数 */
export function isTwentyFourHardHand(cards: readonly number[]): boolean {
  return !!solveTwentyFour(cards) && !solveTwentyFour(cards, { integersOnly: true })
}

function randomCard(random: () => number): number {
  return (
    TWENTY_FOUR_CARD_MIN +
    Math.floor(random() * (TWENTY_FOUR_CARD_MAX - TWENTY_FOUR_CARD_MIN + 1))
  )
}

function shuffleCards(
  cards: [number, number, number, number],
  random: () => number,
): [number, number, number, number] {
  const next: [number, number, number, number] = [...cards]
  for (let i = next.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    const tmp = next[i]!
    next[i] = next[j]!
    next[j] = tmp
  }
  return next
}

let hardHandsCache: Array<[number, number, number, number]> | null = null

function listTwentyFourHardHands(): Array<[number, number, number, number]> {
  if (hardHandsCache) return hardHandsCache
  const hands: Array<[number, number, number, number]> = []
  for (let a = TWENTY_FOUR_CARD_MIN; a <= TWENTY_FOUR_CARD_MAX; a++) {
    for (let b = a; b <= TWENTY_FOUR_CARD_MAX; b++) {
      for (let c = b; c <= TWENTY_FOUR_CARD_MAX; c++) {
        for (let d = c; d <= TWENTY_FOUR_CARD_MAX; d++) {
          const cards: [number, number, number, number] = [a, b, c, d]
          if (isTwentyFourHardHand(cards)) hands.push(cards)
        }
      }
    }
  }
  hardHandsCache = hands
  return hands
}

/** 发一副有解的牌。困难模式保证有解，且必须用分数 */
export function dealTwentyFour(
  random = Math.random,
  difficulty: TwentyFourDifficulty = 'normal',
): TwentyFourDeal {
  if (difficulty === 'hard') {
    const hands = listTwentyFourHardHands()
    if (hands.length === 0) return FALLBACK_HARD_DEAL
    const picked = hands[Math.floor(random() * hands.length)] ?? FALLBACK_HARD_DEAL.cards
    const cards = shuffleCards(picked, random)
    const solution = solveTwentyFour(cards)
    if (solution && isTwentyFourHardHand(cards)) return { cards, solution }
    return FALLBACK_HARD_DEAL
  }
  for (let attempt = 0; attempt < 480; attempt++) {
    const cards: [number, number, number, number] = [
      randomCard(random),
      randomCard(random),
      randomCard(random),
      randomCard(random),
    ]
    const solution = solveTwentyFour(cards)
    if (solution) return { cards, solution }
  }
  return FALLBACK_DEAL
}

type Token =
  | { kind: 'num'; value: number }
  | { kind: 'op'; value: TwentyFourOp }
  | { kind: 'lp' }
  | { kind: 'rp' }

function normalizeExpr(expr: string): string {
  return expr
    .replace(/[xX*]/g, '×')
    .replace(/\//g, '÷')
    .replace(/[−–—]/g, '-')
    .replace(/\s+/g, '')
}

function tokenize(expr: string): Token[] | null {
  const src = normalizeExpr(expr)
  if (!src || src.length > 80) return null
  const tokens: Token[] = []
  let i = 0
  while (i < src.length) {
    const ch = src[i]!
    if (ch >= '0' && ch <= '9') {
      let j = i + 1
      while (j < src.length && src[j]! >= '0' && src[j]! <= '9') j += 1
      const value = Number(src.slice(i, j))
      if (!Number.isInteger(value)) return null
      tokens.push({ kind: 'num', value })
      i = j
      continue
    }
    if (ch === '+' || ch === '-' || ch === '×' || ch === '÷') {
      tokens.push({ kind: 'op', value: ch })
      i += 1
      continue
    }
    if (ch === '(') {
      tokens.push({ kind: 'lp' })
      i += 1
      continue
    }
    if (ch === ')') {
      tokens.push({ kind: 'rp' })
      i += 1
      continue
    }
    return null
  }
  return tokens
}

function parseExpr(tokens: Token[]): { n: number; d: number; used: number[] } | null {
  let pos = 0

  function peek(): Token | undefined {
    return tokens[pos]
  }

  function eat(): Token | undefined {
    const tok = tokens[pos]
    pos += 1
    return tok
  }

  function parseFactor(): { n: number; d: number; used: number[] } | null {
    const tok = peek()
    if (!tok) return null
    if (tok.kind === 'num') {
      eat()
      return { n: tok.value, d: 1, used: [tok.value] }
    }
    if (tok.kind === 'lp') {
      eat()
      const inner = parseAdd()
      const close = eat()
      if (!inner || !close || close.kind !== 'rp') return null
      return inner
    }
    return null
  }

  function parseMul(): { n: number; d: number; used: number[] } | null {
    let left = parseFactor()
    if (!left) return null
    while (peek()?.kind === 'op') {
      const op = (peek() as { kind: 'op'; value: TwentyFourOp }).value
      if (op !== '×' && op !== '÷') break
      eat()
      const right = parseFactor()
      if (!right) return null
      const next = applyTwentyFourOp(left, op, right)
      if (!next) return null
      left = { ...next, used: [...left.used, ...right.used] }
    }
    return left
  }

  function parseAdd(): { n: number; d: number; used: number[] } | null {
    let left = parseMul()
    if (!left) return null
    while (peek()?.kind === 'op') {
      const op = (peek() as { kind: 'op'; value: TwentyFourOp }).value
      if (op !== '+' && op !== '-') break
      eat()
      const right = parseMul()
      if (!right) return null
      const next = applyTwentyFourOp(left, op, right)
      if (!next) return null
      left = { ...next, used: [...left.used, ...right.used] }
    }
    return left
  }

  const result = parseAdd()
  if (!result || pos !== tokens.length) return null
  return result
}

function sameMultiset(a: number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false
  const left = [...a].sort((x, y) => x - y)
  const right = [...b].sort((x, y) => x - y)
  return left.every((n, i) => n === right[i])
}

/** 校验表达式是否刚好用完四张牌并得到 24 */
export function checkTwentyFourExpr(
  cards: readonly number[],
  expr: string,
): boolean {
  if (!isTwentyFourCards(cards) || typeof expr !== 'string') return false
  const tokens = tokenize(expr)
  if (!tokens) return false
  const parsed = parseExpr(tokens)
  if (!parsed) return false
  if (!sameMultiset(parsed.used, cards)) return false
  return parsed.d !== 0 && parsed.n === TWENTY_FOUR_TARGET * parsed.d
}

export function isTwentyFourWinScore(her: number, me: number): boolean {
  return her >= TWENTY_FOUR_WIN || me >= TWENTY_FOUR_WIN
}
