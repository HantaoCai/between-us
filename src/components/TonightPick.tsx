import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  pickTonightIndex,
  tonightExtraTurns,
  tonightSpinDelta,
} from '../lib/tonightPick'

const SPIN_MS = 3800

const SLICES = [
  { bg: '#5c5348', ink: '#f7f4ee' },
  { bg: '#f7f4ee', ink: '#2a2218' },
]

/** 奇数格时首尾会撞色，最后一格换一档暖色 */
const SEAM_SLICE = { bg: '#c4a574', ink: '#2a2218' }

export type TonightGame = {
  id: string
  title: string
}

function sliceTone(index: number, count: number) {
  if (count % 2 === 1 && index === count - 1) return SEAM_SLICE
  return SLICES[index % SLICES.length]!
}

export function TonightPick({
  games,
  disabled,
  onPick,
}: {
  games: TonightGame[]
  disabled?: boolean
  onPick: (id: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [spinning, setSpinning] = useState(false)
  const [rotation, setRotation] = useState(0)
  const [pickedIndex, setPickedIndex] = useState<number | null>(null)
  const rotationRef = useRef(0)
  const timerRef = useRef(0)
  const cardRef = useRef<HTMLDivElement>(null)

  const slice = games.length > 0 ? 360 / games.length : 360
  const picked = pickedIndex != null ? games[pickedIndex] : undefined

  const wheelStyle = useMemo(() => {
    if (games.length === 0) {
      return { background: 'radial-gradient(circle at 40% 35%, #f7f4ee, #ebe4d8)' }
    }
    const stops = games.map((_, i) => {
      const color = sliceTone(i, games.length).bg
      const start = (i * slice).toFixed(2)
      const end = ((i + 1) * slice).toFixed(2)
      return `${color} ${start}deg ${end}deg`
    })
    return {
      background: `conic-gradient(from 0deg, ${stops.join(', ')})`,
      transform: `rotate(${rotation}deg)`,
      transition: spinning
        ? `transform ${SPIN_MS}ms cubic-bezier(0.08, 0.82, 0.08, 1)`
        : 'none',
    }
  }, [games, rotation, slice, spinning])

  useEffect(() => {
    return () => window.clearTimeout(timerRef.current)
  }, [])

  function resetWheel() {
    window.clearTimeout(timerRef.current)
    setSpinning(false)
    setPickedIndex(null)
    setRotation(0)
    rotationRef.current = 0
  }

  function close() {
    resetWheel()
    setOpen(false)
  }

  useEffect(() => {
    if (!open) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    cardRef.current?.focus()
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') close()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = prev
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  function spin() {
    if (spinning || games.length < 2) return
    const index = pickTonightIndex(games.length)
    const delta = tonightSpinDelta({
      count: games.length,
      index,
      prevRotation: rotationRef.current,
      extraTurns: tonightExtraTurns(),
    })
    const reduce =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    setPickedIndex(null)
    setRotation((prev) => {
      const next = prev + delta
      rotationRef.current = next
      return next
    })
    if (reduce) {
      setSpinning(false)
      setPickedIndex(index)
      return
    }
    setSpinning(true)
    window.clearTimeout(timerRef.current)
    timerRef.current = window.setTimeout(() => {
      setSpinning(false)
      setPickedIndex(index)
    }, SPIN_MS)
  }

  function playThis() {
    if (!picked || spinning) return
    const id = picked.id
    close()
    onPick(id)
  }

  if (games.length < 2) return null

  return (
    <>
      <button
        type="button"
        className="tonight-open"
        disabled={disabled}
        onClick={() => {
          resetWheel()
          setOpen(true)
        }}
      >
        今晚玩哪个
      </button>
      {open
        ? createPortal(
            <div
              className="tonight-backdrop"
              onClick={close}
            >
              <div
                ref={cardRef}
                className="tonight-card"
                role="dialog"
                aria-modal="true"
                aria-labelledby="tonight-title"
                tabIndex={-1}
                onClick={(e) => e.stopPropagation()}
              >
                <h2 id="tonight-title" className="font-display tonight-title">
                  今晚玩哪个
                </h2>
                <div
                  className={['tonight-stage', spinning ? 'is-spinning' : '']
                    .filter(Boolean)
                    .join(' ')}
                >
                  <div className="tonight-ring" aria-hidden />
                  <div className="tonight-pointer" aria-hidden />
                  <div className="tonight-wheel" style={wheelStyle} aria-hidden>
                    {games.map((game, i) => {
                      const angle = i * slice + slice / 2
                      const tone = sliceTone(i, games.length)
                      const flip = angle > 90 && angle < 270
                      return (
                        <span
                          key={game.id}
                          className="tonight-label"
                          style={{
                            transform: `rotate(${angle}deg) translateY(-3.85rem)`,
                          }}
                        >
                          <span
                            className="tonight-label-text"
                            style={{
                              color: tone.ink,
                              transform: `translate(-50%, -50%) rotate(${flip ? 180 : 0}deg)`,
                            }}
                          >
                            {game.title}
                          </span>
                        </span>
                      )
                    })}
                  </div>
                  <button
                    type="button"
                    className="tonight-hub"
                    disabled={spinning}
                    onClick={spin}
                  >
                    {spinning ? '…' : picked ? '再转' : '转'}
                  </button>
                </div>
                <p className="tonight-status" role="status">
                  {picked && !spinning ? (
                    <span className="font-display tonight-result">
                      今晚 · {picked.title}
                    </span>
                  ) : (
                    <span className="tonight-hint">
                      {spinning ? '转着…' : '点中间转一圈'}
                    </span>
                  )}
                </p>
                <div className="tonight-actions">
                  <button
                    type="button"
                    className="game-lobby-primary"
                    disabled={!picked || spinning}
                    onClick={playThis}
                  >
                    就玩这个
                  </button>
                  <button
                    type="button"
                    className="game-lobby-ghost"
                    onClick={close}
                  >
                    先不玩
                  </button>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  )
}
