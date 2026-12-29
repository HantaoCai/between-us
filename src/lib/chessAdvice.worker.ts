import { chessAdvice, type ChessAdviceReply, type ChessAdviceRequest } from './chessAdvice'

self.onmessage = (event: MessageEvent<ChessAdviceRequest>) => {
  const reply: ChessAdviceReply = { id: event.data.id, move: chessAdvice(event.data) }
  self.postMessage(reply)
}
