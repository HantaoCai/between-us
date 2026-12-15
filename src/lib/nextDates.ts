export type DateKind = 'birthday' | 'anniversary' | 'plan'
export type DateRepeat = 'yearly' | 'once'

export type SiteDate = {
  id: string
  kind: DateKind
  title: string
  /** YYYY-MM-DD。每年重复时只取月和日。 */
  date: string
  repeat: DateRepeat
  place?: string
}

export type UpcomingDate = SiteDate & {
  /** 下一次落到日历上的那天 */
  next: string
  days: number
}

export type MilestoneDraft = {
  kind: 'milestone'
  title: string
  date: string
  place: string
  mood: string
  tags: string[]
  body: string
}

const KINDS = new Set<DateKind>(['birthday', 'anniversary', 'plan'])
const REPEATS = new Set<DateRepeat>(['yearly', 'once'])
const MEET_ID = 'meet'

export function dateKindLabel(kind: DateKind): string {
  if (kind === 'birthday') return '生日'
  if (kind === 'plan') return '行程'
  return '纪念日'
}

export function countdownLabel(days: number): string {
  if (days <= 0) return '就是今天'
  if (days === 1) return '明天'
  return `还有 ${days} 天`
}

export function parseDay(iso: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim())
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const date = new Date(year, month - 1, day)
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null
  }
  return date
}

export function formatDay(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

/** 闰年 2 月 29 日在平年落到 2 月 28 日 */
function dateOnYear(year: number, month: number, day: number): Date {
  const date = new Date(year, month, day)
  if (date.getMonth() !== month) return new Date(year, month + 1, 0)
  return date
}

export function daysUntil(next: Date, today: Date): number {
  const ms = startOfDay(next).getTime() - startOfDay(today).getTime()
  return Math.round(ms / 86_400_000)
}

/** 下一次发生的日期；一次性且已过去则返回 null */
export function nextOccurrence(item: SiteDate, today: Date): Date | null {
  const start = parseDay(item.date)
  if (!start) return null
  const day = startOfDay(today)
  if (item.repeat === 'once') {
    return start.getTime() >= day.getTime() ? start : null
  }
  let occ = dateOnYear(day.getFullYear(), start.getMonth(), start.getDate())
  if (occ.getTime() < day.getTime()) {
    occ = dateOnYear(day.getFullYear() + 1, start.getMonth(), start.getDate())
  }
  return occ
}

export function upcomingDates(items: SiteDate[], today = new Date()): UpcomingDate[] {
  const list: UpcomingDate[] = []
  for (const item of items) {
    const next = nextOccurrence(item, today)
    if (!next) continue
    list.push({
      ...item,
      next: formatDay(next),
      days: daysUntil(next, today),
    })
  }
  list.sort((a, b) => a.days - b.days || a.title.localeCompare(b.title, 'zh'))
  return list
}

export function togetherDate(since: string, label: string): SiteDate | null {
  if (!parseDay(since)) return null
  const title = label.trim().slice(0, 24) || '相识'
  return {
    id: MEET_ID,
    kind: 'anniversary',
    title,
    date: since,
    repeat: 'yearly',
  }
}

function isReservedId(id: string): boolean {
  return id === MEET_ID || id === 'together'
}

function isSameMeet(item: SiteDate, meet: SiteDate): boolean {
  return (
    isReservedId(item.id) ||
    (item.kind === 'anniversary' &&
      item.repeat === 'yearly' &&
      item.title === meet.title &&
      item.date.slice(5) === meet.date.slice(5))
  )
}

export function normalizeSiteDates(raw: unknown): SiteDate[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: SiteDate[] = []
  for (const row of raw) {
    if (!row || typeof row !== 'object') continue
    const item = row as Record<string, unknown>
    const date = String(item.date ?? '').trim()
    if (!parseDay(date)) continue
    const kind = String(item.kind ?? '') as DateKind
    if (!KINDS.has(kind)) continue
    const title = String(item.title ?? '').trim().slice(0, 24)
    if (!title) continue
    const repeatRaw = String(item.repeat ?? '') as DateRepeat
    const repeat = REPEATS.has(repeatRaw)
      ? repeatRaw
      : kind === 'plan'
        ? 'once'
        : 'yearly'
    let id = String(item.id ?? '').trim().slice(0, 40)
    if (!id || seen.has(id)) id = `nd-${out.length + 1}-${date}`
    if (seen.has(id)) continue
    seen.add(id)
    const place = String(item.place ?? '').trim().slice(0, 40)
    out.push({
      id,
      kind,
      title,
      date,
      repeat,
      ...(place ? { place } : {}),
    })
  }
  return out
}

/** 相识日始终在列，和 site.json 里同名条目合并成一条 */
export function collectSiteDates(site: {
  togetherSince: string
  togetherLabel: string
  dates?: unknown
}): SiteDate[] {
  const meet = togetherDate(site.togetherSince, site.togetherLabel)
  const extra = normalizeSiteDates(site.dates).filter(
    (item) => !meet || !isSameMeet(item, meet),
  )
  return meet ? [meet, ...extra] : extra
}

/** 写回 site.json：相识日跟 togetherSince 走，其余原样保留 */
export function datesForSave(
  items: SiteDate[],
  site: { togetherSince: string; togetherLabel: string },
): SiteDate[] {
  const meet = togetherDate(site.togetherSince, site.togetherLabel)
  const extra = normalizeSiteDates(items).filter(
    (item) => !meet || !isSameMeet(item, meet),
  )
  return meet ? [meet, ...extra] : extra
}

export function milestoneDraftFrom(item: UpcomingDate): MilestoneDraft {
  const place = item.place?.trim() ?? ''
  let body = `${item.next}，${item.title}。`
  if (item.kind === 'anniversary') {
    body = `${item.next}，${item.title}。从 ${item.date} 算起。`
  } else if (item.kind === 'plan' && place) {
    body = `${item.next}，${item.title}，在${place}。`
  }
  return {
    kind: 'milestone',
    title: item.title,
    date: item.next,
    place,
    mood: '',
    tags: [dateKindLabel(item.kind)],
    body,
  }
}

export function isMilestoneDraft(raw: unknown): raw is MilestoneDraft {
  if (!raw || typeof raw !== 'object') return false
  const draft = raw as Partial<MilestoneDraft>
  return (
    draft.kind === 'milestone' &&
    typeof draft.title === 'string' &&
    typeof draft.date === 'string' &&
    parseDay(draft.date) !== null &&
    typeof draft.place === 'string' &&
    Array.isArray(draft.tags) &&
    typeof draft.body === 'string'
  )
}
