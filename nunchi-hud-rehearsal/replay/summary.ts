// 기록한 대화를 셀 수 있는 숫자와 확인할 지적 목록으로 줄인다.
import type { Criterion } from '../scripts/evaluation/judge'
import { nunchiScore, type CapturedTurn } from '../src/capture/format'
import { suggestionOf } from '../src/hud/conversation'
import type { NuanceResult } from '../src/services/nuanceEngine'
import { flaggedCriteria, sentenceScore, type StoredConversation, type StoredTurn } from './conversation'

export interface Summary {
  heard: number
  unsure: number
  /** 추천이 안경에 뜬 문장 수 */
  shown: number
  /** 그중 추천을 실제로 말한 수 */
  used: number
  /** AI를 부른 문장 수 */
  aiAsked: number
  /** 그중 AI가 답하지 못해 룰이 대신 답한 문장 수 */
  aiFailed: number
  /** 첫 답이 뜰 때까지 걸린 시간의 중앙값 */
  medianFirstShownMs: number | null
  judged: number
  /** 그중 지적받은 항목이 없는 문장 수 */
  passed: number
  /** 눈치 점수. 채점하지 않았으면 null */
  score: number | null
}

/** 심판의 지적 하나. right는 사람이 확인하기 전이면 undefined */
export interface Finding {
  conversation: StoredConversation
  turn: StoredTurn
  criterion: Criterion
  right: boolean | undefined
}

/** 대화 하나, 또는 여러 대화의 문장을 모두 모은 숫자 */
export function summarize(conversations: StoredConversation[]): Summary {
  const turns = conversations.flatMap(conversation => conversation.turns)
  const firstShown = turns.map(firstShownMs).filter(ms => ms !== null).sort((a, b) => a - b)
  const judged = turns.flatMap(turn => turn.judgment && sentenceScore(turn.judgment) !== null ? [turn.judgment] : [])
  const passed = judged.filter(judgment => !flaggedCriteria(judgment).length)
  return {
    heard: turns.length,
    unsure: turns.filter(turn => turn.decision?.speaker === 'unsure').length,
    shown: firstShown.length,
    used: conversations.reduce((sum, conversation) => sum + usedReplies(conversation.turns).size, 0),
    aiAsked: turns.filter(turn => turn.answers.some(({ result }) => result.source === 'llm' || result.aiFailed)).length,
    aiFailed: turns.filter(turn => turn.answers.some(answer => answer.result.aiFailed)).length,
    medianFirstShownMs: firstShown.length ? firstShown[Math.ceil(firstShown.length / 2) - 1] : null,
    judged: judged.length,
    passed: passed.length,
    score: nunchiScore(judged.map(judgment => sentenceScore(judgment)!)),
  }
}

export function findings(conversations: StoredConversation[]): Finding[] {
  return conversations.flatMap(conversation => conversation.turns.flatMap(turn =>
    turn.judgment ? flaggedCriteria(turn.judgment).map(criterion => ({ conversation, turn, criterion, right: turn.reviews[criterion] })) : []))
}

export interface UsedReply {
  /** 몇 번째로 온 답인가 */
  answer: number
  /** 그 답의 몇째 줄인가 */
  reply: number
}

/** 추천이 떴던 문장 번호 → 착용자가 말한 추천 번호. 내 말은 바로 앞에 떠 있던 추천과 짝짓는다 */
export function usedReplies(turns: CapturedTurn[]): Map<number, UsedReply> {
  const used = new Map<number, UsedReply>()
  for (const { decision, heardMs } of turns) {
    if (decision?.by !== 'reply' || decision.replyIndex === undefined) continue
    const screens = turns.flatMap((turn, i) => turn.answers.map((answer, at) => ({ i, at, step: answer.step, since: answer.shownMs === null ? Infinity : turn.heardMs + answer.shownMs })))
    const last = screens.filter(({ since }) => since <= heardMs).sort((a, b) => a.since - b.since).at(-1)
    if (!last) continue
    const read = decision.quick ? screens.find(({ i, step }) => i === last.i && step === 'early')! : last
    used.set(read.i, { answer: read.at, reply: decision.replyIndex })
  }
  return used
}

export function repliesOf(result: NuanceResult): string[] {
  const suggestion = suggestionOf(result)
  return suggestion?.kind === 'choices' ? suggestion.items : suggestion ? [suggestion.text] : []
}

function firstShownMs(turn: CapturedTurn): number | null {
  const times = turn.answers.map(answer => answer.shownMs).filter(ms => ms !== null)
  return times.length ? Math.min(...times) : null
}
