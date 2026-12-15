// 맥에 저장한 대화 하나를 읽는다. 채점과 사람의 확인도 같은 파일에 이어 적어, 대화를 지우면 함께 지워진다.
import type { Criterion } from '../scripts/evaluation/judge'
import { scoredAnswer, type CapturedTurn, type CaptureHeader, type CaptureRecord } from '../src/capture/format'

/** 이보다 낮은 항목을 지적으로 본다 */
export const FLAG_BELOW = 60

export interface TurnJudgment {
  /** 항목별 점수(0~100) */
  grades: Partial<Record<Criterion, number>>
  reason: string
  /** 채점한 답의 번호(turn.answers) */
  answer: number
  model: string
}

export interface Review {
  criterion: Criterion
  /** 심판의 지적이 맞는가 */
  right: boolean
}

export type StoredRecord =
  | CaptureRecord
  | { type: 'judgment'; index: number; judgment: TurnJudgment }
  | { type: 'review'; index: number; review: Review }

export interface StoredTurn extends CapturedTurn {
  index: number
  judgment?: TurnJudgment
  /** 지적별 사람의 확인: 맞으면 true, 틀리면 false */
  reviews: Partial<Record<Criterion, boolean>>
}

export interface StoredConversation extends CaptureHeader {
  turns: StoredTurn[]
}

export function parseConversation(jsonl: string): StoredConversation {
  return buildConversation(jsonl.split('\n').filter(Boolean).map(line => JSON.parse(line) as StoredRecord))
}

/** 같은 문장·채점·확인은 다시 적힐 수 있으므로 마지막 줄이 이긴다 */
export function buildConversation(records: StoredRecord[]): StoredConversation {
  const start = records.find(record => record.type === 'start')
  if (!start) throw new Error('기록의 첫 줄(start)이 없어요')
  const turns = new Map<number, StoredTurn>()
  for (const record of records) {
    if (record.type === 'start') continue
    const { index } = record
    if (record.type === 'turn') {
      turns.set(index, { ...record.turn, index, judgment: turns.get(index)?.judgment, reviews: turns.get(index)?.reviews ?? {} })
      continue
    }
    const turn = turns.get(index)
    if (!turn) throw new Error(`${index}번 문장 없이 ${record.type}만 있어요`)
    if (record.type === 'judgment') Object.assign(turn, { judgment: record.judgment, reviews: {} })
    else turn.reviews[record.review.criterion] = record.review.right
  }
  return { ...start.header, turns: [...turns.values()].map(withoutStaleJudgment) }
}

/** 채점할 답이 있는데 아직 채점하지 않은 문장 */
export function unjudgedTurns({ turns }: StoredConversation): StoredTurn[] {
  return turns.filter(turn => !turn.judgment && scoredAnswer(turn) >= 0)
}

/** 문장 점수(0~100): 항목 점수의 평균. 볼 항목이 없었으면 null */
export function sentenceScore({ grades }: TurnJudgment): number | null {
  const values = Object.values(grades)
  return values.length ? values.reduce((sum, grade) => sum + grade, 0) / values.length : null
}

export function flaggedCriteria({ grades }: TurnJudgment): Criterion[] {
  return (Object.keys(grades) as Criterion[]).filter(criterion => grades[criterion]! < FLAG_BELOW)
}

/** 다른 답을 채점했거나 항목 점수가 없는 채점(예/아니오 기록)은 버려 다시 채점하게 한다 */
function withoutStaleJudgment(turn: StoredTurn): StoredTurn {
  return turn.judgment && (turn.judgment.answer !== scoredAnswer(turn) || !turn.judgment.grades) ? { ...turn, judgment: undefined, reviews: {} } : turn
}
