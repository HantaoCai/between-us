import { Peer, type DataConnection } from 'peerjs'
import { isValidRoomCode, normalizeRoomCode, randomRoomCode, ROOM_PREFIX } from './guessGame'
import { getPeerOptions } from './peerConfig'
import { peerLog } from './peerLog'
import { connectWsRoomWithRetry, shouldUseWsRelay } from './wsRoom'

export type RoomHandlers = {
  onData: (data: unknown) => void
  onOpen?: () => void
  /** 页面回到前台，或信令重连成功。连接还在时用来补发当前牌局 */
  onWake?: () => void
  /** 数据通道暂时断开，页面还在就会继续等 */
  onDisconnect?: (side?: DisconnectSide) => void
  /** 自己的 Peer 被销毁，房间号暂时失效 */
  onPeerLost?: () => void
  /** 放弃重连后的最终断开 */
  onClose?: (side?: DisconnectSide) => void
  onError?: (message: string) => void
}

/**
 * 谁断的：self = 本方链路断了（正在重连），peer = 本方通着、对方离开。
 * 缺省 = 分不清（WebRTC 通道断开两边都有可能）。
 */
export type DisconnectSide = 'self' | 'peer'

/** WebRTC 通道断开时分不清是谁：本机明确离线就算自己，否则不下结论 */
function offlineSide(): DisconnectSide | undefined {
  return typeof navigator !== 'undefined' && navigator.onLine === false
    ? 'self'
    : undefined
}

/** Peer / WebSocket 共用的最小句柄（页面只关心 destroyed / open） */
export type RoomPeerHandle = {
  destroyed: boolean
  id?: string
  disconnected?: boolean
}

export type RoomConnHandle = {
  open: boolean
  send?: (data: unknown) => void
}

export type RoomSession = {
  code: string
  peer: RoomPeerHandle
  conn: RoomConnHandle | null
  isHost: boolean
  /** 第三人及以后：只旁观，不占软绵绵/铁憨憨 */
  isSpectator?: boolean
  /** 本地人机：无 WebRTC，房号仍用开房时的 6 位号 */
  solo?: boolean
  /** 房间当前游戏（中继 24h 内保留；进房 __room 带回） */
  activeGame?: string | null
  /** 当前中继连接数（进房 __room 带回；用于判断是否真有对端） */
  peers?: number | null
  /**
   * 对方是否在线。与 conn.open（本方中继是否通）分开：
   * 对方切后台掉线时 conn.open 仍应为 true，本方可以继续操作，重连后再同步。
   */
  peerPresent?: boolean
  /** 房间首次开房时间（中继） */
  openedAt?: number | null
  send: (data: unknown) => void
  /** 连接就绪后连发几次，避免对方还没挂上监听漏掉第一包 */
  sendReliable: (data: unknown, times?: number) => void
  /**
   * 探测本方链路：几秒内没收到任何回包就当半开连接，拆掉重连。
   * 弱网下 socket 常停在 OPEN 却收发不通，只发包补同步会石沉大海。
   */
  probe?: () => void
  /** 换页时改绑回调，连接本身不拆 */
  setHandlers: (handlers: RoomHandlers) => void
  destroy: () => void
}

/** 上报房间当前游戏；中继记入 DO，不转给对端 */
export function reportRoomProgress(
  send: (data: unknown, times?: number) => void,
  game: string | null | undefined,
) {
  const g = game && game !== 'hub' ? game : 'hub'
  try {
    send({ type: '__room-progress', game: g }, 2)
  } catch {
    /* ignore */
  }
}

type HandlerBag = { current: RoomHandlers }

export const QUIET_HANDLERS: RoomHandlers = {
  onData: () => {},
}

/** 心跳要勤：房主刷新后对方才能尽快发现旧通道已死 */
const KEEP_MS = 1500
/** 连续丢几拍 pong 就拆线重连（约 1.5s×2 ≈ 3s） */
const KEEP_MISS_LIMIT = 2
/** 绝对静默兜底（防止只收 ping 不回 pong 的异常） */
const LINK_STALE_MS = 4500
const BROKER_RETRY_MS = 4000
const JOIN_BACKOFF_MS = 2500
/** 超过这个时间没收过对方心跳，就当旧连接僵死，允许新人（重进）顶上 */
const GUEST_STALE_MS = 8000
const GUEST_PROBE_MS = 500
const RECONNECT_ERRORS = new Set([
  'network',
  'disconnected',
  'server-error',
  'socket-error',
  'socket-closed',
])

type WirePing = { type: '__ping' } | { type: '__pong' }
type WireRoomFull = { type: '__room-full' }

const ROOM_FULL_MSG = '房间已满，最多两人'

function isWirePing(raw: unknown): raw is WirePing {
  return (
    !!raw &&
    typeof raw === 'object' &&
    'type' in raw &&
    ((raw as WirePing).type === '__ping' || (raw as WirePing).type === '__pong')
  )
}

function isWireRoomFull(raw: unknown): raw is WireRoomFull {
  return (
    !!raw &&
    typeof raw === 'object' &&
    'type' in raw &&
    (raw as WireRoomFull).type === '__room-full'
  )
}

function rejectExtraGuest(incoming: DataConnection) {
  peerLog('房间已满，拒绝第三人', incoming.peer)
  const kick = () => {
    try {
      incoming.send({ type: '__room-full' } satisfies WireRoomFull)
    } catch {
      /* ignore */
    }
    window.setTimeout(() => {
      try {
        incoming.close()
      } catch {
        /* ignore */
      }
    }, 80)
  }
  if (incoming.open) kick()
  else incoming.once('open', kick)
}

function sleep(ms: number) {
  return new Promise<void>((resolve) => {
    window.setTimeout(resolve, ms)
  })
}

function errType(err: unknown) {
  if (err && typeof err === 'object' && 'type' in err) {
    return String((err as { type?: string }).type ?? '')
  }
  return ''
}

function makePeer(id?: string) {
  const options = getPeerOptions()
  return id ? new Peer(id, options) : new Peer(options)
}

function waitOpen(peer: Peer, ms = 15000) {
  return new Promise<void>((resolve, reject) => {
    let settled = false
    const timer = window.setTimeout(() => {
      peerLog('信令超时', { id: peer.id || '(pending)', ms })
      finish(() => reject(new Error('连信令超时，请重试')))
    }, ms)
    const finish = (fn: () => void) => {
      if (settled) return
      settled = true
      window.clearTimeout(timer)
      fn()
    }
    peer.on('open', (id) => {
      peerLog('信令已开', id)
      finish(() => resolve())
    })
    peer.on('error', (err) => {
      peerLog('信令错误', err)
      finish(() => reject(err))
    })
  })
}

function isPeerIdBusy(err: unknown) {
  const type = errType(err)
  const msg = err instanceof Error ? err.message : String(err ?? '')
  return (
    type === 'unavailable-id' ||
    /unavailable-id|is taken|already in use/i.test(msg)
  )
}

function isSignalingTransient(err: unknown) {
  const type = errType(err)
  const msg = err instanceof Error ? err.message : String(err ?? '')
  return (
    RECONNECT_ERRORS.has(type) ||
    /Lost connection to server|连信令超时|WebSocket|ECONNREFUSED/i.test(msg)
  )
}

/** 手机息屏几分钟后，和信令服务器的连接会先断。不断开房间号，自己重连上去。 */
function watchPeer(peer: Peer, alive: () => boolean, onWake: () => void) {
  const kick = () => {
    if (!alive() || peer.destroyed || !peer.disconnected) return
    peerLog('信令重连', peer.id)
    try {
      peer.reconnect()
    } catch (err) {
      peerLog('信令重连失败', err)
    }
  }

  const wake = () => {
    if (!alive() || peer.destroyed) return
    kick()
    onWake()
  }

  peer.on('disconnected', () => {
    if (!alive()) return
    peerLog('信令断开', peer.id)
    kick()
  })
  peer.on('error', (err) => {
    if (!alive() || peer.destroyed) return
    const type = errType(err)
    if (!type || !RECONNECT_ERRORS.has(type)) return
    peerLog('信令可恢复错误', err)
    window.setTimeout(kick, 600)
  })
  peer.on('open', () => {
    if (!alive()) return
    peerLog('信令恢复', peer.id)
    onWake()
  })

  const timer = window.setInterval(kick, BROKER_RETRY_MS)
  const onFore = () => {
    if (document.visibilityState === 'hidden') return
    peerLog('前台唤醒')
    wake()
  }
  document.addEventListener('visibilitychange', onFore)
  window.addEventListener('online', onFore)
  window.addEventListener('pageshow', onFore)

  return () => {
    window.clearInterval(timer)
    document.removeEventListener('visibilitychange', onFore)
    window.removeEventListener('online', onFore)
    window.removeEventListener('pageshow', onFore)
  }
}

function makeSend(getConn: () => DataConnection | null) {
  const send = (data: unknown) => {
    const conn = getConn()
    if (conn?.open) conn.send(data)
  }
  const sendReliable = (data: unknown, times = 3) => {
    send(data)
    for (let i = 1; i < times; i++) {
      window.setTimeout(() => send(data), 250 * i)
    }
  }
  return { send, sendReliable }
}

function startKeepalive(
  getConn: () => DataConnection | null,
  alive: () => boolean,
  opts?: {
    /** 收到可达流量时调用，用来刷新僵死计时 */
    getLastAlive?: () => number
    /** 心跳超时：强制拆掉僵死通道（房主刷新后对方常卡在假 open） */
    onStale?: (conn: DataConnection) => void
  },
) {
  let miss = 0
  let awaitingPongSince = 0
  const id = window.setInterval(() => {
    if (!alive()) return
    const conn = getConn()
    if (!conn) return

    const last = opts?.getLastAlive?.() ?? 0
    if (last > 0) {
      // 有新流量则清 miss（onAlive 也会清；这里兜底）
      if (awaitingPongSince > 0 && last >= awaitingPongSince) {
        miss = 0
        awaitingPongSince = 0
      }
    }

    if (opts?.onStale) {
      if (awaitingPongSince > 0 && Date.now() - awaitingPongSince >= KEEP_MS) {
        miss += 1
        awaitingPongSince = 0
        peerLog('心跳未回', { miss, open: conn.open })
        if (miss >= KEEP_MISS_LIMIT) {
          peerLog('连续心跳丢失，拆僵死通道', { miss })
          opts.onStale(conn)
          return
        }
      }
      if (last > 0 && Date.now() - last >= LINK_STALE_MS) {
        peerLog('心跳静默过久，拆僵死通道', { idle: Date.now() - last })
        opts.onStale(conn)
        return
      }
    }

    if (conn.open) {
      try {
        conn.send({ type: '__ping' } satisfies WirePing)
        if (opts?.onStale) awaitingPongSince = Date.now()
      } catch {
        if (opts?.onStale) {
          peerLog('心跳发送失败，拆通道')
          opts.onStale(conn)
        }
      }
    } else if (opts?.onStale) {
      opts.onStale(conn)
    }
  }, KEEP_MS)
  return () => window.clearInterval(id)
}

function wireConn(
  conn: DataConnection,
  bag: HandlerBag,
  opts: {
    intentional: () => boolean
    onUnexpectedClose: () => void
    onRoomFull?: () => void
    /** 收到对方任何可达流量（含 pong）时回调，用来判断连接是否僵死 */
    onAlive?: () => void
    label: string
  },
) {
  let opened = false
  const markOpen = () => {
    if (opened) return
    opened = true
    peerLog('数据通道已开', opts.label)
    opts.onAlive?.()
    bag.current.onOpen?.()
  }

  conn.on('data', (raw) => {
    if (isWireRoomFull(raw)) {
      peerLog('收到房间已满', opts.label)
      opts.onRoomFull?.()
      return
    }
    if (isWirePing(raw)) {
      // 收到对方 ping/pong 都算还活着（房主刷新后对端会立刻没流量）
      opts.onAlive?.()
      if (raw.type === '__ping' && conn.open) {
        try {
          conn.send({ type: '__pong' } satisfies WirePing)
        } catch {
          /* ignore */
        }
      }
      return
    }
    opts.onAlive?.()
    bag.current.onData(raw)
  })
  conn.on('open', markOpen)
  conn.on('close', () => {
    peerLog('数据通道关闭', opts.label)
    if (opts.intentional()) return
    opts.onUnexpectedClose()
  })
  conn.on('error', (err) => {
    peerLog('数据通道错误', err)
    if (opts.intentional()) return
    bag.current.onError?.('连接出错')
  })

  if (conn.open) markOpen()
}

export async function createPeerRoom(
  handlers: RoomHandlers,
  options?: {
    code?: string
    /** 空房开房时是否允许旁观；默认 false */
    allowSpectators?: boolean
    /** 续房占号时的进度回调 */
    onAttempt?: (attempt: number, tries: number, busy: boolean) => void
  },
): Promise<RoomSession> {
  const code =
    options?.code && isValidRoomCode(normalizeRoomCode(options.code))
      ? normalizeRoomCode(options.code)
      : randomRoomCode()

  if (shouldUseWsRelay()) {
    options?.onAttempt?.(1, 1, false)
    peerLog('开房（WS）', {
      code,
      allowSpectators: !!options?.allowSpectators,
    })
    // 已开中继就不要回退 WebRTC：另一边若在 WS 上等，抢 PeerJS 会变成两个「房主」
    return connectWsRoomWithRetry(code, handlers, {
      timeoutMs: 15000,
      tries: 3,
      allowSpectators: !!options?.allowSpectators,
    })
  }

  peerLog('开房开始', code)
  let lastErr: unknown
  // 刷新续房：旧 id 多半已在 pagehide 时销毁，前几轮要快抢
  const reclaim = !!options?.code
  const tries = reclaim ? 8 : 6
  const openMs = reclaim ? 5000 : 15000
  for (let attempt = 0; attempt < tries; attempt++) {
    if (attempt > 0) {
      peerLog('开房重试', { code, attempt })
      await sleep(reclaim ? 280 + attempt * 120 : 400 * attempt)
    }
    options?.onAttempt?.(attempt + 1, tries, false)
    const peer = makePeer(`${ROOM_PREFIX}${code}`)
    try {
      await waitOpen(peer, openMs)
      peerLog('开房成功', { code, attempt })
      return bindHostSession(peer, code, handlers)
    } catch (err) {
      try {
        peer.destroy()
      } catch {
        /* ignore */
      }
      lastErr = err
      const busy = isPeerIdBusy(err)
      options?.onAttempt?.(attempt + 1, tries, busy)
      if (busy || isSignalingTransient(err)) continue
      if (attempt >= 3) break
    }
  }
  peerLog('开房失败', lastErr)
  if (isPeerIdBusy(lastErr)) {
    throw new Error('房间号还被旧连接占着，请稍后再点重新进房')
  }
  throw lastErr instanceof Error ? lastErr : new Error('开房失败，请重试')
}

/**
 * 同一房间号共用一个链接：先到的人开房，后到的人加入。
 * 占线则加入；加不上再回头抢，避免刷新后双方都变成加入方。
 *
 * preferJoin：扫码进房时房主已在等，先加入可少一轮「抢号失败再销毁」的信令往返。
 */
export async function claimOrJoinPeerRoom(
  codeRaw: string,
  handlers: RoomHandlers,
  options?: {
    joinTimeoutMs?: number
    preferJoin?: boolean
    /** 仅空房抢到 host 时写入；默认 false */
    allowSpectators?: boolean
  },
): Promise<RoomSession> {
  const code = normalizeRoomCode(codeRaw)
  if (!isValidRoomCode(code)) {
    throw new Error('房间号是 6 位数字')
  }

  if (shouldUseWsRelay()) {
    peerLog('共享进房（WS）', {
      code,
      allowSpectators: !!options?.allowSpectators,
    })
    // 禁止回退 WebRTC，避免扫码方超时后另开 PeerJS 房、与中继里的房主失联
    return connectWsRoomWithRetry(code, handlers, {
      timeoutMs: options?.joinTimeoutMs ?? 15000,
      tries: 3,
      allowSpectators: !!options?.allowSpectators,
    })
  }

  peerLog('共享进房', code)
  const joinTimeout = options?.joinTimeoutMs ?? 8000

  if (options?.preferJoin) {
    try {
      const session = await joinPeerRoom(code, handlers, {
        timeoutMs: joinTimeout,
      })
      peerLog('优先加入成功', code)
      return session
    } catch (joinErr) {
      const msg = joinErr instanceof Error ? joinErr.message : String(joinErr ?? '')
      if (msg.includes('已满')) {
        throw joinErr instanceof Error ? joinErr : new Error(ROOM_FULL_MSG)
      }
      peerLog('优先加入未成，改为抢房', joinErr)
    }
  }

  for (let attempt = 0; attempt < 6; attempt++) {
    if (attempt > 0) await sleep(350 * attempt)

    const peer = makePeer(`${ROOM_PREFIX}${code}`)
    try {
      await waitOpen(peer)
      peerLog('抢到房主', { code, attempt })
      return bindHostSession(peer, code, handlers)
    } catch (err) {
      try {
        peer.destroy()
      } catch {
        /* ignore */
      }
      if (isPeerIdBusy(err)) {
        peerLog('房号占线', { code, attempt })
      } else if (isSignalingTransient(err) && attempt < 5) {
        peerLog('信令抖动，重试抢房', { code, attempt, err })
        continue
      } else {
        peerLog('共享进房失败', err)
        throw err instanceof Error ? err : new Error('进房失败')
      }
    }

    // 占线：多半是真房主在等。给足 joinTimeout，避免短超时误杀后反复重试。
    try {
      const session = await joinPeerRoom(code, handlers, {
        timeoutMs: attempt === 0 ? joinTimeout : Math.min(joinTimeout, 6000),
      })
      peerLog('改为加入方', { code, attempt })
      return session
    } catch (joinErr) {
      const msg = joinErr instanceof Error ? joinErr.message : String(joinErr ?? '')
      if (msg.includes('已满')) {
        peerLog('共享进房：房间已满', code)
        throw joinErr instanceof Error ? joinErr : new Error(ROOM_FULL_MSG)
      }
      peerLog('加入探测失败，继续抢房', joinErr)
    }
  }

  peerLog('共享进房兜底加入', code)
  return joinPeerRoom(code, handlers, { timeoutMs: joinTimeout })
}

function bindHostSession(
  peer: Peer,
  code: string,
  handlers: RoomHandlers,
): RoomSession {
  const bag: HandlerBag = { current: handlers }
  let conn: DataConnection | null = null
  let intentional = false
  let stopKeep: (() => void) | null = null
  let lastPeerAliveAt = 0
  let probingGuest = false
  const { send, sendReliable } = makeSend(() => conn)
  const stopWatch = watchPeer(
    peer,
    () => !intentional,
    () => {
      if (intentional) return
      bag.current.onWake?.()
    },
  )

  peer.on('close', () => {
    peerLog('房主 Peer 关闭', code)
    if (intentional) return
    if (bag.current.onPeerLost) bag.current.onPeerLost()
    else bag.current.onClose?.('self')
  })

  const session: RoomSession = {
    code,
    peer,
    conn: null,
    isHost: true,
    send,
    sendReliable,
    setHandlers(next) {
      bag.current = next
    },
    destroy() {
      peerLog('销毁房主会话', code)
      intentional = true
      stopWatch()
      stopKeep?.()
      stopKeep = null
      try {
        conn?.close()
      } catch {
        /* ignore */
      }
      peer.destroy()
    },
  }

  function notePeerAlive() {
    lastPeerAliveAt = Date.now()
  }

  function acceptGuest(incoming: DataConnection) {
    peerLog('对方连入', incoming.peer)
    const prev = conn
    stopKeep?.()
    conn = incoming
    session.conn = incoming
    notePeerAlive()
    stopKeep = startKeepalive(
      () => conn,
      () => !intentional,
      {
        getLastAlive: () => lastPeerAliveAt,
        onStale: (dead) => {
          if (conn !== dead) return
          peerLog('房主侧：对方心跳丢失', code)
          try {
            dead.close()
          } catch {
            /* ignore */
          }
          if (conn === dead) {
            conn = null
            session.conn = null
            bag.current.onDisconnect?.(offlineSide() ?? 'peer')
          }
        },
      },
    )
    wireConn(incoming, bag, {
      intentional: () => intentional,
      label: `host<-${incoming.peer}`,
      onAlive: notePeerAlive,
      onUnexpectedClose: () => {
        // 已被更新的连接顶掉时，别清掉新通道、也别误报断线
        if (conn !== incoming) return
        peerLog('对方断开，等待重连', code)
        stopKeep?.()
        stopKeep = null
        conn = null
        session.conn = null
        bag.current.onDisconnect?.(offlineSide() ?? 'peer')
      },
    })
    // 新通道就绪后再关旧的，减少重连抖动
    if (prev && prev !== incoming) {
      const closeOld = () => {
        try {
          prev.close()
        } catch {
          /* ignore */
        }
      }
      if (incoming.open) closeOld()
      else incoming.once('open', closeOld)
    }
  }

  /**
   * 手机后台再进会换新的 Peer id，旧 DataConnection 却常还显示 open。
   * 先看心跳是否过期；不确定就探一下，僵死则让新人顶上，还活着才拒第三人。
   */
  async function considerExtraGuest(incoming: DataConnection) {
    const old = conn
    if (!old || !old.open) {
      acceptGuest(incoming)
      return
    }
    const idle = Date.now() - lastPeerAliveAt
    if (lastPeerAliveAt > 0 && idle >= GUEST_STALE_MS) {
      peerLog('旧客人无心跳，接重连', {
        code,
        idle,
        from: old.peer,
        next: incoming.peer,
      })
      acceptGuest(incoming)
      return
    }
    if (probingGuest) {
      rejectExtraGuest(incoming)
      return
    }
    probingGuest = true
    peerLog('探测旧客人是否还活着', { code, from: old.peer, next: incoming.peer })
    let gotPong = false
    const onProbe = (raw: unknown) => {
      if (isWirePing(raw) && raw.type === '__pong') gotPong = true
    }
    old.on('data', onProbe)
    try {
      old.send({ type: '__ping' } satisfies WirePing)
    } catch {
      gotPong = false
    }
    await sleep(GUEST_PROBE_MS)
    try {
      old.off('data', onProbe)
    } catch {
      /* ignore */
    }
    probingGuest = false
    if (intentional) {
      try {
        incoming.close()
      } catch {
        /* ignore */
      }
      return
    }
    // 探测期间若已经换成别人，别再动
    if (conn !== old) {
      rejectExtraGuest(incoming)
      return
    }
    if (gotPong) {
      peerLog('旧客人还在，拒绝第三人', incoming.peer)
      rejectExtraGuest(incoming)
      return
    }
    peerLog('旧客人探测失败，接重连', { code, next: incoming.peer })
    acceptGuest(incoming)
  }

  peer.on('connection', (incoming) => {
    if (intentional) {
      incoming.close()
      return
    }
    // 同 peer 重连：直接接；不同 peer 且旧通道仍 open：可能是僵死重进
    if (conn?.open && incoming.peer !== conn.peer) {
      void considerExtraGuest(incoming)
      return
    }
    acceptGuest(incoming)
  })

  return session
}

export async function joinPeerRoom(
  codeRaw: string,
  handlers: RoomHandlers,
  options?: { timeoutMs?: number },
): Promise<RoomSession> {
  const code = normalizeRoomCode(codeRaw)
  if (!isValidRoomCode(code)) {
    throw new Error('房间号是 6 位数字')
  }

  if (shouldUseWsRelay()) {
    peerLog('加入（WS）', code)
    return connectWsRoomWithRetry(code, handlers, {
      timeoutMs: options?.timeoutMs ?? 15000,
      tries: 3,
    })
  }

  const timeoutMs = options?.timeoutMs ?? 15000
  const hostId = `${ROOM_PREFIX}${code}`

  peerLog('加入开始', { code, timeoutMs })
  const peer = makePeer(
    `${ROOM_PREFIX}${randomRoomCode()}-joiner-${Date.now().toString(36)}`,
  )
  try {
    // 信令等待计入总超时，避免先卡满 15s 再开始连房主
    await waitOpen(peer, Math.min(10_000, Math.max(4_000, timeoutMs)))
  } catch (err) {
    try {
      peer.destroy()
    } catch {
      /* ignore */
    }
    throw err
  }

  const bag: HandlerBag = { current: handlers }
  let conn: DataConnection | null = null
  let intentional = false
  let established = false
  let retry = 0
  let retryTimer = 0
  let failTimer = 0
  let pending: DataConnection | null = null
  let lastHostAliveAt = 0
  let stopWatch = () => {}
  const { send, sendReliable } = makeSend(() => conn)
  const life = { stopKeep: null as (() => void) | null }

  function noteHostAlive() {
    lastHostAliveAt = Date.now()
  }

  const session: RoomSession = {
    code,
    peer,
    conn: null,
    isHost: false,
    send,
    sendReliable,
    setHandlers(next) {
      bag.current = next
    },
    destroy() {
      peerLog('销毁加入会话', code)
      intentional = true
      if (retryTimer) window.clearTimeout(retryTimer)
      if (failTimer) window.clearTimeout(failTimer)
      stopWatch()
      life.stopKeep?.()
      life.stopKeep = null
      try {
        pending?.close()
      } catch {
        /* ignore */
      }
      try {
        conn?.close()
      } catch {
        /* ignore */
      }
      peer.destroy()
    },
  }

  peer.on('close', () => {
    peerLog('加入方 Peer 关闭', code)
    if (intentional || !established) return
    if (bag.current.onPeerLost) bag.current.onPeerLost()
    else bag.current.onClose?.('self')
  })

  function rejectRoomFull() {
    peerLog('加入被拒：房间已满', code)
    intentional = true
    if (retryTimer) window.clearTimeout(retryTimer)
    if (failTimer) window.clearTimeout(failTimer)
    life.stopKeep?.()
    life.stopKeep = null
    bag.current.onError?.(ROOM_FULL_MSG)
    try {
      peer.destroy()
    } catch {
      /* ignore */
    }
  }

  function forceReconnect(reason: string) {
    if (intentional || !established) return
    peerLog('强制重连房主', { code, reason })
    const old = conn
    conn = null
    session.conn = null
    life.stopKeep?.()
    life.stopKeep = null
    if (old) {
      try {
        old.close()
      } catch {
        /* ignore */
      }
    }
    bag.current.onDisconnect?.(offlineSide())
    scheduleReconnect(120)
  }

  function attach(next: DataConnection) {
    life.stopKeep?.()
    conn = next
    session.conn = next
    noteHostAlive()
    life.stopKeep = startKeepalive(
      () => conn,
      () => !intentional,
      {
        getLastAlive: () => lastHostAliveAt,
        onStale: (dead) => {
          if (conn !== dead) return
          // 房主刷新后旧通道常仍显示 open，不主动拆就永远接不上新房主
          forceReconnect('host-heartbeat-stale')
        },
      },
    )
    wireConn(next, bag, {
      intentional: () => intentional,
      label: `joiner->${hostId}`,
      onAlive: noteHostAlive,
      onRoomFull: () => {
        if (intentional) return
        rejectRoomFull()
        bag.current.onClose?.('self')
      },
      onUnexpectedClose: () => {
        if (intentional || !established) return
        if (conn && conn !== next) return
        peerLog('与房主断开，准备重连', code)
        conn = null
        session.conn = null
        bag.current.onDisconnect?.(offlineSide())
        scheduleReconnect()
      },
    })
  }

  function scheduleReconnect(delay?: number) {
    if (intentional || !established) return
    // 僵死通道可能仍标 open：只要不是正在握手的 pending，就允许重连
    if (conn?.open && !pending) return
    if (retryTimer) window.clearTimeout(retryTimer)
    const wait = delay ?? Math.min(JOIN_BACKOFF_MS, 350 * Math.max(1, retry))
    retry += 1
    peerLog('计划重连', { code, retry, wait })
    retryTimer = window.setTimeout(() => {
      if (intentional) return
      if (conn?.open) return
      if (peer.destroyed) {
        if (bag.current.onPeerLost) bag.current.onPeerLost()
        else bag.current.onClose?.('self')
        return
      }
      if (!peer.open) {
        if (peer.disconnected) {
          try {
            peer.reconnect()
          } catch {
            /* ignore */
          }
        }
        scheduleReconnect(500)
        return
      }
      try {
        if (pending) {
          try {
            pending.close()
          } catch {
            /* ignore */
          }
          pending = null
        }
        if (failTimer) window.clearTimeout(failTimer)
        peerLog('发起重连', hostId)
        const next = peer.connect(hostId, { reliable: true })
        pending = next
        failTimer = window.setTimeout(() => {
          if (pending !== next) return
          peerLog('重连超时', hostId)
          try {
            next.close()
          } catch {
            /* ignore */
          }
          pending = null
          scheduleReconnect()
        }, 4500)
        next.on('open', () => {
          if (intentional || pending !== next) return
          window.clearTimeout(failTimer)
          pending = null
          retry = 0
          peerLog('重连成功', hostId)
          attach(next)
        })
        next.on('error', (err) => {
          if (pending !== next) return
          peerLog('重连错误', err)
          window.clearTimeout(failTimer)
          pending = null
          scheduleReconnect()
        })
      } catch (err) {
        peerLog('重连异常', err)
        scheduleReconnect()
      }
    }, wait)
  }

  const first = peer.connect(hostId, { reliable: true })
  attach(first)

  try {
    await new Promise<void>((resolve, reject) => {
      let settled = false
      let graceTimer = 0
      const timer = window.setTimeout(() => {
        peerLog('加入超时', { code, timeoutMs })
        finish(() => reject(new Error('连不上，确认对方已进房')))
      }, timeoutMs)
      const finish = (fn: () => void) => {
        if (settled) return
        settled = true
        window.clearTimeout(timer)
        if (graceTimer) window.clearTimeout(graceTimer)
        fn()
      }
      const onFull = (raw: unknown) => {
        if (!isWireRoomFull(raw)) return
        finish(() => reject(new Error(ROOM_FULL_MSG)))
      }
      // open 之后稍等：房主若已满会回 __room-full（host 侧约 80ms 内发出）
      const afterOpen = () => {
        graceTimer = window.setTimeout(() => {
          finish(() => resolve())
        }, 180)
      }
      first.on('open', afterOpen)
      first.on('data', onFull)
      first.on('error', (err) => {
        finish(() => {
          peerLog('首次连接错误', err)
          reject(err)
        })
      })
      if (first.open) afterOpen()
    })
  } catch (err) {
    intentional = true
    life.stopKeep?.()
    life.stopKeep = null
    peer.destroy()
    throw err
  }

  established = true
  peerLog('加入成功', code)
  stopWatch = watchPeer(peer, () => !intentional, () => {
    if (intentional) return
    if (!conn?.open) {
      scheduleReconnect(200)
    } else {
      // 通道假 open（房主已刷新）时，前台唤醒立刻探活，别干等到心跳超时
      const c = conn
      const marked = lastHostAliveAt
      try {
        c.send({ type: '__ping' } satisfies WirePing)
      } catch {
        forceReconnect('wake-ping-fail')
        bag.current.onWake?.()
        return
      }
      window.setTimeout(() => {
        if (intentional || conn !== c) return
        if (lastHostAliveAt === marked) forceReconnect('wake-no-pong')
      }, 500)
    }
    bag.current.onWake?.()
  })
  return session
}
