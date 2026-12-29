import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { EnterRoomGate } from '../../components/EnterRoomGate'
import { GameShell } from '../../components/GameShell'
import { RoomBanner } from '../../components/PeerLobby'
import { RematchConsentBar } from '../../components/RematchConsentBar'
import { SpectatorBanner } from '../../components/SpectatorBanner'
import { aboutLabel, type NoteAbout } from '../../lib/notes'
import { getHubNavEpoch } from '../../lib/hubNav'
import {
  applyPeerHelloIdentity,
  createPeerAwayHandlers,
  requirePeerOpenForAsk,
  requirePeerOpenForSync,
} from '../../lib/gameSession'
import { PEER_REMATCH_REJECTED_MSG, PEER_CLOSED_MSG } from '../../lib/peerConfig'
import { usePeerRoom } from '../../lib/PeerRoomContext'
import { type RoomHandlers, type RoomSession } from '../../lib/peerRoom'
import { peerRoomMeta, useFlushPeerRoomOnLeave } from '../../lib/peerRoomSave'
import {
  isLegacyRematchWire,
  isRematchWire,
  useRematchConsent,
} from '../../lib/rematchConsent'
import { usePeerGameSession } from '../../lib/usePeerGameSession'
import { usePeerSessionGuard } from '../../lib/usePeerSessionGuard'
import {
  checkTwentyFourExpr,
  dealTwentyFour,
  formatTwentyFourRank,
  formatTwentyFourValue,
  isTwentyFourCards,
  isTwentyFourDifficulty,
  isTwentyFourFaceTile,
  isTwentyFourValue,
  isTwentyFourWinScore,
  listTwentyFourCombos,
  pickTwentyFourFinishCombo,
  presentTwentyFourExpr,
  TWENTY_FOUR_TILE_H,
  TWENTY_FOUR_TILE_W,
  TWENTY_FOUR_WIN,
  twentyFourSuitColor,
  twentyFourTileOverlapRatio,
  twentyFourTilesFromCards,
  type TwentyFourCombo,
  type TwentyFourDifficulty,
  type TwentyFourTile,
} from '../../lib/twentyFour'

const RULE =
  '四张扑克牌拖到一起叠上，选出能算出的数字，重复到得到 24。A 算 1，J 算 11，Q 算 12，K 算 13。先算出 24 的人拿下这一题，先到 7 分赢。'

type Phase = 'lobby' | 'wait' | 'play' | 'done'
type Stage = 'play' | 'reveal' | 'done'
type Score = Record<NoteAbout, number>

type PlacedTile = TwentyFourTile & { x: number; y: number }

type ReadyNext = Record<NoteAbout, boolean>

type SyncMsg = {
  type: 'sync'
  seq: number
  cards: [number, number, number, number]
  solution: string
  round: number
  her: number
  me: number
  stage: Stage
  winner: NoteAbout | null
  winExpr: string
  readyNext?: ReadyNext
  difficulty?: TwentyFourDifficulty
}

type Msg =
  | { type: 'hello'; who: NoteAbout }
  | { type: 'ready' }
  | { type: 'need-sync' }
  | { type: 'setup'; difficulty: TwentyFourDifficulty }
  | SyncMsg
  | { type: 'solved'; seq: number; round: number; expr: string }
  | { type: 'ready-next'; who: NoteAbout }

const DIFFICULTY_LABEL: Record<TwentyFourDifficulty, string> = {
  normal: '普通',
  hard: '困难',
}

const ZERO: Score = { her: 0, me: 0 }
const ZERO_READY: ReadyNext = { her: false, me: false }
const TILE_W = TWENTY_FOUR_TILE_W
const TILE_H = TWENTY_FOUR_TILE_H

function isAbout(value: unknown): value is NoteAbout {
  return value === 'her' || value === 'me'
}

function readScore(her: unknown, me: unknown): Score | null {
  if (
    typeof her !== 'number' ||
    typeof me !== 'number' ||
    !Number.isInteger(her) ||
    !Number.isInteger(me) ||
    her < 0 ||
    me < 0 ||
    her > 20 ||
    me > 20
  ) {
    return null
  }
  return { her, me }
}

function isSync(raw: Msg): raw is SyncMsg {
  if (raw.type !== 'sync') return false
  const msg = raw as SyncMsg
  if (!Number.isInteger(msg.seq) || msg.seq < 1) return false
  if (!isTwentyFourCards(msg.cards)) return false
  if (typeof msg.solution !== 'string' || msg.solution.length > 80) return false
  if (!Number.isInteger(msg.round) || msg.round < 1 || msg.round > 40) return false
  if (!readScore(msg.her, msg.me)) return false
  if (msg.stage !== 'play' && msg.stage !== 'reveal' && msg.stage !== 'done') {
    return false
  }
  if (msg.winner != null && !isAbout(msg.winner)) return false
  if (typeof msg.winExpr !== 'string' || msg.winExpr.length > 80) return false
  if (msg.readyNext != null && !readReadyNext(msg.readyNext)) return false
  if (msg.difficulty != null && !isTwentyFourDifficulty(msg.difficulty)) return false
  return true
}

function readReadyNext(raw: unknown): ReadyNext | null {
  if (!raw || typeof raw !== 'object') return null
  const rec = raw as { her?: unknown; me?: unknown }
  if (typeof rec.her !== 'boolean' || typeof rec.me !== 'boolean') return null
  return { her: rec.her, me: rec.me }
}

function inferReadyNext(raw: unknown): ReadyNext {
  return readReadyNext(raw) ?? { ...ZERO_READY }
}

function scatterTiles(cards: readonly number[]): PlacedTile[] {
  const spots = [
    { x: 18, y: 22 },
    { x: 58, y: 16 },
    { x: 22, y: 58 },
    { x: 62, y: 54 },
  ]
  return twentyFourTilesFromCards(cards).map((tile, i) => ({
    ...tile,
    x: (spots[i]?.x ?? 30) + Math.round(Math.random() * 8 - 4),
    y: (spots[i]?.y ?? 30) + Math.round(Math.random() * 8 - 4),
  }))
}

function TwentyFourTileFace({ tile }: { tile: PlacedTile }) {
  if (isTwentyFourFaceTile(tile) && tile.suit) {
    const rank = formatTwentyFourRank(tile.n)
    const red = twentyFourSuitColor(tile.suit) === 'red'
    return (
      <span className={red ? 'tf-card is-red' : 'tf-card is-black'}>
        <span className="tf-card-corner is-tl">
          <span className={rank === '10' ? 'tf-card-rank is-wide' : 'tf-card-rank'}>
            {rank}
          </span>
          <span className="tf-card-suit">{tile.suit}</span>
        </span>
        <span className="tf-card-pip">
          {tile.n >= 11 || tile.n === 1 ? rank : tile.suit}
        </span>
        <span className="tf-card-corner is-br">
          <span className={rank === '10' ? 'tf-card-rank is-wide' : 'tf-card-rank'}>
            {rank}
          </span>
          <span className="tf-card-suit">{tile.suit}</span>
        </span>
      </span>
    )
  }
  const value = formatTwentyFourValue(tile.n, tile.d)
  const wide = value.length >= 3
  const showExpr = tile.expr !== String(tile.n) || tile.d !== 1
  return (
    <span className="tf-card is-black">
      <span className="tf-card-corner is-tl">
        <span className={wide ? 'tf-card-rank is-wide' : 'tf-card-rank'}>
          {value}
        </span>
      </span>
      <span
        className={[
          'tf-card-pip',
          'is-result',
          wide ? 'is-wide' : '',
          showExpr ? 'has-expr' : '',
        ]
          .filter(Boolean)
          .join(' ')}
      >
        {value}
      </span>
      {showExpr ? (
        <span className="tf-tile-expr">
          {presentTwentyFourExpr(tile.expr)}
        </span>
      ) : null}
      <span className="tf-card-corner is-br">
        <span className={wide ? 'tf-card-rank is-wide' : 'tf-card-rank'}>
          {value}
        </span>
      </span>
    </span>
  )
}

function overlapRatio(
  a: { x: number; y: number },
  b: { x: number; y: number },
  boardW: number,
  boardH: number,
) {
  return twentyFourTileOverlapRatio(a, b, boardW, boardH, TILE_W, TILE_H)
}

export function TwentyFourPage() {
  const navigate = useNavigate()
  const room = usePeerRoom()
  const spectating = !!room.isSpectator
  const [phase, setPhase] = useState<Phase>('lobby')
  const [who, setWho] = useState<NoteAbout>('her')
  const [peerWho, setPeerWho] = useState<NoteAbout | null>(null)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [isHost, setIsHost] = useState(false)
  const [peerReady, setPeerReady] = useState(false)
  const [awaitNew, setAwaitNew] = useState(false)
  const [score, setScore] = useState<Score>(ZERO)
  const [round, setRound] = useState(0)
  const [cards, setCards] = useState<[number, number, number, number] | null>(null)
  const [stage, setStage] = useState<Stage>('play')
  const [winner, setWinner] = useState<NoteAbout | null>(null)
  const [winExpr, setWinExpr] = useState('')
  const [solution, setSolution] = useState('')
  const [tiles, setTiles] = useState<PlacedTile[]>([])
  const [history, setHistory] = useState<PlacedTile[][]>([])
  const [combo, setCombo] = useState<{
    a: string
    b: string
    options: TwentyFourCombo[]
  } | null>(null)
  const [myExpr, setMyExpr] = useState('')
  const [waitingHost, setWaitingHost] = useState(false)
  const [readyNext, setReadyNext] = useState<ReadyNext>(ZERO_READY)
  const [difficulty, setDifficulty] = useState<TwentyFourDifficulty>('normal')

  const sessionRef = useRef<RoomSession | null>(null)
  const whoRef = useRef(who)
  const peerWhoRef = useRef<NoteAbout | null>(null)
  const codeRef = useRef('')
  const isHostRef = useRef(false)
  const phaseRef = useRef<Phase>('lobby')
  const scoreRef = useRef<Score>(ZERO)
  const roundRef = useRef(0)
  const cardsRef = useRef<[number, number, number, number] | null>(null)
  const stageRef = useRef<Stage>('play')
  const seqRef = useRef(0)
  const solutionRef = useRef('')
  const winnerRef = useRef<NoteAbout | null>(null)
  const winExprRef = useRef('')
  const pendingSyncRef = useRef<SyncMsg | null>(null)
  const myExprRef = useRef('')
  const readyNextRef = useRef<ReadyNext>(ZERO_READY)
  const difficultyRef = useRef<TwentyFourDifficulty>('normal')
  const tileSeq = useRef(0)
  const boardRef = useRef<HTMLDivElement | null>(null)
  const tilesRef = useRef<PlacedTile[]>([])
  const dragRef = useRef<{
    id: string
    dx: number
    dy: number
    moved: boolean
  } | null>(null)
  const dragMoveRef = useRef<(e: PointerEvent) => void>(() => {})
  const dragUpRef = useRef<() => void>(() => {})
  const spectatingRef = useRef(spectating)

  whoRef.current = who
  peerWhoRef.current = peerWho
  codeRef.current = code
  isHostRef.current = isHost
  phaseRef.current = phase
  scoreRef.current = score
  roundRef.current = round
  cardsRef.current = cards
  stageRef.current = stage
  myExprRef.current = myExpr
  spectatingRef.current = spectating
  tilesRef.current = tiles
  readyNextRef.current = readyNext
  difficultyRef.current = difficulty

  const leavingHubRef = useRef(false)

  const rematchOnAgreedRef = useRef(() => {})
  const rematch = useRematchConsent({
    sendReliable: (msg) => sessionRef.current?.sendReliable(msg),
    onAgreed: () => rematchOnAgreedRef.current(),
    isConnected: () => !!sessionRef.current?.conn?.open,
  })

  const sessionApiRef = useRef({
    makeHandlers: (): RoomHandlers => ({ onData: () => {} }),
    afterBind: (_info: {
      session: RoomSession
      role: 'host' | 'joiner'
      source: string
    }) => {},
    onRoomOpen: () => {},
    onFailLobby: () => {},
  })

  const peer = usePeerGameSession({
    game: 'twentyfour',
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
    onFailLobby: () => sessionApiRef.current.onFailLobby(),
    supportsSolo: true,
    joinErrorSuffix: '。确认对方仍在房间页，或让对方重新开房',
  })

  usePeerSessionGuard(sessionRef, () => true)

  useFlushPeerRoomOnLeave(phase !== 'lobby' && !!code, () => {
    if (!code) return null
    return peerRoomMeta({
      game: 'twentyfour',
      code,
      role: isHost ? 'host' : 'joiner',
      who: whoRef.current,
    })
  })

  function hello() {
    sessionRef.current?.sendReliable({ type: 'hello', who: whoRef.current })
  }

  function snapshot(): SyncMsg | null {
    const curCards = cardsRef.current
    if (!curCards || seqRef.current < 1) return null
    return {
      type: 'sync',
      seq: seqRef.current,
      cards: curCards,
      solution: solutionRef.current,
      round: roundRef.current,
      her: scoreRef.current.her,
      me: scoreRef.current.me,
      stage: stageRef.current,
      winner: winnerRef.current,
      winExpr: winExprRef.current,
      readyNext: { ...readyNextRef.current },
      difficulty: difficultyRef.current,
    }
  }

  function sendSync() {
    const msg = pendingSyncRef.current ?? snapshot()
    if (!msg || !sessionRef.current?.isHost) return
    pendingSyncRef.current = msg
    sessionRef.current.sendReliable(msg)
  }

  function resetBoard(nextCards: [number, number, number, number]) {
    tileSeq.current = 0
    setTiles(scatterTiles(nextCards))
    setHistory([])
    setCombo(null)
    setMyExpr('')
    myExprRef.current = ''
    setWaitingHost(false)
    readyNextRef.current = { ...ZERO_READY }
    setReadyNext({ ...ZERO_READY })
  }

  function applySync(msg: SyncMsg) {
    if (msg.seq < seqRef.current) return
    const freshRound = msg.seq !== seqRef.current || msg.round !== roundRef.current
    seqRef.current = msg.seq
    cardsRef.current = msg.cards
    solutionRef.current = msg.solution
    roundRef.current = msg.round
    stageRef.current = msg.stage
    winnerRef.current = msg.winner
    winExprRef.current = msg.winExpr
    if (isTwentyFourDifficulty(msg.difficulty)) {
      difficultyRef.current = msg.difficulty
      setDifficulty(msg.difficulty)
    }
    const nextReady =
      msg.stage === 'reveal' ? inferReadyNext(msg.readyNext) : { ...ZERO_READY }
    readyNextRef.current = nextReady
    const nextScore = { her: msg.her, me: msg.me }
    scoreRef.current = nextScore
    setCards(msg.cards)
    setSolution(msg.solution)
    setRound(msg.round)
    setStage(msg.stage)
    setWinner(msg.winner)
    setWinExpr(msg.winExpr)
    setReadyNext(nextReady)
    setScore(nextScore)
    setAwaitNew(false)
    if (msg.stage !== 'play') setCombo(null)
    if (freshRound && msg.stage === 'play') resetBoard(msg.cards)
    if (msg.stage === 'done' || isTwentyFourWinScore(msg.her, msg.me)) {
      setPhase('done')
      phaseRef.current = 'done'
      return
    }
    setPhase('play')
    phaseRef.current = 'play'
  }

  function sendSetup() {
    if (!sessionRef.current?.isHost) return
    sessionRef.current.sendReliable({
      type: 'setup',
      difficulty: difficultyRef.current,
    })
  }

  function chooseDifficulty(next: TwentyFourDifficulty) {
    if (!isHostRef.current || cardsRef.current) return
    difficultyRef.current = next
    setDifficulty(next)
    sendSetup()
  }

  function dealRound(nextRound: number, nextScore: Score) {
    const deal = dealTwentyFour(Math.random, difficultyRef.current)
    seqRef.current += 1
    const msg: SyncMsg = {
      type: 'sync',
      seq: seqRef.current,
      cards: deal.cards,
      solution: deal.solution,
      round: nextRound,
      her: nextScore.her,
      me: nextScore.me,
      stage: 'play',
      winner: null,
      winExpr: '',
      readyNext: { ...ZERO_READY },
      difficulty: difficultyRef.current,
    }
    pendingSyncRef.current = msg
    applySync(msg)
    sendSync()
  }

  function hostEnsureDealIfReady() {
    if (!isHostRef.current) return
    if (stageRef.current !== 'reveal') return
    if (isTwentyFourWinScore(scoreRef.current.her, scoreRef.current.me)) return
    if (!readyNextRef.current.her || !readyNextRef.current.me) return
    dealRound(roundRef.current + 1, scoreRef.current)
  }

  function hostReadyNext(whoReady: NoteAbout) {
    if (!isHostRef.current) return
    if (stageRef.current !== 'reveal') return
    if (isTwentyFourWinScore(scoreRef.current.her, scoreRef.current.me)) return
    if (readyNextRef.current[whoReady]) {
      hostEnsureDealIfReady()
      return
    }
    const nextReady = { ...readyNextRef.current, [whoReady]: true }
    readyNextRef.current = nextReady
    setReadyNext(nextReady)
    seqRef.current += 1
    const snap = snapshot()
    if (snap) pendingSyncRef.current = snap
    sendSync()
    hostEnsureDealIfReady()
  }

  function finishRound(nextWinner: NoteAbout, expr: string) {
    if (!isHostRef.current) return
    if (stageRef.current !== 'play') return
    const nextScore = { ...scoreRef.current }
    nextScore[nextWinner] += 1
    const done = isTwentyFourWinScore(nextScore.her, nextScore.me)
    seqRef.current += 1
    const msg: SyncMsg = {
      type: 'sync',
      seq: seqRef.current,
      cards: cardsRef.current!,
      solution: solutionRef.current,
      round: roundRef.current,
      her: nextScore.her,
      me: nextScore.me,
      stage: done ? 'done' : 'reveal',
      winner: nextWinner,
      winExpr: expr,
      readyNext: { ...ZERO_READY },
      difficulty: difficultyRef.current,
    }
    pendingSyncRef.current = msg
    applySync(msg)
    sendSync()
  }

  function onRoomOpen() {
    setError('')
    hello()
    if (!sessionRef.current?.isHost) {
      sessionRef.current?.sendReliable({ type: 'ready' })
      sessionRef.current?.sendReliable({ type: 'need-sync' })
      return
    }
    sendSync()
    sendSetup()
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
      applyPeerHelloIdentity({
        peerWho: msg.who,
        isHost: !!sessionRef.current?.isHost,
        whoRef,
        setWho,
        setPeerWho,
        sendHello: () => hello(),
      })
      if (!sessionRef.current?.isHost) {
        sessionRef.current?.sendReliable({ type: 'ready' })
      } else {
        sendSync()
        sendSetup()
      }
      return
    }
    if (msg.type === 'ready') {
      if (sessionRef.current?.isHost) {
        setPeerReady(true)
        sendSync()
        sendSetup()
      }
      return
    }
    if (msg.type === 'need-sync') {
      if (sessionRef.current?.isHost) {
        sendSync()
        sendSetup()
      }
      return
    }
    if (msg.type === 'setup') {
      if (sessionRef.current?.isHost) return
      if (!isTwentyFourDifficulty(msg.difficulty)) return
      if (cardsRef.current) return
      difficultyRef.current = msg.difficulty
      setDifficulty(msg.difficulty)
      return
    }
    if (msg.type === 'sync') {
      if (!isSync(msg)) return
      const wasReady = readyNextRef.current[whoRef.current]
      applySync(msg)
      if (
        wasReady &&
        msg.stage === 'reveal' &&
        !inferReadyNext(msg.readyNext)[whoRef.current]
      ) {
        const me = whoRef.current
        const restored = { ...readyNextRef.current, [me]: true }
        readyNextRef.current = restored
        setReadyNext(restored)
        sessionRef.current?.sendReliable({ type: 'ready-next', who: me })
      }
      return
    }
    if (msg.type === 'ready-next') {
      if (!sessionRef.current?.isHost) return
      if (!isAbout(msg.who)) return
      hostReadyNext(msg.who)
      hostEnsureDealIfReady()
      return
    }
    if (msg.type === 'solved') {
      if (!sessionRef.current?.isHost) return
      if (msg.seq !== seqRef.current || msg.round !== roundRef.current) return
      if (stageRef.current !== 'play') return
      const curCards = cardsRef.current
      if (!curCards || !checkTwentyFourExpr(curCards, msg.expr)) return
      const solver = peerWhoRef.current
      if (!solver) return
      finishRound(solver, msg.expr)
      return
    }
  }

  function startMatch() {
    if (!isHost || busy || !peerReady || cards) return
    setBusy(true)
    setError('')
    try {
      hello()
      dealRound(1, ZERO)
    } finally {
      setBusy(false)
    }
  }

  function playAgain() {
    if (!isHostRef.current || busy) return
    const session = sessionRef.current ?? room.session
    if (session && !sessionRef.current) sessionRef.current = session
    if (!session?.conn?.open) {
      setError('连接断了，没法再来一局')
      return
    }
    const epoch = getHubNavEpoch()
    if (epoch !== getHubNavEpoch()) {
      setError('对方已回大厅')
      return
    }
    setBusy(true)
    setError('')
    try {
      hello()
      dealRound(1, ZERO)
    } finally {
      setBusy(false)
    }
  }

  rematchOnAgreedRef.current = () => {
    setError('')
    if (!isHostRef.current) {
      if (phaseRef.current === 'done') setAwaitNew(true)
      return
    }
    playAgain()
  }

  function askRestart() {
    if (!requirePeerOpenForAsk(() => !!sessionRef.current?.conn?.open, setError)) return
    rematch.askRestart()
  }

  function syncState(): boolean {
    if (!requirePeerOpenForSync(() => !!sessionRef.current?.conn?.open, setError)) {
      return false
    }
    hello()
    if (sessionRef.current?.isHost) {
      sendSync()
      sendSetup()
    } else {
      sessionRef.current?.sendReliable({ type: 'ready' })
      sessionRef.current?.sendReliable({ type: 'need-sync' })
    }
    if (myExprRef.current) {
      sessionRef.current?.sendReliable({
        type: 'solved',
        seq: seqRef.current,
        round: roundRef.current,
        expr: myExprRef.current,
      })
    }
    if (stageRef.current === 'reveal' && readyNextRef.current[whoRef.current]) {
      if (sessionRef.current?.isHost) {
        hostEnsureDealIfReady()
      } else {
        sessionRef.current?.sendReliable({
          type: 'ready-next',
          who: whoRef.current,
        })
      }
    }
    return true
  }

  useEffect(() => {
    if (isHost || phase !== 'wait' || cards) return
    const tick = () => {
      sessionRef.current?.sendReliable({ type: 'ready' })
      sessionRef.current?.sendReliable({ type: 'need-sync' })
      hello()
    }
    tick()
    const id = window.setInterval(tick, 1600)
    return () => window.clearInterval(id)
  }, [isHost, phase, cards])

  const readyWaiting =
    !spectating &&
    phase === 'play' &&
    stage === 'reveal' &&
    !!readyNext[who]

  useEffect(() => {
    if (!readyWaiting) return
    const nudge = () => {
      const session = sessionRef.current
      if (!session?.conn?.open) return
      if (session.isHost) {
        hostEnsureDealIfReady()
        return
      }
      session.sendReliable({ type: 'need-sync' })
      session.sendReliable({ type: 'ready-next', who: whoRef.current })
    }
    nudge()
    const timer = window.setInterval(nudge, 2000)
    return () => window.clearInterval(timer)
  }, [readyWaiting])

  function twentyFourHandlers(): RoomHandlers {
    return {
      onData,
      onOpen: onRoomOpen,
      ...createPeerAwayHandlers({
        setError,
        getSession: () => sessionRef.current,
        closedMsg: PEER_CLOSED_MSG,
        onWake: () => {
          onRoomOpen()
        },
      }),
    }
  }

  sessionApiRef.current = {
    makeHandlers: () => twentyFourHandlers(),
    afterBind: (info) => {
      if (info.role === 'host') setPeerReady(false)
      setPhase(cardsRef.current ? 'play' : 'wait')
    },
    onRoomOpen,
    onFailLobby: () => setPhase('lobby'),
  }

  function goHub() {
    void peer.leave()
  }

  function readyForNext() {
    if (spectatingRef.current) return
    if (stageRef.current !== 'reveal') return
    if (phaseRef.current === 'done') return
    if (readyNextRef.current[whoRef.current]) return
    const me = whoRef.current
    if (isHostRef.current) {
      hostReadyNext(me)
      return
    }
    const optimistic = { ...readyNextRef.current, [me]: true }
    readyNextRef.current = optimistic
    setReadyNext(optimistic)
    sessionRef.current?.sendReliable({ type: 'ready-next', who: me })
  }

  function submitSolve(expr: string) {
    if (spectatingRef.current) return
    if (stageRef.current !== 'play' || myExprRef.current) return
    const curCards = cardsRef.current
    if (!curCards || !checkTwentyFourExpr(curCards, expr)) return
    setMyExpr(expr)
    myExprRef.current = expr
    setWaitingHost(true)
    if (isHostRef.current) {
      finishRound(whoRef.current, expr)
      return
    }
    sessionRef.current?.sendReliable({
      type: 'solved',
      seq: seqRef.current,
      round: roundRef.current,
      expr,
    })
  }

  function boardSize() {
    const box = boardRef.current?.getBoundingClientRect()
    return { w: box?.width ?? 320, h: box?.height ?? 360 }
  }

  function moveDraggedTile(clientX: number, clientY: number) {
    const drag = dragRef.current
    const board = boardRef.current
    if (!drag || !board) return
    const rect = board.getBoundingClientRect()
    const px = ((clientX - rect.left) / rect.width) * 100
    const py = ((clientY - rect.top) / rect.height) * 100
    const { w, h } = boardSize()
    const maxX = Math.max(0, 100 - (TILE_W / w) * 100)
    const maxY = Math.max(0, 100 - (TILE_H / h) * 100)
    const x = Math.min(maxX, Math.max(0, px - drag.dx))
    const y = Math.min(maxY, Math.max(0, py - drag.dy))
    drag.moved = true
    const next = tilesRef.current.map((tile) =>
      tile.id === drag.id ? { ...tile, x, y } : tile,
    )
    tilesRef.current = next
    setTiles(next)
  }

  function finishDrag() {
    const drag = dragRef.current
    dragRef.current = null
    window.removeEventListener('pointermove', dragMoveRef.current)
    window.removeEventListener('pointerup', dragUpRef.current)
    window.removeEventListener('pointercancel', dragUpRef.current)
    if (!drag || !drag.moved) return
    const moving = tilesRef.current.find((t) => t.id === drag.id)
    if (!moving) return
    const { w, h } = boardSize()
    let best: PlacedTile | null = null
    let bestRatio = 0.22
    for (const tile of tilesRef.current) {
      if (tile.id === moving.id) continue
      const ratio = overlapRatio(moving, tile, w, h)
      if (ratio > bestRatio) {
        best = tile
        bestRatio = ratio
      }
    }
    if (!best) return
    if (
      spectatingRef.current ||
      stageRef.current !== 'play' ||
      myExprRef.current
    ) {
      return
    }
    tileSeq.current += 1
    const options = listTwentyFourCombos(moving, best, `m${tileSeq.current}`)
    if (options.length === 0) return
    const finish = pickTwentyFourFinishCombo(tilesRef.current.length, options)
    if (finish) {
      applyStackedCombo(finish, moving, best)
      return
    }
    setCombo({ a: moving.id, b: best.id, options })
  }

  dragMoveRef.current = (e: PointerEvent) => {
    moveDraggedTile(e.clientX, e.clientY)
  }
  dragUpRef.current = () => {
    finishDrag()
  }

  function onTilePointerDown(e: ReactPointerEvent<HTMLButtonElement>, id: string) {
    if (spectating || stage !== 'play' || myExpr) return
    if (combo) setCombo(null)
    const tile = tilesRef.current.find((t) => t.id === id)
    const board = boardRef.current
    if (!tile || !board) return
    e.preventDefault()
    const rect = board.getBoundingClientRect()
    const px = ((e.clientX - rect.left) / rect.width) * 100
    const py = ((e.clientY - rect.top) / rect.height) * 100
    dragRef.current = { id, dx: px - tile.x, dy: py - tile.y, moved: false }
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      /* 部分环境不支持 capture，改走 window 监听 */
    }
    window.addEventListener('pointermove', dragMoveRef.current)
    window.addEventListener('pointerup', dragUpRef.current)
    window.addEventListener('pointercancel', dragUpRef.current)
  }

  function applyStackedCombo(
    choice: TwentyFourCombo,
    a: PlacedTile,
    b: PlacedTile,
  ) {
    const nextTile: PlacedTile = {
      ...choice.tile,
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2,
    }
    const current = tilesRef.current
    setHistory((prev) => [...prev, current])
    const next = [
      ...current.filter((t) => t.id !== a.id && t.id !== b.id),
      nextTile,
    ]
    tilesRef.current = next
    setTiles(next)
    setCombo(null)
    if (next.length === 1 && isTwentyFourValue(nextTile.n, nextTile.d)) {
      submitSolve(nextTile.expr)
    }
  }

  function pickCombo(choice: TwentyFourCombo) {
    if (!combo) return
    const a = tiles.find((t) => t.id === combo.a)
    const b = tiles.find((t) => t.id === combo.b)
    if (!a || !b) {
      setCombo(null)
      return
    }
    applyStackedCombo(choice, a, b)
  }

  function undo() {
    if (stage !== 'play' || myExpr || history.length === 0) return
    const prev = history[history.length - 1]!
    setHistory((cur) => cur.slice(0, -1))
    setTiles(prev)
    setCombo(null)
  }

  function resetTiles() {
    if (!cards || stage !== 'play' || myExpr) return
    resetBoard(cards)
  }

  const inMatch = phase === 'play' || phase === 'done'
  const peerName = peerWho ? aboutLabel(peerWho) : '对方'
  const locked = spectating || stage !== 'play' || !!myExpr
  const lastTile = tiles.length === 1 ? tiles[0] : null
  const missTwenty =
    !!lastTile && !isTwentyFourValue(lastTile.n, lastTile.d) && stage === 'play'
  const oppReady = peerWho ? readyNext[peerWho] : false
  const myReady = readyNext[who]

  return (
    <GameShell
      title="24点"
      blurb={RULE}
      compact={inMatch}
      keepTip
      onBackToHub={phase === 'lobby' ? undefined : () => void goHub()}
      backBusy={busy}
      onSyncState={phase !== 'lobby' ? syncState : undefined}
    >
      {phase === 'lobby' ? (
        <EnterRoomGate
          busy={busy}
          status={busy ? '正在回到房间…' : undefined}
          error={busy ? undefined : error}
          onRetry={peer.resumeSavedRef.current ? () => peer.retryResume() : undefined}
        />
      ) : null}

      {phase === 'wait' && !cards ? (
        <>
          {spectating ? <SpectatorBanner detail="等他们开局" /> : null}
          <RoomBanner
            code={code}
            detail={
              peerWho
                ? `${aboutLabel(who)} vs ${aboutLabel(peerWho)}`
                : `四张牌 · 先到 ${TWENTY_FOUR_WIN} 分`
            }
          />
          <div className="tf-diff">
            <div className="wall-filter" role="tablist" aria-label="难度">
              {(['normal', 'hard'] as const).map((id) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={difficulty === id}
                  className={difficulty === id ? 'is-on' : ''}
                  disabled={!isHost || spectating || busy || !!cards}
                  onClick={() => chooseDifficulty(id)}
                >
                  {DIFFICULTY_LABEL[id]}
                </button>
              ))}
            </div>
            <p className="tf-diff-note">
              {difficulty === 'hard'
                ? '保证有解，但要用到分数，比如 5 5 5 1'
                : '随机有解题，整数也能算出来'}
            </p>
          </div>
          {!spectating && isHost ? (
            <button
              type="button"
              className="game-lobby-primary"
              disabled={busy || !peerReady}
              onClick={startMatch}
            >
              {busy ? '发牌中…' : peerReady ? '开始' : '等对方进房'}
            </button>
          ) : null}
          <p className="mt-3 text-sm text-[var(--ink-soft)]">
            {isHost
              ? peerReady
                ? '同一副牌，谁先算出 24 谁得分'
                : '等对方加入'
              : '已进房，等开房的人开始…'}
          </p>
          {error ? <p className="mt-3 text-sm text-red-700">{error}</p> : null}
        </>
      ) : null}

      {inMatch && cards ? (
        <div className="tf-match">
          {spectating ? <SpectatorBanner /> : null}
          <div className="tf-score">
            <div className="tf-score-card is-me">
              <p className="tf-score-name">{aboutLabel(who)}</p>
              <p className="tf-score-value">{score[who]}</p>
              <div className="tf-score-pips" aria-hidden>
                {Array.from({ length: TWENTY_FOUR_WIN }, (_, i) => (
                  <span
                    key={`me-${i}`}
                    className={i < score[who] ? 'tf-score-pip is-on' : 'tf-score-pip'}
                  />
                ))}
              </div>
            </div>
            <div className="tf-score-card is-peer">
              <p className="tf-score-name">{peerName}</p>
              <p className="tf-score-value">{peerWho ? score[peerWho] : 0}</p>
              <div className="tf-score-pips" aria-hidden>
                {Array.from({ length: TWENTY_FOUR_WIN }, (_, i) => (
                  <span
                    key={`peer-${i}`}
                    className={
                      i < (peerWho ? score[peerWho] : 0)
                        ? 'tf-score-pip is-on'
                        : 'tf-score-pip'
                    }
                  />
                ))}
              </div>
            </div>
          </div>
          <p className="tf-round">
            第 {round} 题 · {DIFFICULTY_LABEL[difficulty]} · 先到 {TWENTY_FOUR_WIN} 分
          </p>

          {stage === 'play' ? (
            <>
              <div
                ref={boardRef}
                className="tf-board"
                aria-label="24点牌桌"
              >
                {tiles.map((tile) => (
                  <button
                    key={tile.id}
                    type="button"
                    className={[
                      'tf-tile',
                      isTwentyFourFaceTile(tile) ? 'is-card' : 'is-result',
                      combo && (combo.a === tile.id || combo.b === tile.id)
                        ? 'is-hot'
                        : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    style={{ left: `${tile.x}%`, top: `${tile.y}%` }}
                    disabled={locked}
                    onPointerDown={(e) => onTilePointerDown(e, tile.id)}
                    aria-label={
                      isTwentyFourFaceTile(tile) && tile.suit
                        ? `${formatTwentyFourRank(tile.n)}${tile.suit}`
                        : formatTwentyFourValue(tile.n, tile.d)
                    }
                  >
                    <TwentyFourTileFace tile={tile} />
                  </button>
                ))}
              </div>
              <p className="tf-hint">
                {myExpr
                  ? waitingHost
                    ? '算出 24 了，等确认…'
                    : `${presentTwentyFourExpr(myExpr)} = 24`
                  : missTwenty
                    ? `现在是 ${formatTwentyFourValue(lastTile!.n, lastTile!.d)}，还不是 24`
                    : '把一张牌拖到另一张上，选出数字。不想叠就直接拖开'}
              </p>
              {!spectating ? (
                <div className="tf-actions">
                  <button
                    type="button"
                    className="game-btn game-btn-ghost game-btn-sm"
                    disabled={locked || history.length === 0}
                    onClick={undo}
                  >
                    撤销
                  </button>
                  <button
                    type="button"
                    className="game-btn game-btn-ghost game-btn-sm"
                    disabled={locked}
                    onClick={resetTiles}
                  >
                    重来
                  </button>
                </div>
              ) : null}
            </>
          ) : (
            <div className="tf-reveal" role="status">
              <p className="tf-reveal-kicker">本题揭晓</p>
              <p className="tf-reveal-badge">
                {winner === who ? '你先算出 24' : `${peerName}先算出 24`}
              </p>
              {winExpr ? (
                <p className="tf-reveal-expr">
                  {presentTwentyFourExpr(winExpr)} = 24
                </p>
              ) : null}
              {solution ? (
                <p className="tf-reveal-sol">
                  一种解法 {presentTwentyFourExpr(solution)}
                </p>
              ) : null}
              {phase !== 'done' ? (
                <div className="tf-ready">
                  <div className="tf-ready-status">
                    <span className={myReady ? 'tf-ready-chip is-on' : 'tf-ready-chip'}>
                      {aboutLabel(who)}
                      {myReady ? ' 已确认' : ' 未确认'}
                    </span>
                    <span className={oppReady ? 'tf-ready-chip is-on' : 'tf-ready-chip'}>
                      {peerName}
                      {oppReady ? ' 已确认' : ' 未确认'}
                    </span>
                  </div>
                  {!spectating ? (
                    <button
                      type="button"
                      className="game-btn game-btn-leaf tf-ready-btn"
                      disabled={busy || myReady}
                      onClick={readyForNext}
                    >
                      {myReady
                        ? oppReady
                          ? '发牌中…'
                          : '等对方确认'
                        : '下一把'}
                    </button>
                  ) : (
                    <p className="tf-hint">旁观中，等双方确认下一把</p>
                  )}
                </div>
              ) : null}
            </div>
          )}

          {phase === 'done' ? (
            <div className="quiz-again">
              <p className="tf-done">
                {score[who] > (peerWho ? score[peerWho] : 0)
                  ? `你先到 ${TWENTY_FOUR_WIN} 分`
                  : `${peerName}先到 ${TWENTY_FOUR_WIN} 分`}
              </p>
              {!rematch.ask && (busy || awaitNew) ? (
                <p className="text-center text-sm text-[var(--ink-soft)]">
                  {isHost ? '发牌中…' : '等对方出新题…'}
                </p>
              ) : (
                <RematchConsentBar
                  ask={rematch.ask}
                  spectating={spectating}
                  onAsk={askRestart}
                  onAccept={() => rematch.accept()}
                  onReject={() => rematch.reject()}
                />
              )}
            </div>
          ) : null}

          {error ? <p className="text-sm text-red-700">{error}</p> : null}
        </div>
      ) : null}

      {combo ? (
        <div className="tf-combo" role="dialog" aria-label="选择叠出来的数字">
          <div className="tf-combo-grid">
            {combo.options.map((opt) => (
              <button
                key={opt.key}
                type="button"
                className="tf-combo-btn"
                onClick={() => pickCombo(opt)}
              >
                {formatTwentyFourValue(opt.n, opt.d)}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </GameShell>
  )
}
