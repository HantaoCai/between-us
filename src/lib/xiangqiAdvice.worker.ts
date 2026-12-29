import { xiangqiAdvice, type XiangqiAdviceReply, type XiangqiAdviceRequest } from './xiangqiAdvice'

self.onmessage = (event: MessageEvent<XiangqiAdviceRequest>) => {
  const reply: XiangqiAdviceReply = { id: event.data.id, move: xiangqiAdvice(event.data) }
  self.postMessage(reply)
}
