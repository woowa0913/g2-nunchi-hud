import { describe, expect, it } from 'vitest'
import type { StoredConversation, StoredTurn } from '../replay/conversation'
import { createSampleSource } from '../replay/sampleSource'
import { METRICS, mondayOf, STEADY_COUNT, weeklyTrends } from '../replay/trends'
import { decodeByRule, PROMPT_PROFILE, type Mode } from '../src/services/nuanceEngine'

// 2000-01-31은 월요일
const now = new Date(2000, 0, 31, 12)

function turn(index: number, { passes, shownMs = 1000, failed = false }: { passes?: boolean; shownMs?: number; failed?: boolean } = {}): StoredTurn {
  const result = { ...decodeByRule('가나다', 'WORK'), source: failed ? 'rule' as const : 'llm' as const, aiFailed: failed }
  return {
    index, heardMs: index * 10000, text: '가나다', dbfs: null, gapMs: null, decision: { speaker: 'other', by: 'llm' }, reviews: {},
    answers: [{ step: 'final', arrivedMs: shownMs, shownMs, result }],
    judgment: passes === undefined ? undefined : { answer: 0, model: '시험', verdicts: { meaning: passes }, reason: '' },
  }
}
const conversation = (day: Date, turns: StoredTurn[], over: Partial<StoredConversation> = {}): StoredConversation =>
  ({ id: String(Number(day)), startedAt: day.toISOString(), mode: 'WORK', label: '시험', demo: false, engine: '시험', turns, ...over })
const work = (conversations: StoredConversation[]) => weeklyTrends(conversations, now).modes.find(({ mode }) => mode === 'WORK')!.weeks

describe('주별 흐름', () => {
  it('월요일에 시작하는 주로 묶고, 첫 기록부터 이번 주까지 빈 주도 남긴다', () => {
    expect(mondayOf(new Date(2000, 0, 30, 23, 59))).toEqual(new Date(2000, 0, 24))
    expect(mondayOf(now)).toEqual(new Date(2000, 0, 31))
    const { weeks } = weeklyTrends([conversation(new Date(2000, 0, 16), [turn(0)])], now)
    expect(weeks).toEqual([10, 17, 24, 31].map(day => new Date(2000, 0, day)))
    expect(work([conversation(new Date(2000, 0, 16), [turn(0)])]).map(week => week?.conversations ?? null)).toEqual([1, null, null, null])
    expect(weeklyTrends([conversation(new Date(1999, 0, 1), [turn(0)])], now).weeks).toHaveLength(12)
  })

  it('대화별 점수를 평균 내지 않고 문장을 모두 모아 계산한다', () => {
    const [week] = work([
      conversation(now, [turn(0, { passes: false })]),
      conversation(now, [turn(0, { passes: true }), turn(1, { passes: true }), turn(2, { passes: true })]),
    ])
    expect(METRICS.score.value(week!.summary)).toBe(75)
    expect(METRICS.score.count(week!.summary)).toBe(4)
  })

  it('말한 추천을 다른 대화에 떴던 추천과 짝짓지 않는다', () => {
    const said: StoredTurn = { ...turn(0), answers: [], decision: { speaker: 'me', by: 'reply', replyIndex: 0 } }
    const [apart] = work([conversation(now, [turn(0)]), conversation(now, [said])])
    expect(METRICS.used.value(apart!.summary)).toBe(0)
    const [together] = work([conversation(now, [turn(0), { ...said, index: 1, heardMs: 10000 }]), conversation(now, [turn(0)])])
    expect(METRICS.used.value(together!.summary)).toBe(50)
  })

  it('데모 대화를 빼고, 채점하지 않은 주의 점수는 비운다', () => {
    expect(weeklyTrends([conversation(now, [turn(0)], { demo: true })], now).weeks).toEqual([])
    expect(METRICS.score.value(work([conversation(now, [turn(0)])])[0]!.summary)).toBeNull()
  })

  it('AI를 부르지 않은 문장은 AI 응답 없음의 분모에 넣지 않는다', () => {
    const rule = turn(2)
    rule.answers[0].result = decodeByRule('가나다', 'WORK')
    const [week] = work([conversation(now, [turn(0), turn(1, { failed: true }), rule])])
    expect(METRICS.aiFailed.value(week!.summary)).toBe(50)
    const [rulesOnly] = work([conversation(now, [rule])])
    expect(METRICS.aiFailed.value(rulesOnly!.summary)).toBeNull()
  })
})

describe('예시 주별 대화', () => {
  it('모든 모드에 여섯 주가 넘는 값이 있고, 빈 주와 문장이 적은 주도 보여 준다', async () => {
    const { modes } = weeklyTrends(await createSampleSource(now).list(), now)
    const steadyWeeks = (mode: Mode, metric: keyof typeof METRICS) => modes.find(series => series.mode === mode)!.weeks
      .filter(week => week && METRICS[metric].value(week.summary) !== null && METRICS[metric].count(week.summary) >= STEADY_COUNT).length
    for (const { mode } of modes) {
      for (const metric of ['firstAnswer', 'used', 'aiFailed'] as const) expect(steadyWeeks(mode, metric)).toBeGreaterThan(6)
      if (PROMPT_PROFILE[mode]) expect(steadyWeeks(mode, 'score')).toBeGreaterThan(5)
    }
    const scored = modes.flatMap(({ weeks }) => weeks)
    expect(scored.some(week => week && week.summary.judged > 0 && week.summary.judged < STEADY_COUNT)).toBe(true)
    expect(scored).toContain(null)
  })
})
