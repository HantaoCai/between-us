import { describe, expect, it } from 'vitest'
import {
  collectSiteDates,
  countdownLabel,
  datesForSave,
  daysUntil,
  formatDay,
  milestoneDraftFrom,
  nextOccurrence,
  upcomingDates,
  type SiteDate,
} from './nextDates'

const today = new Date(2026, 11, 15)

const meet: SiteDate = {
  id: 'meet',
  kind: 'anniversary',
  title: '相识',
  date: '2026-08-30',
  repeat: 'yearly',
}

describe('nextOccurrence', () => {
  it('rolls a yearly date into the next year after it has passed', () => {
    const next = nextOccurrence(meet, today)
    expect(formatDay(next!)).toBe('2027-08-30')
    expect(daysUntil(next!, today)).toBe(
      daysUntil(new Date(2027, 7, 30), today),
    )
  })

  it('keeps a yearly date that is still ahead this year', () => {
    const next = nextOccurrence(
      { ...meet, date: '2020-12-20' },
      today,
    )
    expect(formatDay(next!)).toBe('2026-12-20')
  })

  it('treats today as zero days', () => {
    const next = nextOccurrence(meet, new Date(2027, 7, 30))
    expect(formatDay(next!)).toBe('2027-08-30')
    expect(daysUntil(next!, new Date(2027, 7, 30))).toBe(0)
  })

  it('drops a one-off date that already passed', () => {
    expect(
      nextOccurrence({ ...meet, id: 'trip', kind: 'plan', repeat: 'once' }, today),
    ).toBeNull()
  })

  it('keeps a one-off date that has not arrived', () => {
    const trip: SiteDate = {
      id: 'trip',
      kind: 'plan',
      title: '去径山',
      date: '2026-12-20',
      repeat: 'once',
    }
    expect(formatDay(nextOccurrence(trip, today)!)).toBe('2026-12-20')
  })

  it('lands Feb 29 on Feb 28 in a non-leap year', () => {
    const leap: SiteDate = {
      id: 'leap',
      kind: 'birthday',
      title: '生日',
      date: '2024-02-29',
      repeat: 'yearly',
    }
    expect(formatDay(nextOccurrence(leap, new Date(2025, 0, 1))!)).toBe('2025-02-28')
    expect(formatDay(nextOccurrence(leap, new Date(2024, 1, 28))!)).toBe('2024-02-29')
  })
})

describe('upcomingDates', () => {
  it('picks the soonest and skips past trips', () => {
    const list = upcomingDates(
      [
        meet,
        {
          id: 'old',
          kind: 'plan',
          title: '已经去过',
          date: '2026-09-01',
          repeat: 'once',
        },
        {
          id: 'soon',
          kind: 'plan',
          title: '周末',
          date: '2026-12-20',
          repeat: 'once',
        },
      ],
      today,
    )
    expect(list.map((item) => item.id)).toEqual(['soon', 'meet'])
    expect(list[0]?.days).toBe(5)
  })
})

describe('collectSiteDates', () => {
  it('keeps 相识 once even if the file repeats it', () => {
    const list = collectSiteDates({
      togetherSince: '2026-08-30',
      togetherLabel: '相识',
      dates: [meet, { ...meet, id: 'again' }],
    })
    expect(list.map((item) => item.id)).toEqual(['meet'])
  })

  it('writes 相识 from togetherSince and keeps other dates', () => {
    const saved = datesForSave(
      [
        meet,
        {
          id: 'her-bday',
          kind: 'birthday',
          title: '软绵绵生日',
          date: '1998-04-02',
          repeat: 'yearly',
        },
      ],
      { togetherSince: '2026-08-30', togetherLabel: '相识' },
    )
    expect(saved.map((item) => item.id)).toEqual(['meet', 'her-bday'])
    expect(saved[0]?.date).toBe('2026-08-30')
  })
})

describe('countdown and milestone draft', () => {
  it('names today and tomorrow', () => {
    expect(countdownLabel(0)).toBe('就是今天')
    expect(countdownLabel(1)).toBe('明天')
    expect(countdownLabel(12)).toBe('还有 12 天')
  })

  it('drafts the next occurrence, not the original year', () => {
    const [next] = upcomingDates([meet], today)
    const draft = milestoneDraftFrom(next!)
    expect(draft.kind).toBe('milestone')
    expect(draft.title).toBe('相识')
    expect(draft.date).toBe('2027-08-30')
    expect(draft.tags).toEqual(['纪念日'])
    expect(draft.body).toContain('2026-08-30')
  })
})
