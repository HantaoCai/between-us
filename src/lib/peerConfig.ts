import type { PeerJSOption } from 'peerjs'

/** 与 vite/peerServerPlugin.ts 保持一致 */
const DEV_PEER_PATH = '/between-us'

/** 对方短暂掉线：本方仍可走自己的回合，重连后靠权威状态同步 */
export const PEER_TEMP_AWAY_MSG =
  '对方暂时离开，你仍可操作；连上后会自动同步进度'

/** 本方网络断了：别说成对方离开 */
export const PEER_SELF_AWAY_MSG = '你这边网络断了，正在重连；恢复后自动同步进度'

/** 分不清是谁断的（WebRTC 通道断开） */
export const PEER_LINK_AWAY_MSG = '连接暂时断开，正在重连；恢复后自动同步进度'

/** 通道关闭文案（与 temporarily away 区分时可单独传给 createPeerAwayHandlers） */
export const PEER_CLOSED_MSG = '对方断开了'

/** 本方连接彻底断开（被顶替、房间解散、重连放弃等） */
export const PEER_SELF_CLOSED_MSG = '你这边连接断开了，点「同步」或重新进房'

/** 按断开的一方选提示，避免自己掉线却显示「对方离开」 */
export function peerAwayMsg(
  side: 'self' | 'peer' | undefined,
  peerMsg: string = PEER_TEMP_AWAY_MSG,
): string {
  if (side === 'self') return PEER_SELF_AWAY_MSG
  if (side === 'peer') return peerMsg
  return PEER_LINK_AWAY_MSG
}

/** 点「申请再来」时还没连上 */
export const PEER_NOT_CONNECTED_ASK_MSG = '还没连上对方，连上后再申请'

/** 点「同步」时还没连上 */
export const PEER_NOT_CONNECTED_SYNC_MSG = '还没连上对方，连上后再同步'

/** 对方拒绝再来一局 */
export const PEER_REMATCH_REJECTED_MSG = '对方不同意再来一局'

/**
 * 国内运营商常见对称 NAT，仅靠 Google STUN 很容易连不上。
 * STUN 精简；TURN 保留 UDP80 + UDP443 + TCP443，避免只留一条时扫码进房卡死。
 */
const ICE_CONFIG: NonNullable<PeerJSOption['config']> = {
  iceServers: [
    { urls: 'stun:stun.qq.com' },
    { urls: 'stun:stun.cloudflare.com:3478' },
    {
      urls: 'turn:openrelay.metered.ca:80',
      username: 'openrelayproject',
      credential: 'openrelayproject',
    },
    {
      urls: 'turn:openrelay.metered.ca:443',
      username: 'openrelayproject',
      credential: 'openrelayproject',
    },
    {
      urls: 'turn:openrelay.metered.ca:443?transport=tcp',
      username: 'openrelayproject',
      credential: 'openrelayproject',
    },
  ],
  // 预收集会拖慢首连；按需收集即可
  iceCandidatePoolSize: 0,
}

/**
 * 每次新建 Peer 时取配置。
 * 开发态走本页同主机的 Vite 代理 PeerServer；线上仍用 PeerJS 云信令。
 */
export function getPeerOptions(): PeerJSOption {
  const base: PeerJSOption = {
    debug: 1,
    config: ICE_CONFIG,
  }

  if (import.meta.env.DEV && typeof window !== 'undefined') {
    const secure = window.location.protocol === 'https:'
    const port = Number(window.location.port) || (secure ? 443 : 80)
    return {
      ...base,
      // '/' = 用当前页面 hostname，电脑/手机同局域网都能打到同一信令
      host: '/',
      port,
      path: DEV_PEER_PATH,
      secure,
    }
  }

  return base
}

/** @deprecated 用 getPeerOptions()，开发态要按当前页面主机拼信令 */
export const PEER_OPTIONS: PeerJSOption = {
  debug: 1,
  config: ICE_CONFIG,
}

/** 把 PeerJS 英文错误收成可读中文 */
export function friendlyPeerError(err: unknown, fallback = '连接失败'): string {
  const msg = err instanceof Error ? err.message : String(err ?? '')
  if (/Lost connection to server/i.test(msg)) {
    return '信令断了，点重新进房再试（开发时请用局域网地址打开两边）'
  }
  if (/unavailable-id|is taken|already in use/i.test(msg)) {
    return '房间号还被旧连接占着，点重新进房再试一次'
  }
  if (/Could not connect to peer/i.test(msg)) {
    return '连不上对方，确认对方还在房间里'
  }
  if (/不允许旁观/i.test(msg)) return '房间不允许旁观，对战席已满'
  if (/房间已满/i.test(msg)) return '房间已满'
  if (/超过 24 小时|自动解散/i.test(msg)) return '房间已超过 24 小时，已自动解散'
  if (/中继/i.test(msg)) return msg
  if (/连信令超时|连不上/i.test(msg)) return msg
  return msg || fallback
}
