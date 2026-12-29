import { describe, expect, it } from 'vitest'
import { chooseCandidate, fromUciMove, toUciMove, uciPosition, xiangqiFen } from './pikafish'
import { initialXiangqiBoard, playMove } from './xiangqi'
import { xiangqiLevel } from './xiangqiLevel'

describe('皮卡鱼', () => {
  it('把局面和着法翻成 UCI', () => {
    const start = initialXiangqiBoard()
    expect(xiangqiFen(start, 'red')).toBe('rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1')
    expect(toUciMove({ from: 70, to: 67 })).toBe('h2e2')
    expect(fromUciMove('h2e2')).toEqual({ from: 70, to: 67 })
    expect(fromUciMove('(none)')).toBeNull()
    const a = playMove(start, { from: 70, to: 67 })!
    expect(uciPosition(a.board, 'black', [a.played])).toBe(`position fen ${xiangqiFen(start, 'red')} moves h2e2`)
  })

  it('低难度允许挑次优着，高难度只走最佳着', () => {
    const a = { move: { from: 70, to: 67 }, cp: 50, mate: 0 }
    const b = { move: { from: 88, to: 69 }, cp: 0, mate: 0 }
    const c = { move: { from: 81, to: 72 }, cp: -500, mate: 0 }
    expect(chooseCandidate([a, b, c], xiangqiLevel('easy'), undefined, () => 0.99)).toEqual(b.move)
    expect(chooseCandidate([a, b, c], xiangqiLevel('hard'), undefined, () => 0.99)).toEqual(a.move)
    expect(chooseCandidate([a, b], xiangqiLevel('hard'), (m) => (m === b.move ? 80 : 0))).toEqual(b.move)
  })
})
