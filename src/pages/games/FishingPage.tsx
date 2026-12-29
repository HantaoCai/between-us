import { Fragment, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { EnterRoomGate } from '../../components/EnterRoomGate'
import { GameShell } from '../../components/GameShell'
import { RoomBanner } from '../../components/PeerLobby'
import { RematchConsentBar } from '../../components/RematchConsentBar'
import { SpectatorBanner } from '../../components/SpectatorBanner'
import { isSoloPlay } from '../../lib/botRoomSession'
import { setSoloRoomPresenceGame } from '../../lib/peerRoomsApi'
import { aboutLabel, otherAbout, type NoteAbout } from '../../lib/notes'
import {
  applyFishingCatch,
  applyFishingDiscard,
  applyFishingResign,
  canFishingCatch,
  cloneFishingState,
  dealFishing,
  fishingCardColor,
  fishingCardId,
  fishingHandSum,
  fishingMatchOver,
  fishingRankValue,
  fishingScore,
  isFishingCard,
  isFishingCardList,
  FISHING_TARGET,
  type FishingCard,
  type FishingLast,
  type FishingState,
} from '../../lib/fishing'
import {
  applyPeerHelloIdentity,
  createPeerAwayHandlers,
  requirePeerOpenForAsk,
  requirePeerOpenForSync,
  usePeerReenter,
} from '../../lib/gameSession'
import { friendlyPeerError, PEER_REMATCH_REJECTED_MSG, PEER_CLOSED_MSG } from '../../lib/peerConfig'
import { usePeerRoom } from '../../lib/PeerRoomContext'
import { type RoomHandlers, type RoomSession } from '../../lib/peerRoom'
import {
  isLegacyRematchWire,
  isRematchWire,
  useRematchConsent,
} from '../../lib/rematchConsent'
import { usePeerSessionGuard } from '../../lib/usePeerSessionGuard'
import {
  isSavedFishing,
  peerRoomMeta,
  readPeerRoom,
  savePlayPeerRoom,
  useFlushPeerRoomOnLeave,
  type SavedFishing,
} from '../../lib/peerRoomSave'
import { usePeerGameSession } from '../../lib/usePeerGameSession'

const RULE =
  '去掉大小王。A 算 1，J 算 11，Q 算 12，K 算 13。每人 3 张手牌，桌面 4 张明牌。用手牌一张或多张，加桌面一张，点数之和为 14 即可钓走。钓不到就扔一张手牌到桌上。牌按花色计分：黑桃 4、红桃 3、方块 2、梅花 1，分高者胜。可认输。'

type Phase = 'lobby' | 'wait' | 'play' | 'done'

type SyncMsg = {
  type: 'sync'
  seq: number
} & FishingState

type Msg =
  | { type: 'hello'; who: NoteAbout }
  | { type: 'ready' }
  | { type: 'need-start' }
  | { type: 'need-sync' }
  | ({ type: 'start'; seq: number; first: NoteAbout } & FishingState)
  | {
      type: 'catch'
      seq: number
      by: NoteAbout
      hand: FishingCard[]
      table: FishingCard
    }
  | { type: 'discard'; seq: number; by: NoteAbout; card: FishingCard }
  | { type: 'resign'; seq: number; by: NoteAbout }
  | SyncMsg

function isAbout(value: unknown): value is NoteAbout {
  return value === 'her' || value === 'me'
}

function emptyState(): FishingState {
  return {
    deck: [],
    hands: { her: [], me: [] },
    table: [],
    caught: { her: [], me: [] },
    turn: 'me',
    first: 'me',
    winner: null,
    draw: false,
    resignedBy: null,
    last: null,
  }
}

function readLast(value: unknown): FishingLast | null {
  if (value == null) return null
  if (!value || typeof value !== 'object') return null
  const last = value as FishingLast
  if (!isAbout(last.by)) return null
  if (last.kind === 'catch') {
    if (!isFishingCardList(last.hand) || !isFishingCard(last.table)) return null
    return last
  }
  if (last.kind === 'discard') {
    if (!isFishingCard(last.card)) return null
    return last
  }
  return null
}

function readState(raw: {
  deck?: unknown
  hands?: unknown
  table?: unknown
  caught?: unknown
  turn?: unknown
  first?: unknown
  winner?: unknown
  draw?: unknown
  resignedBy?: unknown
  last?: unknown
}): FishingState | null {
  if (!isFishingCardList(raw.deck) || !isFishingCardList(raw.table)) return null
  if (!raw.hands || typeof raw.hands !== 'object') return null
  const hands = raw.hands as { her?: unknown; me?: unknown }
  if (!isFishingCardList(hands.her) || !isFishingCardList(hands.me)) return null
  if (!raw.caught || typeof raw.caught !== 'object') return null
  const caught = raw.caught as { her?: unknown; me?: unknown }
  if (!isFishingCardList(caught.her) || !isFishingCardList(caught.me)) return null
  if (!isAbout(raw.turn) || !isAbout(raw.first)) return null
  if (raw.winner != null && !isAbout(raw.winner)) return null
  if (typeof raw.draw !== 'boolean') return null
  if (raw.resignedBy != null && !isAbout(raw.resignedBy)) return null
  const last = raw.last == null ? null : readLast(raw.last)
  if (raw.last != null && !last) return null
  return {
    deck: raw.deck,
    hands: { her: hands.her, me: hands.me },
    table: raw.table,
    caught: { her: caught.her, me: caught.me },
    turn: raw.turn,
    first: raw.first,
    winner: raw.winner ?? null,
    draw: raw.draw,
    resignedBy: raw.resignedBy ?? null,
    last,
  }
}

function isSync(raw: Msg): raw is SyncMsg {
  if (raw.type !== 'sync') return false
  const msg = raw as SyncMsg
  if (!Number.isInteger(msg.seq) || msg.seq < 1) return false
  return !!readState(msg)
}

function formatCard(card: FishingCard): string {
  return `${card.rank}${card.suit}`
}

function lastNoteOf(
  last: FishingLast | null,
  nameOf: (who: NoteAbout) => string,
): string {
  if (!last) return ''
  if (last.kind === 'catch') {
    const left = last.hand.map(formatCard).join('+')
    return `${nameOf(last.by)}钓走 ${left}+${formatCard(last.table)}`
  }
  return `${nameOf(last.by)}扔下 ${formatCard(last.card)}`
}

function FishingCardFace({
  card,
  hidden,
  selected,
  dimmed,
}: {
  card?: FishingCard
  hidden?: boolean
  selected?: boolean
  dimmed?: boolean
}) {
  if (hidden || !card) {
    return (
      <span className="fish-card is-back" aria-hidden>
        <span className="fish-card-back">
          <svg className="fish-card-back-art" viewBox="0 0 50 70" aria-hidden>
            <rect x="3.2" y="3.2" width="43.6" height="63.6" rx="3.2" />
            <path d="M25 16.5c-5.8 6.4-8.6 11.4-8.6 16.2 0 5.2 3.6 8.8 8.6 8.8s8.6-3.6 8.6-8.8c0-4.8-2.8-9.8-8.6-16.2z" />
            <path d="M25 22.2v22.4" />
            <path d="M25 30.4c-2.6 1.4-4.4 3.4-5.4 5.8" />
            <path d="M25 30.4c2.6 1.4 4.4 3.4 5.4 5.8" />
          </svg>
        </span>
      </span>
    )
  }
  const red = fishingCardColor(card) === 'red'
  return (
    <span
      className={[
        'fish-card',
        red ? 'is-red' : 'is-black',
        selected ? 'is-selected' : '',
        dimmed ? 'is-dim' : '',
      ].join(' ')}
    >
      <span className="fish-card-corner is-tl">
        <span className={card.rank === '10' ? 'fish-card-rank is-wide' : 'fish-card-rank'}>
          {card.rank}
        </span>
      </span>
      <span className="fish-card-pip">{card.suit}</span>
      <span className="fish-card-corner is-br">
        <span className={card.rank === '10' ? 'fish-card-rank is-wide' : 'fish-card-rank'}>
          {card.rank}
        </span>
      </span>
    </span>
  )
}

function FishingLastMove({ last, actor }: { last: FishingLast | null; actor: string }) {
  if (!last) {
    return (
      <div className="fish-last">
        <p className="fish-seat-label">上一手渔获</p>
        <div className="fish-last-cards">
          <p className="fish-last-empty">还没出牌</p>
        </div>
      </div>
    )
  }
  const cards = last.kind === 'catch' ? [...last.hand, last.table] : [last.card]
  const heading =
    last.kind === 'catch'
      ? `${actor}的渔获 +${fishingScore(cards)} 分`
      : `${actor}扔下`
  return (
    <div className="fish-last" role="status">
      <p className="fish-seat-label" aria-hidden>{heading}</p>
      <span className="sr-only">{lastNoteOf(last, () => actor)}</span>
      <div
        className={cards.length > 3 ? 'fish-last-cards is-crowded' : 'fish-last-cards'}
        aria-hidden
      >
        {cards.map((card, i) => (
          <Fragment key={fishingCardId(card)}>
            {i > 0 ? <span className="fish-last-plus">+</span> : null}
            <FishingCardFace card={card} />
          </Fragment>
        ))}
      </div>
    </div>
  )
}

export function FishingPage() {
  const navigate = useNavigate()
  const room = usePeerRoom()
  const spectating = !!room.isSpectator
  const [phase, setPhase] = useState<Phase>('lobby')
  const [who, setWho] = useState<NoteAbout>('her')
  const [peerWho, setPeerWho] = useState<NoteAbout | null>(null)
  const [code, setCode] = useState('')
  const [isHost, setIsHost] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [peerReady, setPeerReady] = useState(false)
  const [game, setGame] = useState<FishingState>(() => emptyState())
  const [picked, setPicked] = useState<string[]>([])
  const [tablePick, setTablePick] = useState<string | null>(null)
  const [moveHint, setMoveHint] = useState('')
  const [bootStatus, setBootStatus] = useState('')

  const sessionRef = useRef<RoomSession | null>(null)
  const whoRef = useRef(who)
  const peerWhoRef = useRef<NoteAbout | null>(null)
  const codeRef = useRef('')
  const isHostRef = useRef(false)
  const gameRef = useRef(game)
  const seqRef = useRef(0)
  const firstRef = useRef<NoteAbout>('her')
  const hintTimer = useRef(0)
  const playLockRef = useRef(false)
  const [recovering, setRecovering] = useState(false)
  const recoveringRef = useRef(false)

  whoRef.current = who
  peerWhoRef.current = peerWho
  codeRef.current = code
  isHostRef.current = isHost
  gameRef.current = game
  recoveringRef.current = recovering

  const leavingHubRef = useRef(false)
  const rematchOnAgreedRef = useRef(() => {})
  const rematch = useRematchConsent({
    sendReliable: (msg) => sessionRef.current?.sendReliable(msg),
    onAgreed: () => rematchOnAgreedRef.current(),
    isSpectator: () => spectating,
    isConnected: () => !!sessionRef.current?.conn?.open,
  })

  usePeerSessionGuard(sessionRef, () => true)
  useEffect(
    () => () => {
      window.clearTimeout(hintTimer.current)
    },
    [],
  )
  useEffect(() => {
    playLockRef.current = false
    setPicked([])
    setTablePick(null)
  }, [game.turn, game.last, who])

  function markRecovered() {
    recoveringRef.current = false
    setRecovering(false)
    setBusy(false)
    setBootStatus('')
  }

  function stayRestoring(detail?: string) {
    recoveringRef.current = true
    setRecovering(true)
    setPhase('lobby')
    setBusy(true)
    setBootStatus(detail || '正在恢复牌局…')
  }

  function flashHint(text: string) {
    setMoveHint(text)
    window.clearTimeout(hintTimer.current)
    hintTimer.current = window.setTimeout(() => setMoveHint(''), 1600)
  }

  function askPeerSync() {
    if (!sessionRef.current?.isHost) return
    if (seqRef.current > 0) return
    sessionRef.current.sendReliable({ type: 'need-sync' })
  }

  function applyGame(next: FishingState) {
    const cloned = cloneFishingState(next)
    gameRef.current = cloned
    setGame(cloned)
    setPhase(fishingMatchOver(cloned) ? 'done' : 'play')
  }

  function buildSave(): SavedFishing | null {
    if (seqRef.current < 1) return null
    const cur = gameRef.current
    return {
      seq: seqRef.current,
      ...cloneFishingState(cur),
      first: firstRef.current,
    }
  }

  function persistRoom() {
    if (!codeRef.current) return
    const solo = isSoloPlay({
      code: codeRef.current,
      mode: peer.resumeSavedRef.current?.mode,
      session: sessionRef.current ?? room.session,
    })
    savePlayPeerRoom(
      {
        game: 'fishing',
        code: codeRef.current,
        role: isHostRef.current ? 'host' : 'joiner',
        who: whoRef.current,
        mode: solo ? 'solo' : 'peer',
      },
      { fishing: buildSave() },
    )
  }

  function restoreSave(saved: SavedFishing) {
    seqRef.current = saved.seq
    firstRef.current = saved.first
    applyGame({ ...saved, resignedBy: saved.resignedBy ?? null })
    playLockRef.current = false
    setPicked([])
    setTablePick(null)
    markRecovered()
  }

  function tryRestoreFromRoom(saved?: { fishing?: SavedFishing | null } | null): boolean {
    const raw = saved?.fishing ?? readPeerRoom()?.fishing
    if (!isSavedFishing(raw)) return false
    restoreSave(raw)
    return true
  }

  useFlushPeerRoomOnLeave(phase !== 'lobby' && !!code, () => {
    if (!codeRef.current) return null
    const solo = isSoloPlay({
      code: codeRef.current,
      mode: peer.resumeSavedRef.current?.mode,
      session: sessionRef.current ?? room.session,
    })
    return {
      ...peerRoomMeta({
        game: 'fishing',
        code: codeRef.current,
        role: isHostRef.current ? 'host' : 'joiner',
        who: whoRef.current,
        mode: solo ? 'solo' : 'peer',
      }),
      fishing: buildSave(),
    }
  })

  function failResume(message: string) {
    setBusy(false)
    setPhase('lobby')
    setBootStatus('')
    setError(message)
  }

  const sessionApiRef = useRef({
    makeHandlers: (): RoomHandlers => ({ onData: () => {} }),
    afterBind: (_info: {
      session: RoomSession
      role: 'host' | 'joiner'
      source: string
    }) => {},
    onRoomOpen: () => {},
    beforeConnect: (_kind: 'create' | 'join') => {},
    onConnectFail: (
      _kind: 'create' | 'join',
      _error: unknown,
      _ctx: { code?: string },
    ) => {},
    keepBusyAfterConnect: (): boolean => false,
  })

  const peer = usePeerGameSession({
    game: 'fishing',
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
    beforeConnect: (kind) => sessionApiRef.current.beforeConnect(kind),
    onConnectFail: (kind, e, ctx) =>
      sessionApiRef.current.onConnectFail(kind, e, ctx),
    keepBusyAfterConnect: () => sessionApiRef.current.keepBusyAfterConnect(),
    supportsSolo: true,
  })

  const {
    reenter,
    reset: resetReenter,
    reenterRef,
    isPending: isReenterPending,
  } = usePeerReenter({
    maxAttempts: 4,
    backoffMs: 500,
    leavingHubRef,
    getCode: () => codeRef.current || peer.resumeSavedRef.current?.code || '',
    isHost: () =>
      (peer.resumeSavedRef.current?.role ??
        (isHostRef.current ? 'host' : 'joiner')) === 'host',
    create: (code) => peer.create(code),
    join: (code) => peer.join(code),
    onRetry: (attempt, max) => {
      setBusy(true)
      setError('')
      setPhase('lobby')
      setBootStatus(`房间号释放中，稍后重试（${attempt}/${max}）…`)
    },
    onGiveUp: () =>
      failResume('房间号还没释放完，可点重新进房，或让对方也刷新'),
  })

  sessionApiRef.current = {
    makeHandlers: () => fishingHandlers(),
    afterBind: ({ session, source }) => {
      resetReenter()
      if (source === 'solo') {
        if (peer.resumeSavedRef.current && seqRef.current < 1) {
          tryRestoreFromRoom()
        }
      } else if (source === 'live') {
        if (session.isHost) setPeerReady(false)
        if (seqRef.current < 1) tryRestoreFromRoom()
      }
      if (seqRef.current > 0) {
        setPhase(fishingMatchOver(gameRef.current) ? 'done' : 'play')
        markRecovered()
      } else if (recoveringRef.current) {
        stayRestoring('正在恢复牌局…')
        window.setTimeout(() => {
          if (!recoveringRef.current || seqRef.current > 0) return
          markRecovered()
          setPhase('wait')
        }, 12000)
      } else {
        setPhase('wait')
        setBusy(false)
        setBootStatus('')
      }
      if (source === 'solo') {
        setPeerReady(fishingMatchOver(gameRef.current) || seqRef.current > 0)
        setError('')
      }
      persistRoom()
      if (source === 'solo' || (source === 'live' && session.solo)) {
        setSoloRoomPresenceGame('fishing')
      }
    },
    onRoomOpen,
    beforeConnect: (kind) => {
      const saved = peer.resumeSavedRef.current
      if (saved && seqRef.current < 1) tryRestoreFromRoom()
      if (
        kind === 'create' &&
        saved?.role === 'host' &&
        reenterRef.current === 0
      ) {
        const other = otherAbout(saved.who)
        peerWhoRef.current = other
        setPeerWho(other)
        room.setPeerWho(other)
        if (seqRef.current < 1) stayRestoring('正在恢复牌局…')
      }
      setBusy(true)
      setBootStatus(
        kind === 'join'
          ? '正在连对方…'
          : saved
            ? '正在重新占房号…'
            : '正在开房…',
      )
    },
    onConnectFail: (kind, e, ctx) => {
      const msg = friendlyPeerError(e, kind === 'create' ? '开房失败' : '加入失败')
      if (
        !leavingHubRef.current &&
        (peer.resumeSavedRef.current || ctx.code) &&
        reenterRef.current < 4
      ) {
        setError(msg)
        reenter()
        return
      }
      failResume(msg)
    },
    keepBusyAfterConnect: () => isReenterPending() || recoveringRef.current,
  }

  function buildSync(): SyncMsg {
    return {
      type: 'sync',
      seq: seqRef.current,
      ...cloneFishingState(gameRef.current),
      first: firstRef.current,
    }
  }

  function startMatch(first: NoteAbout) {
    seqRef.current += 1
    firstRef.current = first
    applyGame(dealFishing(first))
    persistRoom()
    sessionRef.current?.sendReliable({
      type: 'start',
      seq: seqRef.current,
      ...cloneFishingState(gameRef.current),
      first,
    })
    sessionRef.current?.sendReliable(buildSync())
  }

  function applySync(msg: SyncMsg) {
    if (msg.seq < seqRef.current) return
    const next = readState(msg)
    if (!next) return
    if (msg.seq === seqRef.current) {
      const sameTurn = next.turn === gameRef.current.turn
      const sameLast =
        JSON.stringify(next.last) === JSON.stringify(gameRef.current.last)
      if (sameTurn && sameLast && sessionRef.current?.isHost) return
    }
    seqRef.current = msg.seq
    firstRef.current = next.first
    applyGame(next)
    playLockRef.current = false
    markRecovered()
    resetReenter()
    persistRoom()
  }

  function applyCatch(by: NoteAbout, hand: FishingCard[], table: FishingCard): boolean {
    const next = applyFishingCatch(gameRef.current, by, hand, table)
    if (!next) {
      if (by === whoRef.current) flashHint('这样加起来不是 14')
      return false
    }
    applyGame(next)
    persistRoom()
    return true
  }

  function applyDiscard(by: NoteAbout, card: FishingCard): boolean {
    const next = applyFishingDiscard(gameRef.current, by, card)
    if (!next) {
      if (by === whoRef.current) flashHint('这张牌扔不出去')
      return false
    }
    applyGame(next)
    persistRoom()
    return true
  }

  function applyResign(by: NoteAbout): boolean {
    const next = applyFishingResign(gameRef.current, by)
    if (!next) return false
    applyGame(next)
    persistRoom()
    return true
  }

  function hello() {
    sessionRef.current?.sendReliable({ type: 'hello', who: whoRef.current })
  }

  function onData(raw: unknown) {
    if (!raw || typeof raw !== 'object' || !('type' in raw)) return
    if (isRematchWire(raw)) {
      const kind = rematch.handleWire(raw)
      if (kind === 'rejected') setError(PEER_REMATCH_REJECTED_MSG)
      return
    }
    if (isLegacyRematchWire(raw)) {
      rematch.handleLegacyRematch(raw)
      return
    }
    const msg = raw as Msg
    if (msg.type === 'hello') {
      if (!isAbout(msg.who)) return
      resetReenter()
      const isHostNow = !!sessionRef.current?.isHost
      applyPeerHelloIdentity({
        peerWho: msg.who,
        isHost: isHostNow,
        whoRef,
        setWho,
        setPeerWho: (w) => {
          peerWhoRef.current = w
          setPeerWho(w)
        },
        sendHello: isHostNow ? undefined : () => hello(),
      })
      if (!isHostNow) {
        if (seqRef.current > 0) sessionRef.current?.sendReliable(buildSync())
      } else {
        askPeerSync()
      }
      sessionRef.current?.sendReliable({ type: 'ready' })
      return
    }
    if (msg.type === 'ready') {
      if (sessionRef.current?.isHost) {
        setPeerReady(true)
        askPeerSync()
      }
      return
    }
    if (msg.type === 'need-start') {
      if (sessionRef.current?.isHost && seqRef.current === 0) {
        markRecovered()
        setPhase('wait')
      }
      return
    }
    if (msg.type === 'need-sync') {
      if (seqRef.current > 0) {
        sessionRef.current?.sendReliable(buildSync())
      } else if (!sessionRef.current?.isHost) {
        sessionRef.current?.sendReliable({ type: 'need-start' })
      }
      return
    }
    if (msg.type === 'start') {
      if (sessionRef.current?.isHost) return
      if (!Number.isInteger(msg.seq) || msg.seq <= seqRef.current) return
      const next = readState(msg as unknown as SyncMsg)
      if (!next) return
      seqRef.current = msg.seq
      firstRef.current = next.first
      applyGame(next)
      markRecovered()
      persistRoom()
      return
    }
    if (msg.type === 'sync') {
      if (!isSync(msg)) return
      if (sessionRef.current?.isHost) {
        if (seqRef.current > 0 && msg.seq <= seqRef.current) return
        if (msg.seq < 1) return
      }
      applySync(msg)
      return
    }
    if (msg.type === 'catch') {
      if (!Number.isInteger(msg.seq) || msg.seq !== seqRef.current) return
      if (!isAbout(msg.by) || !isFishingCardList(msg.hand) || !isFishingCard(msg.table)) {
        return
      }
      const ok = applyCatch(msg.by, msg.hand, msg.table)
      if (ok && sessionRef.current?.isHost) {
        sessionRef.current.sendReliable(buildSync())
      }
      return
    }
    if (msg.type === 'discard') {
      if (!Number.isInteger(msg.seq) || msg.seq !== seqRef.current) return
      if (!isAbout(msg.by) || !isFishingCard(msg.card)) return
      const ok = applyDiscard(msg.by, msg.card)
      if (ok && sessionRef.current?.isHost) {
        sessionRef.current.sendReliable(buildSync())
      }
      return
    }
    if (msg.type === 'resign') {
      if (!Number.isInteger(msg.seq) || msg.seq !== seqRef.current) return
      if (!isAbout(msg.by)) return
      applyResign(msg.by)
    }
  }

  function onRoomOpen() {
    setError('')
    resetReenter()
    hello()
    sessionRef.current?.sendReliable({ type: 'ready' })
    if (seqRef.current > 0) {
      sessionRef.current?.sendReliable(buildSync())
    } else if (sessionRef.current?.isHost) {
      askPeerSync()
      window.setTimeout(() => askPeerSync(), 200)
      window.setTimeout(() => askPeerSync(), 700)
    } else {
      sessionRef.current?.sendReliable({ type: 'need-start' })
    }
  }

  function fishingHandlers(): RoomHandlers {
    return {
      onData,
      onOpen: onRoomOpen,
      ...createPeerAwayHandlers({
        setError,
        getSession: () => sessionRef.current,
        closedMsg: PEER_CLOSED_MSG,
        onWake: () => {
          hello()
          if (seqRef.current > 0) {
            sessionRef.current?.sendReliable(buildSync())
            if (!sessionRef.current?.isHost) {
              sessionRef.current?.sendReliable({ type: 'need-sync' })
            }
          } else if (sessionRef.current?.isHost) {
            askPeerSync()
          } else {
            sessionRef.current?.sendReliable({ type: 'need-start' })
          }
        },
      }),
      onPeerLost: () => reenter(),
    }
  }

  function hostStart() {
    if (!sessionRef.current?.isHost || !peerWhoRef.current) return
    if (recoveringRef.current) return
    markRecovered()
    firstRef.current = whoRef.current
    startMatch(whoRef.current)
  }

  function ensureOpen(): boolean {
    if (sessionRef.current?.conn?.open) return true
    flashHint('连接不稳，请再点一次')
    return false
  }

  function playCatch() {
    if (spectating) return
    if (phase !== 'play' || fishingMatchOver(gameRef.current)) return
    if (playLockRef.current) return
    if (gameRef.current.turn !== whoRef.current) return
    if (!ensureOpen()) return
    const hand = gameRef.current.hands[whoRef.current].filter((card) =>
      picked.includes(fishingCardId(card)),
    )
    const table = gameRef.current.table.find(
      (card) => fishingCardId(card) === tablePick,
    )
    if (!table || hand.length < 1) {
      flashHint('先选手牌和桌面一张牌')
      return
    }
    playLockRef.current = true
    if (!applyCatch(whoRef.current, hand, table)) {
      playLockRef.current = false
      return
    }
    sessionRef.current?.sendReliable({
      type: 'catch',
      seq: seqRef.current,
      by: whoRef.current,
      hand,
      table,
    })
    if (sessionRef.current?.isHost) {
      sessionRef.current.sendReliable(buildSync())
    }
  }

  function playDiscard() {
    if (spectating) return
    if (phase !== 'play' || fishingMatchOver(gameRef.current)) return
    if (playLockRef.current) return
    if (gameRef.current.turn !== whoRef.current) return
    if (!ensureOpen()) return
    if (picked.length !== 1) {
      flashHint('扔牌时只选一张手牌')
      return
    }
    const card = gameRef.current.hands[whoRef.current].find(
      (item) => fishingCardId(item) === picked[0],
    )
    if (!card) return
    playLockRef.current = true
    if (!applyDiscard(whoRef.current, card)) {
      playLockRef.current = false
      return
    }
    sessionRef.current?.sendReliable({
      type: 'discard',
      seq: seqRef.current,
      by: whoRef.current,
      card,
    })
    if (sessionRef.current?.isHost) {
      sessionRef.current.sendReliable(buildSync())
    }
  }

  function requestResign() {
    if (fishingMatchOver(gameRef.current)) return
    if (gameRef.current.turn !== whoRef.current) return
    if (!applyResign(whoRef.current)) return
    sessionRef.current?.sendReliable({
      type: 'resign',
      seq: seqRef.current,
      by: whoRef.current,
    })
    sessionRef.current?.sendReliable(buildSync())
  }

  rematchOnAgreedRef.current = () => {
    setError('')
    const nextFirst = otherAbout(firstRef.current)
    firstRef.current = nextFirst
    if (sessionRef.current?.isHost) {
      startMatch(nextFirst)
      return
    }
    setPhase('play')
  }

  function askRestart() {
    if (spectating) return
    if (!requirePeerOpenForAsk(() => !!sessionRef.current?.conn?.open, setError)) return
    rematch.askRestart()
  }

  function syncState(): boolean {
    if (!requirePeerOpenForSync(() => !!sessionRef.current?.conn?.open, setError)) return false
    hello()
    if (seqRef.current > 0) {
      sessionRef.current?.sendReliable(buildSync())
      if (!sessionRef.current?.isHost) {
        sessionRef.current?.sendReliable({ type: 'need-sync' })
      }
    } else if (sessionRef.current?.isHost) {
      askPeerSync()
    } else {
      sessionRef.current?.sendReliable({ type: 'need-start' })
    }
    return true
  }

  async function leaveRoom() {
    if (leavingHubRef.current) return
    resetReenter()
    const roomCode = codeRef.current || room.code
    if (roomCode) persistRoom()
    if (
      roomCode &&
      isSoloPlay({
        code: roomCode,
        mode: peer.resumeSavedRef.current?.mode,
        session: sessionRef.current ?? room.session,
      })
    ) {
      leavingHubRef.current = true
      setBusy(true)
      savePlayPeerRoom({
        game: 'hub',
        code: roomCode,
        role: 'host',
        who: whoRef.current,
        mode: 'solo',
        parkedGame: 'fishing',
      })
      setSoloRoomPresenceGame(null)
      sessionRef.current = null
      navigate('/games?resume=1', { replace: true })
      return
    }
    await peer.leave()
  }

  function toggleHand(card: FishingCard) {
    if (spectating) return
    if (phase !== 'play' || fishingMatchOver(game)) return
    if (game.turn !== who) return
    const id = fishingCardId(card)
    setPicked((cur) => (cur.includes(id) ? cur.filter((item) => item !== id) : [...cur, id]))
    setMoveHint('')
  }

  function toggleTable(card: FishingCard) {
    if (spectating) return
    if (phase !== 'play' || fishingMatchOver(game)) return
    if (game.turn !== who) return
    const id = fishingCardId(card)
    setTablePick((cur) => (cur === id ? null : id))
    setMoveHint('')
  }

  const solo = isSoloPlay({
    code,
    mode: peer.resumeSavedRef.current?.mode,
    session: sessionRef.current ?? room.session,
  })
  const peerName = solo ? '机器人' : peerWho ? aboutLabel(peerWho) : '对方'
  const inMatch = phase === 'play' || phase === 'done'
  const mine = game.turn === who && !fishingMatchOver(game)
  const myHand = spectating ? [] : game.hands[who]
  const opp = otherAbout(who)
  const oppCount = spectating ? game.hands.her.length : game.hands[opp].length
  const selectedHand = myHand.filter((card) => picked.includes(fishingCardId(card)))
  const selectedTable = game.table.find((card) => fishingCardId(card) === tablePick) ?? null
  const liveSum =
    selectedHand.length > 0
      ? fishingHandSum(selectedHand) + (selectedTable ? fishingRankValue(selectedTable) : 0)
      : 0
  const canCatchNow =
    mine &&
    !!selectedTable &&
    canFishingCatch(selectedHand, selectedTable)
  const canDiscardNow = mine && picked.length === 1
  const myScore = fishingScore(game.caught[who] ?? [])
  const oppScore = fishingScore(game.caught[opp] ?? [])
  const herScore = fishingScore(game.caught.her)
  const meScore = fishingScore(game.caught.me)
  const lastBy = game.last?.by
  const lastActor = !lastBy
    ? ''
    : spectating
      ? aboutLabel(lastBy)
      : lastBy === who
        ? '你'
        : peerName

  return (
    <GameShell
      title="扑克钓鱼"
      blurb={RULE}
      compact={inMatch}
      dense={inMatch}
      keepTip={inMatch}
      onBackToHub={phase === 'lobby' ? undefined : () => void leaveRoom()}
      backBusy={busy}
      onSyncState={phase !== 'lobby' ? syncState : undefined}
    >
      {phase === 'lobby' ? (
        <EnterRoomGate
          busy={busy || recovering}
          status={
            busy || recovering
              ? bootStatus ||
                (recovering
                  ? '正在恢复牌局…'
                  : reenterRef.current > 0
                    ? `房间号释放中，正在重试（${reenterRef.current}/4）…`
                    : '正在回到房间…')
              : undefined
          }
          error={busy || recovering ? undefined : error}
          onRetry={
            peer.resumeSavedRef.current
              ? () => {
                  resetReenter()
                  peer.retryResume()
                }
              : undefined
          }
        />
      ) : null}

      {phase === 'wait' ? (
        <>
          {spectating ? <SpectatorBanner detail="等他们开局" /> : null}
          <RoomBanner
            code={code}
            detail={
              spectating
                ? '旁观中'
                : solo
                  ? `${aboutLabel(who)} vs 机器人`
                  : peerWho
                    ? `${aboutLabel(who)} vs ${peerName}`
                    : `你是${aboutLabel(who)} · 等对方`
            }
          />
          {spectating ? (
            <p className="mb-4 text-sm text-[var(--ink-soft)]">
              只看不玩，牌桌会自动更新
            </p>
          ) : null}
          {!spectating && isHost ? (
            <div className="mb-4 space-y-4">
              <button
                type="button"
                className="game-lobby-primary"
                disabled={busy || !peerReady}
                onClick={hostStart}
              >
                {peerReady ? '开始对局' : solo ? '机器人准备中…' : '等对方进房'}
              </button>
            </div>
          ) : null}
          {!spectating && !(isHost && peerReady) ? (
            <p className="text-sm text-[var(--ink-soft)]">
              {isHost
                ? solo
                  ? '机器人马上就位…'
                  : '等对方加入后即可开始'
                : '等房主开始…'}
            </p>
          ) : null}
          {error ? <p className="mt-3 text-sm text-red-700">{error}</p> : null}
        </>
      ) : null}

      {inMatch ? (
        <div className="fish-screen">
          {spectating ? (
            <div className="mb-2">
              <SpectatorBanner />
            </div>
          ) : null}

          <div className="fish-status">
            <p className="text-sm text-[var(--ink)]">
              {phase === 'done'
                ? '对局结束'
                : spectating
                  ? `轮到${aboutLabel(game.turn)}`
                  : mine
                    ? '轮到你钓鱼'
                    : `轮到${aboutLabel(game.turn)}`}
            </p>
            <p className="text-xs tracking-[0.08em] text-[var(--ink-soft)]">
              {spectating
                ? `她 ${herScore} · 他 ${meScore} · 牌堆 ${game.deck.length}`
                : `你 ${myScore} · ${peerName} ${oppScore} · 牌堆 ${game.deck.length}`}
            </p>
          </div>

          <div className="fish-top">
            <div className="fish-opp">
              <p className="fish-seat-label">
                {spectating ? '她' : peerName} · {oppCount} 张
              </p>
              <div className="fish-row">
                {Array.from({ length: spectating ? game.hands.her.length : oppCount }, (_, i) => (
                  <FishingCardFace key={`opp-${i}`} hidden />
                ))}
              </div>
            </div>
            <FishingLastMove
              key={lastActor ? lastNoteOf(game.last, () => lastActor) : 'none'}
              last={game.last}
              actor={lastActor}
            />
          </div>

          <div className="fish-pond">
            <p className="fish-seat-label">桌面 · 凑 {FISHING_TARGET}</p>
            <div className="fish-row is-pond">
              {game.table.length === 0 ? (
                <p className="text-sm text-[var(--ink-soft)]">桌上暂时没牌</p>
              ) : (
                game.table.map((card) => {
                  const id = fishingCardId(card)
                  return (
                    <button
                      key={id}
                      type="button"
                      className="fish-card-btn"
                      disabled={!mine}
                      onClick={() => toggleTable(card)}
                    >
                      <FishingCardFace card={card} selected={tablePick === id} />
                    </button>
                  )
                })
              )}
            </div>
          </div>

          <div className="fish-me">
            <p className="fish-seat-label">
              {spectating ? '他' : '你的手牌'}
              {selectedHand.length > 0
                ? ` · 现在 ${liveSum}${selectedTable ? ` / ${FISHING_TARGET}` : ''}`
                : ''}
            </p>
            <div className="fish-row">
              {(spectating ? game.hands.me : myHand).map((card) => {
                const id = fishingCardId(card)
                return (
                  <button
                    key={id}
                    type="button"
                    className="fish-card-btn"
                    disabled={!mine}
                    onClick={() => toggleHand(card)}
                  >
                    <FishingCardFace card={card} selected={picked.includes(id)} />
                  </button>
                )
              })}
            </div>
          </div>

          {phase === 'play' && !spectating ? (
            <div className="fish-actions">
              <button
                type="button"
                className="game-btn game-btn-leaf game-btn-sm"
                disabled={!canCatchNow}
                onClick={playCatch}
              >
                钓走
              </button>
              <button
                type="button"
                className="game-btn game-btn-ghost game-btn-sm"
                disabled={!canDiscardNow}
                onClick={playDiscard}
              >
                扔到桌上
              </button>
              <button
                type="button"
                className="game-btn game-btn-danger game-btn-sm"
                disabled={!mine}
                onClick={requestResign}
              >
                认输
              </button>
            </div>
          ) : null}

          {phase === 'done' ? (
            <div className="game-gomoku-end">
              <FishingSettle
                spectating={spectating}
                draw={game.draw}
                winner={game.winner}
                resignedBy={game.resignedBy}
                who={who}
                peerName={peerName}
                myScore={myScore}
                peerScore={oppScore}
                herScore={herScore}
                meScore={meScore}
              />
              <RematchConsentBar
                ask={rematch.ask}
                spectating={spectating}
                onAsk={askRestart}
                onAccept={() => rematch.accept()}
                onReject={() => rematch.reject()}
                askLabel="申请再来一局 · 互换先手"
              />
            </div>
          ) : null}

          {moveHint ? (
            <p className="text-center text-sm text-[#b42318]" role="status">
              {moveHint}
            </p>
          ) : null}
          {error ? <p className="text-sm text-red-700">{error}</p> : null}
        </div>
      ) : null}
    </GameShell>
  )
}

function FishingSettle({
  spectating,
  draw,
  winner,
  resignedBy,
  who,
  peerName,
  myScore,
  peerScore,
  herScore,
  meScore,
}: {
  spectating: boolean
  draw: boolean
  winner: NoteAbout | null
  resignedBy: NoteAbout | null
  who: NoteAbout
  peerName: string
  myScore: number
  peerScore: number
  herScore: number
  meScore: number
}) {
  const iWon = !draw && winner === who
  const byResign = !!resignedBy
  const outcome = draw ? 'draw' : spectating || iWon ? 'win' : 'lose'
  const eyebrow = spectating
    ? '本局结束'
    : draw
      ? '本局平分'
      : iWon
        ? '本局告捷'
        : '本局落幕'
  const title = spectating
    ? draw
      ? '两篓齐平'
      : winner
        ? `${aboutLabel(winner)}赢了`
        : '对局结束'
    : draw
      ? '两篓齐平'
      : byResign
        ? iWon
          ? '对手认输'
          : '中盘认输'
        : iWon
          ? '满篓而归'
          : '这篓归对方'
  const scoreLine = spectating
    ? `${aboutLabel('her')} ${herScore} 分 · ${aboutLabel('me')} ${meScore} 分`
    : `你 ${myScore} 分 · ${peerName} ${peerScore} 分`
  const hint = spectating
    ? byResign && resignedBy
      ? `${aboutLabel(resignedBy)}认输 · ${scoreLine}`
      : scoreLine
    : draw
      ? `两边都是 ${myScore} 分，下局再分高下`
      : byResign
        ? iWon
          ? `${peerName}认输，这局归你`
          : `你认输了，${peerName}获胜`
        : iWon
          ? `${scoreLine}，这篓归你`
          : `${scoreLine}，下局再把鱼钓回来`

  return (
    <div className={`game-gomoku-settle is-${outcome}`} role="status">
      <p className="game-gomoku-settle-eyebrow">{eyebrow}</p>
      <p className="game-gomoku-settle-title">{title}</p>
      <p className="game-gomoku-settle-hint">{hint}</p>
    </div>
  )
}
