import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { EditModeToggle } from '../components/EditModeToggle'
import { MemoryCardList } from '../components/MemoryCardList'
import { MemoryEditor } from '../components/MemoryEditor'
import { useEditMode } from '../lib/editContext'
import { milestoneMemories } from '../lib/memories'
import { isMilestoneDraft, type MilestoneDraft } from '../lib/nextDates'

function readDraft(state: unknown): MilestoneDraft | null {
  if (!state || typeof state !== 'object' || !('draft' in state)) return null
  const draft = (state as { draft: unknown }).draft
  return isMilestoneDraft(draft) ? draft : null
}

export function MilestonesPage() {
  const { enabled } = useEditMode()
  const location = useLocation()
  const draft = readDraft(location.state)
  const [creating, setCreating] = useState(() => Boolean(draft))
  const navigate = useNavigate()

  return (
    <section className="mx-auto w-full max-w-3xl px-5 pb-20 pt-4 sm:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display rise-in text-4xl text-[var(--ink)] sm:text-5xl">里程碑</h1>
          <p className="rise-in rise-in-delay-1 mt-3 text-[var(--ink-soft)]">
            一年里只留会反复想起的转折，不记每一顿饭。
          </p>
        </div>
        {enabled ? (
          <button
            type="button"
            className="bg-[var(--leaf)] px-4 py-2 text-sm text-[var(--foam)]"
            onClick={() => setCreating((v) => !v)}
          >
            {creating ? '收起' : '新建'}
          </button>
        ) : null}
      </div>

      {draft && !enabled ? (
        <p className="mt-6 text-sm text-[var(--ink-soft)]">
          打开编辑后，可以把「{draft.title}」写成里程碑。
          <EditModeToggle className="ml-3" />
        </p>
      ) : null}

      {creating && enabled ? (
        <MemoryEditor
          mode="create"
          initial={draft ?? { kind: 'milestone' }}
          onCancel={() => setCreating(false)}
          onSaved={(slug) => {
            setCreating(false)
            navigate(`/m/${slug}`)
          }}
        />
      ) : null}

      <MemoryCardList
        items={milestoneMemories}
        empty="还没有里程碑。把真正重要的几件事写在这里。"
      />
    </section>
  )
}
