// 표본과 판정을 모드 하나의 점수표로 줄인다. 지연·AI 응답률은 품질 지수에 섞지 않는다.
import { MAX_CONTEXT_TURNS } from '../../src/services/nuanceEngine'
import { criteriaOf, REPLY_CRITERIA, type Judgment } from './judge'
import type { Sample } from './samples'

export type Part = 'meaning' | 'restraint' | 'replies'
export const PART_WEIGHT: Record<Part, number> = { meaning: 35, restraint: 15, replies: 50 }
/** 대화가 끊기지 않으려면 이 안에 떠야 한다 */
export const IN_TIME_MS = 2000

export interface Latency {
  count: number
  medianMs: number
  p95Ms: number
}

export interface Scorecard {
  sentences: number
  /** 0~100. 채점한 부분만으로 낸 가중 평균. 채점하지 않았으면 null */
  index: number | null
  parts: Record<Part, number | null>
  /** 시간 초과로 룰이 대신 답한 호출도 기다린 시간 그대로 넣는다 */
  latency: Record<'firstAnswer' | 'all' | 'firstSentence' | 'fullContext', Latency | null>
  aiAnswerRate: number
  inTimeRate: number
  unclearRate: number
}

export function scorecard(samples: Sample[], judgments: Judgment[] | null, usesAi: boolean): Scorecard {
  const parts = scoreParts(samples, judgments)
  const answered = (s: Sample) => !usesAi || s.result.source === 'llm'
  return {
    sentences: new Set(samples.map(s => s.turn)).size,
    index: qualityIndex(parts),
    parts,
    latency: {
      firstAnswer: latency(samples, s => s.firstAnswerMs),
      all: latency(samples),
      firstSentence: latency(samples.filter(s => s.context.length === 0)),
      fullContext: latency(samples.filter(s => s.context.length === MAX_CONTEXT_TURNS)),
    },
    aiAnswerRate: rate(samples, s => s.result.source === 'llm'),
    inTimeRate: rate(samples, s => answered(s) && s.firstAnswerMs <= IN_TIME_MS),
    unclearRate: rate(samples, s => s.result.ruleId === 'unclear'),
  }
}

export function qualityIndex(parts: Record<Part, number | null>): number | null {
  const scored = (Object.keys(PART_WEIGHT) as Part[]).filter(part => parts[part] !== null)
  if (!scored.length) return null
  const total = scored.reduce((sum, part) => sum + PART_WEIGHT[part], 0)
  return scored.reduce((sum, part) => sum + parts[part]! * PART_WEIGHT[part], 0) / total * 100
}

/** 모드가 아예 보여 주지 않는 부분은 null로 빼고, 일부 문장에서만 빠졌으면 그 문장은 0점이다 */
function scoreParts(samples: Sample[], judgments: Judgment[] | null): Record<Part, number | null> {
  if (!judgments) return { meaning: null, restraint: null, replies: null }
  const judged = samples.map((sample, i) => ({ sample, verdicts: judgments[i].verdicts }))
  const showsMeaning = samples.some(s => criteriaOf(s).some(c => c === 'meaning' || c === 'restraint'))
  const showsReplies = samples.some(s => s.suggestion)
  const hidden = judged.filter(({ sample }) => sample.turn.meaning !== null)
  const literal = judged.filter(({ sample }) => sample.turn.meaning === null)
  return {
    meaning: showsMeaning && hidden.length ? rate(hidden, j => j.verdicts.meaning === true) : null,
    restraint: showsMeaning && literal.length ? rate(literal, j => j.verdicts.restraint === true) : null,
    replies: showsReplies
      ? judged.reduce((sum, j) => sum + rate(REPLY_CRITERIA, c => j.verdicts[c] === true), 0) / judged.length
      : null,
  }
}

function latency(samples: Sample[], measure = (s: Sample) => s.elapsedMs): Latency | null {
  if (!samples.length) return null
  const sorted = samples.map(measure).sort((a, b) => a - b)
  return { count: sorted.length, medianMs: percentile(sorted, 0.5), p95Ms: percentile(sorted, 0.95) }
}

/** 최근접 순위 백분위수 */
export function percentile(sorted: number[], fraction: number): number {
  return sorted[Math.max(0, Math.ceil(sorted.length * fraction) - 1)]
}

function rate<T>(items: readonly T[], matches: (item: T) => boolean): number {
  return items.filter(matches).length / items.length
}
