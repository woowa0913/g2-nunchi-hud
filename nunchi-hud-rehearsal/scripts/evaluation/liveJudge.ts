// 실제 대화의 문장 하나를 심판에게 묻는다. 정답이 없으므로 점수표(judge.ts)와 속뜻을 묻는 말이 다르고, 결과도 섞지 않는다.
import { lastShownAnswer, type StoredConversation, type StoredTurn, type TurnJudgment } from '../../replay/conversation'
import { suggestionOf } from '../../src/hud/conversation'
import { SPEAKER_LABEL } from '../../src/hud/speaker'
import { MAX_CONTEXT_TURNS } from '../../src/services/nuanceEngine'
import { createAsk, QUESTIONS, REPLY_CRITERIA, screenPrompt, type Criterion, type JudgeOptions, type Questions } from './judge'

const LIVE_QUESTIONS: Questions = {
  ...QUESTIONS,
  meaning: () => '상대의 마지막 말에 대화로 알 수 있는 속뜻이 있다면 화면의 해석이 제대로 짚었는가? 속뜻을 놓쳤거나 다른 뜻으로 읽었으면 false, 속뜻이 없는 말이면 true',
  restraint: () => '화면의 해석이 상대의 말과 앞 대화에 근거가 있는가? 근거 없는 속뜻을 지어냈으면 false',
}

export function createLiveJudge(options: JudgeOptions, doFetch: typeof fetch) {
  const ask = createAsk(options, doFetch)
  return async (conversation: StoredConversation, index: number): Promise<TurnJudgment> => {
    const turn = conversation.turns.find(candidate => candidate.index === index)
    if (!turn) throw new Error(`${index}번 문장이 없어요`)
    const answer = lastShownAnswer(turn)
    if (answer < 0) throw new Error(`${index}번 문장은 안경에 뜬 답이 없어 채점하지 않아요`)
    const criteria = liveCriteria(turn, answer)
    const judgment = criteria.length ? await ask(livePrompt(conversation, turn, answer, criteria), criteria) : { verdicts: {}, reason: '' }
    return { ...judgment, answer, model: options.model }
  }
}

function liveCriteria(turn: StoredTurn, answer: number): Criterion[] {
  const { result } = turn.answers[answer]
  return [
    ...(result.signal || result.intent ? ['meaning', 'restraint'] as const : []),
    ...(suggestionOf(result) ? REPLY_CRITERIA : []),
  ]
}

/** 심판도 앱이 본 만큼만 앞 대화를 본다 */
export function livePrompt({ mode, turns }: StoredConversation, turn: StoredTurn, answer: number, criteria: Criterion[]): string {
  const { result } = turn.answers[answer]
  const context = turns.filter(({ index }) => index < turn.index).slice(-MAX_CONTEXT_TURNS)
    .map(({ text, decision }) => `${SPEAKER_LABEL[decision?.speaker ?? 'unsure']}: ${text}`)
  return screenPrompt(mode, {
    context: `앞 대화(오래된 것부터, 나 = 듣는 사람, ? = 누가 말했는지 모름): ${JSON.stringify(context)}`,
    text: turn.text,
    answerKey: null,
    result,
    suggestion: suggestionOf(result),
  }, criteria, LIVE_QUESTIONS)
}
