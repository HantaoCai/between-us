export type XiangqiLevelId = 'easy' | 'normal' | 'hard' | 'hell'
export type XiangqiLevelScope = 'bot' | 'advice'

export type XiangqiLevel = {
  id: XiangqiLevelId
  name: string
  hint: string
  /** 搜索深度上限 */
  depth: number
  /** 单步思考时间上限（毫秒） */
  movetime: number
  /** 同时看几路候选 */
  multipv: number
  /** 候选比最佳着法差多少厘兵以内都可能被选中 */
  slack: number
}

/**
 * 皮卡鱼棋力远超人类，千万别让它全功率跑，不然普通玩家连 20 回合都撑不住。
 * 皮卡鱼没有 Skill Level 选项，这里用 go depth / go movetime 限制搜索，
 * 低档再借助 MultiPV 从几路候选里挑，模拟人类会走的软着。
 */
export const XIANGQI_LEVELS: readonly XiangqiLevel[] = [
  { id: 'easy', name: '入门', hint: '偶尔失误', depth: 2, movetime: 100, multipv: 10, slack: 220 },
  { id: 'normal', name: '进阶', hint: '有来有回', depth: 5, movetime: 200, multipv: 4, slack: 70 },
  { id: 'hard', name: '大师', hint: '极少出错', depth: 10, movetime: 500, multipv: 1, slack: 0 },
  { id: 'hell', name: '绝望', hint: '难以招架', depth: 18, movetime: 1000, multipv: 1, slack: 0 },
]

const DEFAULTS: Record<XiangqiLevelScope, XiangqiLevelId> = { bot: 'normal', advice: 'hard' }
const memory: Partial<Record<XiangqiLevelScope, XiangqiLevelId>> = {}
const key = (scope: XiangqiLevelScope) => `between-us:xiangqi-${scope}-level`

export function xiangqiLevel(id: string): XiangqiLevel {
  return XIANGQI_LEVELS.find((l) => l.id === id) ?? XIANGQI_LEVELS[1]!
}

export function readXiangqiLevel(scope: XiangqiLevelScope): XiangqiLevelId {
  if (memory[scope]) return memory[scope]
  try {
    const saved = localStorage.getItem(key(scope))
    return XIANGQI_LEVELS.find((l) => l.id === saved)?.id ?? DEFAULTS[scope]
  } catch {
    return DEFAULTS[scope]
  }
}

export function saveXiangqiLevel(scope: XiangqiLevelScope, id: XiangqiLevelId) {
  memory[scope] = id
  try {
    localStorage.setItem(key(scope), id)
  } catch {
    // 存不下也照样这一次里生效
  }
}
