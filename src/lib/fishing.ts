/** 钓鱼（凑 14）：手牌一张或多张 + 桌面一张，点数之和为 14 即可钓走 */

import { otherAbout, type NoteAbout } from './notes'

export const FISHING_TARGET = 14
export const FISHING_HAND = 3
export const FISHING_TABLE = 4

export type FishingSuit = '♠' | '♥' | '♦' | '♣'
export type FishingRank =
  | 'A'
  | '2'
  | '3'
  | '4'
  | '5'
  | '6'
  | '7'
  | '8'
  | '9'
  | '10'
  | 'J'
  | 'Q'
  | 'K'

export type FishingCard = {
  rank: FishingRank
  suit: FishingSuit
}

export type FishingHands = Record<NoteAbout, FishingCard[]>

export type FishingLast =
  | {
      kind: 'catch'
      by: NoteAbout
      hand: FishingCard[]
      table: FishingCard
    }
  | {
      kind: 'discard'
      by: NoteAbout
      card: FishingCard
    }

export type FishingState = {
  deck: FishingCard[]
  hands: FishingHands
  table: FishingCard[]
  caught: FishingHands
  turn: NoteAbout
  first: NoteAbout
  winner: NoteAbout | null
  draw: boolean
  resignedBy: NoteAbout | null
  last: FishingLast | null
}

export type FishingCatch = {
  hand: FishingCard[]
  table: FishingCard
}

const RANKS: FishingRank[] = [
  'A',
  '2',
  '3',
  '4',
  '5',
  '6',
  '7',
  '8',
  '9',
  '10',
  'J',
  'Q',
  'K',
]
const SUITS: FishingSuit[] = ['♠', '♥', '♦', '♣']
const RANK_SET = new Set<string>(RANKS)
const SUIT_SET = new Set<string>(SUITS)

const RANK_VALUE: Record<FishingRank, number> = {
  A: 1,
  '2': 2,
  '3': 3,
  '4': 4,
  '5': 5,
  '6': 6,
  '7': 7,
  '8': 8,
  '9': 9,
  '10': 10,
  J: 11,
  Q: 12,
  K: 13,
}

/** 黑桃 4、红桃 3、方块 2、梅花 1 */
const SUIT_SCORE: Record<FishingSuit, number> = {
  '♠': 4,
  '♥': 3,
  '♦': 2,
  '♣': 1,
}

export function fishingCardId(card: FishingCard): string {
  return `${card.rank}${card.suit}`
}

export function fishingRankValue(card: FishingCard): number {
  return RANK_VALUE[card.rank]
}

export function fishingSuitScore(card: FishingCard): number {
  return SUIT_SCORE[card.suit]
}

export function fishingCardColor(card: FishingCard): 'red' | 'black' {
  return card.suit === '♥' || card.suit === '♦' ? 'red' : 'black'
}

export function isFishingCard(value: unknown): value is FishingCard {
  if (!value || typeof value !== 'object') return false
  const card = value as FishingCard
  return RANK_SET.has(card.rank) && SUIT_SET.has(card.suit)
}

export function isFishingCardList(value: unknown): value is FishingCard[] {
  return Array.isArray(value) && value.every(isFishingCard)
}

export function fishingScore(cards: FishingCard[]): number {
  return cards.reduce((sum, card) => sum + fishingSuitScore(card), 0)
}

export function fishingFreshDeck(): FishingCard[] {
  const deck: FishingCard[] = []
  for (const suit of SUITS) {
    for (const rank of RANKS) deck.push({ rank, suit })
  }
  return deck
}

export function shuffleFishingDeck(
  deck: FishingCard[],
  random = Math.random,
): FishingCard[] {
  const next = deck.map((card) => ({ ...card }))
  for (let i = next.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    const a = next[i]!
    next[i] = next[j]!
    next[j] = a
  }
  return next
}

function cloneCards(cards: FishingCard[]): FishingCard[] {
  return cards.map((card) => ({ ...card }))
}

function cloneHands(hands: FishingHands): FishingHands {
  return { her: cloneCards(hands.her), me: cloneCards(hands.me) }
}

export function cloneFishingState(state: FishingState): FishingState {
  return {
    deck: cloneCards(state.deck),
    hands: cloneHands(state.hands),
    table: cloneCards(state.table),
    caught: cloneHands(state.caught),
    turn: state.turn,
    first: state.first,
    winner: state.winner,
    draw: state.draw,
    resignedBy: state.resignedBy ?? null,
    last: state.last
      ? state.last.kind === 'catch'
        ? {
            kind: 'catch',
            by: state.last.by,
            hand: cloneCards(state.last.hand),
            table: { ...state.last.table },
          }
        : { kind: 'discard', by: state.last.by, card: { ...state.last.card } }
      : null,
  }
}

function takeCard(pile: FishingCard[], card: FishingCard): FishingCard | null {
  const id = fishingCardId(card)
  const index = pile.findIndex((item) => fishingCardId(item) === id)
  if (index < 0) return null
  const [taken] = pile.splice(index, 1)
  return taken ?? null
}

function refillAfterCatch(state: FishingState, who: NoteAbout) {
  while (state.table.length < FISHING_TABLE && state.deck.length > 0) {
    state.table.push(state.deck.pop()!)
  }
  while (state.hands[who].length < FISHING_HAND && state.deck.length > 0) {
    state.hands[who].push(state.deck.pop()!)
  }
}

function refillAfterDiscard(state: FishingState, who: NoteAbout) {
  while (state.hands[who].length < FISHING_HAND && state.deck.length > 0) {
    state.hands[who].push(state.deck.pop()!)
  }
}

function settleIfOver(state: FishingState) {
  if (state.hands.her.length > 0 || state.hands.me.length > 0) return
  const her = fishingScore(state.caught.her)
  const me = fishingScore(state.caught.me)
  if (her === me) {
    state.draw = true
    state.winner = null
    return
  }
  state.draw = false
  state.winner = her > me ? 'her' : 'me'
}

function advanceTurn(state: FishingState, who: NoteAbout) {
  settleIfOver(state)
  if (state.winner || state.draw) return
  const other = otherAbout(who)
  if (state.hands[other].length > 0) {
    state.turn = other
    return
  }
  if (state.hands[who].length > 0) {
    state.turn = who
    return
  }
  settleIfOver(state)
}

export function dealFishing(
  first: NoteAbout,
  random = Math.random,
): FishingState {
  const deck = shuffleFishingDeck(fishingFreshDeck(), random)
  const hands: FishingHands = { her: [], me: [] }
  const order: NoteAbout[] = [first, otherAbout(first)]
  for (let i = 0; i < FISHING_HAND; i++) {
    for (const who of order) {
      hands[who].push(deck.pop()!)
    }
  }
  const table: FishingCard[] = []
  for (let i = 0; i < FISHING_TABLE; i++) table.push(deck.pop()!)
  return {
    deck,
    hands,
    table,
    caught: { her: [], me: [] },
    turn: first,
    first,
    winner: null,
    draw: false,
    resignedBy: null,
    last: null,
  }
}

export function fishingHandSum(cards: FishingCard[]): number {
  return cards.reduce((sum, card) => sum + fishingRankValue(card), 0)
}

export function canFishingCatch(
  handCards: FishingCard[],
  tableCard: FishingCard,
): boolean {
  if (handCards.length < 1) return false
  return fishingHandSum(handCards) + fishingRankValue(tableCard) === FISHING_TARGET
}

function uniqueHandCards(
  hand: FishingCard[],
  picked: FishingCard[],
): FishingCard[] | null {
  if (picked.length < 1) return null
  const used = new Set<string>()
  const resolved: FishingCard[] = []
  for (const card of picked) {
    const id = fishingCardId(card)
    if (used.has(id)) return null
    const found = hand.find((item) => fishingCardId(item) === id)
    if (!found) return null
    used.add(id)
    resolved.push(found)
  }
  return resolved
}

export function listFishingCatches(
  hand: FishingCard[],
  table: FishingCard[],
): FishingCatch[] {
  const catches: FishingCatch[] = []
  const n = hand.length
  const limit = 1 << n
  for (let mask = 1; mask < limit; mask++) {
    const picked: FishingCard[] = []
    for (let i = 0; i < n; i++) {
      if (mask & (1 << i)) picked.push(hand[i]!)
    }
    for (const tableCard of table) {
      if (canFishingCatch(picked, tableCard)) {
        catches.push({ hand: picked, table: tableCard })
      }
    }
  }
  return catches
}

export function applyFishingCatch(
  state: FishingState,
  who: NoteAbout,
  handCards: FishingCard[],
  tableCard: FishingCard,
): FishingState | null {
  if (state.winner || state.draw) return null
  if (state.turn !== who) return null
  const next = cloneFishingState(state)
  const resolved = uniqueHandCards(next.hands[who], handCards)
  if (!resolved) return null
  const tableTaken = next.table.find(
    (card) => fishingCardId(card) === fishingCardId(tableCard),
  )
  if (!tableTaken) return null
  if (!canFishingCatch(resolved, tableTaken)) return null
  for (const card of resolved) takeCard(next.hands[who], card)
  takeCard(next.table, tableTaken)
  next.caught[who].push(...resolved, tableTaken)
  next.last = {
    kind: 'catch',
    by: who,
    hand: cloneCards(resolved),
    table: { ...tableTaken },
  }
  refillAfterCatch(next, who)
  advanceTurn(next, who)
  return next
}

export function applyFishingDiscard(
  state: FishingState,
  who: NoteAbout,
  card: FishingCard,
): FishingState | null {
  if (state.winner || state.draw) return null
  if (state.turn !== who) return null
  const next = cloneFishingState(state)
  const taken = takeCard(next.hands[who], card)
  if (!taken) return null
  next.table.push(taken)
  next.last = { kind: 'discard', by: who, card: { ...taken } }
  refillAfterDiscard(next, who)
  advanceTurn(next, who)
  return next
}

export function applyFishingResign(
  state: FishingState,
  who: NoteAbout,
): FishingState | null {
  if (state.winner || state.draw) return null
  if (state.turn !== who) return null
  const next = cloneFishingState(state)
  next.winner = otherAbout(who)
  next.draw = false
  next.resignedBy = who
  return next
}

function catchValue(move: FishingCatch): number {
  return (
    fishingScore(move.hand) +
    fishingSuitScore(move.table) +
    move.hand.length * 0.15
  )
}

/** 能钓就钓高分；否则扔花色分最低的手牌 */
export function pickFishingMove(
  state: FishingState,
  who: NoteAbout,
): { kind: 'catch'; hand: FishingCard[]; table: FishingCard } | { kind: 'discard'; card: FishingCard } | null {
  if (state.winner || state.draw) return null
  if (state.turn !== who) return null
  const hand = state.hands[who]
  if (hand.length === 0) return null
  const catches = listFishingCatches(hand, state.table)
  if (catches.length > 0) {
    catches.sort((a, b) => catchValue(b) - catchValue(a))
    const best = catches[0]!
    return { kind: 'catch', hand: best.hand, table: best.table }
  }
  const discard = [...hand].sort(
    (a, b) => fishingSuitScore(a) - fishingSuitScore(b) || fishingRankValue(a) - fishingRankValue(b),
  )[0]!
  return { kind: 'discard', card: discard }
}

export function fishingMatchOver(state: FishingState): boolean {
  return !!state.winner || state.draw
}
