import { useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { PeerConnDebug } from '../components/PeerConnDebug'
import { PeerLobby, RoomBanner } from '../components/PeerLobby'
import { TonightPick } from '../components/TonightPick'
import { assetUrl } from '../lib/assetUrl'
import { createBotDriverForGame } from '../lib/botDrivers'
import {
  createBotRoomSession,
  isSoloPlay,
  isSoloRoomCode,
} from '../lib/botRoomSession'
import { roomGames } from '../lib/games'
import { isSoloCapableGame } from '../lib/soloGames'
import { makeHubPick, publishRoomGame } from '../lib/hubNav'
import {
  canHostPickGame,
  canResumeParkedGame,
  decideHubPick,
  hubRoomDetail,
  hubRoomStatusLine,
  hubRoomView,
  joinOfferHint,
  joinOfferLabel,
  peerWhereFromRoomProgress,
  resetHubPresenceAfterLeave,
  resolveEnterGameTarget,
  resolveHubHello,
  resolveJoinOffer,
  shouldAnnounceHostPick,
  shouldAnnounceResume,
  type PeerWhere,
} from '../lib/hubRoom'
import { otherAbout, type NoteAbout } from '../lib/notes'
import {
  friendlyPeerError,
  PEER_SELF_CLOSED_MSG,
  peerAwayMsg,
} from '../lib/peerConfig'
import { peerLog } from '../lib/peerLog'
import { usePeerRoom } from '../lib/PeerRoomContext'
import {
  adoptParkedSession,
  clearPeerHandoff,
} from '../lib/peerHandoff'
import {
  claimOrJoinPeerRoom,
  createPeerRoom,
  joinPeerRoom,
  type DisconnectSide,
} from '../lib/peerRoom'
import {
  clearPeerRoom,
  isPeerPlayGame,
  peerGamePath,
  peerGameTitle,
  peerRoomMeta,
  readPeerRoom,
  savePlayPeerRoom,
  useFlushPeerRoomOnLeave,
  type PeerPlayGameId,
} from '../lib/peerRoomSave'
import {
  resetCoupleRoomCode,
  saveCoupleRoomCode,
} from '../lib/coupleRoom'
import {
  clearSoloRoomPresence,
  setSoloRoomPresenceGame,
  startSoloRoomPresence,
  subscribeOnlineRooms,
  type OnlineRoom,
} from '../lib/peerRoomsApi'
import { gamesShareUrl, readRoomParam } from '../lib/roomLink'

type Phase = 'lobby' | 'room'

type HubMsg =
  | { type: 'hub-hello'; who: NoteAbout; seat?: 'player' | 'spectator' }
  | {
      type: 'hub-pick'
      game: PeerPlayGameId
      pickId?: number
      pull?: boolean
    }
  | { type: 'hub-peer-here'; who: NoteAbout; game?: PeerPlayGameId }

function isHubMsg(raw: unknown): raw is HubMsg {
  if (!raw || typeof raw !== 'object' || !('type' in raw)) return false
  const msg = raw as HubMsg
  if (msg.type === 'hub-hello') {
    if (msg.who !== 'her' && msg.who !== 'me') return false
    if (msg.seat != null && msg.seat !== 'player' && msg.seat !== 'spectator') {
      return false
    }
    return true
  }
  if (msg.type === 'hub-pick') return isPeerPlayGame(msg.game)
  if (msg.type === 'hub-peer-here') {
    return msg.who === 'her' || msg.who === 'me'
  }
  return false
}

function sleep(ms: number) {
  return new Promise<void>((resolve) => {
    window.setTimeout(resolve, ms)
  })
}

export function GamesPage() {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const room = usePeerRoom()
  const [phase, setPhase] = useState<Phase>('lobby')
  /** 我自己的身份；先到开房时选定，后到由房主 hello 分配 */
  const [who, setWho] = useState<NoteAbout>(room.who)
  const [peerWho, setPeerWho] = useState<NoteAbout | null>(room.peerWho)
  const [code, setCode] = useState(room.code)
  const [isHost, setIsHost] = useState(room.isHost)
  const [isSpectator, setIsSpectator] = useState(room.isSpectator)
  const [busy, setBusy] = useState(false)
  const [picking, setPicking] = useState(false)
  const [error, setError] = useState('')
  /** boot（恢复本机房间）结束后才订阅在线列表 */
  const [bootReady, setBootReady] = useState(false)
  const [onlineRooms, setOnlineRooms] = useState<OnlineRoom[]>([])
  const [linkCopied, setLinkCopied] = useState(false)
  /** 开房是否允许旁观；默认不允许 */
  const [allowSpectators, setAllowSpectators] = useState(
    () => !!readPeerRoom()?.allowSpectators,
  )
  const allowSpectatorsRef = useRef(allowSpectators)
  /** 自己从对局回大厅后，可点中间「继续游戏」回去（对方仍在那局时） */
  const [parkedGame, setParkedGame] = useState<PeerPlayGameId | null>(() => {
    const g = readPeerRoom()?.parkedGame
    return g && isPeerPlayGame(g) ? g : null
  })
  /** 对方在大厅 / 某游戏 / 未知——决定是否保留 parked、继续时要不要广播 */
  const [peerWhere, setPeerWhere] = useState<PeerWhere>(null)
  const peerWhereRef = useRef<PeerWhere>(null)
  const whoRef = useRef(who)
  const isHostRef = useRef(false)
  const isSpectatorRef = useRef(false)
  const codeRef = useRef('')
  const peerWhoRef = useRef<NoteAbout | null>(room.peerWho)
  const phaseRef = useRef<Phase>(phase)
  const pickingRef = useRef(false)
  /** handlers 在 attach 前就绑过，enterGame 必须读最新 session，不能闭包旧的 room.session */
  const sessionHoldRef = useRef(room.session)
  const enteringRef = useRef(false)
  /** 进房窗口内收到的最新 hub-pick；导航前改跟这个，避免连切丢局 */
  const pendingHubPickRef = useRef<PeerPlayGameId | null>(null)
  const bootRef = useRef(false)
  const joinAbortRef = useRef(0)
  const aliveRef = useRef(true)
  const urlRoom = readRoomParam(params.get('room'))
  const urlRoomRef = useRef(urlRoom)
  whoRef.current = who
  isHostRef.current = isHost
  isSpectatorRef.current = isSpectator
  codeRef.current = code
  peerWhoRef.current = peerWho
  peerWhereRef.current = peerWhere
  allowSpectatorsRef.current = allowSpectators
  phaseRef.current = phase
  pickingRef.current = picking
  sessionHoldRef.current = room.session
  urlRoomRef.current = urlRoom

  useEffect(() => {
    aliveRef.current = true
    // 从对局页返回会重新挂载：清掉上一轮进游戏残留，否则点其它游戏会直接 return
    enteringRef.current = false
    pickingRef.current = false
    setPicking(false)
    return () => {
      aliveRef.current = false
      joinAbortRef.current += 1
      // Peer 由 PeerRoomProvider 持有，大厅卸载不再 park/destroy
    }
  }, [])

  useFlushPeerRoomOnLeave(phase === 'room' && !!code, () => {
    if (!code) return null
    const solo = isSoloPlay({
      code,
      session: sessionHoldRef.current ?? room.session,
    })
    return peerRoomMeta({
      game: 'hub',
      code,
      role: isHost ? 'host' : 'joiner',
      who: whoRef.current,
      mode: solo ? 'solo' : 'peer',
    })
  })

  function beginSoloPresence(roomCode: string) {
    if (!/^\d{6}$/.test(roomCode)) return
    startSoloRoomPresence(roomCode, {
      allowSpectators: allowSpectatorsRef.current,
    })
  }

  useEffect(() => {
    if (bootRef.current) return
    bootRef.current = true

    const handlers = hubHandlers()
    const finishBoot = () => setBootReady(true)
    const linkRoom = readRoomParam(params.get('room'))

    // 已在 Provider 里握着连接（刚从游戏页返回）——只换回大厅回调
    // URL 房号与会话不符、或 Peer 已毁：清掉，停在大厅让用户点进
    if (room.session) {
      const live = room.session
      const dead = live.peer.destroyed
      const mismatch = !!linkRoom && live.code !== linkRoom
      if (dead || mismatch) {
        peerLog('大厅 boot：丢弃失效/不符会话', {
          dead,
          mismatch,
          code: live.code,
          linkRoom,
        })
        room.destroySession()
        sessionHoldRef.current = null
        clearPeerHandoff()
        if (mismatch) clearPeerRoom()
      } else {
        whoRef.current = room.who
        setWho(room.who)
        setCode(room.code)
        codeRef.current = room.code
        setIsHost(room.isHost)
        isHostRef.current = room.isHost
        setIsSpectator(!!room.isSpectator)
        isSpectatorRef.current = !!room.isSpectator
        room.setSpectator(!!room.isSpectator)
        setPeerWho(room.peerWho)
        peerWhoRef.current = room.peerWho
        sessionHoldRef.current = live
        setPhase('room')
        writeRoomParam(room.code)
        room.bindHandlers(handlers)
        setBusy(false)
        setError('')
        persistHub(
          isSoloPlay({ code: room.code, session: live }) ? 'solo' : 'peer',
        )
        if (isSoloPlay({ code: room.code, session: live })) {
          beginSoloPresence(room.code)
        }
        // 从拾光等回来时 context 的 peerWho 会丢；通道还在就先按对侧补上
        if (!room.peerWho && live.conn?.open) {
          const peer = otherAbout(room.who)
          peerWhoRef.current = peer
          setPeerWho(peer)
          room.setPeerWho(peer)
        }
        applyRoomActiveGame(live.activeGame, live.peers)
        if (live.conn?.open) handlers.onOpen()
        finishBoot()
        return
      }
    }

    const saved = readPeerRoom()
    // 链接房号优先：旧存档与 URL 不一致时不恢复
    if (linkRoom && saved && saved.code !== linkRoom) {
      clearPeerRoom()
      clearPeerHandoff()
      finishBoot()
      return
    }

    if (!saved) {
      finishBoot()
      return
    }

    const resume = params.get('resume') === '1'
    if (saved.game !== 'hub' && !resume) {
      finishBoot()
      return
    }

    // 人机房：本地重建 Bot，不走 PeerJS（保留开房时的房号）
    if (saved.mode === 'solo' || isSoloRoomCode(saved.code)) {
      attachSoloBot(saved.who, saved.code)
      setBusy(false)
      setError('')
      finishBoot()
      return
    }

    void (async () => {
      try {
        const live = await adoptParkedSession(
          saved.code,
          saved.role === 'host',
          handlers,
        )
        if (live) {
          if (live.peer.destroyed) {
            peerLog('大厅 boot：暂存已毁', saved.code)
            clearPeerHandoff()
            return
          }
          // 异步回来时链接房号已变：不要把旧房写进 URL
          const latestLink = urlRoomRef.current
          if (latestLink && live.code !== latestLink) {
            peerLog('大厅 boot：暂存与链接不符，释放', {
              parked: live.code,
              latestLink,
            })
            clearPeerHandoff()
            return
          }
          whoRef.current = saved.who
          setWho(saved.who)
          room.setWho(saved.who)
          setCode(saved.code)
          codeRef.current = saved.code
          setIsHost(saved.role === 'host')
          isHostRef.current = saved.role === 'host'
          applySpectator(!!live.isSpectator)
          setPhase('room')
          writeRoomParam(saved.code)
          room.attachSession(live, { who: saved.who })
          sessionHoldRef.current = live
          room.bindHandlers(handlers)
          setBusy(false)
          setError('')
          persistHub()
          // 暂存接回后 peerWho 为空：对方多半还在对局，先按对侧补上
          if (live.conn?.open) {
            const peer = otherAbout(saved.who)
            peerWhoRef.current = peer
            setPeerWho(peer)
            room.setPeerWho(peer)
          }
          applyRoomActiveGame(live.activeGame, live.peers)
          if (live.conn?.open) handlers.onOpen()
          return
        }

        if (!resume && saved.game !== 'hub') return
        // 有陈旧 hub 存档但无 resume：停在大厅，等用户点进
        if (!resume) return

        whoRef.current = saved.who
        setWho(saved.who)
        setCode(saved.code)
        codeRef.current = saved.code
        setIsHost(saved.role === 'host')
        isHostRef.current = saved.role === 'host'
        setPhase('room')
        writeRoomParam(saved.code)
        setBusy(true)
        if (saved.role === 'host') void createAsHost(saved.code)
        else void joinAsGuest(saved.code)
      } finally {
        finishBoot()
      }
    })()
  }, [params])

  // 链接里的房号只记住，不再自动钻进（去掉扫码自动进房）
  useEffect(() => {
    if (!urlRoom) return
    saveCoupleRoomCode(urlRoom)
  }, [urlRoom])

  // 大厅订阅在线房：进出由 Worker 推送，不轮询
  useEffect(() => {
    if (!bootReady || phase !== 'lobby') return
    return subscribeOnlineRooms(setOnlineRooms)
  }, [bootReady, phase])

  function writeRoomParam(roomCode: string) {
    const next = new URLSearchParams()
    next.set('room', roomCode)
    setParams(next, { replace: true })
  }

  function clearRoomParam() {
    setParams(new URLSearchParams(), { replace: true })
  }

  function isSoloHub() {
    return isSoloPlay({
      code: codeRef.current,
      session: sessionHoldRef.current ?? room.session,
    })
  }

  function persistHub(mode?: 'peer' | 'solo') {
    const roomCode = codeRef.current
    if (!roomCode) return
    const solo =
      mode === 'solo' ||
      isSoloPlay({
        code: roomCode,
        session: sessionHoldRef.current ?? room.session,
      })
    savePlayPeerRoom({
      game: 'hub',
      code: roomCode,
      role: isHostRef.current ? 'host' : 'joiner',
      who: whoRef.current,
      mode: solo ? 'solo' : 'peer',
      allowSpectators: allowSpectatorsRef.current,
    })
  }

  function clearParked(reason: string) {
    if (!parkedGame && !readPeerRoom()?.parkedGame) return
    peerLog('大厅：清除 parked', reason)
    setParkedGame(null)
    const roomCode = codeRef.current
    if (!roomCode) return
    savePlayPeerRoom({
      game: 'hub',
      code: roomCode,
      role: isHostRef.current ? 'host' : 'joiner',
      who: whoRef.current,
      mode: isSoloHub() ? 'solo' : 'peer',
      parkedGame: null,
    })
  }

  function setPeerLocation(next: PeerWhere) {
    peerWhereRef.current = next
    setPeerWhere(next)
  }

  /** 离开 / 换房前清掉对端位置与 parked，避免新空房仍显示「对方正在玩」 */
  function clearHubPresence(reason: string) {
    const cleared = resetHubPresenceAfterLeave()
    peerLog('大厅：重置对端位置', reason)
    setPeerLocation(cleared.peerWhere)
    setParkedGame(cleared.parkedGame)
  }

  function hello() {
    room.sendReliable({
      type: 'hub-hello',
      who: whoRef.current,
      seat: isSpectatorRef.current ? 'spectator' : 'player',
    } satisfies HubMsg)
  }

  function applySpectator(next: boolean) {
    isSpectatorRef.current = next
    setIsSpectator(next)
    room.setSpectator(next)
  }

  function hubHandlers(): {
    onData: (raw: unknown) => void
    onOpen: () => void
    onWake: () => void
    onDisconnect: (side?: DisconnectSide) => void
    onClose: (side?: DisconnectSide) => void
  } {
    return {
      onData,
      onOpen: onRoomOpen,
      onWake: () => {
        if (enteringRef.current) return
        hello()
      },
      onDisconnect: (side) => {
        // 选游戏进房时双方会主动拆连接，别当成掉线去闪二维码
        if (enteringRef.current) return
        // 短暂 ICE 抖动不拆 peerWho，避免大厅又闪成「等对方」
        setError(peerAwayMsg(side))
      },
      onClose: (side) => {
        if (enteringRef.current) return
        setPeerWho(null)
        room.setPeerWho(null)
        setPeerLocation(null)
        setError(side === 'self' ? PEER_SELF_CLOSED_MSG : '连接断了')
      },
    }
  }

  function markPeerPresent(peer: NoteAbout) {
    if (peerWhoRef.current === peer) return
    peerWhoRef.current = peer
    setPeerWho(peer)
    room.setPeerWho(peer)
    setError('')
  }

  function onData(raw: unknown) {
    if (!isHubMsg(raw)) {
      // 对方还在对局里点「再来一局」时，大厅不再强拉；可点「继续游戏」自己回去
      return
    }
    if (raw.type === 'hub-pick' && enteringRef.current) {
      pendingHubPickRef.current = raw.game
      peerLog('大厅：进房中，暂存 hub-pick', raw.game)
      return
    }
    if (enteringRef.current) return
    if (raw.type === 'hub-peer-here') {
      // 对方仍在对局页：补上 peerWho；进了别的游戏则清掉旧 parked
      markPeerPresent(raw.who)
      if (raw.game && isPeerPlayGame(raw.game)) {
        setPeerLocation(raw.game)
        const parkedRaw = readPeerRoom()?.parkedGame
        const parked =
          parkedRaw && isPeerPlayGame(parkedRaw) ? parkedRaw : null
        if (parked && parked !== raw.game) {
          clearParked(`对方已进${raw.game}`)
        }
      }
      return
    }
    if (raw.type === 'hub-hello') {
      setError('')
      // 对方也在大厅：旧局入口失效，之后跟房主开的新游戏
      setPeerLocation('hub')
      clearParked('双方都在大厅')
      const result = resolveHubHello(
        {
          who: whoRef.current,
          peerWho: peerWhoRef.current,
          isHost: isHostRef.current,
          isSpectator: isSpectatorRef.current,
        },
        raw,
      )
      if (result.ignore) {
        if (result.replyHello) hello()
        return
      }
      if (result.peerWho && result.peerWho !== peerWhoRef.current) {
        markPeerPresent(result.peerWho)
      }
      if (result.who !== whoRef.current) {
        whoRef.current = result.who
        setWho(result.who)
        room.setWho(result.who)
        persistHub()
      }
      if (result.replyHello) hello()
      return
    }
    if (raw.type === 'hub-pick') {
      const parkedRaw = readPeerRoom()?.parkedGame
      const parked =
        parkedRaw && isPeerPlayGame(parkedRaw) ? parkedRaw : null
      const decision = decideHubPick({
        isSpectator: isSpectatorRef.current,
        entering: enteringRef.current,
        parkedGame: parked,
        pickGame: raw.game,
        pull: !!raw.pull,
      })
      if (decision.action === 'ignore') {
        if (decision.reason === 'parked' && parked) setParkedGame(parked)
        peerLog(`大厅：忽略 hub-pick（${decision.reason}）`, raw.game)
        return
      }
      if (parked) clearParked(`跟进${raw.game}`)
      peerLog('大厅：收到 hub-pick', raw.game)
      void enterGame(raw.game, false)
    }
  }

  function onRoomOpen() {
    if (enteringRef.current) return
    setError('')
    hello()
  }

  async function createAsHost(existingCode: string) {
    const token = ++joinAbortRef.current
    setBusy(true)
    setError('')
    setPeerWho(null)
    room.setPeerWho(null)
    clearHubPresence('开新房')
    setIsHost(true)
    isHostRef.current = true
    applySpectator(false)
    setCode(existingCode)
    codeRef.current = existingCode
    setPhase('room')
    try {
      room.destroySession()
      const session = await createPeerRoom(hubHandlers(), {
        code: existingCode,
        allowSpectators: allowSpectatorsRef.current,
      })
      if (token !== joinAbortRef.current || !aliveRef.current) {
        session.destroy()
        return
      }
      room.attachSession(session, { who: whoRef.current })
      sessionHoldRef.current = session
      room.bindHandlers(hubHandlers())
      setIsHost(true)
      isHostRef.current = true
      applySpectator(!!session.isSpectator)
      setCode(session.code)
      codeRef.current = session.code
      writeRoomParam(session.code)
      setPhase('room')
      setError('')
      persistHub()
      applyRoomActiveGame(session.activeGame, session.peers)
    } catch (e) {
      if (token !== joinAbortRef.current) return
      setError(friendlyPeerError(e, '开房失败'))
      setPhase('room')
    } finally {
      if (token === joinAbortRef.current) setBusy(false)
    }
  }

  async function joinAsGuest(roomCode: string) {
    const token = ++joinAbortRef.current
    setBusy(true)
    setError('')
    setPeerWho(null)
    room.setPeerWho(null)
    clearHubPresence('加入房间')
    setCode(roomCode)
    codeRef.current = roomCode
    setIsHost(false)
    isHostRef.current = false
    applySpectator(false)
    setPhase('room')

    const retries = 8
    let lastErr: unknown

    for (let attempt = 0; attempt < retries; attempt++) {
      if (token !== joinAbortRef.current) return
      if (attempt > 0) {
        setError(`正在重新进房（${attempt + 1}/${retries}）…`)
        await sleep(600 * attempt)
        if (token !== joinAbortRef.current) return
      } else {
        setError('正在进房…')
      }

      try {
        room.destroySession()
        const session = await joinPeerRoom(roomCode, hubHandlers(), {
          timeoutMs: 10000,
        })
        if (token !== joinAbortRef.current || !aliveRef.current) {
          session.destroy()
          return
        }
        room.attachSession(session, { who: whoRef.current })
        sessionHoldRef.current = session
        room.bindHandlers(hubHandlers())
        setIsHost(false)
        isHostRef.current = false
        applySpectator(!!session.isSpectator)
        setCode(session.code)
        codeRef.current = session.code
        writeRoomParam(session.code)
        setPhase('room')
        setError('')
        persistHub()
        applyRoomActiveGame(session.activeGame, session.peers)
        hello()
        setBusy(false)
        return
      } catch (e) {
        lastErr = e
        room.destroySession()
      }
    }

    if (token !== joinAbortRef.current) return
    setError(
      `${friendlyPeerError(lastErr, '加入失败')}。点下方重试，或等对方先打开链接`,
    )
    setPhase('room')
    setBusy(false)
  }

  /** 进指定房：先到开房，后到加入并对侧；第三人视开房设置旁观或拒绝 */
  async function enterShared(
    roomCode: string,
    opts?: { preferJoin?: boolean; allowSpectators?: boolean },
  ) {
    if (isSoloRoomCode(roomCode)) {
      setError('人机不能通过链接加入，请开房后添加机器人')
      return
    }
    const token = ++joinAbortRef.current
    setBusy(true)
    setError('')
    setPeerWho(null)
    room.setPeerWho(null)
    clearHubPresence('进房')
    setCode(roomCode)
    codeRef.current = roomCode
    setPhase('room')
    writeRoomParam(roomCode)

    try {
      room.destroySession()
      sessionHoldRef.current = null
      peerLog('大厅进房', roomCode)
      const session = await claimOrJoinPeerRoom(roomCode, hubHandlers(), {
        joinTimeoutMs: 12000,
        preferJoin: opts?.preferJoin,
        allowSpectators: opts?.allowSpectators ?? allowSpectatorsRef.current,
      })
      if (token !== joinAbortRef.current || !aliveRef.current) {
        try {
          session.destroy()
        } catch {
          /* ignore */
        }
        return
      }
      peerLog('大厅进房成功', {
        code: session.code,
        isHost: session.isHost,
        spectator: !!session.isSpectator,
        open: !!session.conn?.open,
      })
      saveCoupleRoomCode(session.code)
      room.attachSession(session, { who: whoRef.current })
      sessionHoldRef.current = session
      room.bindHandlers(hubHandlers())
      setIsHost(session.isHost)
      isHostRef.current = session.isHost
      applySpectator(!!session.isSpectator)
      setCode(session.code)
      codeRef.current = session.code
      writeRoomParam(session.code)
      setPhase('room')
      setError('')
      persistHub()
      applyRoomActiveGame(session.activeGame, session.peers)
      if (!session.isHost || session.isSpectator) hello()
    } catch (e) {
      if (token !== joinAbortRef.current) return
      peerLog('大厅进房失败', e)
      setError(friendlyPeerError(e, '进房失败'))
      setPhase('lobby')
      clearRoomParam()
    } finally {
      if (token === joinAbortRef.current) setBusy(false)
    }
  }

  function chooseWho(next: NoteAbout) {
    whoRef.current = next
    setWho(next)
    room.setWho(next)
  }

  /** 进入指定房（列表点选 / 重试） */
  function enterRoomFromLobby(roomCode: string) {
    if (busy || enteringRef.current) return
    clearSoloRoomPresence()
    if (isSoloRoomCode(codeRef.current)) {
      setCode('')
      codeRef.current = ''
    }
    room.setWho(whoRef.current)
    const next = roomCode.replace(/\D/g, '').slice(0, 6)
    if (next.length !== 6) {
      setError('房间号不对')
      return
    }
    saveCoupleRoomCode(next)
    setError('')
    writeRoomParam(next)
    void enterShared(next, { preferJoin: true })
  }

  /** 选好角色后开一间新房 */
  function openNewRoomFromLobby() {
    if (busy || enteringRef.current) return
    clearSoloRoomPresence()
    if (isSoloRoomCode(codeRef.current)) {
      setCode('')
      codeRef.current = ''
    }
    room.setWho(whoRef.current)
    const next = resetCoupleRoomCode()
    setError('')
    writeRoomParam(next)
    void enterShared(next, {
      allowSpectators: allowSpectatorsRef.current,
    })
  }

  /** 开房后加人机：拆掉 WebRTC，挂本地 Bot；房号保持开房时的 6 位号 */
  function addAiBot() {
    if (busy || picking || enteringRef.current) return
    if (!isHostRef.current) return
    if (peerWhoRef.current) {
      setError('对方已在房里，不能再加机器人')
      return
    }
    setBusy(true)
    setError('')
    try {
      joinAbortRef.current += 1
      clearPeerHandoff()
      const keepCode = codeRef.current
      room.destroySession()

      const mine = whoRef.current
      const botWho = otherAbout(mine)
      const driver = createBotDriverForGame('hub', {
        botWho,
        playerWho: mine,
      })
      const session = createBotRoomSession({
        code: keepCode,
        driver,
      })
      room.attachSession(session, { who: mine })
      sessionHoldRef.current = session
      room.setWho(mine)
      room.setPeerWho(botWho)
      setPeerWho(botWho)
      peerWhoRef.current = botWho
      setIsHost(true)
      isHostRef.current = true
      applySpectator(false)
      setCode(session.code)
      codeRef.current = session.code
      writeRoomParam(session.code)
      persistHub('solo')
      beginSoloPresence(session.code)
      peerLog('大厅：已添加 AI 机器人', session.code)
      setBusy(false)
    } catch (e) {
      setBusy(false)
      setError(e instanceof Error ? e.message : '添加机器人失败')
    }
  }

  function attachSoloBot(playerWho: NoteAbout, keepCode?: string) {
    const botWho = otherAbout(playerWho)
    const driver = createBotDriverForGame('hub', { botWho, playerWho })
    const session = createBotRoomSession({
      code: keepCode || codeRef.current,
      driver,
    })
    room.attachSession(session, { who: playerWho })
    sessionHoldRef.current = session
    room.setWho(playerWho)
    room.setPeerWho(botWho)
    whoRef.current = playerWho
    setWho(playerWho)
    setPeerWho(botWho)
    peerWhoRef.current = botWho
    setIsHost(true)
    isHostRef.current = true
    applySpectator(false)
    setCode(session.code)
    codeRef.current = session.code
    writeRoomParam(session.code)
    setPhase('room')
    persistHub('solo')
    beginSoloPresence(session.code)
  }

  async function enterGame(game: PeerPlayGameId, announce: boolean) {
    // 必须用 ref：handlers 往往在 attachSession 之前绑好，闭包里的 room.session / picking 会是旧值
    if (enteringRef.current || pickingRef.current) {
      peerLog('大厅：enterGame 忙碌中，忽略', {
        game,
        entering: enteringRef.current,
        picking: pickingRef.current,
      })
      return
    }
    // 旁观可跟进观看（announce 必须为 false，不能替房主开局）
    if (isSpectatorRef.current && announce) {
      peerLog('大厅：旁观不能开局', game)
      setError('旁观不能开局，等他们选游戏')
      return
    }
    const session = sessionHoldRef.current ?? room.session
    if (!session) {
      peerLog('大厅：enterGame 无会话，忽略', game)
      setError('连接还没就绪，稍等再选')
      return
    }
    sessionHoldRef.current = session

    const seenPeer = peerWhoRef.current
    if (!isHostRef.current && seenPeer) {
      const mine = otherAbout(seenPeer)
      whoRef.current = mine
      setWho(mine)
      room.setWho(mine)
    }

    // 不拆 Peer：Provider 继续持有，只跳到游戏页换回调
    enteringRef.current = true
    pickingRef.current = true
    pendingHubPickRef.current = null
    setPicking(true)
    setError('')
    try {
      // 房间进度随房号保留 24h（中继 DO + 本机存档）
      publishRoomGame((data, times) => room.sendReliable(data, times), game)
      if (announce) {
        // 多发几遍：对方可能正好处在换绑窗口，丢一条就会一人进游戏一人留大厅
        const pick = makeHubPick(game, { pull: true })
        peerLog('大厅：广播 hub-pick', game)
        for (let i = 0; i < 6; i++) {
          room.sendReliable(pick, 4)
          await sleep(50)
        }
      }
      // 连切时进房窗口内可能又来了更新的 pick，跟最新那个
      const target = resolveEnterGameTarget(game, pendingHubPickRef.current)
      pendingHubPickRef.current = null
      if (target !== game) {
        peerLog('大厅：进房中改跟最新', target)
        publishRoomGame((data, times) => room.sendReliable(data, times), target)
      }
      room.setPeerWho(seenPeer)
      const solo = isSoloHub()
      if (solo && !isSoloCapableGame(target)) {
        throw new Error('这款游戏暂不支持人机')
      }
      savePlayPeerRoom({
        game: target,
        code: session.code,
        role: session.isHost ? 'host' : 'joiner',
        who: whoRef.current,
        mode: solo ? 'solo' : 'peer',
      })
      if (solo) setSoloRoomPresenceGame(target)
      peerLog('大厅：进入游戏', target)
      navigate(`${peerGamePath(target)}?resume=1`)
      // 导航已发出就复位；若本页未卸载（回退/同页），不能一直挡住列表进房
      enteringRef.current = false
      pickingRef.current = false
      setPicking(false)
    } catch (e) {
      enteringRef.current = false
      pickingRef.current = false
      pendingHubPickRef.current = null
      setPicking(false)
      setError(e instanceof Error ? e.message : '进入游戏失败')
    }
  }

  async function copyGamesLink() {
    const url = gamesShareUrl()
    try {
      await navigator.clipboard.writeText(url)
    } catch {
      window.prompt('复制小游戏链接', url)
    }
    setLinkCopied(true)
    window.setTimeout(() => setLinkCopied(false), 2000)
  }

  function leaveRoom() {
    joinAbortRef.current += 1
    enteringRef.current = false
    pickingRef.current = false
    bootRef.current = true
    clearSoloRoomPresence()
    clearPeerHandoff()
    room.destroySession()
    sessionHoldRef.current = null
    clearPeerRoom()
    setPeerWho(null)
    room.setPeerWho(null)
    clearHubPresence('离开房间')
    setError('')
    setPicking(false)
    setBusy(false)
    setCode('')
    codeRef.current = ''
    setIsHost(false)
    isHostRef.current = false
    applySpectator(false)
    // 回大厅看在线列表，需再点进入
    clearRoomParam()
    setPhase('lobby')
  }
  function retryEnter() {
    if (busy || !codeRef.current) return
    // 客人重试先加入；房主重试仍先抢号
    void enterShared(codeRef.current, {
      preferJoin: !isHostRef.current,
    })
  }

  function pickGame(game: PeerPlayGameId) {
    const live = sessionHoldRef.current ?? room.session
    const gate = canHostPickGame({
      isHost: isHostRef.current,
      isSpectator: isSpectatorRef.current,
      busy,
      picking: picking || pickingRef.current,
      entering: enteringRef.current,
      who: whoRef.current,
      peerWho: peerWhoRef.current,
      connOpen: !!live?.conn?.open,
      solo: isSoloHub(),
      game,
    })
    if (!gate.ok) {
      setError(gate.reason)
      return
    }
    const solo = isSoloHub()
    // 续同一款时清掉 parked；真人房始终 pull，避免「点格子续」不广播导致客人收不到
    if (parkedGame === game) clearParked(`点格子续${game}`)
    void enterGame(game, shouldAnnounceHostPick({ solo }))
  }

  const reconnecting = busy && phase === 'room' && !peerWho
  const liveSession = sessionHoldRef.current ?? room.session
  const soloHub = isSoloPlay({ code, session: liveSession })
  const connOpen = !!liveSession?.conn?.open
  const view = hubRoomView({
    isSpectator,
    isHost,
    peerWho,
    solo: soloHub,
    reconnecting,
  })
  const showGameGrid =
    !isSpectator && (view === 'host-ready' || view === 'solo-ready')
  const tonightGames = roomGames.flatMap((game) => {
    if (!isPeerPlayGame(game.id)) return []
    if (soloHub && !isSoloCapableGame(game.id)) return []
    return [{ id: game.id, title: game.title }]
  })
  const joinOffer = resolveJoinOffer({ peerWhere, parkedGame })
  const statusLine = hubRoomStatusLine({
    view,
    isHost,
    solo: soloHub,
    joinOffer,
  })
  const canContinue =
    !!joinOffer &&
    canResumeParkedGame({
      busy,
      solo: soloHub,
      peerWho,
      connOpen,
      peerWhere,
    })

  function applyRoomActiveGame(
    gameRaw: string | null | undefined,
    peers?: number | null,
  ) {
    const where = peerWhereFromRoomProgress({ activeGame: gameRaw, peers })
    if (!where) return
    setPeerLocation(where)
    const parkedRaw = readPeerRoom()?.parkedGame
    const parked =
      parkedRaw && isPeerPlayGame(parkedRaw) ? parkedRaw : null
    if (parked && parked !== where) clearParked(`房间进度=${where}`)
  }

  // 换页后对方可能错过 hello，对上之前持续补发
  useEffect(() => {
    if (phase !== 'room' || busy || peerWho) return
    if (isSoloPlay({ code: codeRef.current, session: room.session })) return
    hello()
    const id = window.setInterval(() => {
      if (!room.session?.conn?.open) return
      hello()
    }, 1000)
    return () => window.clearInterval(id)
  }, [phase, busy, peerWho])

  // 从对局页返回时同步 parkedGame（继续游戏入口）
  useEffect(() => {
    if (phase !== 'room') return
    const g = readPeerRoom()?.parkedGame
    setParkedGame(g && isPeerPlayGame(g) ? g : null)
  }, [phase, code])

  return (
    <section className="game-shell game-shell-lobby mx-auto w-full max-w-lg px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-1 sm:px-6">
      <h1 className="sr-only">小游戏</h1>

      {phase === 'lobby' ? (
        <div className="rise-in space-y-3">
          <div className="flex items-center justify-end">
            <button
              type="button"
              className="game-lobby-copy-link"
              disabled={busy}
              onClick={() => void copyGamesLink()}
            >
              {linkCopied ? '已复制' : '复制链接'}
            </button>
          </div>

          {error ? (
            <p className="text-sm text-[var(--ink-soft)]">
              进房不太顺，可重试或从下面列表另选一间。
            </p>
          ) : null}

          <div className="game-lobby-panel">
            <PeerLobby
              busy={busy}
              error={error || undefined}
              who={who}
              onWho={chooseWho}
              allowSpectators={allowSpectators}
              onAllowSpectators={setAllowSpectators}
              onEnter={openNewRoomFromLobby}
              enterLabel="开设房间"
              busyLabel="开房中…"
            />
          </div>

          <div className="game-lobby-panel">
            <p className="game-lobby-panel-label">房间列表</p>
            {onlineRooms.length === 0 ? (
              <p className="py-1 text-sm text-[var(--ink-soft)]">暂时没人在线</p>
            ) : (
              <ul className="game-lobby-room-list">
                {onlineRooms.map((r) => {
                  const soloMatch = !!r.solo
                  const playersFull = r.peers >= 2
                  const canSpectate = !!r.allowSpectators && !soloMatch
                  const gameTitle =
                    r.game && isPeerPlayGame(r.game)
                      ? peerGameTitle(r.game)
                      : ''
                  const seatHint = soloMatch
                    ? '1人 · 人机对战中'
                    : playersFull
                      ? canSpectate
                        ? `${r.peers}人 · 可旁观`
                        : `${r.peers}人 · 已满`
                      : `${r.peers}人在线`
                  return (
                    <li key={r.code}>
                      <button
                        type="button"
                        className="game-lobby-room-row"
                        disabled={
                          busy ||
                          soloMatch ||
                          (playersFull && !canSpectate)
                        }
                        onClick={() => {
                          if (soloMatch) return
                          enterRoomFromLobby(r.code)
                        }}
                      >
                        <span className="min-w-0">
                          <span className="block truncate">房间 {r.code}</span>
                          {soloMatch ? (
                            <span className="mt-0.5 block truncate text-xs text-[var(--ink-soft)]">
                              {gameTitle
                                ? `人机对战 · ${gameTitle}`
                                : '人机对战中'}
                            </span>
                          ) : gameTitle ? (
                            <span className="mt-0.5 block truncate text-xs text-[var(--ink-soft)]">
                              在玩{gameTitle}
                            </span>
                          ) : null}
                        </span>
                        <span className="shrink-0 text-xs text-[var(--ink-soft)]">
                          {seatHint}
                          {!soloMatch &&
                          gameTitle &&
                          !(playersFull && !canSpectate)
                            ? ` · 加入`
                            : ''}
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        </div>
      ) : (
        <div className="rise-in space-y-5">
          {picking ? (
            <p className="py-16 text-center text-sm text-[var(--ink-soft)]">
              正在进入…
            </p>
          ) : (
            <>
              <RoomBanner
                code={code}
                detail={hubRoomDetail({
                  view,
                  who,
                  peerWho,
                  solo: soloHub,
                })}
              />

              {statusLine ? (
                <p className="text-sm text-[var(--ink-soft)]">{statusLine}</p>
              ) : null}

              {showGameGrid ? (
                <>
                  <TonightPick
                    games={tonightGames}
                    disabled={busy || picking}
                    onPick={(id) => {
                      if (isPeerPlayGame(id)) pickGame(id)
                    }}
                  />
                  <ul className="game-grid mt-1">
                  {roomGames.map((game, i) => {
                    const playable =
                      isPeerPlayGame(game.id) &&
                      (!soloHub || isSoloCapableGame(game.id))
                    return (
                      <li
                        key={game.id}
                        className={`game-tile ${i % 2 === 1 ? 'is-offset' : ''}`}
                        style={{
                          ['--tilt' as string]:
                            i % 2 === 0 ? '-1.2deg' : '1.4deg',
                        }}
                      >
                        <button
                          type="button"
                          className="game-tile-link w-full text-left"
                          disabled={busy || !playable}
                          onClick={() => {
                            if (isPeerPlayGame(game.id)) pickGame(game.id)
                          }}
                        >
                          <div className="game-tile-media">
                            <img
                              src={assetUrl(game.cover)}
                              alt=""
                              loading="lazy"
                              decoding="async"
                            />
                            <span className="game-tile-tag">
                              {soloHub && !isSoloCapableGame(game.id)
                                ? '仅双人'
                                : game.tag}
                            </span>
                          </div>
                          <h2 className="game-tile-title">{game.title}</h2>
                        </button>
                      </li>
                    )
                  })}
                  </ul>
                </>
              ) : null}

              {error ? <p className="text-sm text-red-700">{error}</p> : null}

              <div className="flex w-full flex-col gap-3">
                {view === 'wait-peer' && !joinOffer ? (
                  <>
                    <button
                      type="button"
                      className="game-lobby-primary"
                      disabled={busy}
                      onClick={() => void copyGamesLink()}
                    >
                      {linkCopied ? '已复制' : '复制小游戏链接'}
                    </button>
                    <button
                      type="button"
                      className="game-lobby-ghost"
                      disabled={busy}
                      onClick={addAiBot}
                    >
                      添加 AI 机器人
                    </button>
                  </>
                ) : null}

                {joinOffer && !picking ? (
                  <>
                    <button
                      type="button"
                      className="game-lobby-primary"
                      disabled={!canContinue}
                      onClick={() => {
                        const offer = joinOffer
                        if (!peerWhoRef.current && !soloHub && connOpen) {
                          markPeerPresent(otherAbout(whoRef.current))
                        }
                        const announce = isSpectator
                          ? false
                          : shouldAnnounceResume({
                              solo: soloHub,
                              targetGame: offer.game,
                              peerWhere: peerWhereRef.current,
                            })
                        setParkedGame(null)
                        void enterGame(offer.game, announce)
                      }}
                    >
                      {isSpectator
                        ? `旁观${peerGameTitle(joinOffer.game)}`
                        : joinOfferLabel(joinOffer)}
                    </button>
                    <p className="-mt-1 text-center text-xs text-[var(--ink-soft)]">
                      {isSpectator
                        ? '上帝视角 · 只看不玩'
                        : joinOfferHint(joinOffer)}
                      {!peerWho && !soloHub && !connOpen ? ' · 等对方在线' : ''}
                    </p>
                  </>
                ) : null}

                {!busy && error && code ? (
                  <button
                    type="button"
                    className="game-lobby-primary"
                    onClick={retryEnter}
                  >
                    重新进房
                  </button>
                ) : null}

                <button
                  type="button"
                  className="game-lobby-ghost"
                  disabled={busy}
                  onClick={leaveRoom}
                >
                  离开房间
                </button>
              </div>

              <PeerConnDebug />
            </>
          )}
        </div>
      )}
    </section>
  )
}
