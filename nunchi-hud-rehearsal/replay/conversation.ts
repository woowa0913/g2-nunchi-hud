// 맥에 저장한 대화 하나를 읽는다. 채점과 사람의 확인도 같은 파일에 이어 적어, 대화를 지우면 함께 지워진다.
import type { Criterion, Judgment } from '../scripts/evaluation/judge'
import type { CapturedTurn, CaptureHeader, CaptureRecord } from '../src/capture/format'

export interface TurnJudgment extends Judgment {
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

/** 안경에 마지막으로 뜬 답의 번호. 아무 답도 뜨지 않았으면 -1 */
export function lastShownAnswer({ answers }: CapturedTurn): number {
  return answers.map(answer => answer.shownMs !== null).lastIndexOf(true)
}

/** 채점할 답이 있는데 아직 채점하지 않은 문장 */
export function unjudgedTurns({ turns }: StoredConversation): StoredTurn[] {
  return turns.filter(turn => !turn.judgment && lastShownAnswer(turn) >= 0)
}

export function failedCriteria({ verdicts }: Judgment): Criterion[] {
  return (Object.keys(verdicts) as Criterion[]).filter(criterion => verdicts[criterion] === false)
}

/** 채점한 뒤에 다른 답으로 바뀌었으면 그 채점은 화면에 남은 답의 것이 아니다 */
function withoutStaleJudgment(turn: StoredTurn): StoredTurn {
  return turn.judgment && turn.judgment.answer !== lastShownAnswer(turn) ? { ...turn, judgment: undefined, reviews: {} } : turn
}
