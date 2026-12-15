// 기록 중인 대화 하나를 문장마다 맥의 심판에게 채점시켜 눈치 점수를 바로바로 낸다. 문장마다 점수만 받는다.
import type { ScoreStatus } from '../hud/recap'
import { CAPTURE_PATH, nunchiScore, scoredAnswer, type CaptureRecord } from './format'

export type LiveScore = ReturnType<typeof createLiveScore>

export function createLiveScore(id: string, fetchImpl: typeof fetch, on: { changed(): void; failed(reason: string): void }) {
  /** 문장 번호 → 채점을 맡긴 답. 채점할 답이 바뀌면 다시 맡긴다 */
  const asked = new Map<number, number>()
  /** 문장 번호 → 문장 점수. 심판이 볼 항목이 없었으면 null */
  const scores = new Map<number, number | null>()
  let waiting = 0
  let failed = 0

  async function ask(index: number, answer: number) {
    asked.set(index, answer)
    waiting++
    on.changed()
    try {
      const response = await fetchImpl(`${CAPTURE_PATH}/${id}/scores`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ index }) })
      if (!response.ok) throw new Error(await response.text())
      const { score } = await response.json() as { score: number | null }
      if (asked.get(index) === answer) scores.set(index, score)
    } catch (error) {
      failed++
      on.failed(error instanceof Error ? error.message : String(error))
    }
    waiting--
    on.changed()
  }

  return {
    id,
    /** 맥이 문장을 저장한 뒤에 부른다. 심판은 저장된 글자를 읽는다 */
    saved(record: CaptureRecord) {
      // 빠른 답은 곧 다듬은 답으로 바뀌므로 기다린다
      if (record.type !== 'turn' || !record.turn.answers.some(({ step }) => step === 'final')) return
      const answer = scoredAnswer(record.turn)
      if (answer >= 0 && asked.get(record.index) !== answer) void ask(record.index, answer)
    },
    status(): ScoreStatus {
      const value = nunchiScore([...scores.values()].filter(score => score !== null))
      return {
        on: true,
        value,
        note: waiting ? `채점 중 · ${waiting}문장 남음`
          : failed ? `${failed}문장을 채점하지 못했어요 · 폰 화면을 보세요`
          : value === null ? '아직 채점한 문장이 없어요' : '',
      }
    },
  }
}
