import { describe, expect, it } from 'vitest'
import {
  pickTonightIndex,
  tonightExtraTurns,
  tonightSpinDelta,
} from './tonightPick'

describe('pickTonightIndex', () => {
  it('stays inside the wheel', () => {
    expect(pickTonightIndex(10, () => 0)).toBe(0)
    expect(pickTonightIndex(10, () => 0.999)).toBe(9)
    expect(pickTonightIndex(10, () => 1)).toBe(9)
    expect(pickTonightIndex(0, () => 0.4)).toBe(0)
    expect(pickTonightIndex(1, () => 0.8)).toBe(0)
  })
})

describe('tonightExtraTurns', () => {
  it('spins four to six full turns', () => {
    expect(tonightExtraTurns(() => 0)).toBe(4)
    expect(tonightExtraTurns(() => 0.999)).toBe(6)
    expect(tonightExtraTurns(() => 1)).toBe(6)
  })
})

describe('tonightSpinDelta', () => {
  it('lands the chosen slice under the top pointer', () => {
    for (const count of [2, 7, 10]) {
      for (let index = 0; index < count; index++) {
        for (const prev of [0, 123.4, -40, 720]) {
          const delta = tonightSpinDelta({
            count,
            index,
            prevRotation: prev,
            extraTurns: 4,
          })
          expect(delta).toBeGreaterThan(0)
          const rotation = prev + delta
          const mod = ((rotation % 360) + 360) % 360
          const slice = 360 / count
          const center = index * slice + slice / 2
          const landed = ((center + mod) % 360 + 360) % 360
          const fromTop = landed > 180 ? landed - 360 : landed
          expect(fromTop).toBeCloseTo(0, 5)
        }
      }
    }
  })
})
