import type { NoteAbout } from './notes'
import type { BotDriver, BotReply } from './botRoomSession'
import { isTwentyFourCards, solveTwentyFour } from './twentyFour'

type ReadyNext = Record<NoteAbout, boolean>

/** 24 点：看同一副牌，过一会儿交出一种解；揭晓后自动确认下一把 */
export function createTwentyFourBotDriver(opts: {
  botWho: NoteAbout
  playerWho: NoteAbout
}): BotDriver {
  const botWho = opts.botWho
  void opts.playerWho
  let destroyed = false
  let replyFn: BotReply | null = null
  let timers: number[] = []
  let lastSeq = -1
  let playToken = 0
  let readyToken = 0
  let stage = ''
  let readyNext: ReadyNext = { her: false, me: false }

  function reply(data: unknown) {
    if (destroyed || !replyFn) return
    replyFn(data)
  }

  function later(ms: number, fn: () => void) {
    const id = window.setTimeout(() => {
      timers = timers.filter((t) => t !== id)
      if (!destroyed) fn()
    }, ms)
    timers.push(id)
  }

  function clearTimers() {
    for (const id of timers) window.clearTimeout(id)
    timers = []
  }

  function scheduleSolve(seq: number, round: number, cards: number[]) {
    const token = ++playToken
    readyToken += 1
    clearTimers()
    const solution = solveTwentyFour(cards)
    if (!solution) {
      later(4000 + Math.floor(Math.random() * 2000), () => {
        if (destroyed || token !== playToken) return
        reply({ type: 'skip', seq, round })
      })
      return
    }
    const think = 14000 + Math.floor(Math.random() * 8000)
    later(think, () => {
      if (destroyed || token !== playToken) return
      reply({ type: 'solved', seq, round, expr: solution })
    })
  }

  function scheduleReadyNext() {
    if (stage !== 'reveal') return
    if (readyNext[botWho]) return
    const opp: NoteAbout = botWho === 'her' ? 'me' : 'her'
    const peerReady = !!readyNext[opp]
    const token = ++readyToken
    const delay = peerReady
      ? 280 + Math.floor(Math.random() * 320)
      : 520 + Math.floor(Math.random() * 480)
    later(delay, () => {
      if (destroyed || token !== readyToken) return
      if (stage !== 'reveal' || readyNext[botWho]) return
      readyNext = { ...readyNext, [botWho]: true }
      reply({ type: 'ready-next', who: botWho })
    })
  }

  return {
    onFromPlayer(raw, replyToPlayer) {
      if (destroyed) return
      replyFn = replyToPlayer
      if (!raw || typeof raw !== 'object' || !('type' in raw)) return
      const msg = raw as {
        type: string
        seq?: number
        round?: number
        cards?: unknown
        stage?: string
        who?: NoteAbout
        readyNext?: ReadyNext
      }

      if (msg.type === 'hello') {
        reply({ type: 'hello', who: botWho })
        reply({ type: 'ready' })
        return
      }
      if (msg.type === 'hub-pick' || msg.type === 'hub-return') return
      if (msg.type === 'restart-ask') {
        if (typeof msg.seq !== 'number') return
        reply({ type: 'restart-ok', seq: msg.seq })
        return
      }
      if (msg.type === 'ready-next') {
        if (msg.who && msg.who !== botWho) scheduleReadyNext()
        return
      }
      if (msg.type === 'sync') {
        if (typeof msg.seq !== 'number' || typeof msg.round !== 'number') return
        stage = typeof msg.stage === 'string' ? msg.stage : ''
        readyNext = {
          her: !!msg.readyNext?.her,
          me: !!msg.readyNext?.me,
        }
        if (stage === 'reveal') {
          playToken += 1
          scheduleReadyNext()
          return
        }
        if (stage !== 'play') {
          playToken += 1
          readyToken += 1
          clearTimers()
          return
        }
        if (msg.seq === lastSeq) return
        lastSeq = msg.seq
        if (!isTwentyFourCards(msg.cards)) return
        scheduleSolve(msg.seq, msg.round, msg.cards)
      }
    },
    destroy() {
      destroyed = true
      playToken += 1
      readyToken += 1
      clearTimers()
      replyFn = null
    },
  }
}
