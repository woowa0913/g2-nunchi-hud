// 예시 대화를 저장한 기록처럼 내준다. 파일에 쓰지 않고 심판도 부르지 않으며, 새로 고치면 처음으로 돌아간다.
import { buildConversation, type StoredRecord, type TurnJudgment } from './conversation'
import { sampleConversations } from './sampleConversations'
import type { ConversationSource } from './source'

const JUDGE_DELAY_MS = 300

export function createSampleSource(now: Date): ConversationSource {
  const samples = new Map(sampleConversations(now).map(sample => [sample.id, sample]))
  const sampleOf = (id: string) => {
    const sample = samples.get(id)
    if (!sample) throw new Error('지운 예시예요')
    return sample
  }
  return {
    list: async () => [...samples.values()].map(({ records }) => buildConversation(structuredClone(records))).sort((a, b) => b.startedAt.localeCompare(a.startedAt)),
    judgeNotice: async sentences => `예시 ${sentences}문장에 미리 적어 둔 판정을 채울까요?\n\n예시라서 아무것도 보내지 않습니다.`,
    async judge(id, index) {
      await new Promise(resolve => setTimeout(resolve, JUDGE_DELAY_MS))
      const { records, judgments } = sampleOf(id)
      const judgment = judgments.get(index)
      if (!judgment) throw new Error(`예시 ${index}번 문장에 적어 둔 판정이 없어요`)
      records.push({ type: 'judgment', index, judgment })
    },
    async review(id, index, review) {
      sampleOf(id).records.push({ type: 'review', index, review })
    },
    async remove(id) {
      samples.delete(id)
    },
  }
}

export interface Sample {
  id: string
  records: StoredRecord[]
  /** 문장 번호 → 미리 적어 둔 판정 */
  judgments: Map<number, TurnJudgment>
}
