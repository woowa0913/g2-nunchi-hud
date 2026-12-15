// 모드마다 주별 숫자를 낸다. 대화별 점수를 평균 내지 않고 그 주의 문장을 모두 모아 계산한다.
import { MODE_LABEL, type Mode } from '../src/services/nuanceEngine'
import type { StoredConversation } from './conversation'
import { summarize, type Summary } from './summary'

const MAX_WEEKS = 12
/** 이보다 적은 문장으로 낸 값은 한두 문장에 크게 흔들린다 */
export const STEADY_COUNT = 10

export interface Metric {
  label: string
  explanation: string
  value: (summary: Summary) => number | null
  /** 값을 낸 문장 수 */
  count: (summary: Summary) => number
  countLabel: string
  format: (value: number) => string
  /** 세로축의 끝. 값에 맞춰 정하면 null */
  max: number | null
}

export const METRICS = {
  score: {
    label: '눈치 점수', explanation: '심판이 문장마다 여섯 항목까지 0~100점으로 매긴 점수의 평균입니다. 높을수록 좋습니다.',
    value: summary => summary.score, count: summary => summary.judged, countLabel: '채점한 문장', format: String, max: 100,
  },
  firstAnswer: {
    label: '첫 답까지', explanation: '상대 말이 끝나고 첫 답이 뜰 때까지 걸린 시간의 중앙값입니다. 짧을수록 좋습니다.',
    value: summary => summary.medianFirstShownMs, count: summary => summary.shown, countLabel: '답이 뜬 문장', format: ms => `${(ms / 1000).toFixed(1)}초`, max: null,
  },
  used: {
    label: '말한 추천', explanation: '추천이 뜬 문장 중 추천을 실제로 말한 비율입니다.',
    value: ({ used, shown }) => percentage(used, shown), count: summary => summary.shown, countLabel: '답이 뜬 문장', format: value => `${value}%`, max: 100,
  },
  aiFailed: {
    label: 'AI 응답 없음', explanation: 'AI를 부른 문장 중 답을 받지 못한 비율입니다. 낮을수록 좋습니다.',
    value: ({ aiFailed, aiAsked }) => percentage(aiFailed, aiAsked), count: summary => summary.aiAsked, countLabel: 'AI를 부른 문장', format: value => `${value}%`, max: null,
  },
} satisfies Record<string, Metric>
export type MetricName = keyof typeof METRICS

export interface Week {
  summary: Summary
  conversations: number
  engines: string[]
  judges: string[]
}

export interface Trends {
  /** 각 주의 월요일 0시 */
  weeks: Date[]
  /** 기록이 없는 주는 null */
  modes: { mode: Mode; weeks: (Week | null)[] }[]
}

/** 데모는 대본을 읽은 것이라 뺀다 */
export function weeklyTrends(conversations: StoredConversation[], now: Date): Trends {
  const real = conversations.filter(({ demo }) => !demo)
  const weeks = weeksUntil(now, real.map(({ startedAt }) => new Date(startedAt)))
  return {
    weeks,
    modes: (Object.keys(MODE_LABEL) as Mode[]).map(mode => ({
      mode,
      weeks: weeks.map(week => weekOf(real.filter(conversation =>
        conversation.mode === mode && mondayOf(new Date(conversation.startedAt)).getTime() === week.getTime()))),
    })),
  }
}

function weekOf(conversations: StoredConversation[]): Week | null {
  if (!conversations.length) return null
  const unique = (values: string[]) => [...new Set(values)]
  return {
    summary: summarize(conversations),
    conversations: conversations.length,
    engines: unique(conversations.map(({ engine }) => engine)),
    judges: unique(conversations.flatMap(({ turns }) => turns.flatMap(({ judgment }) => judgment?.model ?? []))),
  }
}

/** 첫 기록이 있는 주부터 이번 주까지, 최근 MAX_WEEKS주 */
function weeksUntil(now: Date, dates: Date[]): Date[] {
  if (!dates.length) return []
  const first = mondayOf(new Date(Math.min(...dates.map(Number))))
  const weeks: Date[] = []
  for (let week = mondayOf(now); week >= first && weeks.length < MAX_WEEKS; week = addDays(week, -7)) weeks.unshift(week)
  return weeks
}

export function mondayOf(date: Date): Date {
  const midnight = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  return addDays(midnight, -((date.getDay() + 6) % 7))
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days)
}

function percentage(part: number, whole: number): number | null {
  return whole ? Math.round(part / whole * 100) : null
}
