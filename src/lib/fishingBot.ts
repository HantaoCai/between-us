import type { NoteAbout } from './notes'
import type { BotDriver, BotReply } from './botRoomSession'
import {
  applyFishingCatch,
  applyFishingDiscard,
  applyFishingResign,
  cloneFishingState,
  isFishingCard,
  isFishingCardList,
  pickFishingMove,
  type FishingCard,
  type FishingLast,
  type FishingState,
} from './fishing'
import { peerLog } from './peerLog'

function isAbout(v: unknown): v is NoteAbout {
  return v === 'her' || v === 'me'
}

function readState(raw: Record<string, unknown>, seq: number): FishingState | null {
  if (!isFishingCardList(raw.deck)) return null
  if (!raw.hands || typeof raw.hands !== 'object') return null
  const hands = raw.hands as { her?: unknown; me?: unknown }
  if (!isFishingCardList(hands.her) || !isFishingCardList(hands.me)) return null
  if (!isFishingCardList(raw.table)) return null
  if (!raw.caught || typeof raw.caught !== 'object') return null
  const caught = raw.caught as { her?: unknown; me?: unknown }
  if (!isFishingCardList(caught.her) || !isFishingCardList(caught.me)) return null
  if (!isAbout(raw.turn) || !isAbout(raw.first)) return null
  if (raw.winner != null && !isAbout(raw.winner)) return null
  if (typeof raw.draw !== 'boolean') return null
  void seq
  return {
    deck: raw.deck,
    hands: { her: hands.her, me: hands.me },
    table: raw.table,
    caught: { her: caught.her, me: caught.me },
    turn: raw.turn,
    first: raw.first,
    winner: raw.winner ?? null,
    draw: raw.draw,
    resignedBy: isAbout(raw.resignedBy) ? raw.resignedBy : null,
    last: (raw.last as FishingLast | null) ?? null,
  }
}

export function createFishingBotDriver(opts: {
  botWho: NoteAbout
  playerWho: NoteAbout
}): BotDriver {
  const botWho = opts.botWho
  let state: FishingState | null = null
  let seq = 0
  let thinking = false
  let destroyed = false
  let moveToken = 0
  let replyFn: BotReply | null = null

  function reply(data: unknown) {
    if (destroyed || !replyFn) return
    replyFn(data)
  }

  function cancelThinking() {
    thinking = false
    moveToken += 1
  }

  function scheduleBotMove() {
    if (destroyed || !state) return
    if (state.winner || state.draw) return
    if (state.turn !== botWho) return
    if (thinking) return
    thinking = true
    const token = ++moveToken
    const snapSeq = seq
    const delay = 520 + Math.floor(Math.random() * 480)

    window.setTimeout(() => {
      try {
        if (destroyed || !state || token !== moveToken) return
        if (seq !== snapSeq || state.turn !== botWho || state.winner || state.draw) {
          return
        }
        const move = pickFishingMove(state, botWho)
        if (!move) {
          peerLog('人机钓鱼无牌可出')
          return
        }
        const next =
          move.kind === 'catch'
            ? applyFishingCatch(state, botWho, move.hand, move.table)
            : applyFishingDiscard(state, botWho, move.card)
        if (!next) {
          peerLog('人机钓鱼着法无效', move)
          return
        }
        state = next
        if (move.kind === 'catch') {
          reply({
            type: 'catch',
            seq,
            by: botWho,
            hand: move.hand,
            table: move.table,
          })
        } else {
          reply({
            type: 'discard',
            seq,
            by: botWho,
            card: move.card,
          })
        }
      } catch (e) {
        peerLog('人机钓鱼出错', e instanceof Error ? e.message : e)
      } finally {
        if (token === moveToken) thinking = false
      }
    }, delay)
  }

  function onFromPlayer(raw: unknown, replyToPlayer: BotReply) {
    if (destroyed) return
    replyFn = replyToPlayer
    if (!raw || typeof raw !== 'object' || !('type' in raw)) return
    const msg = raw as { type: string; [k: string]: unknown }

    if (msg.type === 'hello') {
      reply({ type: 'hello', who: botWho })
      reply({ type: 'ready' })
      return
    }
    if (msg.type === 'ready' || msg.type === 'hub-return' || msg.type === 'hub-pick') {
      return
    }
    if (msg.type === 'need-sync') {
      if (state && seq > 0) {
        reply({
          type: 'sync',
          seq,
          ...cloneFishingState(state),
        })
      } else {
        reply({ type: 'need-start' })
      }
      return
    }
    if (msg.type === 'start') {
      if (typeof msg.seq !== 'number' || !isAbout(msg.first)) return
      cancelThinking()
      seq = msg.seq
      const incoming = readState(msg, seq)
      state = incoming
      if (state) scheduleBotMove()
      return
    }
    if (msg.type === 'restart-ask') {
      if (typeof msg.seq !== 'number') return
      reply({ type: 'restart-ok', seq: msg.seq })
      return
    }
    if (msg.type === 'sync') {
      if (typeof msg.seq !== 'number') return
      const incoming = readState(msg, msg.seq)
      if (!incoming) return
      cancelThinking()
      seq = msg.seq
      state = incoming
      scheduleBotMove()
      return
    }
    if (msg.type === 'catch') {
      if (!state || typeof msg.seq !== 'number' || msg.seq !== seq) return
      if (!isAbout(msg.by) || msg.by === botWho) return
      if (!isFishingCardList(msg.hand) || !isFishingCard(msg.table)) return
      cancelThinking()
      const next = applyFishingCatch(state, msg.by, msg.hand, msg.table)
      if (next) state = next
      scheduleBotMove()
      return
    }
    if (msg.type === 'discard') {
      if (!state || typeof msg.seq !== 'number' || msg.seq !== seq) return
      if (!isAbout(msg.by) || msg.by === botWho) return
      if (!isFishingCard(msg.card)) return
      cancelThinking()
      const next = applyFishingDiscard(state, msg.by, msg.card as FishingCard)
      if (next) state = next
      scheduleBotMove()
      return
    }
    if (msg.type === 'resign') {
      if (!state || !isAbout(msg.by)) return
      cancelThinking()
      const next = applyFishingResign(state, msg.by)
      if (next) state = next
    }
  }

  return {
    onFromPlayer,
    destroy() {
      destroyed = true
      cancelThinking()
      replyFn = null
      state = null
    },
  }
}
