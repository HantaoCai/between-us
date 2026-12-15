import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import site from '../data/site.json'
import { saveSite } from '../lib/editApi'
import { useEditMode } from '../lib/editContext'
import { TOGETHER_LABEL, TOGETHER_SINCE } from '../lib/memories'
import {
  collectSiteDates,
  countdownLabel,
  dateKindLabel,
  datesForSave,
  milestoneDraftFrom,
  upcomingDates,
  type DateKind,
  type DateRepeat,
  type SiteDate,
  type UpcomingDate,
} from '../lib/nextDates'

const KIND_OPTIONS: DateKind[] = ['birthday', 'anniversary', 'plan']

function freshId(): string {
  return `nd-${Date.now().toString(36)}`
}

export function NextDateCorner() {
  const navigate = useNavigate()
  const { enabled } = useEditMode()
  const [open, setOpen] = useState(false)
  const [items, setItems] = useState<SiteDate[]>(() => collectSiteDates(site))
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [kind, setKind] = useState<DateKind>('birthday')
  const [title, setTitle] = useState('')
  const [date, setDate] = useState('')
  const [place, setPlace] = useState('')
  const [repeat, setRepeat] = useState<DateRepeat>('yearly')

  const upcoming = useMemo(() => upcomingDates(items), [items])
  const nearest = upcoming[0]
  const selected =
    upcoming.find((item) => item.id === selectedId) ?? nearest

  useEffect(() => {
    if (!open) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = prev
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  function chooseKind(next: DateKind) {
    setKind(next)
    setRepeat(next === 'plan' ? 'once' : 'yearly')
  }

  async function persist(next: SiteDate[]) {
    const saved = datesForSave(next, {
      togetherSince: TOGETHER_SINCE,
      togetherLabel: TOGETHER_LABEL,
    })
    setBusy(true)
    setError('')
    try {
      await saveSite({
        togetherSince: TOGETHER_SINCE,
        togetherLabel: TOGETHER_LABEL,
        dates: saved,
      })
      setItems(
        collectSiteDates({
          togetherSince: TOGETHER_SINCE,
          togetherLabel: TOGETHER_LABEL,
          dates: saved,
        }),
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败')
      throw err
    } finally {
      setBusy(false)
    }
  }

  async function onAdd(e: FormEvent) {
    e.preventDefault()
    const nextTitle = title.trim()
    if (!nextTitle || !date || busy) return
    const row: SiteDate = {
      id: freshId(),
      kind,
      title: nextTitle,
      date,
      repeat,
      ...(place.trim() ? { place: place.trim() } : {}),
    }
    try {
      await persist([...items, row])
      setTitle('')
      setDate('')
      setPlace('')
      setSelectedId(row.id)
    } catch {
      /* persist 已写入 error */
    }
  }

  async function onRemove(item: UpcomingDate) {
    if (busy || item.id === 'meet') return
    try {
      await persist(items.filter((row) => row.id !== item.id))
      if (selectedId === item.id) setSelectedId(null)
    } catch {
      /* persist 已写入 error */
    }
  }

  function writeMilestone(item: UpcomingDate) {
    setOpen(false)
    navigate('/milestones', { state: { draft: milestoneDraftFrom(item) } })
  }

  if (!nearest) return null

  return (
    <>
      <div className="next-date-dock">
        <div className="next-date-rail">
          <button
            type="button"
            className="next-date-chip"
            onClick={() => {
              setSelectedId(nearest.id)
              setError('')
              setOpen(true)
            }}
            aria-label={`${nearest.title}，${countdownLabel(nearest.days)}，${nearest.next}`}
          >
            <span className="next-date-kicker">下一个日子</span>
            <span className="next-date-count">{countdownLabel(nearest.days)}</span>
            <span className="next-date-name">{nearest.title}</span>
          </button>
        </div>
      </div>
      {open
        ? createPortal(
            <div className="next-date-backdrop" onClick={() => setOpen(false)}>
              <div
                className="next-date-card"
                role="dialog"
                aria-modal="true"
                aria-labelledby="next-date-title"
                tabIndex={-1}
                onClick={(e) => e.stopPropagation()}
              >
                <h2 id="next-date-title" className="font-display next-date-title">
                  下一个日子
                </h2>
                <ul className="next-date-list">
                  {upcoming.map((item) => {
                    const on = item.id === selected?.id
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          className={on ? 'is-on' : ''}
                          onClick={() => setSelectedId(item.id)}
                        >
                          <span className="next-date-row-main">
                            <span className="next-date-row-kind">
                              {dateKindLabel(item.kind)}
                            </span>
                            <span className="next-date-row-title">{item.title}</span>
                            <span className="next-date-row-when">
                              {countdownLabel(item.days)} · {item.next.slice(5).replace('-', '/')}
                              {item.place ? ` · ${item.place}` : ''}
                            </span>
                          </span>
                        </button>
                        {enabled && item.id !== 'meet' ? (
                          <button
                            type="button"
                            className="next-date-remove"
                            disabled={busy}
                            onClick={() => void onRemove(item)}
                          >
                            去掉
                          </button>
                        ) : null}
                      </li>
                    )
                  })}
                </ul>
                {selected ? (
                  <button
                    type="button"
                    className="next-date-write"
                    onClick={() => writeMilestone(selected)}
                  >
                    写成里程碑
                  </button>
                ) : null}
                {enabled ? (
                  <form className="next-date-form" onSubmit={(e) => void onAdd(e)}>
                    <p className="next-date-form-label">再记一个</p>
                    <div className="next-date-kinds" role="tablist" aria-label="日子类型">
                      {KIND_OPTIONS.map((id) => (
                        <button
                          key={id}
                          type="button"
                          role="tab"
                          aria-selected={kind === id}
                          className={kind === id ? 'is-on' : ''}
                          onClick={() => chooseKind(id)}
                        >
                          {dateKindLabel(id)}
                        </button>
                      ))}
                    </div>
                    <input
                      className="next-date-input"
                      value={title}
                      maxLength={24}
                      placeholder={kind === 'plan' ? '去哪里、做什么' : '叫什么'}
                      onChange={(e) => setTitle(e.target.value)}
                    />
                    <input
                      className="next-date-input"
                      type="date"
                      value={date}
                      onChange={(e) => setDate(e.target.value)}
                      required
                    />
                    <input
                      className="next-date-input"
                      value={place}
                      maxLength={40}
                      placeholder="地点，可空"
                      onChange={(e) => setPlace(e.target.value)}
                    />
                    <label className="next-date-repeat">
                      <input
                        type="checkbox"
                        checked={repeat === 'yearly'}
                        onChange={(e) => setRepeat(e.target.checked ? 'yearly' : 'once')}
                      />
                      每年都有
                    </label>
                    <button
                      type="submit"
                      className="next-date-write"
                      disabled={busy || !title.trim() || !date}
                    >
                      {busy ? '记着…' : '记下'}
                    </button>
                  </form>
                ) : null}
                {error ? <p className="next-date-error">{error}</p> : null}
                <button
                  type="button"
                  className="next-date-close"
                  onClick={() => setOpen(false)}
                >
                  先看着
                </button>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  )
}
