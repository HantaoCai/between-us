import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { GameShell } from '../../components/GameShell'
import { EnterRoomGate } from '../../components/EnterRoomGate'
import { RoomBanner } from '../../components/PeerLobby'
import { SpectatorBanner } from '../../components/SpectatorBanner'
import {
  applyPeerHelloIdentity,
  createLinkSync,
  createPeerAwayHandlers,
  createSeqGate,
  requirePeerOpenForSync,
  usePeerReenter,
} from '../../lib/gameSession'
import { PEER_CLOSED_MSG } from '../../lib/peerConfig'
import {
  BIG_BLIND,
  bestHand,
  cardColor,
  compareHand,
  formatCard,
  freshDeck,
  SMALL_BLIND,
  START_STACK,
  type Card,
} from '../../lib/poker'
import { usePeerRoom } from '../../lib/PeerRoomContext'
import { shouldAcceptPokerSnapshot, stuckPokerFix } from '../../lib/pokerSync'
import { type RoomHandlers, type RoomSession } from '../../lib/peerRoom'
import { usePeerSessionGuard } from '../../lib/usePeerSessionGuard'
import { aboutLabel, type NoteAbout } from '../../lib/notes'
import {
  isSavedPokerHand,
  peerRoomMeta,
  readPeerRoom,
  savePlayPeerRoom,
  useFlushPeerRoomOnLeave,
  type SavedPokerHand,
} from '../../lib/peerRoomSave'
import { usePeerGameSession } from '../../lib/usePeerGameSession'

type Street = 'preflop' | 'flop' | 'turn' | 'river' | 'showdown'
type Phase = 'lobby' | 'wait' | 'play'

/** 加注快捷筹码：点几下累加 */
const RAISE_CHIPS = [20, 50, 100, 200] as const
/** 金额旁微调步进 */
const RAISE_NUDGE = SMALL_BLIND

type PublicState = {
  street: Street
  board: Card[]
  pot: number
  stacks: Record<NoteAbout, number>
  toAct: NoteAbout
  betThisRound: Record<NoteAbout, number>
  /** 这手每人已投入底池的筹码（弃牌即丢掉） */
  committed: Record<NoteAbout, number>
  /** 本街谁已经行动过；双方都行动且注额对齐才进下一街 */
  actedThisStreet: Record<NoteAbout, boolean>
  /** 本街谁已经加注过；每人每街只能加一次，对方加注后仍可再加一次 */
  raisedThisStreet: Record<NoteAbout, boolean>
  /** 本街加注总次数（兼容旧存档/同步） */
  raisesThisStreet: number
  folded: NoteAbout | null
  button: NoteAbout
  result?: string
  /** 有一方筹码耗尽，整局结束 */
  matchOver?: boolean
  /** 谁已亮出底牌（双人局：比牌/弃牌后双方亮；弃牌还会发完河牌） */
  revealed: Record<NoteAbout, boolean>
  /** 谁已点「下一手」；双方都确认后由房主发牌 */
  readyNext: Record<NoteAbout, boolean>
  /** 本手跟注对方 All-in 的人；比牌赢了打出 Hero Call */
  heroCallBy?: NoteAbout | null
  /** 彩蛋（同步给双方）：Hero Call / Nice Fold */
  egg?: 'hero-call' | 'nice-fold' | null
}

type EggFlash = 'hero-call' | 'nice-fold'

function inferRevealed(state: {
  street: Street
  revealed?: Record<NoteAbout, boolean>
}): Record<NoteAbout, boolean> {
  // 双人局：摊牌（比牌或弃牌发完河牌后）一律双方亮
  if (state.street === 'showdown') return { her: true, me: true }
  const cur = state.revealed
  if (
    cur &&
    typeof cur.her === 'boolean' &&
    typeof cur.me === 'boolean'
  ) {
    return { her: cur.her, me: cur.me }
  }
  return { her: false, me: false }
}

function inferReadyNext(state: {
  readyNext?: Record<NoteAbout, boolean>
}): Record<NoteAbout, boolean> {
  const cur = state.readyNext
  if (
    cur &&
    typeof cur.her === 'boolean' &&
    typeof cur.me === 'boolean'
  ) {
    return { her: cur.her, me: cur.me }
  }
  return { her: false, me: false }
}

/** 旧存档没有 committed 时，至少用本街注额兜底 */
function inferCommitted(state: {
  betThisRound: Record<NoteAbout, number>
  committed?: Record<NoteAbout, number>
}): Record<NoteAbout, number> {
  const cur = state.committed
  if (
    cur &&
    typeof cur.her === 'number' &&
    typeof cur.me === 'number'
  ) {
    return { her: cur.her, me: cur.me }
  }
  return {
    her: state.betThisRound.her,
    me: state.betThisRound.me,
  }
}

/** 旧存档没有 raisedThisStreet 时，按注额与加注次数推断 */
function inferRaisedThisStreet(state: {
  betThisRound: Record<NoteAbout, number>
  raisesThisStreet?: number
  raisedThisStreet?: Record<NoteAbout, boolean>
}): Record<NoteAbout, boolean> {
  const cur = state.raisedThisStreet
  if (
    cur &&
    typeof cur.her === 'boolean' &&
    typeof cur.me === 'boolean'
  ) {
    return { her: cur.her, me: cur.me }
  }
  const raises = state.raisesThisStreet ?? 0
  if (raises <= 0) return { her: false, me: false }
  if (raises >= 2) return { her: true, me: true }
  const herBet = state.betThisRound.her
  const meBet = state.betThisRound.me
  if (herBet > meBet) return { her: true, me: false }
  if (meBet > herBet) return { her: false, me: true }
  return { her: false, me: false }
}

/** 旧存档没有 actedThisStreet 时，按当前注额/行动权推断 */
function inferActedThisStreet(state: {
  toAct: NoteAbout
  betThisRound: Record<NoteAbout, number>
  actedThisStreet?: Record<NoteAbout, boolean>
}): Record<NoteAbout, boolean> {
  const cur = state.actedThisStreet
  if (
    cur &&
    typeof cur.her === 'boolean' &&
    typeof cur.me === 'boolean'
  ) {
    return { her: cur.her, me: cur.me }
  }
  const herBet = state.betThisRound.her
  const meBet = state.betThisRound.me
  if (herBet !== meBet) {
    return herBet > meBet ? { her: true, me: false } : { her: false, me: true }
  }
  const other: NoteAbout = state.toAct === 'her' ? 'me' : 'her'
  return { [state.toAct]: false, [other]: true } as Record<NoteAbout, boolean>
}

function matchWinner(stacks: Record<NoteAbout, number>): NoteAbout | null {
  if (stacks.her <= 0 && stacks.me <= 0) return null
  if (stacks.her <= 0) return 'me'
  if (stacks.me <= 0) return 'her'
  return null
}

function withMatchOver(state: PublicState): PublicState {
  const winner = matchWinner(state.stacks)
  if (!winner) return state
  return {
    ...state,
    matchOver: true,
    result: state.result
      ? `${state.result} · 整局结束`
      : `${aboutLabel(winner)} 赢下整局（对方筹码耗尽）`,
  }
}

/** 已经有人 All-in，且对方注额不少于该 All-in，后面没有可行动作 */
function actionClosed(state: PublicState): boolean {
  const herBet = state.betThisRound.her
  const meBet = state.betThisRound.me
  const herBroke = state.stacks.her <= 0
  const meBroke = state.stacks.me <= 0
  if (herBroke && meBroke) return true
  if (herBroke && meBet >= herBet) return true
  if (meBroke && herBet >= meBet) return true
  return false
}

type ActKind = 'fold' | 'check' | 'call' | 'raise'

type Msg =
  | { type: 'hello'; who: NoteAbout }
  | {
      type: 'need-sync'
      /** 客人已见过的 seq。房主先把水位抬过它再推，避免同步包被当成旧包丢掉 */
      seen?: number
      handId?: number
      /** 这一轮要盘的编号；客人只强制收下编号相同的权威包 */
      pull?: number
      who?: NoteAbout
      /** 客人已经点过下一手，房主状态里可能还没有 */
      ready?: boolean
      action?: { kind: ActKind; amount?: number; id?: string }
    }
  | {
      type: 'deal' | 'state'
      seq?: number
      handId?: number
      public: PublicState
      holes?: Record<NoteAbout, Card[]>
      /** 重连/补同步：加入方必须收下，不能因本地 seq 更高拒收 */
      sync?: boolean
      pull?: number
    }
  | {
      type: 'action'
      who: NoteAbout
      kind: ActKind
      amount?: number
      /** 同一次行动的重发共用 id，房主只执行一次 */
      id?: string
      handId?: number
    }
  | { type: 'show-hole'; who: NoteAbout }
  | { type: 'ready-next'; who: NoteAbout }

function isActKind(kind: unknown): kind is ActKind {
  return kind === 'fold' || kind === 'check' || kind === 'call' || kind === 'raise'
}

const STREET_LABEL: Record<Street, string> = {
  preflop: '翻前',
  flop: '翻牌',
  turn: '转牌',
  river: '河牌',
  showdown: '比牌',
}

function CardView({
  card,
  hidden,
  size = 'md',
}: {
  card?: Card
  hidden?: boolean
  size?: 'sm' | 'md'
}) {
  const box =
    size === 'sm'
      ? 'h-10 w-[1.85rem] rounded text-[0.65rem] sm:h-12 sm:w-9 sm:text-xs'
      : 'h-11 w-8 rounded-md text-xs sm:h-14 sm:w-10 sm:text-sm'
  if (hidden || !card) {
    return (
      <span
        className={`inline-flex shrink-0 items-center justify-center bg-[var(--leaf)] font-semibold text-[var(--foam)] ${box}`}
      >
        ?
      </span>
    )
  }
  const red = cardColor(card) === 'red'
  return (
    <span
      className={[
        'inline-flex shrink-0 items-center justify-center bg-white font-semibold shadow-sm',
        box,
        red ? 'text-[#b42318]' : 'text-[var(--cork-ink)]',
      ].join(' ')}
    >
      {formatCard(card)}
    </span>
  )
}

export function PokerPage() {
  const [phase, setPhase] = useState<Phase>('lobby')
  const [who, setWho] = useState<NoteAbout>('her')
  const [peerWho, setPeerWho] = useState<NoteAbout | null>(null)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [isHost, setIsHost] = useState(false)
  const [pub, setPub] = useState<PublicState | null>(null)
  const [myHole, setMyHole] = useState<Card[]>([])
  const [, setShowAll] = useState(false)
  const [peerHole, setPeerHole] = useState<Card[]>([])
  const [betAmount, setBetAmount] = useState(0)
  /** 新手牌刚发出时锁操作，避免「下一手」连点落到同位置的 All-in */
  const [actLocked, setActLocked] = useState(false)

  const sessionRef = useRef<RoomSession | null>(null)
  const whoRef = useRef(who)
  const peerWhoRef = useRef<NoteAbout | null>(null)
  const holesRef = useRef<Record<NoteAbout, Card[]>>({ her: [], me: [] })
  const pubRef = useRef<PublicState | null>(null)
  const codeRef = useRef('')
  const isHostRef = useRef(false)
  const handIdRef = useRef(0)
  const seqGateRef = useRef(createSeqGate())
  const deckRef = useRef<Card[]>([])
  const wasMyTurnRef = useRef(false)
  const actLockedRef = useRef(false)
  const actUnlockTimerRef = useRef<number | null>(null)
  const actPendingRef = useRef(false)
  /** 客人点过的下一手；房主回包没带上时要补发，不能被同步清掉 */
  const readyHandRef = useRef<number | null>(null)
  /** 客人已发出、还没被权威牌面消化的行动 */
  const pendingActRef = useRef<{
    handId: number
    kind: ActKind
    amount: number
    id: string
  } | null>(null)
  /** 房主已执行过的客人行动 id；sendReliable 连发和 need-sync 补发都会重复送达 */
  const doneActIdsRef = useRef<Set<string>>(new Set())
  const pullSeqRef = useRef(0)
  const outstandingPullRef = useRef(0)
  /** need-sync 处理期间，发牌/行动广播带上 pull，客人才能强制对齐 */
  const replyPullRef = useRef<number | undefined>(undefined)
  /** 只有玩家按的「同步」才补发下一手；重连 hello 不自动发牌 */
  const manualSyncRef = useRef(false)
  whoRef.current = who
  peerWhoRef.current = peerWho
  pubRef.current = pub

  function lockActionsBriefly(ms = 750) {
    actLockedRef.current = true
    setActLocked(true)
    if (actUnlockTimerRef.current != null) {
      window.clearTimeout(actUnlockTimerRef.current)
    }
    actUnlockTimerRef.current = window.setTimeout(() => {
      actLockedRef.current = false
      setActLocked(false)
      actUnlockTimerRef.current = null
    }, ms)
  }

  useEffect(() => {
    return () => {
      if (actUnlockTimerRef.current != null) {
        window.clearTimeout(actUnlockTimerRef.current)
      }
    }
  }, [])

  const navigate = useNavigate()
  const room = usePeerRoom()
  const spectating = !!room.isSpectator
  const spectatingRef = useRef(spectating)
  spectatingRef.current = spectating
  const leavingHubRef = useRef(false)

  const sessionApiRef = useRef({
    makeHandlers: (): RoomHandlers => ({ onData: () => {} }),
    afterBind: (_info: {
      session: RoomSession
      role: 'host' | 'joiner'
      source: string
    }) => {},
    onRoomOpen: () => {},
    onSameGameRepick: () => {},
    beforeConnect: (_kind: 'create' | 'join') => {},
  })

  const peer = usePeerGameSession({
    game: 'poker',
    navigate,
    room,
    sessionRef,
    whoRef,
    peerWhoRef,
    isHostRef,
    codeRef,
    leavingHubRef,
    setWho,
    setPeerWho,
    setIsHost,
    setCode,
    setBusy,
    setError,
    makeHandlers: () => sessionApiRef.current.makeHandlers(),
    afterBind: (info) => sessionApiRef.current.afterBind(info),
    onRoomOpen: () => sessionApiRef.current.onRoomOpen(),
    onSameGameRepick: () => sessionApiRef.current.onSameGameRepick(),
    beforeConnect: (kind) => sessionApiRef.current.beforeConnect(kind),
    supportsSolo: true,
  })

  const { reenter, reset: resetReenter } = usePeerReenter({
    leavingHubRef,
    getCode: () => codeRef.current,
    isHost: () => isHostRef.current,
    create: (code) => peer.create(code),
    join: (code) => peer.join(code),
    onRetry: () => setError('连接断了，正在重新进房…'),
    onGiveUp: () => setError('连接断了，让对方也重新打开这局'),
  })

  usePeerSessionGuard(sessionRef, () => true)

  useFlushPeerRoomOnLeave(phase !== 'lobby' && !!code, () => {
    if (!code) return null
    const gate = seqGateRef.current
    const state = pubRef.current
    return {
      ...peerRoomMeta({
        game: 'poker',
        code,
        role: isHost ? 'host' : 'joiner',
        who: whoRef.current,
      }),
      poker: state
        ? {
            handId: handIdRef.current,
            seq: Math.max(gate.seq, gate.seen),
            public: state,
            holes: holesRef.current,
            deck: deckRef.current,
          }
        : null,
    }
  })

  function hello() {
    sessionRef.current?.sendReliable({ type: 'hello', who: whoRef.current })
  }

  /** 本机「是不是房主」跟中继席位对齐。刷新后 create/join 意图可能和席位相反。 */
  function syncSeat(): boolean {
    const session = sessionRef.current
    const host = !!session?.isHost && !session.isSpectator
    if (isHostRef.current !== host) {
      isHostRef.current = host
      setIsHost(host)
      if (pubRef.current && codeRef.current) persistHand()
    }
    return host
  }

  /** 比牌界面已经是「等对方确认」时，也要把这手确认补发出去 */
  function weAreReady(): boolean {
    const pub = pubRef.current
    if (!pub || pub.street !== 'showdown') return false
    return (
      readyHandRef.current === handIdRef.current ||
      !!pub.readyNext[whoRef.current]
    )
  }

  function sendNeedSync() {
    const session = sessionRef.current
    if (!session || session.isHost) return
    const pull = pullSeqRef.current + 1
    pullSeqRef.current = pull
    outstandingPullRef.current = pull
    const pending = pendingActRef.current
    const handId = handIdRef.current
    const ready = weAreReady()
    session.sendReliable({
      type: 'need-sync',
      seen: seqGateRef.current.seen,
      handId,
      pull,
      who: whoRef.current,
      ready,
      action:
        pending && pending.handId === handId
          ? { kind: pending.kind, amount: pending.amount, id: pending.id }
          : undefined,
    })
  }

  function persistHand() {
    const state = pubRef.current
    const roomCode = codeRef.current
    if (!state || !roomCode) return
    const gate = seqGateRef.current
    savePlayPeerRoom(
      {
        game: 'poker',
        code: roomCode,
        role: isHostRef.current ? 'host' : 'joiner',
        who: whoRef.current,
      },
      {
        poker: {
          handId: handIdRef.current,
          seq: Math.max(gate.seq, gate.seen),
          public: state,
          holes: holesRef.current,
          deck: deckRef.current,
        },
      },
    )
  }

  function restoreHand(hand: SavedPokerHand) {
    handIdRef.current = hand.handId
    seqGateRef.current.setSeq(hand.seq)
    if (hand.deck.length > 0) deckRef.current = hand.deck
    holesRef.current = hand.holes
    applyPublic(hand.public, hand.holes)
  }

  /**
   * 底牌下发：始终双手（旁观上帝视角要用）。
   * 对战端 UI 仍按 revealed 遮对方牌，不靠裁包保密。
   */
  function holesForPeer(): Record<NoteAbout, Card[]> {
    const holes = holesRef.current
    return { her: [...holes.her], me: [...holes.me] }
  }

  /**
   * 对局状态一律可靠发送。
   * sync 只用于主动补同步：普通行动包不能带 sync，否则 sendReliable 迟到的旧包
   * 会把已经进下一手的对方盖回上一手。
   */
  function broadcast(
    kind: 'deal' | 'state' = 'state',
    opts?: { sync?: boolean; pull?: number },
  ) {
    const state = pubRef.current
    const session = sessionRef.current
    if (!state || !session?.isHost) return
    const seq = seqGateRef.current.next()
    const pull = opts?.pull ?? replyPullRef.current
    const forceSync = !!opts?.sync || (typeof pull === 'number' && pull > 0)
    const msg: Msg = {
      type: kind,
      seq,
      handId: handIdRef.current,
      public: state,
      holes: holesForPeer(),
      sync: forceSync ? true : undefined,
      pull: typeof pull === 'number' && pull > 0 ? pull : undefined,
    }
    session.sendReliable(msg)
    persistHand()
  }

  /** 双方都点了下一手却仍停在比牌：补发一手（重连常见） */
  function hostEnsureDealIfReady(): boolean {
    const state = pubRef.current
    if (!state || state.street !== 'showdown') return false
    const ready = inferReadyNext(state)
    if (!ready.her || !ready.me) return false
    if (state.matchOver || matchWinner(state.stacks)) {
      dealHand(whoRef.current, true)
    } else {
      dealHand(state.button === 'her' ? 'me' : 'her', false)
    }
    return true
  }

  /** 行动权卡在已经不能行动的人，或这一街其实已经结束：先拨正再推 */
  function healStuckTurn() {
    const state = pubRef.current
    if (!state) return
    const fix = stuckPokerFix(state)
    if (fix === 'ok') return
    if (fix === 'pass') {
      const opp: NoteAbout = state.toAct === 'her' ? 'me' : 'her'
      applyPublic({
        ...state,
        toAct: opp,
        actedThisStreet: { ...inferActedThisStreet(state), [state.toAct]: true },
      })
      return
    }
    applyPublic(
      fix === 'deal' ? dealNext(state) : runOut(state),
      holesRef.current,
    )
  }

  /**
   * 房主推权威状态。
   * force：对方 need-sync / 重连要盘，必须推当前局，不自动发下一手，也不卡 peerWho。
   * 玩家按的同步例外：双方都确认过下一手、或回合卡死时，要往前走，不能再停在等对方。
   */
  function syncToPeer(opts?: { force?: boolean }) {
    if (!sessionRef.current?.isHost || !pubRef.current) return
    if (!opts?.force && !peerWhoRef.current) return
    const heal = !opts?.force || manualSyncRef.current
    if (heal && hostEnsureDealIfReady()) return
    if (heal) healStuckTurn()
    if (!pubRef.current) return
    broadcast('state', { sync: true })
  }

  const linkSync = createLinkSync({
    hello,
    isHost: () => syncSeat(),
    peerKnown: () => !!peerWhoRef.current,
    // 对方切后台回来：强制推当前局（含期间本方已走的操作）
    hostPush: () => syncToPeer({ force: true }),
    // 不要把 seen 清零。清零后，sendReliable 迟到的旧牌面会盖掉新局，双方各等各的。
    joinerPull: () => {
      sendNeedSync()
    },
    getSession: () => sessionRef.current,
    onClearError: () => setError(''),
    onResetReenter: resetReenter,
  })

  function onRoomOpen() {
    linkSync.onOpen()
  }

  function onWake() {
    linkSync.onWake()
  }

  function applyPublic(
    next: Omit<
      PublicState,
      | 'actedThisStreet'
      | 'raisedThisStreet'
      | 'raisesThisStreet'
      | 'revealed'
      | 'readyNext'
      | 'committed'
    > & {
      actedThisStreet?: Record<NoteAbout, boolean>
      raisedThisStreet?: Record<NoteAbout, boolean>
      raisesThisStreet?: number
      revealed?: Record<NoteAbout, boolean>
      readyNext?: Record<NoteAbout, boolean>
      committed?: Record<NoteAbout, number>
    },
    holes?: Record<NoteAbout, Card[]>,
  ) {
    const normalized: PublicState = {
      ...next,
      committed: inferCommitted(next),
      actedThisStreet: inferActedThisStreet(next),
      raisedThisStreet: inferRaisedThisStreet(next),
      raisesThisStreet: next.raisesThisStreet ?? 0,
      revealed: inferRevealed(next),
      readyNext: inferReadyNext(next),
    }
    setPub(normalized)
    pubRef.current = normalized
    const mine = whoRef.current
    const opp: NoteAbout = mine === 'her' ? 'me' : 'her'
    if (holes) {
      // 空数组表示未亮/未发，保留本地已知底牌（自己的牌）
      holesRef.current = {
        her:
          holes.her && holes.her.length > 0 ? holes.her : holesRef.current.her,
        me: holes.me && holes.me.length > 0 ? holes.me : holesRef.current.me,
      }
      const myCards = holesRef.current[mine]
      if (myCards.length > 0) setMyHole(myCards)
    }
    // 旁观上帝视角：双手始终亮
    if (spectatingRef.current) {
      setMyHole(holesRef.current[mine] ?? [])
      setPeerHole(holesRef.current[opp] ?? [])
      setShowAll(true)
    } else if (normalized.revealed[opp] && holesRef.current[opp].length > 0) {
      // 摊牌/已亮：用本地 holes 立刻亮出对方
      setPeerHole(holesRef.current[opp])
      setShowAll(true)
    } else if (!normalized.revealed[opp]) {
      setShowAll(false)
      setPeerHole([])
    }
    if (!isHostRef.current && !spectatingRef.current) persistHand()
  }

  function dealHand(button: NoteAbout, resetStacks = false) {
    const deck = freshDeck()
    const holes: Record<NoteAbout, Card[]> = {
      her: [deck.pop()!, deck.pop()!],
      me: [deck.pop()!, deck.pop()!],
    }
    const stacks = resetStacks
      ? { her: START_STACK, me: START_STACK }
      : (pubRef.current?.stacks ?? { her: START_STACK, me: START_STACK })

    // 有人破产则不能再开一手（除非整局重开）
    if (!resetStacks && matchWinner(stacks)) return
    handIdRef.current += 1
    readyHandRef.current = null
    pendingActRef.current = null
    doneActIdsRef.current.clear()

    const sb = button
    const bb: NoteAbout = button === 'her' ? 'me' : 'her'
    const nextStacks = { ...stacks }
    // 盲注最多扣到 0，短码 All-in 上盲，绝不扣成负数
    const sbPay = Math.min(SMALL_BLIND, Math.max(0, nextStacks[sb]))
    const bbPay = Math.min(BIG_BLIND, Math.max(0, nextStacks[bb]))
    nextStacks[sb] -= sbPay
    nextStacks[bb] -= bbPay
    const blinds = { [sb]: sbPay, [bb]: bbPay } as Record<NoteAbout, number>
    const next: PublicState = {
      street: 'preflop',
      board: [],
      pot: sbPay + bbPay,
      stacks: nextStacks,
      toAct: sb,
      betThisRound: { ...blinds },
      committed: { ...blinds },
      actedThisStreet: { her: false, me: false },
      raisedThisStreet: { her: false, me: false },
      raisesThisStreet: 0,
      folded: null,
      button,
      matchOver: false,
      revealed: { her: false, me: false },
      readyNext: { her: false, me: false },
      heroCallBy: null,
      egg: null,
      result: undefined,
    }
    // stash remaining deck on host via closure in ref
    deckRef.current = deck
    holesRef.current = holes
    const opened = actionClosed(next) ? runOut(next) : next
    applyPublic(opened, holes)
    actPendingRef.current = false
    // 与「下一手」同底边位：发牌当下立刻锁，别等 useEffect，否则连点会点到 All-in
    if (opened.street !== 'showdown') lockActionsBriefly()
    broadcast('deal')
    setPhase('play')
  }

  /**
   * 牌堆只在房主本机。断线后席位换过、或存档没带牌堆时为空，
   * 用整副牌减去已知底牌和公共牌补一副，免得 pop 出 undefined 卡死这一手。
   */
  function ensureDeck(state: PublicState) {
    const need = Math.max(0, 5 - state.board.length)
    if (deckRef.current.length >= need) return
    const holes = holesRef.current
    const used = new Set(
      [...holes.her, ...holes.me, ...state.board].map((c) => formatCard(c)),
    )
    deckRef.current = freshDeck().filter((c) => !used.has(formatCard(c)))
  }

  function dealNext(state: PublicState): PublicState {
    ensureDeck(state)
    const deck = deckRef.current
    const toAct: NoteAbout = state.button === 'her' ? 'me' : 'her'
    const fresh = {
      betThisRound: { her: 0, me: 0 },
      actedThisStreet: { her: false, me: false },
      raisedThisStreet: { her: false, me: false },
      raisesThisStreet: 0,
      toAct,
    }
    if (state.street === 'preflop') {
      return {
        ...state,
        ...fresh,
        street: 'flop',
        board: [deck.pop()!, deck.pop()!, deck.pop()!],
      }
    }
    if (state.street === 'flop') {
      return {
        ...state,
        ...fresh,
        street: 'turn',
        board: [...state.board, deck.pop()!],
      }
    }
    if (state.street === 'turn') {
      return {
        ...state,
        ...fresh,
        street: 'river',
        board: [...state.board, deck.pop()!],
      }
    }
    return showdown(state)
  }

  /** 短码 All-in 时，多出来的筹码退回，不进底池 */
  function refundUncalled(state: PublicState): PublicState {
    const herBet = state.betThisRound.her
    const meBet = state.betThisRound.me
    if (herBet === meBet) return state
    const stacks = { ...state.stacks }
    const betThisRound = { ...state.betThisRound }
    const committed = { ...inferCommitted(state) }
    let pot = state.pot
    const leader: NoteAbout = herBet > meBet ? 'her' : 'me'
    const extra = Math.abs(herBet - meBet)
    const back = Math.min(extra, pot)
    stacks[leader] += back
    pot -= back
    betThisRound[leader] -= back
    committed[leader] = Math.max(0, committed[leader] - back)
    return { ...state, stacks, pot, betThisRound, committed }
  }

  /** 有人已 All-in 且本街结束：一次发完剩余公共牌并比牌 */
  function runOut(state: PublicState): PublicState {
    let next = refundUncalled(state)
    do {
      next = dealNext(next)
    } while (next.street !== 'showdown')
    return next
  }

  function showdown(state: PublicState): PublicState {
    const holes = holesRef.current
    const her = bestHand(holes.her, state.board)
    const me = bestHand(holes.me, state.board)
    const cmp = compareHand(her, me)
    const stacks = { ...state.stacks }
    let result = ''
    let winner: NoteAbout | null = null
    if (cmp > 0) {
      stacks.her += state.pot
      result = `${aboutLabel('her')} 赢 · ${her.name}`
      winner = 'her'
    } else if (cmp < 0) {
      stacks.me += state.pot
      result = `${aboutLabel('me')} 赢 · ${me.name}`
      winner = 'me'
    } else {
      stacks.her += Math.floor(state.pot / 2)
      stacks.me += Math.ceil(state.pot / 2)
      result = `平分 · ${her.name}`
    }
    // 跟注对方 All-in 且赢下 → Hero Call
    const egg =
      winner && state.heroCallBy === winner ? ('hero-call' as const) : null
    return withMatchOver({
      ...state,
      street: 'showdown',
      stacks,
      pot: 0,
      result,
      toAct: state.button,
      revealed: { her: true, me: true },
      readyNext: { her: false, me: false },
      egg,
    })
  }

  function afterAction(
    state: PublicState,
    whoAct: NoteAbout,
    kind: 'check' | 'call' | 'raise',
  ): PublicState {
    const opp: NoteAbout = whoAct === 'her' ? 'me' : 'her'
    const actedThisStreet = {
      ...inferActedThisStreet(state),
      [whoAct]: true,
    }
    // 加注后对方必须再回应
    if (kind === 'raise') actedThisStreet[opp] = false

    const herBet = state.betThisRound.her
    const meBet = state.betThisRound.me
    const herBroke = state.stacks.her <= 0
    const meBroke = state.stacks.me <= 0
    const betsMatched =
      herBet === meBet ||
      (herBroke && meBet >= herBet) ||
      (meBroke && herBet >= meBet)
    // 已 All-in 的人不需要再行动
    const bothActed =
      (actedThisStreet.her || herBroke) && (actedThisStreet.me || meBroke)
    const streetDone = betsMatched && bothActed

    if (!streetDone) {
      return { ...state, actedThisStreet, toAct: opp }
    }
    const closed = { ...state, actedThisStreet }
    // 梭哈且注已跟平：直接发完剩余公共牌，不再逐街过牌/弃牌
    if (herBroke || meBroke) return runOut(closed)
    return dealNext(closed)
  }

  function hostApplyAction(
    whoAct: NoteAbout,
    kind: 'fold' | 'check' | 'call' | 'raise',
    amount = 0,
  ) {
    const state = pubRef.current
    if (!state || state.street === 'showdown' || state.folded) {
      if (state) broadcast()
      return
    }
    if (state.toAct !== whoAct) {
      broadcast()
      return
    }

    let next: PublicState = {
      ...state,
      stacks: { ...state.stacks },
      betThisRound: { ...state.betThisRound },
      committed: inferCommitted(state),
      actedThisStreet: inferActedThisStreet(state),
      raisedThisStreet: inferRaisedThisStreet(state),
      raisesThisStreet: state.raisesThisStreet ?? 0,
    }

    if (kind === 'fold') {
      const winner: NoteAbout = whoAct === 'her' ? 'me' : 'her'
      next.stacks[winner] += next.pot
      // 翻前弃：不硬发公共牌；翻后弃：保留已发出的 board，不补发剩余
      let egg: EggFlash | null = null
      try {
        const holes = holesRef.current
        const folderHole = holes[whoAct]
        const winnerHole = holes[winner]
        if (folderHole.length >= 2 && winnerHole.length >= 2) {
          const folderHand = bestHand(folderHole, next.board)
          const winnerHand = bestHand(winnerHole, next.board)
          if (compareHand(winnerHand, folderHand) > 0) egg = 'nice-fold'
        }
      } catch {
        /* ignore */
      }
      next = withMatchOver({
        ...next,
        folded: whoAct,
        pot: 0,
        street: 'showdown',
        result: `${aboutLabel(winner)} 赢（对手弃牌）`,
        revealed: { her: true, me: true },
        readyNext: { her: false, me: false },
        heroCallBy: null,
        egg,
      })
      applyPublic(next, holesRef.current)
      broadcast()
      return
    }

    const opp: NoteAbout = whoAct === 'her' ? 'me' : 'her'
    const toCall = Math.max(0, next.betThisRound[opp] - next.betThisRound[whoAct])
    const stackLeft = Math.max(0, next.stacks[whoAct])
    // 对方已 All-in，你选择跟注 → 记为 Hero Call 候选
    const facingAllIn = toCall > 0 && next.stacks[opp] <= 0

    if (kind === 'check') {
      if (toCall > 0) {
        broadcast()
        return
      }
    } else if (kind === 'call') {
      const pay = Math.min(toCall, stackLeft)
      next.stacks[whoAct] -= pay
      next.betThisRound[whoAct] += pay
      next.committed[whoAct] += pay
      next.pot += pay
      if (facingAllIn) next.heroCallBy = whoAct
    } else if (kind === 'raise') {
      // 每人每街只能加注一次；对方加注后这边仍可再加一次
      if (next.raisedThisStreet[whoAct] || stackLeft <= 0) {
        broadcast()
        return
      }
      const minAdd = Math.min(stackLeft, toCall + BIG_BLIND)
      let pay = Math.floor(amount)
      if (!Number.isFinite(pay) || pay <= 0) pay = minAdd
      if (pay < minAdd && pay < stackLeft) pay = minAdd
      // 必须超过对方当前注额，否则只是跟注
      if (pay <= toCall && pay < stackLeft) {
        pay = Math.min(stackLeft, toCall + BIG_BLIND)
        if (pay <= toCall) {
          broadcast()
          return
        }
      }
      pay = Math.min(pay, stackLeft)
      next.stacks[whoAct] -= pay
      next.betThisRound[whoAct] += pay
      next.committed[whoAct] += pay
      next.pot += pay
      next.raisedThisStreet = { ...next.raisedThisStreet, [whoAct]: true }
      next.raisesThisStreet += 1
    }

    next = afterAction(next, whoAct, kind)
    applyPublic(next, holesRef.current)
    broadcast()
  }

  /** 客人发来的行动：同一 id 只执行一次，旧手牌的迟到包直接回当前局 */
  function hostApplyGuestAction(
    whoAct: NoteAbout,
    kind: ActKind,
    amount: number,
    id: unknown,
    handId?: unknown,
  ) {
    if (typeof handId === 'number' && handId !== handIdRef.current) {
      broadcast()
      return
    }
    if (typeof id === 'string' && id) {
      const done = doneActIdsRef.current
      if (done.has(id)) {
        broadcast()
        return
      }
      done.add(id)
    }
    hostApplyAction(whoAct, kind, amount)
  }

  function hostShowHole(whoShow: NoteAbout) {
    const state = pubRef.current
    if (!state || state.street !== 'showdown') return
    if (state.revealed[whoShow]) return
    const revealed = { ...state.revealed, [whoShow]: true }
    let egg = state.egg ?? null
    // 弃牌后赢家亮牌，且确实比弃牌方大 → Nice Fold（双方同步）
    const folder = state.folded
    if (folder && whoShow !== folder && egg !== 'hero-call') {
      const holes = holesRef.current
      const folderHole = holes[folder]
      const showerHole = holes[whoShow]
      if (folderHole.length >= 2 && showerHole.length >= 2) {
        const folderHand = bestHand(folderHole, state.board)
        const showerHand = bestHand(showerHole, state.board)
        if (compareHand(showerHand, folderHand) > 0) egg = 'nice-fold'
      }
    }
    const next: PublicState = { ...state, revealed, egg }
    applyPublic(next, holesRef.current)
    broadcast()
  }

  function hostReadyNext(whoReady: NoteAbout) {
    const state = pubRef.current
    if (!state || state.street !== 'showdown') return
    if (state.readyNext[whoReady]) return
    const readyNext = { ...state.readyNext, [whoReady]: true }
    const next: PublicState = { ...state, readyNext }
    applyPublic(next)
    broadcast()
    if (readyNext.her && readyNext.me) {
      if (state.matchOver || matchWinner(state.stacks)) {
        dealHand(whoRef.current, true)
      } else {
        dealHand(state.button === 'her' ? 'me' : 'her', false)
      }
    }
  }

  function goHub() {
    resetReenter()
    persistHand()
    void peer.leave()
  }

  function onData(raw: unknown) {
    const msg = raw as Msg
    if (!msg || typeof msg !== 'object' || !('type' in msg)) return
    syncSeat()

    if (msg.type === 'hello') {
      setError('')
      resetReenter()
      const isHostNow = !!sessionRef.current?.isHost
      const { correctedWho } = applyPeerHelloIdentity({
        peerWho: msg.who,
        isHost: isHostNow,
        whoRef,
        setWho,
        setPeerWho: (w) => {
          peerWhoRef.current = w
          setPeerWho(w)
        },
        sendHello: (w) =>
          sessionRef.current?.sendReliable({ type: 'hello', who: w }),
      })
      if (correctedWho) persistHand()
      if (isHostNow) {
        // 对方刚 hello：按补同步推，避免 ensureDeal 在重连瞬间误发下一手
        syncToPeer({ force: true })
      } else {
        sendNeedSync()
      }
      return
    }
    if (msg.type === 'need-sync') {
      if (!sessionRef.current?.isHost) return
      const seen =
        typeof msg.seen === 'number' && Number.isFinite(msg.seen) ? msg.seen : 0
      if (seen > seqGateRef.current.seq) seqGateRef.current.setSeq(seen)
      const me = whoRef.current
      const claimed =
        msg.who === 'her' || msg.who === 'me' ? msg.who : null
      const knownPeer =
        peerWhoRef.current && peerWhoRef.current !== me
          ? peerWhoRef.current
          : null
      const from: NoteAbout =
        claimed && claimed !== me
          ? claimed
          : (knownPeer ?? (me === 'her' ? 'me' : 'her'))
      const handOk =
        typeof msg.handId !== 'number' || msg.handId === handIdRef.current
      const pull =
        typeof msg.pull === 'number' && msg.pull > 0 ? msg.pull : undefined
      replyPullRef.current = pull
      try {
        if (handOk && msg.action && isActKind(msg.action.kind)) {
          hostApplyGuestAction(
            from,
            msg.action.kind,
            msg.action.amount ?? 0,
            msg.action.id,
          )
        }
        // 比牌确认不看 handId：客人可能还停在上一手，房主这边已经该发牌
        if (msg.ready && pubRef.current?.street === 'showdown') {
          hostReadyNext(from)
        }
        // 双方都点过下一手但牌还停在比牌：补发，不要再推这份卡住的盘
        if (hostEnsureDealIfReady()) return
        broadcast('state', { sync: true, pull })
      } finally {
        replyPullRef.current = undefined
      }
      return
    }
    if (msg.type === 'deal' || msg.type === 'state') {
      if (sessionRef.current?.isHost) return
      const gate = seqGateRef.current
      const msgHand =
        typeof msg.handId === 'number' && Number.isFinite(msg.handId)
          ? msg.handId
          : null
      const msgSeq =
        typeof msg.seq === 'number' && Number.isFinite(msg.seq) ? msg.seq : null
      const forcePull =
        !!msg.sync &&
        typeof msg.pull === 'number' &&
        msg.pull > 0 &&
        msg.pull === outstandingPullRef.current
      if (
        shouldAcceptPokerSnapshot({
          sync: !!msg.sync,
          forcePull,
          msgHand,
          handId: handIdRef.current,
          msgSeq,
          seen: gate.seen,
        }) === 'drop'
      ) {
        return
      }
      if (msg.sync || forcePull) gate.adopt(msg.seq)
      else if (!gate.take(msg.seq)) return
      if (forcePull) outstandingPullRef.current = 0
      const wasReady =
        (msgHand == null || msgHand === handIdRef.current) && weAreReady()
      let newHand = false
      if (typeof msg.handId === 'number') {
        newHand = msg.type === 'deal' || msg.handId !== handIdRef.current
        if (newHand) {
          holesRef.current = { her: [], me: [] }
          setPeerHole([])
          setShowAll(false)
          readyHandRef.current = null
          pendingActRef.current = null
        }
        handIdRef.current = msg.handId
      }
      applyPublic(msg.public, msg.holes)
      const pending = pendingActRef.current
      if (
        pending &&
        (pending.handId !== handIdRef.current ||
          msg.public.street === 'showdown' ||
          msg.public.toAct !== whoRef.current ||
          forcePull)
      ) {
        pendingActRef.current = null
      }
      actPendingRef.current = false
      if (
        wasReady &&
        !newHand &&
        msg.public.street === 'showdown' &&
        !inferReadyNext(msg.public)[whoRef.current]
      ) {
        const me = whoRef.current
        readyHandRef.current = handIdRef.current
        applyPublic({
          ...msg.public,
          readyNext: { ...inferReadyNext(msg.public), [me]: true },
        })
        sessionRef.current?.sendReliable({ type: 'ready-next', who: me })
      }
      if (msg.public.street !== 'showdown') readyHandRef.current = null
      if (newHand && msg.public.street !== 'showdown') {
        lockActionsBriefly()
      }
      setPhase('play')
      setError('')
      resetReenter()
      return
    }
    if (msg.type === 'action' && sessionRef.current?.isHost) {
      if (!isActKind(msg.kind)) return
      hostApplyGuestAction(
        msg.who,
        msg.kind,
        msg.amount ?? 0,
        msg.id,
        msg.handId,
      )
      return
    }
    if (msg.type === 'show-hole' && sessionRef.current?.isHost) {
      hostShowHole(msg.who)
      return
    }
    if (msg.type === 'ready-next' && sessionRef.current?.isHost) {
      hostReadyNext(msg.who)
      // 双方都已确认但上一手 deal 丢了：补发，避免停在「等对方确认」
      hostEnsureDealIfReady()
    }
  }

  useEffect(() => {
    if (!sessionRef.current?.isHost || !peerWho || phase !== 'wait') return
    if (pubRef.current) {
      syncToPeer()
      setPhase('play')
      return
    }
    hello()
    dealHand(whoRef.current)
  }, [isHost, peerWho, phase])

  // 客人卡在 wait：周期性要盘，避免房主已发牌/重进后自己收不到
  useEffect(() => {
    if (isHost || spectating || phase !== 'wait' || !code) return
    const pull = () => {
      if (!sessionRef.current?.conn?.open) return
      hello()
      sendNeedSync()
    }
    pull()
    const timer = window.setInterval(pull, 2500)
    return () => window.clearInterval(timer)
  }, [isHost, spectating, phase, code])

  const readyWaiting =
    !spectating &&
    phase === 'play' &&
    !!pub &&
    pub.street === 'showdown' &&
    !!pub.readyNext[who]

  // 已经点过下一手却还停在比牌：持续补确认。只靠一次同步会被旧牌面盖回「等对方」。
  useEffect(() => {
    if (!readyWaiting) return
    const nudge = () => {
      const session = sessionRef.current
      if (!session?.conn?.open) return
      if (session.isHost) {
        hostEnsureDealIfReady()
        return
      }
      sendNeedSync()
    }
    nudge()
    const timer = window.setInterval(nudge, 2000)
    return () => window.clearInterval(timer)
  }, [readyWaiting])

  function pokerHandlers() {
    return {
      onData,
      onOpen: onRoomOpen,
      ...createPeerAwayHandlers({
        setError,
        getSession: () => sessionRef.current,
        closedMsg: PEER_CLOSED_MSG,
        onWake,
      }),
      onPeerLost: () => reenter(),
    }
  }

  function onSameGameRepick() {
    // 房主多次切回德州：客人可能仍停在 wait，需要重新要盘 / 房主补推
    room.bindHandlers(peer.wrapHandlers(pokerHandlers()))
    setError('')
    resetReenter()
    syncSeat()
    if (isHostRef.current) {
      if (pubRef.current) {
        syncToPeer({ force: true })
        setPhase('play')
        return
      }
      if (peerWhoRef.current) {
        dealHand(whoRef.current, true)
        return
      }
      setPhase('wait')
      hello()
      return
    }
    // 客人：向房主要权威局。不要清 seen，迟到的旧包会把新局盖回去。
    if (!pubRef.current) setPhase('wait')
    hello()
    sendNeedSync()
  }

  /** 重进同一房间、尚无手牌时，从存档恢复（对应原 resume / adoptLive / solo 路径） */
  function restoreSavedPoker(roomCode: string): boolean {
    if (pubRef.current) return false
    const saved = readPeerRoom()
    if (
      !saved ||
      saved.game !== 'poker' ||
      saved.code !== roomCode ||
      !isSavedPokerHand(saved.poker)
    ) {
      return false
    }
    restoreHand(saved.poker)
    setPhase('play')
    return true
  }

  sessionApiRef.current = {
    makeHandlers: () => pokerHandlers(),
    afterBind: ({ session }) => {
      if (!restoreSavedPoker(session.code)) {
        setPhase(pubRef.current ? 'play' : 'wait')
      }
    },
    onRoomOpen,
    onSameGameRepick,
    beforeConnect: (kind) => {
      isHostRef.current = kind === 'create'
      const saved = peer.resumeSavedRef.current
      if (!saved) return
      // 刷新后重连：先恢复房号/身份/手牌，连上前界面就能带着旧局
      codeRef.current = saved.code
      setCode(saved.code)
      isHostRef.current = saved.role === 'host'
      setIsHost(saved.role === 'host')
      if (restoreSavedPoker(saved.code)) setPhase('play')
    },
  }

  function act(kind: ActKind, chips = 0) {
    if (spectatingRef.current) return
    if (actLockedRef.current || actPendingRef.current) return
    if (!pub || pub.toAct !== who || pub.street === 'showdown') return
    setError('')
    const host = syncSeat()
    actPendingRef.current = true
    if (host) {
      hostApplyAction(who, kind, chips)
      actPendingRef.current = false
    } else {
      const id = `${handIdRef.current}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
      pendingActRef.current = {
        handId: handIdRef.current,
        kind,
        amount: chips,
        id,
      }
      sessionRef.current?.sendReliable({
        type: 'action',
        who,
        kind,
        amount: chips,
        id,
        handId: handIdRef.current,
      })
    }
  }

  function readyForNext() {
    if (spectatingRef.current) return
    if (!pub || pub.street !== 'showdown' || pub.readyNext[who]) return
    readyHandRef.current = handIdRef.current
    const host = syncSeat()
    if (host) {
      hostReadyNext(who)
      return
    }
    // 客人先本地亮「等对方」，避免卡顿连点；房主回包后再对齐
    applyPublic({
      ...pub,
      readyNext: { ...pub.readyNext, [who]: true },
    })
    sessionRef.current?.sendReliable({ type: 'ready-next', who })
  }

  const opp = who === 'her' ? 'me' : 'her'
  const toCall = pub
    ? Math.max(0, pub.betThisRound[opp] - pub.betThisRound[who])
    : 0
  const myStack = pub ? Math.max(0, pub.stacks[who]) : 0
  const myTurn =
    !!pub &&
    pub.toAct === who &&
    pub.street !== 'showdown' &&
    !pub.folded &&
    !pub.matchOver &&
    myStack > 0
  // 发牌瞬间 / 行动在途：按钮不可点，防止连点误 All-in
  const canPressAct = myTurn && !actLocked
  // 对方加注后可跟或再加；每人每街只能加一次
  const canRaise =
    !!pub &&
    myStack > toCall &&
    !inferRaisedThisStreet(pub)[who]
  // 跟注超过自己筹码：只能 All-in 跟注，不能显示「跟 1020」
  const callIsAllIn = toCall > 0 && myStack > 0 && myStack <= toCall
  const minRaiseAdd = Math.min(myStack, toCall + BIG_BLIND)
  const matchDone = !!pub && (!!pub.matchOver || !!matchWinner(pub.stacks))
  const myCommitted = pub ? inferCommitted(pub)[who] : 0
  const foldLose = myCommitted
  // 净赢 = 底池里对方已匹配的部分；短码 All-in 跟注时多出来的对手注会退回，不能算进可赢额
  const uncalledIfCall = Math.max(0, toCall - myStack)
  const netWin = pub ? Math.max(0, pub.pot - uncalledIfCall - foldLose) : 0

  // 刚轮到你时默认填最小加注；离开回合清零（不中途覆盖玩家已调金额）
  useEffect(() => {
    if (!myTurn) {
      wasMyTurnRef.current = false
      setBetAmount(0)
      return
    }
    if (!wasMyTurnRef.current) {
      setBetAmount(minRaiseAdd)
      wasMyTurnRef.current = true
    }
  }, [myTurn, minRaiseAdd])

  function clampBet(n: number) {
    return Math.max(minRaiseAdd, Math.min(myStack, Math.floor(n)))
  }

  function addChip(value: number) {
    if (!canPressAct || !canRaise) return
    setError('')
    setBetAmount((prev) => clampBet((prev > 0 ? prev : minRaiseAdd) + value))
  }

  function nudgeBet(delta: number) {
    if (!canPressAct || !canRaise) return
    setError('')
    setBetAmount((prev) => clampBet((prev > 0 ? prev : minRaiseAdd) + delta))
  }

  function clearBet() {
    if (!canPressAct || !canRaise) return
    setBetAmount(minRaiseAdd)
    setError('')
  }

  function submitRaise() {
    if (!canPressAct) return
    // 与按钮展示一致：未点筹码时按最小加注提交，而不是报「点筹码」
    const n = Math.floor(betAmount > 0 ? betAmount : minRaiseAdd)
    if (!Number.isFinite(n) || n <= 0) {
      setError(`加注至少再下 ${minRaiseAdd}`)
      return
    }
    if (n < minRaiseAdd && n < myStack) {
      setError(`加注至少再下 ${minRaiseAdd}`)
      return
    }
    if (!canRaise) {
      setError('这街已经加过注了')
      return
    }
    act('raise', Math.min(n, myStack))
  }

  const shownBet = betAmount > 0 ? betAmount : minRaiseAdd
  // 旁观双手亮；对战摊牌以公共 revealed 为准
  const peerShown =
    spectating ||
    (!!pub && inferRevealed(pub)[opp] && peerHole.length >= 2)
  // 跟公共状态走：下一手 egg 清空后立刻消失，不另存本地 flash
  const eggKind: EggFlash | null =
    pub?.street === 'showdown' &&
    (pub.egg === 'hero-call' || pub.egg === 'nice-fold')
      ? pub.egg
      : null
  // Hero Call 挂在跟注 All-in 且赢的人；Nice Fold 挂在弃牌方
  const eggOwner: NoteAbout | null =
    eggKind === 'hero-call' && pub?.heroCallBy
      ? pub.heroCallBy
      : eggKind === 'nice-fold' && pub?.folded
        ? pub.folded
        : null

  const inPlay = phase === 'play' && !!pub

  function syncState(): boolean {
    // 弱网后链路可能半开：发出去的同步包对方收不到。探测不通会自动重连，连上再补同步。
    sessionRef.current?.probe?.()
    if (!requirePeerOpenForSync(() => !!sessionRef.current?.conn?.open, setError)) return false
    manualSyncRef.current = true
    try {
      onWake()
    } finally {
      manualSyncRef.current = false
    }
    return true
  }

  return (
    <GameShell
      title="双人德州"
      compact={inPlay}
      dense={inPlay}
      onBackToHub={phase === 'lobby' ? undefined : () => void goHub()}
      backBusy={busy}
      onSyncState={phase === 'lobby' ? undefined : syncState}
    >
      {phase === 'lobby' ? (
        <EnterRoomGate
          busy={busy}
          status={busy ? '正在回到房间…' : undefined}
          error={busy ? undefined : error}
          onRetry={
            peer.resumeSavedRef.current ? () => peer.retryResume() : undefined
          }
        />
      ) : null}

      {phase === 'wait' ? (
        <>
          {spectating ? <SpectatorBanner detail="等他们开打" /> : null}
          <RoomBanner
            code={code}
            detail={
              spectating
                ? '旁观中'
                : peerWho
                  ? `你是${aboutLabel(who)} · 对方${aboutLabel(peerWho)}`
                  : `你是${aboutLabel(who)} · 等待对方…`
            }
          />
          <p className="text-sm text-[var(--ink-soft)]">
            {spectating
              ? '对战席就位后自动发牌，你只看不玩'
              : isHost
                ? '等对方进来发牌'
                : '已进房，等房主发牌…'}
          </p>
          {error ? <p className="mt-3 text-sm text-red-700">{error}</p> : null}
        </>
      ) : null}

      {inPlay && pub ? (
        <div className="poker-table">
          {spectating ? (
            <div className="mb-1">
              <SpectatorBanner />
            </div>
          ) : null}
          <div className="poker-seat">
            <div className="poker-seat-meta">
              <p className="poker-seat-label">
                {spectating ? aboutLabel(opp) : `对方 · ${aboutLabel(opp)}`}
              </p>
              <strong className="poker-seat-stack font-display">
                {Math.max(0, pub.stacks[opp])}
              </strong>
            </div>
            {eggKind && eggOwner === opp ? (
              <div
                className={`poker-egg poker-egg-${eggKind}`}
                key={`egg-${handIdRef.current}-${eggKind}-opp`}
                role="status"
              >
                <span className="poker-egg-stamp">
                  {eggKind === 'hero-call' ? 'HERO CALL' : 'NICE FOLD'}
                </span>
              </div>
            ) : (
              <span className="poker-seat-gap" aria-hidden />
            )}
            <div className="poker-hole">
              <CardView card={peerHole[0]} hidden={!peerShown} size="sm" />
              <CardView card={peerHole[1]} hidden={!peerShown} size="sm" />
            </div>
          </div>

          <div className="poker-felt">
            <p className="poker-pot">
              底池 {pub.pot}
              <span>· {STREET_LABEL[pub.street]}</span>
            </p>
            {pub.street !== 'showdown' && (netWin > 0 || foldLose > 0) ? (
              <p className="poker-stakes" aria-live="polite">
                {netWin > 0 ? (
                  <span className="poker-stakes-win">净赢 +{netWin}</span>
                ) : null}
                {netWin > 0 && foldLose > 0 ? (
                  <span className="poker-stakes-sep" aria-hidden>
                    ·
                  </span>
                ) : null}
                {foldLose > 0 ? (
                  <span className="poker-stakes-fold">弃 −{foldLose}</span>
                ) : null}
              </p>
            ) : null}
            <div className="poker-board">
              {pub.board.length === 0 ? (
                <span className="text-sm text-white/55">
                  {pub.street === 'showdown' ? '未发公共牌' : '等待公共牌'}
                </span>
              ) : (
                pub.board.map((c, i) => (
                  <CardView key={`${formatCard(c)}-${i}`} card={c} size="sm" />
                ))
              )}
            </div>
          </div>

          <div className="poker-seat">
            <div className="poker-seat-meta">
              <p className="poker-seat-label text-[var(--leaf)]">
                {spectating ? aboutLabel(who) : `我方 · ${aboutLabel(who)}`}
              </p>
              <strong className="poker-seat-stack font-display text-[var(--leaf)]">
                {Math.max(0, pub.stacks[who])}
              </strong>
            </div>
            {eggKind && eggOwner === who ? (
              <div
                className={`poker-egg poker-egg-${eggKind}`}
                key={`egg-${handIdRef.current}-${eggKind}-me`}
                role="status"
              >
                <span className="poker-egg-stamp">
                  {eggKind === 'hero-call' ? 'HERO CALL' : 'NICE FOLD'}
                </span>
              </div>
            ) : (
              <span className="poker-seat-gap" aria-hidden />
            )}
            <div className="poker-hole">
              <CardView card={myHole[0]} size="sm" />
              <CardView card={myHole[1]} size="sm" />
            </div>
          </div>

          {pub.result ? (
            <p className="poker-turn font-display text-[var(--leaf)]">
              {pub.result}
            </p>
          ) : (
            <p className="poker-turn text-[var(--ink-soft)]">
              {spectating
                ? `等待 ${aboutLabel(pub.toAct)} 行动`
                : myTurn
                  ? '轮到你'
                  : `等待 ${aboutLabel(pub.toAct)}`}
            </p>
          )}

          {spectating ? (
            <p className="text-center text-xs text-[var(--ink-soft)]">
              旁观中，不能操作
            </p>
          ) : (
          <div className="poker-actions">
            {pub.street === 'showdown' ? (
              <div className="w-full space-y-2">
                <button
                  type="button"
                  disabled={busy || pub.readyNext[who]}
                  onClick={readyForNext}
                  className="game-btn game-btn-leaf game-btn-sm w-full"
                >
                  {pub.readyNext[who]
                    ? pub.readyNext[opp]
                      ? '发牌中…'
                      : '等对方确认'
                    : matchDone
                      ? '再来一局'
                      : '下一手'}
                </button>
              </div>
            ) : (
              <div
                className={[
                  'poker-act-panel space-y-2',
                  canPressAct ? '' : 'is-wait',
                ].join(' ')}
              >
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    disabled={!canPressAct}
                    onClick={() => act('fold')}
                    className="game-btn game-btn-danger game-btn-sm"
                  >
                    {foldLose > 0 ? `弃牌 −${foldLose}` : '弃牌'}
                  </button>
                  <button
                    type="button"
                    disabled={!canPressAct}
                    onClick={() => act(toCall > 0 ? 'call' : 'check')}
                    className={[
                      'game-btn game-btn-sm',
                      callIsAllIn ? 'game-btn-ink' : 'game-btn-ghost',
                    ].join(' ')}
                  >
                    {callIsAllIn
                      ? `All-in（${myStack}）`
                      : toCall > 0
                        ? `跟 ${toCall}`
                        : '过牌'}
                  </button>
                </div>

                <div className={['poker-raise', canRaise ? '' : 'is-locked'].join(' ')}>
                  <div className="poker-raise-sum">
                    <span className="poker-raise-label">再下</span>
                    <div className="poker-raise-steer">
                      <button
                        type="button"
                        className="poker-raise-nudge"
                        disabled={
                          !canPressAct || !canRaise || shownBet <= minRaiseAdd
                        }
                        onClick={() => nudgeBet(-RAISE_NUDGE)}
                        aria-label={`减 ${RAISE_NUDGE}`}
                      >
                        −
                      </button>
                      <strong className="poker-raise-amount font-display">
                        {shownBet}
                      </strong>
                      <button
                        type="button"
                        className="poker-raise-nudge"
                        disabled={
                          !canPressAct || !canRaise || shownBet >= myStack
                        }
                        onClick={() => nudgeBet(RAISE_NUDGE)}
                        aria-label={`加 ${RAISE_NUDGE}`}
                      >
                        +
                      </button>
                    </div>
                    <button
                      type="button"
                      disabled={
                        !canPressAct || !canRaise || shownBet <= minRaiseAdd
                      }
                      onClick={clearBet}
                      className="poker-raise-clear"
                    >
                      重置
                    </button>
                  </div>
                  <div className="poker-chips" role="group" aria-label="筹码">
                    {RAISE_CHIPS.map((chip) => (
                      <button
                        key={chip}
                        type="button"
                        className={`poker-chip poker-chip-${chip}`}
                        disabled={
                          !canPressAct || !canRaise || shownBet >= myStack
                        }
                        onClick={() => addChip(chip)}
                        aria-label={`加 ${chip}`}
                      >
                        <span className="poker-chip-ring" aria-hidden />
                        <span className="poker-chip-val">+{chip}</span>
                      </button>
                    ))}
                  </div>
                  <p className="poker-raise-tip">点筹码加 · ±{RAISE_NUDGE} 微调</p>
                  <button
                    type="button"
                    onClick={submitRaise}
                    disabled={!canPressAct || !canRaise || shownBet <= 0}
                    className="game-btn game-btn-leaf game-btn-sm w-full"
                  >
                    加注 {shownBet}
                  </button>
                  {callIsAllIn ? null : (
                    <button
                      type="button"
                      disabled={!canPressAct || !canRaise}
                      onClick={() => act('raise', myStack)}
                      className="game-btn game-btn-ink game-btn-sm w-full"
                    >
                      All-in（{myStack}）
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
          )}

          {error ? <p className="text-sm text-red-700">{error}</p> : null}
        </div>
      ) : null}
    </GameShell>
  )
}
