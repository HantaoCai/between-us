import { useEffect, useRef, useState } from 'react'
import { pikafishMove } from './pikafish'
import type { ChessBoard, ChessMove, ChessPlayed, ChessSide } from './chess'
import { chessAdvice, type ChessAdviceReply, type ChessAdviceRequest } from './chessAdvice'
import type { ChessLevelId } from './chessLevel'

type Advice = {
  board: ChessBoard
  side: ChessSide
  scope: string
  move: ChessMove | null
  thinking: boolean
}

/** 在后台用皮卡鱼算 AI 支招；盘面一变，旧的建议自动作废 */
export function useChessAdvice(board: ChessBoard, side: ChessSide, scope: string) {
  const [advice, setAdvice] = useState<Advice | null>(null)
  const workerRef = useRef<Worker | null>(null)
  const idRef = useRef(0)
  const latestRef = useRef({ board, side, scope })

  useEffect(() => {
    latestRef.current = { board, side, scope }
  }, [board, side, scope])

  useEffect(
    () => () => {
      idRef.current += 1
      workerRef.current?.terminate()
      workerRef.current = null
    },
    [],
  )

  function cancel() {
    idRef.current += 1
    workerRef.current?.terminate()
    workerRef.current = null
    setAdvice(null)
  }

  function ask(history: readonly ChessPlayed[], level: ChessLevelId, onMove: (move: ChessMove) => void) {
    cancel()
    const id = idRef.current
    const request: ChessAdviceRequest = { id, board, side, history }
    const pending: Advice = { board, side, scope, move: null, thinking: true }
    setAdvice(pending)

    const finish = (move: ChessMove | null) => {
      if (id !== idRef.current) return
      workerRef.current?.terminate()
      workerRef.current = null
      const now = latestRef.current
      if (now.board !== request.board || now.side !== request.side || now.scope !== scope) {
        setAdvice(null)
        return
      }
      setAdvice({ ...pending, move, thinking: false })
      if (move) onMove(move)
    }
    const inline = () => {
      if (id !== idRef.current) return
      workerRef.current?.terminate()
      workerRef.current = null
      window.setTimeout(() => {
        if (id === idRef.current) finish(chessAdvice(request))
      }, 30)
    }

    pikafishMove(board, side, history, { level, cancelled: () => id !== idRef.current || latestRef.current.board !== board }).then(finish, () => {
      if (id !== idRef.current) return
      try {
        const worker = new Worker(new URL('./chessAdvice.worker.ts', import.meta.url), { type: 'module' })
        workerRef.current = worker
        worker.onmessage = (event: MessageEvent<ChessAdviceReply>) => finish(event.data.move)
        worker.onerror = inline
        worker.postMessage(request)
      } catch {
        inline()
      }
    })
  }

  const current = advice && advice.board === board && advice.side === side && advice.scope === scope ? advice : null
  return { current, ask, cancel }
}
