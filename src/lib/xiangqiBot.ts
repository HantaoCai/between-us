import { otherAbout, type NoteAbout } from './notes'
import {
  applyMove,
  boardFromFlat,
  boardOutcome,
  canMove,
  initialXiangqiBoard,
  quietMoveCount,
  XIANGQI_QUIET_DRAW,
  sideForPlayer,
  pieceSide,
  repeatsPosition,
  xiangqiFoulMove,
  xiangqiRepeatVerdict,
  undoPlayed,
  type XiangqiBoard,
  type XiangqiPlayed,
  type XiangqiSide,
} from './xiangqi'
import { pickXiangqiMove } from './xiangqiAi'
import {
  chooseXiangqiOpening,
  isXiangqiTrick,
  readXiangqiOpening,
  xiangqiBookMove,
  type XiangqiOpeningChoice,
} from './xiangqiOpening'
import type { BotDriver, BotReply } from './botRoomSession'
import { peerLog } from './peerLog'

type BotState = {
  seq: number
  board: XiangqiBoard
  turn: NoteAbout
  red: NoteAbout
  winner: NoteAbout | null
  endReason: (typeof END_REASONS)[number] | null
  history: XiangqiPlayed[]
  last: { from: number; to: number } | null
}

const MAX_MOVE_ATTEMPTS = 3
const END_REASONS = ['mate', 'stalemate', 'resign', 'draw', 'longCheck', 'longChase', 'repeat'] as const

function freshState(red: NoteAbout, seq: number): BotState {
  return {
    seq,
    board: initialXiangqiBoard(),
    turn: red,
    red,
    winner: null,
    endReason: null,
    history: [],
    last: null,
  }
}

function isAbout(v: unknown): v is NoteAbout {
  return v === 'her' || v === 'me'
}

function isIndex(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < 90
}

export function createXiangqiBotDriver(opts: {
  botWho: NoteAbout
  playerWho: NoteAbout
}): BotDriver {
  const botWho = opts.botWho
  let state: BotState | null = null
  let thinking = false
  let destroyed = false
  let moveToken = 0
  let replyFn: BotReply | null = null
  let opening: (XiangqiOpeningChoice & { seq: number; pref: string }) | null = null

  function bookMove(snap: BotState, side: XiangqiSide) {
    const pref = readXiangqiOpening()
    if (!opening || opening.seq !== snap.seq || opening.pref !== pref) {
      const choice = chooseXiangqiOpening(pref, side, snap.history, opening?.id)
      opening = { ...choice, seq: snap.seq, pref }
    }
    return xiangqiBookMove(snap.board, side, snap.history, opening)
  }

  function reply(data: unknown) {
    if (destroyed || !replyFn) return
    replyFn(data)
  }

  function applyLocalMove(from: number, to: number, by: NoteAbout): boolean {
    if (!state || state.endReason) return false
    if (state.turn !== by) return false
    const side = sideForPlayer(state.red, by)
    if (!canMove(state.board, side, { from, to })) return false
    const piece = state.board[from]
    if (!piece) return false
    const captured = state.board[to]
    state.board = applyMove(state.board, { from, to })
    state.history.push({ from, to, piece, captured })
    state.last = { from, to }
    const nextSide = sideForPlayer(state.red, otherAbout(by))
    const outcome = boardOutcome(state.board, nextSide)
    if (outcome === 'mate' || outcome === 'stalemate') {
      state.winner = by
      state.endReason = outcome
      return true
    }
    const verdict = xiangqiRepeatVerdict(state.board, state.history)
    if (verdict && (verdict.kind === 'repeat' || verdict.loser === side)) {
      state.endReason = 'repeat'
      return true
    }
    if (quietMoveCount(state.history) >= XIANGQI_QUIET_DRAW) {
      state.endReason = 'draw'
      return true
    }
    state.turn = otherAbout(by)
    return true
  }

  function cancelThinking() {
    thinking = false
    moveToken += 1
  }

  function scheduleBotMove(attempt = 0) {
    if (destroyed || !state || state.endReason) return
    if (state.turn !== botWho) return
    if (thinking) return
    thinking = true
    const token = ++moveToken
    const snapSeq = state.seq
    const delay =
      attempt === 0 ? 420 + Math.floor(Math.random() * 380) : 180 + attempt * 100

    window.setTimeout(() => {
      let shouldRetry = false
      try {
        if (destroyed || !state || token !== moveToken) return
        if (state.seq !== snapSeq || state.turn !== botWho || state.endReason) return
        const side = sideForPlayer(state.red, botWho)
        const snap = state
        const book = bookMove(snap, side)
        const move = pickXiangqiMove(snap.board, side, {
          book,
          bookSlack: opening && isXiangqiTrick(opening.id) ? 700 : undefined,
          avoid: (m) => {
            if (xiangqiFoulMove(snap.board, snap.history, m)) return true
            if (!repeatsPosition(snap.board, snap.history, m)) return false
            const piece = snap.board[m.from]!
            const verdict = xiangqiRepeatVerdict(applyMove(snap.board, m), [
              ...snap.history,
              { ...m, piece, captured: null },
            ])
            // 对方要变着时可以照走，其余重复局面避开
            return !verdict || verdict.kind === 'repeat' || verdict.loser === pieceSide(piece)
          },
        })
        if (!move) {
          peerLog('人机象棋无着可走')
          return
        }
        if (!applyLocalMove(move.from, move.to, botWho)) {
          peerLog('人机象棋着法无效，将重试', { move, attempt })
          shouldRetry = attempt + 1 < MAX_MOVE_ATTEMPTS
          return
        }
        peerLog('人机象棋走子', move)
        reply({
          type: 'move',
          seq: state.seq,
          from: move.from,
          to: move.to,
          by: botWho,
        })
      } catch (e) {
        peerLog('人机象棋走子失败', e instanceof Error ? e.message : e)
        shouldRetry = attempt + 1 < MAX_MOVE_ATTEMPTS
      } finally {
        if (token === moveToken) thinking = false
      }

      if (
        shouldRetry &&
        token === moveToken &&
        !destroyed &&
        state &&
        !state.winner &&
        state.turn === botWho &&
        state.seq === snapSeq
      ) {
        scheduleBotMove(attempt + 1)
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
      if (state && state.seq > 0) {
        reply({
          type: 'sync',
          seq: state.seq,
          cells: state.board.slice(),
          turn: state.turn,
          red: state.red,
          winner: state.winner,
          endReason: state.endReason,
          last: state.last,
          moves: state.history.map((m) => ({
            from: m.from,
            to: m.to,
            captured: m.captured,
          })),
          undo: null,
        })
      } else {
        reply({ type: 'need-start' })
      }
      return
    }
    if (msg.type === 'start') {
      if (!isAbout(msg.red) || typeof msg.seq !== 'number') return
      cancelThinking()
      state = freshState(msg.red, msg.seq)
      scheduleBotMove()
      return
    }
    if (msg.type === 'restart-ask') {
      if (typeof msg.seq !== 'number') return
      reply({ type: 'restart-ok', seq: msg.seq })
      return
    }
    if (msg.type === 'sync') {
      if (typeof msg.seq !== 'number') return
      const board = boardFromFlat(msg.cells)
      if (!board || !isAbout(msg.turn) || !isAbout(msg.red)) return
      cancelThinking()
      const history: XiangqiPlayed[] = []
      if (Array.isArray(msg.moves)) {
        for (const rawMove of msg.moves) {
          if (!rawMove || typeof rawMove !== 'object') continue
          const m = rawMove as {
            from?: unknown
            to?: unknown
            piece?: unknown
            captured?: unknown
          }
          if (!isIndex(m.from) || !isIndex(m.to)) continue
          if (typeof m.piece !== 'string') continue
          history.push({
            from: m.from,
            to: m.to,
            piece: m.piece as XiangqiPlayed['piece'],
            captured:
              m.captured === null || typeof m.captured === 'string'
                ? (m.captured as XiangqiPlayed['captured'])
                : null,
          })
        }
      }
      state = {
        seq: msg.seq,
        board,
        turn: msg.turn,
        red: msg.red,
        winner: isAbout(msg.winner) ? msg.winner : null,
        endReason: END_REASONS.find((reason) => reason === msg.endReason) ?? null,
        history,
        last:
          msg.last &&
          typeof msg.last === 'object' &&
          isIndex((msg.last as { from?: unknown }).from) &&
          isIndex((msg.last as { to?: unknown }).to)
            ? {
                from: (msg.last as { from: number }).from,
                to: (msg.last as { to: number }).to,
              }
            : null,
      }
      scheduleBotMove()
      return
    }
    if (msg.type === 'move') {
      if (!state) return
      if (typeof msg.seq !== 'number' || msg.seq !== state.seq) return
      if (!isIndex(msg.from) || !isIndex(msg.to) || !isAbout(msg.by)) return
      if (msg.by === botWho) return
      cancelThinking()
      applyLocalMove(msg.from, msg.to, msg.by)
      scheduleBotMove()
      return
    }
    if (msg.type === 'undo-ask') {
      if (!state) return
      if (typeof msg.seq !== 'number' || msg.seq !== state.seq) return
      if (!isIndex(msg.from) || !isIndex(msg.to)) return
      if (state.endReason) {
        reply({ type: 'undo-no', seq: state.seq })
        return
      }
      const last = state.history[state.history.length - 1]
      if (last && last.from === msg.from && last.to === msg.to) {
        state.history.pop()
        state.board = undoPlayed(state.board, last)
        const prev = state.history[state.history.length - 1]
        state.last = prev ? { from: prev.from, to: prev.to } : null
        state.winner = null
        state.endReason = null
        state.turn = isAbout(msg.by) ? msg.by : otherAbout(botWho)
        cancelThinking()
        reply({ type: 'undo-ok', seq: state.seq, from: msg.from, to: msg.to })
      } else {
        reply({ type: 'undo-no', seq: state.seq })
      }
      return
    }
    if (msg.type === 'undo-ok' || msg.type === 'undo-no') {
      return
    }
    if (msg.type === 'resign') {
      if (!state || !isAbout(msg.by)) return
      if (state.endReason || state.turn !== msg.by) return
      cancelThinking()
      state.winner = otherAbout(msg.by)
      state.endReason = 'resign'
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
