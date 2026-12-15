// 다시 보기 화면이 대화를 읽고 바꾸는 곳. 맥에 저장한 기록과 예시가 같은 모양을 따른다.
import { CAPTURE_PATH } from '../src/capture/format'
import type { Review, StoredConversation } from './conversation'

export interface ConversationSource {
  /** 최근 대화부터 */
  list(): Promise<StoredConversation[]>
  /** 채점을 시작하기 전에 확인받을 글 */
  judgeNotice(sentences: number): Promise<string>
  judge(id: string, index: number): Promise<void>
  review(id: string, index: number, review: Review): Promise<void>
  remove(id: string): Promise<void>
}

/** 개발 서버(scripts/captureServer.ts)가 맥에 저장한 실제 기록 */
export const savedConversations: ConversationSource = {
  list: async () => await (await request('GET', '')).json() as StoredConversation[],
  async judgeNotice(sentences) {
    const { host, model } = await (await request('GET', '/judge')).json() as { host: string; model: string }
    return `이 대화의 ${sentences}문장을 ${host}의 ${model}에 보내 눈치 점수를 매길까요?\n\n상대가 한 말과 앞 대화, 안경에 뜬 해석·추천이 글자 그대로 나갑니다.`
  },
  async judge(id, index) {
    await request('POST', `/${id}/judgments`, { index })
  },
  async review(id, index, review) {
    await request('POST', `/${id}/reviews`, { index, ...review })
  },
  async remove(id) {
    await request('DELETE', `/${id}`)
  },
}

async function request(method: string, path: string, body?: unknown): Promise<Response> {
  const response = await fetch(CAPTURE_PATH + path, {
    method,
    ...(body === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
  })
  if (!response.ok) throw new Error(await response.text())
  return response
}
