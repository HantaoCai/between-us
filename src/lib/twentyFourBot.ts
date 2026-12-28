import type { NoteAbout } from './notes'
import type { BotDriver, BotReply } from './botRoomSession'
import { isTwentyFourCards, solveTwentyFour } from './twentyFour'

/** 24 点：看同一副牌，过一会儿交出一种解 */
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
      if (msg.type === 'sync') {
        if (typeof msg.seq !== 'number' || typeof msg.round !== 'number') return
        if (msg.stage !== 'play') {
          playToken += 1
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
      clearTimers()
      replyFn = null
    },
  }
}
