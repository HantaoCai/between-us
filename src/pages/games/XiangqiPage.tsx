import { useEffect, useMemo, useRef, useState } from 'react'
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
  analyzeTargets,
  applyMove,
  boardFromFlat,
  boardOutcome,
  canMove,
  formatMove,
  initialXiangqiBoard,
  isInCheck,
  isMajorHangMisstep,
  isMajorPiece,
  legalMovesFrom,
  PIECE_LABEL,
  otherSide,
  pieceSide,
  quietDrawWarning,
  quietMoveCount,
  XIANGQI_QUIET_DRAW,
  xiangqiFoulMove,
  xiangqiRepeatVerdict,
  sideForPlayer,
  soloUndoSteps,
  threatenedPieces,
  undoPlayed,
  XIANGQI_CELLS,
  XIANGQI_COLS,
  XIANGQI_ROWS,
  xiangqiRecord,
  xiangqiRowCol,
  type XiangqiBoard,
  type XiangqiPiece,
  type XiangqiPlayed,
  type XiangqiMove,
  type XiangqiRecordRow,
  type XiangqiSide,
} from '../../lib/xiangqi'
import { xiangqiMateName } from '../../lib/xiangqiMate'
import { boardAfterMoves } from '../../lib/xiangqiAdvice'
import { useXiangqiAdvice } from '../../lib/useXiangqiAdvice'
import {
  readXiangqiLevel,
  saveXiangqiLevel,
  XIANGQI_LEVELS,
  xiangqiLevel,
  type XiangqiLevelId,
} from '../../lib/xiangqiLevel'
import {
  readXiangqiOpening,
  readXiangqiSoloSide,
  saveXiangqiOpening,
  saveXiangqiSoloSide,
  xiangqiOpeningFirst,
  xiangqiOpeningForSide,
  xiangqiTrickPlayerSide,
  XIANGQI_OPENINGS,
  xiangqiOpeningName,
  type XiangqiOpeningId,
} from '../../lib/xiangqiOpening'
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
  isSavedXiangqi,
  peerRoomMeta,
  readPeerRoom,
  savePlayPeerRoom,
  useFlushPeerRoomOnLeave,
  type SavedXiangqi,
} from '../../lib/peerRoomSave'
import { usePeerGameSession } from '../../lib/usePeerGameSession'
import { assetUrl } from '../../lib/assetUrl'

const RULE =
  '红先黑后。将死或困毙对方获胜。长将、长捉违例，须变着。同一局面出现三次且双方都没违例时判和。双方连续 80 步没吃子判和。人机悔棋退回自己上一手和对方应着。双人自己走完可申请悔棋，需对方同意。可认输。'
const RED_FILES = ['九', '八', '七', '六', '五', '四', '三', '二', '一'] as const
const BLACK_FILES = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const
const PIECE_CACHE = 'v=kai-jiang2'
const RECORD_KEY = 'between-us:xiangqi-record'
const ADVICE_KEY = 'between-us:xiangqi-advice'

function readShowRecord(): boolean {
  try {
    return localStorage.getItem(RECORD_KEY) === '1'
  } catch {
    return false
  }
}

function readAdviceOn(): boolean {
  try {
    return localStorage.getItem(ADVICE_KEY) === '1'
  } catch {
    return false
  }
}

type Phase = 'lobby' | 'wait' | 'play' | 'done'
const END_REASONS = ['mate', 'stalemate', 'resign', 'draw', 'longCheck', 'longChase', 'repeat'] as const
type EndReason = (typeof END_REASONS)[number]
type UndoAsk = 'waiting' | 'decide'
type LastMove = { from: number; to: number }
/** 沙盘：从某一刻的实战局面开始，自己替双方推演 */
type Sandbox = {
  base: XiangqiBoard
  baseSide: XiangqiSide
  baseLast: LastMove | null
  /** 推演起点之前的实战着法 */
  baseMoves: readonly XiangqiPlayed[]
  /** 棋谱栏正在挑起点 */
  picking: boolean
  /** 打开沙盘时实战已经走了多少手 */
  liveMoves: readonly XiangqiPlayed[]
  openedOver: boolean
  board: XiangqiBoard
  moves: XiangqiPlayed[]
  selected: number | null
}
type SyncUndo = { by: NoteAbout; from: number; to: number }

type SyncMsg = {
  type: 'sync'
  seq: number
  cells: Array<XiangqiPiece | null>
  turn: NoteAbout
  red: NoteAbout
  winner: NoteAbout | null
  endReason: EndReason | null
  last: LastMove | null
  moves: Array<{ from: number; to: number; piece: XiangqiPiece; captured: XiangqiPiece | null }>
  undo?: SyncUndo | null
  advice?: boolean
}

type Msg =
  | { type: 'hello'; who: NoteAbout }
  | { type: 'ready' }
  | { type: 'need-start' }
  | { type: 'need-sync' }
  | { type: 'start'; seq: number; red: NoteAbout; advice?: boolean }
  | { type: 'move'; seq: number; from: number; to: number; by: NoteAbout }
  | { type: 'undo-ask'; seq: number; from: number; to: number; by: NoteAbout }
  | { type: 'undo-ok'; seq: number; from: number; to: number }
  | { type: 'undo-no'; seq: number }
  | { type: 'resign'; seq: number; by: NoteAbout }
  | SyncMsg

const PAWN_MARKS: Array<[number, number]> = [
  [3, 0],
  [3, 2],
  [3, 4],
  [3, 6],
  [3, 8],
  [6, 0],
  [6, 2],
  [6, 4],
  [6, 6],
  [6, 8],
]
const CANNON_MARKS: Array<[number, number]> = [
  [2, 1],
  [2, 7],
  [7, 1],
  [7, 7],
]

function isAbout(value: unknown): value is NoteAbout {
  return value === 'her' || value === 'me'
}

function isIndex(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 0 && (value as number) < XIANGQI_CELLS
}

function isLastMove(value: unknown): value is LastMove {
  if (!value || typeof value !== 'object') return false
  const m = value as LastMove
  return isIndex(m.from) && isIndex(m.to)
}

function isSync(raw: Msg): raw is SyncMsg {
  if (raw.type !== 'sync') return false
  const msg = raw as SyncMsg
  if (!Number.isInteger(msg.seq) || msg.seq < 1) return false
  if (!isAbout(msg.turn) || !isAbout(msg.red)) return false
  if (msg.winner != null && !isAbout(msg.winner)) return false
  if (msg.endReason != null && !END_REASONS.includes(msg.endReason)) return false
  if (msg.last != null && !isLastMove(msg.last)) return false
  if (!boardFromFlat(msg.cells)) return false
  if (!Array.isArray(msg.moves)) return false
  if (msg.undo != null) {
    if (!isAbout(msg.undo.by) || !isIndex(msg.undo.from) || !isIndex(msg.undo.to)) return false
  }
  if (msg.advice !== undefined && typeof msg.advice !== 'boolean') return false
  return true
}

function sideLabel(side: XiangqiSide): string {
  return side === 'red' ? '红方' : '黑方'
}

export function XiangqiPage() {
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
  const [board, setBoard] = useState<XiangqiBoard>(() => initialXiangqiBoard())
  const [turn, setTurn] = useState<NoteAbout>('her')
  const [redPlayer, setRedPlayer] = useState<NoteAbout>('her')
  const [winner, setWinner] = useState<NoteAbout | null>(null)
  const [endReason, setEndReason] = useState<EndReason | null>(null)
  const [lastMove, setLastMove] = useState<LastMove | null>(null)
  const [lastNote, setLastNote] = useState('')
  const [history, setHistory] = useState<XiangqiPlayed[]>([])
  const moveCount = history.length
  const [showRecord, setShowRecord] = useState(readShowRecord)
  const [adviceOn, setAdviceOn] = useState(readAdviceOn)
  const [sandboxAdviceOn, setSandboxAdviceOn] = useState(false)
  const [opening, setOpening] = useState(() => xiangqiOpeningForSide(readXiangqiOpening(), readXiangqiSoloSide()))
  const [openingOpen, setOpeningOpen] = useState(false)
  const [soloSide, setSoloSide] = useState(readXiangqiSoloSide)
  const [botLevel, setBotLevel] = useState(() => readXiangqiLevel('bot'))
  const [adviceLevel, setAdviceLevel] = useState(() => readXiangqiLevel('advice'))
  const [selected, setSelected] = useState<number | null>(null)
  const [sandbox, setSandbox] = useState<Sandbox | null>(null)
  const [blunderFlash, setBlunderFlash] = useState<number | null>(null)
  const [moveHint, setMoveHint] = useState('')
  const [undoAsk, setUndoAsk] = useState<UndoAsk | null>(null)
  const [bootStatus, setBootStatus] = useState('')

  const sessionRef = useRef<RoomSession | null>(null)
  const whoRef = useRef(who)
  const peerWhoRef = useRef<NoteAbout | null>(null)
  const codeRef = useRef('')
  const isHostRef = useRef(false)
  const boardRef = useRef(board)
  const turnRef = useRef(turn)
  const redRef = useRef(redPlayer)
  const winnerRef = useRef<NoteAbout | null>(null)
  const endReasonRef = useRef<EndReason | null>(null)
  const lastRef = useRef<LastMove | null>(null)
  const historyRef = useRef<XiangqiPlayed[]>([])
  const undoAskRef = useRef<UndoAsk | null>(null)
  const undoMoveRef = useRef<LastMove | null>(null)
  const undoByRef = useRef<NoteAbout | null>(null)
  const seqRef = useRef(0)
  const firstRedRef = useRef<NoteAbout>('her')
  const hintTimer = useRef(0)
  const blunderConfirmRef = useRef<number | null>(null)
  const placeLockRef = useRef(false)
  const [recovering, setRecovering] = useState(false)
  const recoveringRef = useRef(false)
  const adviceOnRef = useRef(adviceOn)
  adviceOnRef.current = adviceOn

  whoRef.current = who
  peerWhoRef.current = peerWho
  codeRef.current = code
  isHostRef.current = isHost
  boardRef.current = board
  turnRef.current = turn
  redRef.current = redPlayer
  winnerRef.current = winner
  endReasonRef.current = endReason
  lastRef.current = lastMove
  undoAskRef.current = undoAsk
  recoveringRef.current = recovering

  const leavingHubRef = useRef(false)
  const rematchOnAgreedRef = useRef(() => {})
  const rematch = useRematchConsent({
    sendReliable: (msg) => sessionRef.current?.sendReliable(msg),
    onAgreed: () => rematchOnAgreedRef.current(),
    isSpectator: () => spectating,
    isConnected: () => !!sessionRef.current?.conn?.open,
  })

  function isOver(): boolean {
    return winnerRef.current != null || endReasonRef.current != null
  }

  function clearUndoAsk() {
    undoAskRef.current = null
    undoMoveRef.current = null
    undoByRef.current = null
    setUndoAsk(null)
  }

  function setUndoWaiting(move: LastMove, by: NoteAbout) {
    undoMoveRef.current = move
    undoByRef.current = by
    undoAskRef.current = 'waiting'
    setUndoAsk('waiting')
  }

  function setUndoDecide(move: LastMove, by: NoteAbout) {
    undoMoveRef.current = move
    undoByRef.current = by
    undoAskRef.current = 'decide'
    setUndoAsk('decide')
  }

  function sendUndoAsk() {
    const move = undoMoveRef.current
    const by = undoByRef.current
    if (!move || !by) return
    sessionRef.current?.sendReliable({
      type: 'undo-ask',
      seq: seqRef.current,
      from: move.from,
      to: move.to,
      by,
    })
  }

  function reassertUndoAsk() {
    if (undoAskRef.current !== 'waiting') return
    sendUndoAsk()
  }

  function lastMoveBy(): NoteAbout | null {
    const last = lastRef.current
    if (!last) return null
    const piece = boardRef.current[last.to]
    if (!piece) return null
    return pieceSide(piece) === 'red' ? redRef.current : otherAbout(redRef.current)
  }

  usePeerSessionGuard(sessionRef, () => true)
  useEffect(
    () => () => {
      window.clearTimeout(hintTimer.current)
    },
    [],
  )
  useEffect(() => {
    placeLockRef.current = false
    setSelected(null)
  }, [turn, who, moveCount])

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
    setBootStatus(detail || '正在恢复棋局…')
  }

  function askPeerSync() {
    if (!sessionRef.current?.isHost) return
    if (seqRef.current > 0) return
    sessionRef.current.sendReliable({ type: 'need-sync' })
  }

  function buildSave(): SavedXiangqi | null {
    if (seqRef.current < 1) return null
    return {
      seq: seqRef.current,
      cells: boardRef.current.slice(),
      turn: turnRef.current,
      red: redRef.current,
      winner: winnerRef.current,
      endReason: endReasonRef.current,
      last: lastRef.current,
      moves: historyRef.current.map((m) => ({
        from: m.from,
        to: m.to,
        piece: m.piece,
        captured: m.captured,
      })),
      firstRed: firstRedRef.current,
      advice: adviceOnRef.current,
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
        game: 'xiangqi',
        code: codeRef.current,
        role: isHostRef.current ? 'host' : 'joiner',
        who: whoRef.current,
        mode: solo ? 'solo' : 'peer',
      },
      { xiangqi: buildSave() },
    )
  }

  function restoreSave(saved: SavedXiangqi) {
    seqRef.current = saved.seq
    boardRef.current = saved.cells.slice() as XiangqiBoard
    setBoard(saved.cells.slice() as XiangqiBoard)
    turnRef.current = saved.turn
    setTurn(saved.turn)
    redRef.current = saved.red
    setRedPlayer(saved.red)
    winnerRef.current = saved.winner
    setWinner(saved.winner)
    endReasonRef.current = saved.endReason
    setEndReason(saved.endReason)
    lastRef.current = saved.last
    setLastMove(saved.last)
    historyRef.current = saved.moves.map((m) => ({
      from: m.from,
      to: m.to,
      piece: m.piece,
      captured: m.captured,
    }))
    setHistory(historyRef.current)
    const last = saved.moves[saved.moves.length - 1]
    setLastNote(last ? formatMove(undoPlayed(saved.cells as XiangqiBoard, {
      from: last.from,
      to: last.to,
      piece: last.piece,
      captured: last.captured,
    }), last) : '')
    firstRedRef.current = saved.firstRed
    if (typeof saved.advice === 'boolean') setAdviceOn(saved.advice)
    clearUndoAsk()
    placeLockRef.current = false
    setSelected(null)
    setPhase(saved.winner || saved.endReason ? 'done' : 'play')
    markRecovered()
  }

  function tryRestoreFromRoom(saved?: { xiangqi?: SavedXiangqi | null } | null): boolean {
    const raw = saved?.xiangqi ?? readPeerRoom()?.xiangqi
    if (!isSavedXiangqi(raw)) return false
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
        game: 'xiangqi',
        code: codeRef.current,
        role: isHostRef.current ? 'host' : 'joiner',
        who: whoRef.current,
        mode: solo ? 'solo' : 'peer',
      }),
      xiangqi: buildSave(),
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
    game: 'xiangqi',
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
    makeHandlers: () => xiangqiHandlers(),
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
        setPhase(isOver() ? 'done' : 'play')
        markRecovered()
      } else if (recoveringRef.current) {
        stayRestoring('正在恢复棋局…')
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
        setPeerReady(!!winnerRef.current || seqRef.current > 0)
        setError('')
      }
      persistRoom()
      if (source === 'solo' || (source === 'live' && session.solo)) {
        setSoloRoomPresenceGame('xiangqi')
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
        if (seqRef.current < 1) stayRestoring('正在恢复棋局…')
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
    const undo =
      undoAskRef.current && undoMoveRef.current && undoByRef.current
        ? {
            by: undoByRef.current,
            from: undoMoveRef.current.from,
            to: undoMoveRef.current.to,
          }
        : null
    return {
      type: 'sync',
      seq: seqRef.current,
      cells: boardRef.current.slice(),
      turn: turnRef.current,
      red: redRef.current,
      winner: winnerRef.current,
      endReason: endReasonRef.current,
      last: lastRef.current,
      moves: historyRef.current.map((m) => ({
        from: m.from,
        to: m.to,
        piece: m.piece,
        captured: m.captured,
      })),
      undo,
      advice: adviceOnRef.current,
    }
  }

  function resetBoardState(red: NoteAbout) {
    boardRef.current = initialXiangqiBoard()
    setBoard(initialXiangqiBoard())
    redRef.current = red
    setRedPlayer(red)
    turnRef.current = red
    setTurn(red)
    winnerRef.current = null
    setWinner(null)
    endReasonRef.current = null
    setEndReason(null)
    lastRef.current = null
    setLastMove(null)
    setLastNote('')
    historyRef.current = []
    setHistory([])
    setMoveHint('')
    setSelected(null)
    setSandbox(null)
    setSandboxAdviceOn(false)
    clearUndoAsk()
  }

  function startMatch(red: NoteAbout) {
    seqRef.current += 1
    resetBoardState(red)
    setPhase('play')
    persistRoom()
    sessionRef.current?.sendReliable({
      type: 'start',
      seq: seqRef.current,
      red,
      advice: adviceOnRef.current,
    })
    sessionRef.current?.sendReliable(buildSync())
  }

  function applySync(msg: SyncMsg) {
    if (msg.seq < seqRef.current) return
    if (msg.seq === seqRef.current) {
      const localMoves = historyRef.current
      const remoteMoves = msg.moves
      if (remoteMoves.length < localMoves.length) return
      if (remoteMoves.length === localMoves.length) {
        const same = remoteMoves.every(
          (m, i) => m.from === localMoves[i]?.from && m.to === localMoves[i]?.to,
        )
        if (same) {
          if (msg.undo && isAbout(msg.undo.by) && isIndex(msg.undo.from) && isIndex(msg.undo.to)) {
            const move = { from: msg.undo.from, to: msg.undo.to }
            if (msg.undo.by === whoRef.current) setUndoWaiting(move, msg.undo.by)
            else setUndoDecide(move, msg.undo.by)
          } else if (undoAskRef.current !== 'waiting') {
            clearUndoAsk()
          }
          markRecovered()
          return
        }
        if (sessionRef.current?.isHost) return
      }
    }
    const keptWaiting =
      undoAskRef.current === 'waiting' &&
      undoMoveRef.current &&
      undoByRef.current === whoRef.current
        ? { move: undoMoveRef.current, by: undoByRef.current }
        : null
    const boardNext = boardFromFlat(msg.cells)
    if (!boardNext) return
    if (msg.seq > seqRef.current && (msg.moves.length === 0 || msg.red !== redRef.current)) setSandbox(null)
    seqRef.current = msg.seq
    boardRef.current = boardNext
    setBoard(boardNext)
    turnRef.current = msg.turn
    setTurn(msg.turn)
    redRef.current = msg.red
    setRedPlayer(msg.red)
    winnerRef.current = msg.winner
    setWinner(msg.winner)
    endReasonRef.current = msg.endReason
    setEndReason(msg.endReason)
    lastRef.current = msg.last
    setLastMove(msg.last)
    historyRef.current = msg.moves.map((m) => ({
      from: m.from,
      to: m.to,
      piece: m.piece,
      captured: m.captured,
    }))
    setHistory(historyRef.current)
    if (!sessionRef.current?.isHost && typeof msg.advice === 'boolean') {
      setAdviceOn(msg.advice)
    }
    const lastPlayed = historyRef.current[historyRef.current.length - 1]
    setLastNote(
      lastPlayed
        ? formatMove(undoPlayed(boardNext, lastPlayed), lastPlayed)
        : '',
    )
    setPhase(msg.winner || msg.endReason ? 'done' : 'play')
    placeLockRef.current = false
    setSelected(null)
    if (msg.seq > 0) {
      firstRedRef.current = msg.red
      markRecovered()
      resetReenter()
      persistRoom()
    }

    if (msg.undo && isAbout(msg.undo.by) && isIndex(msg.undo.from) && isIndex(msg.undo.to)) {
      const move = { from: msg.undo.from, to: msg.undo.to }
      if (msg.undo.by === whoRef.current) setUndoWaiting(move, msg.undo.by)
      else setUndoDecide(move, msg.undo.by)
      return
    }

    if (
      keptWaiting &&
      msg.last &&
      msg.last.from === keptWaiting.move.from &&
      msg.last.to === keptWaiting.move.to &&
      !msg.winner &&
      !msg.endReason
    ) {
      setUndoWaiting(keptWaiting.move, keptWaiting.by)
      window.setTimeout(() => reassertUndoAsk(), 300)
      return
    }
    clearUndoAsk()
  }

  function applyLocalMove(from: number, to: number, by: NoteAbout): boolean {
    if (isOver()) return false
    if (undoAskRef.current) return false
    const last = lastRef.current
    if (last && last.from === from && last.to === to && lastMoveBy() === by) {
      return true
    }
    if (turnRef.current !== by) return false
    const side = sideForPlayer(redRef.current, by)
    if (!canMove(boardRef.current, side, { from, to })) {
      if (by === whoRef.current) {
        setMoveHint('这步不能走')
        window.clearTimeout(hintTimer.current)
        hintTimer.current = window.setTimeout(() => setMoveHint(''), 1400)
      }
      return false
    }
    const piece = boardRef.current[from]
    if (!piece) return false
    const note = formatMove(boardRef.current, { from, to })
    const captured = boardRef.current[to]
    const next = applyMove(boardRef.current, { from, to })
    boardRef.current = next
    setBoard(next)
    lastRef.current = { from, to }
    setLastMove({ from, to })
    setLastNote(note)
    historyRef.current = [
      ...historyRef.current,
      { from, to, piece, captured },
    ]
    setHistory(historyRef.current)
    setMoveHint('')
    setSelected(null)
    blunderConfirmRef.current = null
    setBlunderFlash(null)
    clearUndoAsk()

    const nextWho = otherAbout(by)
    const nextSide = sideForPlayer(redRef.current, nextWho)
    const outcome = boardOutcome(next, nextSide)
    if (outcome === 'mate' || outcome === 'stalemate') {
      winnerRef.current = by
      setWinner(by)
      endReasonRef.current = outcome
      setEndReason(outcome)
      setPhase('done')
      placeLockRef.current = false
      persistRoom()
      return true
    }
    const verdict = xiangqiRepeatVerdict(next, historyRef.current)
    // 对方违例时继续下，由对方变着；走子方自己无路可变才按和棋收
    if (verdict && (verdict.kind === 'repeat' || verdict.loser === side)) {
      endReasonRef.current = 'repeat'
      setEndReason('repeat')
      setPhase('done')
      placeLockRef.current = false
      persistRoom()
      return true
    }
    if (quietMoveCount(historyRef.current) >= XIANGQI_QUIET_DRAW) {
      endReasonRef.current = 'draw'
      setEndReason('draw')
      setPhase('done')
      placeLockRef.current = false
      persistRoom()
      return true
    }

    turnRef.current = nextWho
    setTurn(nextWho)
    if (by !== whoRef.current) placeLockRef.current = false
    persistRoom()
    return true
  }

  function applyUndo(move: LastMove): boolean {
    const history = historyRef.current
    if (history.length === 0) return false
    const last = history[history.length - 1]!
    if (last.from !== move.from || last.to !== move.to) return false
    const next = undoPlayed(boardRef.current, last)
    boardRef.current = next
    setBoard(next)
    const rest = history.slice(0, -1)
    historyRef.current = rest
    setHistory(rest)
    const prev = rest.length > 0 ? rest[rest.length - 1]! : null
    lastRef.current = prev ? { from: prev.from, to: prev.to } : null
    setLastMove(lastRef.current)
    setLastNote(prev ? formatMove(undoPlayed(next, prev), prev) : '')
    const by = pieceSide(last.piece) === 'red' ? redRef.current : otherAbout(redRef.current)
    turnRef.current = by
    setTurn(by)
    winnerRef.current = null
    setWinner(null)
    endReasonRef.current = null
    setEndReason(null)
    setPhase('play')
    setMoveHint('')
    setSelected(null)
    blunderConfirmRef.current = null
    setBlunderFlash(null)
    clearUndoAsk()
    placeLockRef.current = false
    persistRoom()
    return true
  }

  function applyResign(by: NoteAbout): boolean {
    if (isOver()) return false
    if (undoAskRef.current) return false
    if (turnRef.current !== by) return false
    const win = otherAbout(by)
    winnerRef.current = win
    setWinner(win)
    endReasonRef.current = 'resign'
    setEndReason('resign')
    setPhase('done')
    setMoveHint('')
    setSelected(null)
    clearUndoAsk()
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
      if (!isAbout(msg.red)) return
      seqRef.current = msg.seq
      if (typeof msg.advice === 'boolean') setAdviceOn(msg.advice)
      resetBoardState(msg.red)
      setPhase('play')
      markRecovered()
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
    if (msg.type === 'move') {
      if (!Number.isInteger(msg.seq) || msg.seq !== seqRef.current) return
      if (!isIndex(msg.from) || !isIndex(msg.to) || !isAbout(msg.by)) return
      if (undoAskRef.current) clearUndoAsk()
      const ok = applyLocalMove(msg.from, msg.to, msg.by)
      if (ok && sessionRef.current?.isHost) {
        sessionRef.current.sendReliable(buildSync())
      }
      return
    }
    if (msg.type === 'undo-ask') {
      if (isOver()) return
      if (!Number.isInteger(msg.seq) || msg.seq !== seqRef.current) return
      if (!isIndex(msg.from) || !isIndex(msg.to)) return
      if (!isAbout(msg.by) || msg.by === whoRef.current) return
      if (!lastRef.current || lastRef.current.from !== msg.from || lastRef.current.to !== msg.to) {
        return
      }
      if (lastMoveBy() !== msg.by) return
      setUndoDecide({ from: msg.from, to: msg.to }, msg.by)
      return
    }
    if (msg.type === 'undo-ok') {
      if (isOver()) return
      if (!Number.isInteger(msg.seq) || msg.seq !== seqRef.current) return
      if (!isIndex(msg.from) || !isIndex(msg.to)) return
      applyUndo({ from: msg.from, to: msg.to })
      return
    }
    if (msg.type === 'undo-no') {
      if (!Number.isInteger(msg.seq) || msg.seq !== seqRef.current) return
      const wasWaiting = undoAskRef.current === 'waiting'
      clearUndoAsk()
      if (wasWaiting) {
        setMoveHint('对方不同意悔棋')
        window.clearTimeout(hintTimer.current)
        hintTimer.current = window.setTimeout(() => setMoveHint(''), 1800)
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
      window.setTimeout(() => reassertUndoAsk(), 400)
      window.setTimeout(() => reassertUndoAsk(), 1200)
    } else if (sessionRef.current?.isHost) {
      askPeerSync()
      window.setTimeout(() => askPeerSync(), 200)
      window.setTimeout(() => askPeerSync(), 700)
    } else {
      sessionRef.current?.sendReliable({ type: 'need-start' })
    }
  }

  function xiangqiHandlers(): RoomHandlers {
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
            reassertUndoAsk()
            window.setTimeout(() => reassertUndoAsk(), 500)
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
    if (solo) pickOpening(xiangqiOpeningForSide(opening, soloSide))
    const red = solo && soloSide === 'black' ? otherAbout(whoRef.current) : whoRef.current
    firstRedRef.current = red
    startMatch(red)
  }

  function pickOpening(id: XiangqiOpeningId) {
    saveXiangqiOpening(id)
    setOpening(id)
  }

  function pickSoloSide(side: XiangqiSide) {
    saveXiangqiSoloSide(side)
    setSoloSide(side)
    const allowed = xiangqiOpeningForSide(readXiangqiOpening(), side)
    if (allowed !== opening) pickOpening(allowed)
  }

  function pickBotLevel(id: XiangqiLevelId) {
    saveXiangqiLevel('bot', id)
    setBotLevel(id)
  }

  function restartSolo(
    nextOpening: XiangqiOpeningId,
    nextSide: XiangqiSide,
    nextLevel: XiangqiLevelId,
    nextAdviceOn: boolean,
  ) {
    pickBotLevel(nextLevel)
    pickOpening(nextOpening)
    pickSoloSide(nextSide)
    setAdviceEnabled(nextAdviceOn)
    setOpeningOpen(false)
    placeLockRef.current = false
    blunderConfirmRef.current = null
    setBlunderFlash(null)
    const red = nextSide === 'black' ? otherAbout(whoRef.current) : whoRef.current
    firstRedRef.current = red
    startMatch(red)
  }

  function playMove(from: number, to: number) {
    if (spectating) return
    if (phase !== 'play' || isOver()) return
    if (undoAskRef.current) return
    if (placeLockRef.current) return
    if (turnRef.current !== whoRef.current) return
    if (!sessionRef.current?.conn?.open) {
      setMoveHint('连接不稳，请再点一次')
      window.clearTimeout(hintTimer.current)
      hintTimer.current = window.setTimeout(() => setMoveHint(''), 1600)
      return
    }
    placeLockRef.current = true
    if (!applyLocalMove(from, to, whoRef.current)) {
      placeLockRef.current = false
      return
    }
    sessionRef.current.sendReliable({
      type: 'move',
      seq: seqRef.current,
      from,
      to,
      by: whoRef.current,
    })
    if (sessionRef.current.isHost) {
      sessionRef.current.sendReliable(buildSync())
    }
  }

  function onCell(index: number) {
    if (spectating) return
    if (phase !== 'play' || isOver() || undoAskRef.current) return
    if (turnRef.current !== whoRef.current) return
    const mySide = sideForPlayer(redRef.current, whoRef.current)
    const piece = boardRef.current[index]
    if (selected != null) {
      const legal = legalMovesFrom(boardRef.current, mySide, selected)
      if (legal.some((m) => m.to === index)) {
        const move = { from: selected, to: index }
        const foul = xiangqiFoulMove(boardRef.current, historyRef.current, move)
        if (foul) {
          blunderConfirmRef.current = null
          setBlunderFlash(null)
          setMoveHint(`${foul === 'longCheck' ? '长将' : '长捉'}违例，请变着`)
          window.clearTimeout(hintTimer.current)
          hintTimer.current = window.setTimeout(() => setMoveHint(''), 2000)
          return
        }
        if (
          isMajorHangMisstep(boardRef.current, mySide, move) &&
          blunderConfirmRef.current !== index
        ) {
          blunderConfirmRef.current = index
          setBlunderFlash(index)
          setMoveHint('这步落下会被吃，再点一次确认')
          window.clearTimeout(hintTimer.current)
          hintTimer.current = window.setTimeout(() => {
            setMoveHint('')
            setBlunderFlash(null)
            blunderConfirmRef.current = null
          }, 2200)
          return
        }
        blunderConfirmRef.current = null
        setBlunderFlash(null)
        playMove(selected, index)
        return
      }
    }
    blunderConfirmRef.current = null
    setBlunderFlash(null)
    if (piece && pieceSide(piece) === mySide) {
      setSelected(index)
      setMoveHint('')
      return
    }
    setSelected(null)
  }

  function requestSoloUndo() {
    if (spectating || rematch.ask) return
    const side = sideForPlayer(redRef.current, whoRef.current)
    const steps = soloUndoSteps(historyRef.current, side)
    if (steps === 0) return
    for (let i = 0; i < steps; i++) {
      const last = historyRef.current[historyRef.current.length - 1]!
      applyUndo({ from: last.from, to: last.to })
    }
    // 换 seq 丢掉还在路上的人机应着，再用 sync 对齐人机局面
    seqRef.current += 1
    persistRoom()
    sessionRef.current?.sendReliable(buildSync())
  }

  function requestUndo() {
    if (undoAskRef.current) return
    if (solo) {
      requestSoloUndo()
      return
    }
    if (isOver()) return
    const move = lastRef.current
    if (!move || historyRef.current.length === 0) return
    if (lastMoveBy() !== whoRef.current) return
    setUndoWaiting(move, whoRef.current)
    sendUndoAsk()
  }

  function cancelUndoAsk() {
    if (undoAskRef.current !== 'waiting') return
    clearUndoAsk()
    sessionRef.current?.sendReliable({
      type: 'undo-no',
      seq: seqRef.current,
    })
    if (sessionRef.current?.isHost) {
      sessionRef.current.sendReliable(buildSync())
    }
  }

  function acceptUndo() {
    if (undoAskRef.current !== 'decide') return
    const move = undoMoveRef.current
    if (!move) return
    if (!applyUndo(move)) {
      clearUndoAsk()
      return
    }
    sessionRef.current?.sendReliable({
      type: 'undo-ok',
      seq: seqRef.current,
      from: move.from,
      to: move.to,
    })
    sessionRef.current?.sendReliable(buildSync())
  }

  function rejectUndo() {
    if (undoAskRef.current !== 'decide') return
    clearUndoAsk()
    sessionRef.current?.sendReliable({
      type: 'undo-no',
      seq: seqRef.current,
    })
    if (sessionRef.current?.isHost) {
      sessionRef.current.sendReliable(buildSync())
    }
  }

  function requestResign() {
    if (isOver() || undoAskRef.current) return
    if (turnRef.current !== whoRef.current) return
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
    // 飞刀布局固定了先后手，再来一局沿用原来的一方
    const trickSide = solo ? xiangqiTrickPlayerSide(opening) : null
    const nextRed = trickSide
      ? trickSide === 'red'
        ? whoRef.current
        : otherAbout(whoRef.current)
      : otherAbout(firstRedRef.current)
    firstRedRef.current = nextRed
    seqRef.current += 1
    resetBoardState(nextRed)
    setPhase('play')
    persistRoom()
    if (sessionRef.current?.isHost) {
      sessionRef.current.sendReliable(buildSync())
    }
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
      reassertUndoAsk()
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
        parkedGame: 'xiangqi',
      })
      setSoloRoomPresenceGame(null)
      sessionRef.current = null
      navigate('/games?resume=1', { replace: true })
      return
    }
    await peer.leave()
  }

  const solo = isSoloPlay({
    code,
    mode: peer.resumeSavedRef.current?.mode,
    session: sessionRef.current ?? room.session,
  })
  const peerName = solo ? '机器人' : peerWho ? aboutLabel(peerWho) : '对方'
  const mySide = sideForPlayer(redPlayer, who)
  const inMatch = phase === 'play' || phase === 'done'
  const over = winner != null || endReason != null
  const mine = turn === who && !over
  const lastBy = lastMove ? lastMoveBy() : null
  const canAskUndo = solo
    ? !spectating &&
      !undoAsk &&
      !rematch.ask &&
      inMatch &&
      (lastBy === who || moveCount >= 2)
    : !over &&
      phase === 'play' &&
      !undoAsk &&
      moveCount > 0 &&
      lastBy === who
  const canResign = mine && phase === 'play' && !undoAsk
  const flip = !spectating && mySide === 'black'
  const turnSide = sideForPlayer(redPlayer, turn)
  const inCheck = phase === 'play' && isInCheck(board, turnSide)
  const sandSide: XiangqiSide | null = sandbox
    ? sandbox.moves.length % 2 === 0
      ? sandbox.baseSide
      : otherSide(sandbox.baseSide)
    : null
  const sandOutcome = useMemo(
    () => (sandbox && sandSide ? boardOutcome(sandbox.board, sandSide) : null),
    [sandbox, sandSide],
  )
  const sandOver = sandOutcome === 'mate' || sandOutcome === 'stalemate'

  // 棋盘上画出来的局面：开着沙盘就画推演中的盘面
  const shown = sandbox ? sandbox.board : board
  const shownSelected = sandbox ? sandbox.selected : selected
  const shownLast: LastMove | null = sandbox
    ? (sandbox.moves[sandbox.moves.length - 1] ?? sandbox.baseLast)
    : lastMove
  const shownSide = sandSide ?? turnSide
  const shownCheck = sandbox ? isInCheck(sandbox.board, shownSide) : inCheck
  const shownMover = sandSide ?? mySide
  const playable = sandbox ? !sandOver : mine && phase === 'play'
  const shownLive = sandbox ? !sandOver : phase === 'play'
  const shownHistory = sandbox ? sandbox.moves : history
  const liveChanged =
    !!sandbox &&
    (history.length !== sandbox.liveMoves.length ||
      history.some((m, i) => m.from !== sandbox.liveMoves[i]?.from || m.to !== sandbox.liveMoves[i]?.to))

  // 被将死、困毙的最后一步没法再推
  const startLimit =
    history.length > 0 && (endReason === 'mate' || endReason === 'stalemate') ? history.length - 1 : history.length
  const sandboxOpen = !!sandbox
  const pickRows = useMemo(() => (sandboxOpen ? xiangqiRecord(board, history) : []), [sandboxOpen, board, history])

  function openSandbox() {
    setOpeningOpen(false)
    setSelected(null)
    blunderConfirmRef.current = null
    setBlunderFlash(null)
    setSandboxAdviceOn(adviceOn)
    setSandbox({
      ...sandboxStart(startLimit),
      liveMoves: history.slice(),
      openedOver: over,
      picking: history.length > 0,
    })
  }

  function sandboxStart(count: number) {
    const baseMoves = history.slice(0, count)
    const base = boardAfterMoves(board, history, count)
    const prev = baseMoves[baseMoves.length - 1]
    // 终局时 turn 还停在刚走子的一方，按上手棋推算下一手
    const baseSide: XiangqiSide = prev ? otherSide(pieceSide(prev.piece)) : history.length ? 'red' : turnSide
    return {
      base,
      baseSide,
      baseLast: count === history.length ? lastMove : (prev ?? null),
      baseMoves,
      board: base,
      moves: [],
      selected: null,
    }
  }

  function pickSandboxStart(count: number) {
    if (!sandbox) return
    setSandbox({ ...sandbox, ...sandboxStart(count), picking: true })
  }

  function playSandboxMove(move: XiangqiMove) {
    if (!sandbox || !sandSide || sandOver || !canMove(sandbox.board, sandSide, move)) return
    setSandbox({
      ...sandbox,
      board: applyMove(sandbox.board, move),
      moves: [
        ...sandbox.moves,
        { ...move, piece: sandbox.board[move.from]!, captured: sandbox.board[move.to] ?? null },
      ],
      selected: null,
      picking: false,
    })
  }

  function onSandboxCell(index: number) {
    if (!sandbox || !sandSide || sandOver) return
    const piece = sandbox.board[index]
    if (sandbox.selected != null) {
      const move = { from: sandbox.selected, to: index }
      if (canMove(sandbox.board, sandSide, move)) {
        playSandboxMove(move)
        return
      }
    }
    setSandbox({ ...sandbox, selected: piece && pieceSide(piece) === sandSide ? index : null })
  }

  function undoSandbox() {
    if (!sandbox?.moves.length) return
    const last = sandbox.moves[sandbox.moves.length - 1]!
    setSandbox({
      ...sandbox,
      board: undoPlayed(sandbox.board, last),
      moves: sandbox.moves.slice(0, -1),
      selected: null,
    })
  }

  function resetSandbox() {
    if (sandbox) setSandbox({ ...sandbox, board: sandbox.base, moves: [], selected: null })
  }

  const advice = useXiangqiAdvice(shown, shownSide, sandbox ? 'sandbox' : 'live')
  const effectiveAdviceOn = sandbox && phase === 'done' ? sandboxAdviceOn : adviceOn
  const canAdvise = effectiveAdviceOn && (sandbox ? !sandOver : playable && !spectating && !undoAsk)
  const adviceNow = canAdvise ? advice.current : null
  const adviceMove = adviceNow?.move ?? null

  function askAdvice() {
    if (!canAdvise) return
    if (adviceNow) {
      advice.cancel()
      return
    }
    runAdvice(adviceLevel)
  }

  function pickAdviceLevel(id: XiangqiLevelId) {
    if (id === adviceLevel) return
    saveXiangqiLevel('advice', id)
    setAdviceLevel(id)
    if (canAdvise) runAdvice(id)
  }

  function setAdviceEnabled(next: boolean) {
    setAdviceOn(next)
    if (!next) advice.cancel()
    try {
      localStorage.setItem(ADVICE_KEY, next ? '1' : '0')
    } catch {
      /* ignore */
    }
  }

  function toggleSandboxAdvice() {
    const next = !sandboxAdviceOn
    setSandboxAdviceOn(next)
    if (!next) advice.cancel()
  }

  function runAdvice(level: XiangqiLevelId) {
    const lead = sandbox ? [...sandbox.baseMoves, ...sandbox.moves] : history
    const asked = shown
    advice.ask(lead, level, (move) => {
      if (sandbox) {
        setSandbox((cur) => (cur && cur.board === asked ? { ...cur, selected: move.from } : cur))
      } else {
        blunderConfirmRef.current = null
        setBlunderFlash(null)
        setSelected(move.from)
      }
    })
  }

  function closeSandbox() {
    advice.cancel()
    setSandboxAdviceOn(false)
    setSandbox(null)
  }

  function followAdvice() {
    if (!adviceMove) return
    if (sandbox) playSandboxMove(adviceMove)
    else playMove(adviceMove.from, adviceMove.to)
  }

  const { targets, freeCaptures, hangRisks } = useMemo(() => {
    if (shownSelected == null || !playable) {
      return {
        targets: new Set<number>(),
        freeCaptures: new Set<number>(),
        hangRisks: new Map<number, 'minor' | 'major'>(),
      }
    }
    return analyzeTargets(shown, shownMover, shownSelected)
  }, [shownSelected, playable, shown, shownMover])

  // 沙盘里棋谱就是推演路线，始终摆出来
  const recordShown = showRecord || !!sandbox
  const record = useMemo(
    () => (recordShown ? xiangqiRecord(shown, shownHistory) : []),
    [recordShown, shown, shownHistory],
  )

  function toggleRecord() {
    const next = !showRecord
    setShowRecord(next)
    try {
      localStorage.setItem(RECORD_KEY, next ? '1' : '0')
    } catch {
      /* ignore */
    }
  }

  const inSandbox = !!sandbox
  const threats = useMemo(() => {
    if (!shownLive || (!inSandbox && (moveCount === 0 || !(mine || spectating)))) {
      return new Map<number, number[]>()
    }
    return threatenedPieces(shown, shownSide)
  }, [shownLive, inSandbox, moveCount, mine, spectating, shown, shownSide])

  const quietWarning = phase === 'play' && !over ? quietDrawWarning(history) : null

  function viewToBoard(view: number): number {
    return flip ? XIANGQI_CELLS - 1 - view : view
  }

  const topFiles = flip ? [...RED_FILES].reverse() : BLACK_FILES
  const bottomFiles = flip ? [...BLACK_FILES].reverse() : RED_FILES

  return (
    <GameShell
      title="象棋"
      blurb={RULE}
      compact={inMatch}
      dense={inMatch}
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
                  ? '正在恢复棋局…'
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
              只看不玩，棋盘会自动更新
            </p>
          ) : null}
          {!spectating && isHost && !solo ? (
            <div className="game-xq-opening mb-4">
              <XiangqiAdviceSetup adviceOn={adviceOn} onAdvice={setAdviceEnabled} />
            </div>
          ) : null}
          {!spectating && isHost ? (
            <div className="mb-4 space-y-4">
              {solo ? (
                <XiangqiSetup
                  opening={opening}
                  side={soloSide}
                  onOpening={pickOpening}
                  onSide={pickSoloSide}
                  level={botLevel}
                  onLevel={pickBotLevel}
                  adviceOn={adviceOn}
                  onAdvice={setAdviceEnabled}
                />
              ) : null}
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
        <div className={`game-gomoku-screen${recordShown ? ' is-xq-record' : ''}${sandbox ? ' is-xq-sandbox' : ''}`}>
          {spectating ? (
            <div className="mb-2">
              <SpectatorBanner />
            </div>
          ) : null}
          {sandbox ? (
            <div className="game-gomoku-status">
              <p className="text-sm text-[var(--ink)]">
                <span className="game-xq-sandbox-tag">沙盘推演</span>
                {sandOver
                  ? `${sideLabel(otherSide(shownSide))}${sandOutcome === 'mate' ? '将死' : '困毙'}对方`
                  : shownCheck
                    ? `${sideLabel(shownSide)}被将军`
                    : `该${sideLabel(shownSide)}走`}
              </p>
              <p className="text-xs tracking-[0.1em] text-[var(--ink-soft)]">
                {lastNote && lastBy !== who && liveChanged && !spectating
                  ? `实战 · 对方走了 ${lastNote}`
                  : sandbox.moves.length
                    ? `已推演 ${sandbox.moves.length} 手`
                    : sandbox.picking
                      ? '点棋谱可换起点'
                      : '不影响实战'}
              </p>
            </div>
          ) : (
            <div className="game-gomoku-status">
              <p className="text-sm text-[var(--ink)]">
                {phase === 'done'
                  ? '对局结束'
                  : spectating
                    ? `轮到${aboutLabel(turn)}`
                    : mine
                      ? inCheck
                        ? '将军，请应将'
                        : '轮到你'
                      : inCheck
                        ? `${aboutLabel(turn)}被将军`
                        : `轮到${aboutLabel(turn)}`}
              </p>
              <div className="game-xq-status-side">
                <p className="text-xs tracking-[0.1em] text-[var(--ink-soft)]">
                  {spectating
                    ? lastNote
                      ? `旁观 · ${lastNote}`
                      : '旁观 · 红先'
                    : lastNote
                      ? lastBy === who
                        ? `你走了 ${lastNote}`
                        : `对方走了 ${lastNote}`
                      : `你是${sideLabel(mySide)}`}
                </p>
                <button type="button" className="game-xq-sandbox-toggle" onClick={openSandbox}>
                  沙盘
                </button>
              </div>
            </div>
          )}

          {sandbox && (liveChanged || (over && !sandbox.openedOver)) ? (
            <div className={`game-xq-sandbox-alert${mine || over ? ' is-turn' : ''}`} role="status" aria-live="polite">
              <span>
                {over
                  ? '实战对局已结束'
                  : spectating
                    ? `实战有新落子，轮到${aboutLabel(turn)}`
                    : mine
                      ? inCheck
                        ? '将军！对方已落子，到你了'
                        : '对方已落子，到你了'
                      : `实战有变化，轮到${aboutLabel(turn)}`}
              </span>
              <span className="game-xq-sandbox-alert-actions">
                {liveChanged ? (
                  <button type="button" onClick={openSandbox}>
                    按实战重推
                  </button>
                ) : null}
                <button type="button" onClick={closeSandbox}>
                  回到对局
                </button>
              </span>
            </div>
          ) : null}

          <div className={`game-xq-board${sandbox ? ' is-sandbox' : ''}`}>
            <div className="game-xq-files" aria-hidden>
              {topFiles.map((label) => (
                <span key={`top-${label}`}>{label}</span>
              ))}
            </div>
            <div className="game-xq-grid" role="grid" aria-label={sandbox ? '沙盘棋盘' : '象棋棋盘'}>
              <XiangqiLines flip={flip} sandbox={!!sandbox} />
              {threats.size > 0 ? <XiangqiThreats threats={threats} flip={flip} /> : null}
              {adviceMove ? <XiangqiAdviceArrow move={adviceMove} flip={flip} /> : null}
              {Array.from({ length: XIANGQI_CELLS }, (_, view) => {
                const index = viewToBoard(view)
                const cell = shown[index]
                const isTarget = targets.has(index)
                const hangRisk = hangRisks.get(index)
                const isCapture = isTarget && !!cell
                const isFreeCapture = isCapture && freeCaptures.has(index)
                const isSelected = shownSelected === index
                const isBlunderFlash = !sandbox && blunderFlash === index
                const attackers = threats.get(index)
                const isLast =
                  !!shownLast && (shownLast.from === index || shownLast.to === index)
                const kingInCheck =
                  shownCheck &&
                  !!cell &&
                  pieceSide(cell) === shownSide &&
                  (cell === 'rk' || cell === 'bk')
                return (
                  <button
                    key={view}
                    type="button"
                    role="gridcell"
                    disabled={sandbox ? sandOver : over || !mine || !!undoAsk}
                    onClick={() => (sandbox ? onSandboxCell(index) : onCell(index))}
                    className={[
                      'game-xq-cell',
                      cell ? 'has-piece' : '',
                      (sandbox ? !sandOver : mine) ? 'is-playable' : '',
                      hangRisk === 'minor' ? 'is-hang-minor' : '',
                      hangRisk === 'major' ? 'is-hang-major' : '',
                      isBlunderFlash ? 'is-blunder-flash' : '',
                    ].join(' ')}
                    aria-description={
                      attackers
                        ? `可能被${attackers.map((at) => PIECE_LABEL[shown[at]!]).join('、')}吃掉`
                        : undefined
                    }
                    aria-label={
                      cell
                        ? `${pieceSide(cell) === 'red' ? '红' : '黑'}${PIECE_LABEL[cell]}`
                        : isTarget
                          ? '可走位置'
                          : '空位'
                    }
                  >
                    {shownLast?.from === index ? (
                      <span className="game-xq-last is-from" aria-hidden />
                    ) : null}
                    {shownLast?.to === index ? (
                      <span
                        key={`last-to-${shownLast.from}-${shownLast.to}`}
                        className="game-xq-last is-to"
                        aria-hidden
                      />
                    ) : null}
                    {isTarget && !cell ? (
                      <span
                        className={[
                          'game-xq-dot',
                          hangRisk === 'minor' ? 'is-hang-risk' : '',
                          hangRisk === 'major' ? 'is-hang-major' : '',
                        ].join(' ')}
                        aria-hidden
                      />
                    ) : null}
                    {cell ? (
                      <span
                        className={[
                          'game-xq-piece',
                          pieceSide(cell) === 'red' ? 'is-red' : 'is-black',
                          isSelected ? 'is-selected' : '',
                          isLast ? 'is-last' : '',
                          kingInCheck ? 'is-check' : '',
                          isFreeCapture ? 'is-capture-free' : isCapture ? 'is-capture' : '',
                          hangRisk === 'major' ? 'is-hang-blunder' : '',
                          isBlunderFlash ? 'is-blunder-shake' : '',
                        ].join(' ')}
                        style={{
                          backgroundImage: `url("${assetUrl(`games/xiangqi-pieces/${cell}.webp`)}?${PIECE_CACHE}")`,
                        }}
                        aria-hidden
                      />
                    ) : null}
                    {isFreeCapture ? <span className="game-xq-free-capture" aria-hidden /> : null}
                    {cell && attackers ? (
                      <span
                        className={`game-xq-threat${isMajorPiece(cell) ? ' is-major' : ''}`}
                        aria-hidden
                      />
                    ) : null}
                  </button>
                )
              })}
            </div>
            <div className="game-xq-files" aria-hidden>
              {bottomFiles.map((label) => (
                <span key={`bottom-${label}`}>{label}</span>
              ))}
            </div>
          </div>

          {sandbox ? (
            <XiangqiSandboxRecord
              picking={sandbox.picking}
              liveRows={pickRows}
              start={
                sandbox.baseMoves.every((m, i) => m.from === history[i]?.from && m.to === history[i]?.to)
                  ? sandbox.baseMoves.length
                  : -1
              }
              limit={startLimit}
              liveCount={history.length}
              rows={record}
              explored={sandbox.moves.length}
              onPick={pickSandboxStart}
              onTab={(picking) => setSandbox({ ...sandbox, picking })}
            />
          ) : showRecord ? (
            <XiangqiRecord rows={record} />
          ) : null}

          <div className="game-gomoku-foot game-xq-foot">
            {sandbox ? (
              <div className="game-xq-sandbox-bar" role="toolbar" aria-label="沙盘操作">
                <button type="button" className="game-xq-record-toggle" disabled={!sandbox.moves.length} onClick={undoSandbox}>
                  退一步
                </button>
                <button type="button" className="game-xq-record-toggle" disabled={!sandbox.moves.length} onClick={resetSandbox}>
                  重推
                </button>
                {phase === 'done' ? (
                  <button
                    type="button"
                    role="switch"
                    aria-checked={sandboxAdviceOn}
                    className="game-xq-record-toggle"
                    onClick={toggleSandboxAdvice}
                  >
                    <span className="game-xq-switch" aria-hidden />
                    支招
                  </button>
                ) : null}
                {effectiveAdviceOn ? (
                  <button
                    type="button"
                    className="game-xq-record-toggle game-xq-advice-toggle"
                    disabled={!canAdvise}
                    aria-pressed={!!adviceNow}
                    onClick={askAdvice}
                  >
                    AI 支招
                  </button>
                ) : null}
                <button type="button" className="game-btn game-btn-sm" onClick={closeSandbox}>
                  退出沙盘
                </button>
              </div>
            ) : (
              <div className="game-gomoku-toolbar">
                <div className="game-xq-tools">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={showRecord}
                    className="game-xq-record-toggle"
                    onClick={toggleRecord}
                  >
                    <span className="game-xq-switch" aria-hidden />
                    棋谱
                  </button>
                  {adviceOn && phase === 'play' && !spectating ? (
                    <button
                      type="button"
                      className="game-xq-record-toggle game-xq-advice-toggle"
                      disabled={!canAdvise}
                      aria-pressed={!!adviceNow}
                      onClick={askAdvice}
                    >
                      AI 支招
                    </button>
                  ) : null}
                  {solo && !spectating ? (
                    <button
                      type="button"
                      className="game-xq-record-toggle game-xq-opening-toggle"
                      aria-expanded={openingOpen}
                      onClick={() => setOpeningOpen((open) => !open)}
                    >
                      {xiangqiLevel(botLevel).name} · {xiangqiOpeningName(xiangqiOpeningForSide(opening, mySide))}
                    </button>
                  ) : null}
                </div>
                {phase === 'play' || (solo && phase === 'done' && !spectating) ? (
                  <div className="game-gomoku-actions">
                    <button
                      type="button"
                      className="game-btn game-btn-ghost game-btn-sm"
                      disabled={!canAskUndo}
                      onClick={requestUndo}
                    >
                      {undoAsk === 'waiting' ? '悔棋中…' : '悔棋'}
                    </button>
                    {phase === 'play' ? (
                      <button
                        type="button"
                        className="game-btn game-btn-danger game-btn-sm"
                        disabled={!canResign}
                        onClick={requestResign}
                      >
                        认输
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </div>
            )}

            {solo && openingOpen && !sandbox ? (
              <XiangqiRestartSetup
                opening={opening}
                side={soloSide}
                level={botLevel}
                adviceOn={adviceOn}
                onStart={restartSolo}
              />
            ) : null}

            {adviceNow ? (
              <div className="game-xq-advice-box">
                <div className="game-xq-advice" role="status" aria-live="polite">
                  {adviceNow.thinking ? (
                    <span>AI 正在想…</span>
                  ) : adviceMove ? (
                    <>
                      <span>
                        AI 支招{sandbox ? ` · ${sideLabel(shownSide)}` : ''}：<b>{formatMove(shown, adviceMove)}</b>
                      </span>
                      <button type="button" onClick={followAdvice}>
                        照着走
                      </button>
                    </>
                  ) : (
                    <span>AI 这会儿没想出好棋</span>
                  )}
                </div>
                <div className="game-xq-advice-levels" role="group" aria-label="支招等级">
                  <span>支招等级</span>
                  {XIANGQI_LEVELS.map((l) => (
                    <button
                      key={l.id}
                      type="button"
                      aria-pressed={adviceLevel === l.id}
                      onClick={() => pickAdviceLevel(l.id)}
                    >
                      {l.name}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            {quietWarning && !undoAsk && !moveHint && !sandbox ? (
              <p className="game-xq-threat-hint game-xq-quiet-hint" role="status">
                已连续 {quietWarning} 步未吃子，{XIANGQI_QUIET_DRAW} 步仍未吃子将判和
              </p>
            ) : null}

            {phase === 'done' && over && !sandbox ? (
              <div className="game-gomoku-end">
                {winner ? (
                  <XiangqiSettle
                    iWon={winner === who}
                    winnerName={aboutLabel(winner)}
                    loserName={aboutLabel(otherAbout(winner))}
                    winnerSide={sideForPlayer(redPlayer, winner)}
                    endReason={endReason ?? 'mate'}
                    mateName={
                      (endReason ?? 'mate') === 'mate'
                        ? xiangqiMateName(board, sideForPlayer(redPlayer, winner))
                        : ''
                    }
                  />
                ) : (
                  <div className="game-gomoku-settle is-draw" role="status">
                    <p className="game-gomoku-settle-eyebrow">本局落幕</p>
                    <p className="game-gomoku-settle-title">和棋</p>
                    <p className="game-gomoku-settle-hint">
                      {endReason === 'repeat'
                        ? '同一局面重复三次，双方都没违例，判和'
                        : `双方连续 ${XIANGQI_QUIET_DRAW} 步未吃子，判和`}
                    </p>
                  </div>
                )}
                {!solo && isHost && !spectating ? (
                  <div className="game-xq-opening mb-3">
                    <XiangqiAdviceSetup adviceOn={adviceOn} onAdvice={setAdviceEnabled} />
                  </div>
                ) : null}
                <RematchConsentBar
                  ask={rematch.ask}
                  spectating={spectating}
                  onAsk={askRestart}
                  onAccept={() => rematch.accept()}
                  onReject={() => rematch.reject()}
                  askLabel={solo && xiangqiTrickPlayerSide(opening) ? '再来一局 · 电脑沿用飞刀' : '申请再来一局 · 红黑互换'}
                />
              </div>
            ) : null}
          </div>

          {undoAsk === 'waiting' ? (
            <div className="game-gomoku-undo-wait" role="status">
              <p>已申请悔棋，等对方同意…</p>
              <button
                type="button"
                className="game-btn game-btn-ghost game-btn-sm"
                onClick={cancelUndoAsk}
              >
                取消申请
              </button>
            </div>
          ) : null}

          {undoAsk === 'decide' ? (
            <div className="game-gomoku-undo-ask" role="status">
              <p className="game-gomoku-undo-ask-text">
                <span className="game-gomoku-undo-ask-label">悔棋</span>
                对方想撤回上一手，可以吗？
              </p>
              <div className="game-gomoku-undo-ask-actions">
                <button type="button" className="game-gomoku-undo-yes" onClick={acceptUndo}>
                  同意
                </button>
                <button type="button" className="game-gomoku-undo-no" onClick={rejectUndo}>
                  拒绝
                </button>
              </div>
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

function XiangqiLines({ flip, sandbox = false }: { flip: boolean; sandbox?: boolean }) {
  const marks = [...PAWN_MARKS, ...CANNON_MARKS]
  const riverY = 5

  return (
    <svg
      className="game-xq-lines"
      viewBox={`0 0 ${XIANGQI_COLS} ${XIANGQI_ROWS}`}
      preserveAspectRatio="none"
      aria-hidden
    >
      <g transform={flip ? `translate(${XIANGQI_COLS} ${XIANGQI_ROWS}) scale(-1 -1)` : undefined}>
        <rect
          x={0.5}
          y={0.5}
          width={XIANGQI_COLS - 1}
          height={XIANGQI_ROWS - 1}
          className="game-xq-border"
        />
        {Array.from({ length: XIANGQI_ROWS }, (_, row) => (
          <line
            key={`h${row}`}
            x1={0.5}
            y1={row + 0.5}
            x2={XIANGQI_COLS - 0.5}
            y2={row + 0.5}
          />
        ))}
        {Array.from({ length: XIANGQI_COLS }, (_, col) => {
          const edge = col === 0 || col === XIANGQI_COLS - 1
          if (edge) {
            return (
              <line
                key={`v${col}`}
                x1={col + 0.5}
                y1={0.5}
                x2={col + 0.5}
                y2={XIANGQI_ROWS - 0.5}
              />
            )
          }
          return (
            <g key={`v${col}`}>
              <line x1={col + 0.5} y1={0.5} x2={col + 0.5} y2={4.5} />
              <line x1={col + 0.5} y1={5.5} x2={col + 0.5} y2={9.5} />
            </g>
          )
        })}
        <line x1={3.5} y1={0.5} x2={5.5} y2={2.5} />
        <line x1={5.5} y1={0.5} x2={3.5} y2={2.5} />
        <line x1={3.5} y1={7.5} x2={5.5} y2={9.5} />
        <line x1={5.5} y1={7.5} x2={3.5} y2={9.5} />
        {marks.map(([row, col]) => (
          <PositionMark key={`m${row}-${col}`} x={col + 0.5} y={row + 0.5} col={col} />
        ))}
      </g>
      <text
        className="game-xq-river"
        x={flip ? 6.5 : 2.5}
        y={riverY}
        fontSize="0.42"
        textAnchor="middle"
        dominantBaseline="middle"
      >
        {sandbox ? (flip ? '推演' : '沙盘') : '楚河'}
      </text>
      <text
        className="game-xq-river"
        x={flip ? 2.5 : 6.5}
        y={riverY}
        fontSize="0.42"
        textAnchor="middle"
        dominantBaseline="middle"
      >
        {sandbox ? (flip ? '沙盘' : '推演') : '汉界'}
      </text>
    </svg>
  )
}

function PositionMark({ x, y, col }: { x: number; y: number; col: number }) {
  const gap = 0.12
  const arm = 0.16
  const corners: Array<[number, number]> = []
  if (col > 0) {
    corners.push([-1, -1], [-1, 1])
  }
  if (col < XIANGQI_COLS - 1) {
    corners.push([1, -1], [1, 1])
  }
  return (
    <g className="game-xq-mark">
      {corners.map(([dx, dy]) => (
        <path
          key={`${dx}${dy}`}
          d={`M ${x + dx * gap} ${y + dy * (gap + arm)} L ${x + dx * gap} ${y + dy * gap} L ${x + dx * (gap + arm)} ${y + dy * gap}`}
        />
      ))}
    </g>
  )
}

function XiangqiThreats({ threats, flip }: { threats: Map<number, number[]>; flip: boolean }) {
  const center = (index: number) => {
    const { row, col } = xiangqiRowCol(flip ? XIANGQI_CELLS - 1 - index : index)
    return { x: col + 0.5, y: row + 0.5 }
  }
  return (
    <svg
      className="game-xq-threat-lines"
      viewBox={`0 0 ${XIANGQI_COLS} ${XIANGQI_ROWS}`}
      preserveAspectRatio="none"
      aria-hidden
    >
      {[...threats].flatMap(([to, froms]) =>
        froms.map((from) => {
          const a = center(from)
          const b = center(to)
          return <line key={`${from}-${to}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} />
        }),
      )}
    </svg>
  )
}

function XiangqiAdviceArrow({ move, flip }: { move: XiangqiMove; flip: boolean }) {
  const center = (index: number) => {
    const { row, col } = xiangqiRowCol(flip ? XIANGQI_CELLS - 1 - index : index)
    return { x: col + 0.5, y: row + 0.5 }
  }
  const a = center(move.from)
  const b = center(move.to)
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1
  const ux = (b.x - a.x) / len
  const uy = (b.y - a.y) / len
  const size = Math.min(0.38, len * 0.3)
  const wing = size * 0.6
  const tipX = b.x - ux * 0.1
  const tipY = b.y - uy * 0.1
  const backX = tipX - ux * size
  const backY = tipY - uy * size
  const head = `${tipX},${tipY} ${backX - uy * wing},${backY + ux * wing} ${backX + uy * wing},${backY - ux * wing}`
  return (
    <svg
      className="game-xq-advice-arrow"
      viewBox={`0 0 ${XIANGQI_COLS} ${XIANGQI_ROWS}`}
      preserveAspectRatio="none"
      aria-hidden
    >
      <circle cx={b.x} cy={b.y} r={0.42} />
      <circle className="is-from" cx={a.x} cy={a.y} r={0.46} />
      <line x1={a.x + ux * 0.25} y1={a.y + uy * 0.25} x2={backX} y2={backY} />
      <polygon points={head} />
    </svg>
  )
}

function XiangqiSandboxRecord({
  picking,
  liveRows,
  start,
  limit,
  liveCount,
  rows,
  explored,
  onPick,
  onTab,
}: {
  picking: boolean
  liveRows: XiangqiRecordRow[]
  start: number
  limit: number
  liveCount: number
  rows: XiangqiRecordRow[]
  explored: number
  onPick: (count: number) => void
  onTab: (picking: boolean) => void
}) {
  const listRef = useRef<HTMLOListElement>(null)
  useEffect(() => {
    const list = listRef.current
    if (!list) return
    const mark = picking ? list.querySelector<HTMLElement>('[aria-pressed="true"]') : null
    if (!mark) {
      list.scrollTop = list.scrollHeight
      return
    }
    const top = mark.offsetTop
    const bottom = top + mark.offsetHeight
    if (top >= list.scrollTop && bottom <= list.scrollTop + list.clientHeight) return
    list.scrollTop = Math.max(0, top - list.clientHeight / 2)
  }, [picking, start, explored])

  let count = 0
  const entries = liveRows.map((row) => {
    const red = row.red != null ? ++count : 0
    const black = row.black != null ? ++count : 0
    return { row, red, black }
  })
  const lastRow = rows[rows.length - 1]
  const lastSide: XiangqiSide = lastRow?.black != null ? 'black' : 'red'
  const startEntry = entries.find((e) => e.red === start || e.black === start)
  const startNote = start > 0 && startEntry ? (startEntry.red === start ? startEntry.row.red : startEntry.row.black) : null

  const pickButton = (at: number, label: string) => (
    <button
      type="button"
      className="game-xq-pick"
      aria-pressed={start === at}
      disabled={at > limit}
      title={at > limit ? '这一手之后已无法推演' : `从「${label}」之后开始推演`}
      onClick={() => onPick(at)}
    >
      {label}
    </button>
  )

  return (
    <section className="game-xq-record game-xq-sandbox-record" aria-label="沙盘棋谱">
      <div className="game-xq-record-tabs">
        <button type="button" aria-pressed={picking} onClick={() => onTab(true)}>
          选起点
        </button>
        <button type="button" aria-pressed={!picking} onClick={() => onTab(false)}>
          推演路线
        </button>
        <span>
          {picking
            ? start === liveCount
              ? '起点：当前局面'
              : start === 0
                ? '起点：开局'
                : (startNote ? `起点：${startNote}后` : '点棋谱选起点')
            : startNote
              ? `接${startNote}`
              : start === 0
                ? '从开局起'
                : ''}
        </span>
      </div>
      <ol ref={listRef} className="game-xq-record-list" tabIndex={0}>
        {picking ? (
          <>
            <li className="game-xq-pick-start">
              <button
                type="button"
                className="game-xq-pick"
                aria-pressed={start === 0}
                onClick={() => onPick(0)}
              >
                开局
              </button>
              {liveCount > 0 ? <small>点任意一手，从那之后推演</small> : null}
            </li>
            {entries.map((entry) => (
              <li key={entry.row.round} className="game-xq-record-row">
                <span className="is-red">{entry.red ? pickButton(entry.red, entry.row.red!) : null}</span>
                <span className="game-xq-record-round">{entry.row.round}</span>
                <span className="is-black">{entry.black ? pickButton(entry.black, entry.row.black!) : null}</span>
              </li>
            ))}
          </>
        ) : (
          <>
            {rows.length === 0 ? <li className="game-xq-record-empty">在棋盘上落子开始推演</li> : null}
            {rows.map((row) => {
              const cell = (side: XiangqiSide) => (
                <span className={`is-${side}`}>
                  <em className={row === lastRow && side === lastSide ? 'is-current' : undefined}>
                    {row[side] ?? ''}
                  </em>
                </span>
              )
              return (
                <li key={row.round} className="game-xq-record-row">
                  {cell('red')}
                  <span className="game-xq-record-round">{row.round}</span>
                  {cell('black')}
                </li>
              )
            })}
          </>
        )}
      </ol>
    </section>
  )
}

function XiangqiRecord({ rows }: { rows: XiangqiRecordRow[] }) {
  const listRef = useRef<HTMLOListElement>(null)
  const lastRow = rows[rows.length - 1]
  const tail = lastRow ? `${lastRow.round}-${lastRow.red}-${lastRow.black}` : ''
  const lastSide: XiangqiSide = lastRow?.black != null ? 'black' : 'red'

  useEffect(() => {
    const list = listRef.current
    if (list) list.scrollTop = list.scrollHeight
  }, [tail])

  return (
    <section className="game-xq-record" aria-label="本局棋谱">
      <div className="game-xq-record-row game-xq-record-head" aria-hidden>
        <span className="is-red">红方</span>
        <span className="game-xq-record-round" />
        <span className="is-black">黑方</span>
      </div>
      <ol ref={listRef} className="game-xq-record-list" tabIndex={0}>
        {rows.length === 0 ? <li className="game-xq-record-empty">静候落子</li> : null}
        {rows.map((row) => {
          const cell = (side: XiangqiSide) => (
            <span className={`is-${side}`}>
              <em className={row === lastRow && side === lastSide ? 'is-current' : undefined}>
                {row[side] ?? ''}
              </em>
            </span>
          )
          return (
            <li key={row.round} className="game-xq-record-row">
              {cell('red')}
              <span className="game-xq-record-round">{row.round}</span>
              {cell('black')}
            </li>
          )
        })}
      </ol>
    </section>
  )
}

function XiangqiAdviceSetup({
  adviceOn,
  onAdvice,
}: {
  adviceOn: boolean
  onAdvice: (next: boolean) => void
}) {
  return (
    <>
      <p className="game-xq-opening-hint" id="xq-advice">
        局内 AI 支招（开局后不可更改）
      </p>
      <div className="game-xq-side-list" role="group" aria-labelledby="xq-advice">
        <button
          type="button"
          aria-pressed={!adviceOn}
          className="game-xq-opening-item"
          onClick={() => onAdvice(false)}
        >
          <span>关闭支招</span>
          <small>独立思考，不看提示</small>
        </button>
        <button
          type="button"
          aria-pressed={adviceOn}
          className="game-xq-opening-item"
          onClick={() => onAdvice(true)}
        >
          <span>允许支招</span>
          <small>对局中可请 AI 支招</small>
        </button>
      </div>
    </>
  )
}

function XiangqiRestartSetup({
  opening: initialOpening,
  side: initialSide,
  level: initialLevel,
  adviceOn: initialAdviceOn,
  onStart,
}: {
  opening: XiangqiOpeningId
  side: XiangqiSide
  level: XiangqiLevelId
  adviceOn: boolean
  onStart: (
    opening: XiangqiOpeningId,
    side: XiangqiSide,
    level: XiangqiLevelId,
    adviceOn: boolean,
  ) => void
}) {
  const [opening, setOpening] = useState(initialOpening)
  const [side, setSide] = useState(initialSide)
  const [level, setLevel] = useState(initialLevel)
  const [adviceOn, setAdviceOn] = useState(initialAdviceOn)
  return (
    <XiangqiSetup
      opening={opening}
      side={side}
      level={level}
      adviceOn={adviceOn}
      onAdvice={setAdviceOn}
      onLevel={setLevel}
      onOpening={setOpening}
      onSide={(next) => {
        setSide(next)
        setOpening((id) => xiangqiOpeningForSide(id, next))
      }}
      onStart={() => onStart(opening, side, level, adviceOn)}
    />
  )
}

// 浮层高度限制在按钮上方的可用空间，放不下时内部滚动
function fitOpeningPopover(el: HTMLDivElement | null) {
  if (!el) return
  const fit = () => {
    el.style.maxHeight = `${Math.max(160, el.getBoundingClientRect().bottom - 8)}px`
  }
  fit()
  window.addEventListener('resize', fit)
  return () => window.removeEventListener('resize', fit)
}

function XiangqiSetup({
  opening,
  side,
  onOpening,
  onSide,
  level,
  onLevel,
  adviceOn,
  onAdvice,
  onStart,
}: {
  opening: XiangqiOpeningId
  side: XiangqiSide
  level: XiangqiLevelId
  onLevel: (id: XiangqiLevelId) => void
  onOpening: (id: XiangqiOpeningId) => void
  onSide: (side: XiangqiSide) => void
  adviceOn: boolean
  onAdvice: (next: boolean) => void
  onStart?: () => void
}) {
  const botSide: XiangqiSide = side === 'red' ? 'black' : 'red'
  const item = (id: string, name: string, first: string) => (
    <button
      key={id}
      type="button"
      aria-pressed={opening === id}
      className="game-xq-opening-item"
      onClick={() => onOpening(id)}
    >
      <span>{name}</span>
      <small>{first}</small>
    </button>
  )
  const classic = XIANGQI_OPENINGS.filter((o) => !o.trick)
  const tricks = XIANGQI_OPENINGS.filter((o) => o.trick && xiangqiTrickPlayerSide(o.id) === side)
  return (
    <div className={`game-xq-opening${onStart ? ' is-popover' : ''}`} ref={onStart ? fitOpeningPopover : undefined}>
      <p className="game-xq-opening-hint" id="xq-side">
        我方先后手
      </p>
      <div className="game-xq-side-list" role="group" aria-labelledby="xq-side">
        {(['red', 'black'] as const).map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={side === s}
            className={`game-xq-opening-item game-xq-side-item is-${s}`}
            onClick={() => onSide(s)}
          >
            <span>我执{s === 'red' ? '红 · 先手' : '黑 · 后手'}</span>
            <small>电脑执{s === 'red' ? '黑后走' : '红先走'}</small>
          </button>
        ))}
      </div>
      <p className="game-xq-opening-hint" id="xq-bot-level">
        电脑难度
      </p>
      <div className="game-xq-level-list" role="group" aria-labelledby="xq-bot-level">
        {XIANGQI_LEVELS.map((l) => (
          <button
            key={l.id}
            type="button"
            aria-pressed={level === l.id}
            className="game-xq-opening-item"
            onClick={() => onLevel(l.id)}
          >
            <span>{l.name}</span>
            <small>{l.hint}</small>
          </button>
        ))}
      </div>
      <XiangqiAdviceSetup adviceOn={adviceOn} onAdvice={onAdvice} />
      <p className="game-xq-opening-hint" id="xq-bot-opening">
        电脑开局（{sideLabel(botSide)}）
      </p>
      <div className="game-xq-opening-group" role="group" aria-labelledby="xq-bot-opening">
        <div role="group" aria-labelledby="xq-classic-opening">
          <p className="game-xq-opening-hint game-xq-sub-hint" id="xq-classic-opening">
            <b>正统开局</b>
          </p>
          <div className="game-xq-opening-list">
            {item('random', '随机', '每局换一种')}
            {classic.map((o) => item(o.id, o.name, xiangqiOpeningFirst(o.id, botSide)))}
          </div>
        </div>
        <div role="group" aria-labelledby="xq-trick-opening">
          <p className="game-xq-opening-hint game-xq-sub-hint game-xq-trick-hint" id="xq-trick-opening">
            <b>飞刀开局</b> 电脑飞刀开局，正着不利
          </p>
          <div className="game-xq-opening-list is-trick">
            {tricks.map((o) => item(o.id, o.name, xiangqiOpeningFirst(o.id, botSide)))}
          </div>
        </div>
      </div>
      {onStart ? (
        <button type="button" className="game-btn game-btn-sm game-xq-setup-start" onClick={onStart}>
          按此设置开新局
        </button>
      ) : null}
    </div>
  )
}

function XiangqiSettle({
  iWon,
  winnerName,
  loserName,
  winnerSide,
  endReason,
  mateName,
}: {
  iWon: boolean
  winnerName: string
  loserName: string
  winnerSide: XiangqiSide
  endReason: EndReason
  mateName: string
}) {
  const side = sideLabel(winnerSide)
  const foul = endReason === 'longCheck' ? '长将违例' : endReason === 'longChase' ? '长捉违例' : ''
  const title = foul
    ? foul
    : endReason === 'resign'
        ? iWon
          ? '对手认输'
          : '中盘认输'
        : endReason === 'stalemate'
          ? '困毙'
          : mateName
  const hint = foul
    ? iWon
      ? `${loserName}不变着，这盘归你`
      : `你一直不变着，${winnerName}获胜`
    : endReason === 'resign'
        ? iWon
          ? `${loserName}认输，这盘归你`
          : `你认输了，${winnerName}获胜`
        : endReason === 'stalemate'
          ? iWon
            ? `${side}困毙对方，这盘归你`
            : `${winnerName}的${side}困毙了你`
          : iWon
            ? `${side}将死对方，这盘归你`
            : `${winnerName}的${side}将死了你`

  return (
    <div
      className={`game-gomoku-settle is-${iWon ? 'win' : 'lose'}`}
      role="status"
    >
      <p className="game-gomoku-settle-eyebrow">{iWon ? '本局告捷' : '本局落幕'}</p>
      <p className="game-gomoku-settle-title">{title}</p>
      <p className="game-gomoku-settle-hint">{hint}</p>
    </div>
  )
}
