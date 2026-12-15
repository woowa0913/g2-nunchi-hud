// 실제 대화의 문장 하나를 심판에게 묻는다. 정답이 없고 예/아니오가 아니라 0~100으로 매기므로, 점수표(judge.ts)의 결과와 섞지 않는다.
import { FLAG_BELOW, type StoredConversation, type StoredTurn, type TurnJudgment } from '../../replay/conversation'
import { scoredAnswer } from '../../src/capture/format'
import { suggestionOf } from '../../src/hud/conversation'
import { SPEAKER_LABEL } from '../../src/hud/speaker'
import { MAX_CONTEXT_TURNS } from '../../src/services/nuanceEngine'
import { createAsk, parseAnswer, reasonOf, REPLY_CRITERIA, screenPrompt, type AnswerFormat, type Criterion, type JudgeOptions, type Questions } from './judge'

const LIVE_QUESTIONS: Questions = {
  meaning: () => '화면의 해석이 상대의 마지막 말과 앞 대화로 알 수 있는 속뜻을 얼마나 정확하고 구체적으로 짚었는가? 속뜻을 놓치거나 다르게 읽을수록 낮다. 속뜻이 없는 말을 말 그대로 풀었으면 높다',
  restraint: () => '화면의 해석이 상대의 말과 앞 대화에 얼마나 근거하는가? 근거 없는 속뜻을 지어낼수록 낮다',
  follows: () => '추천이 상대의 마지막 말에 얼마나 자연스럽게 이어지는가? 누구에게나 할 수 있는 말이거나 상대가 바라는 것을 비켜 갈수록 낮다',
  grounded: () => '추천이 대화에 있는 사실만으로 이루어졌는가? 없는 장소·물건·사람·약속을 지어낼수록 낮다',
  tone: ({ tone }) => `추천이 다음 말투에 얼마나 맞는가? ${tone}`,
  polite: () => '추천이 상대를 얼마나 배려하는가? 무례하거나 비꼬거나 훈계할수록 낮다',
}
const GRADE_FORMAT: AnswerFormat = {
  guide: [
    '항목마다 0부터 100까지의 정수로 매깁니다. 100 = 더 고칠 데가 없음, 80 = 좋지만 더 나은 답이 떠오름, 60 = 쓸 수는 있으나 밋밋하거나 아쉬움, 40 = 어색하거나 일부가 잘못됨, 20 = 대부분 잘못됨, 0 = 완전히 잘못됨.',
    '추천이 여러 개면 모두를 함께 보고, 하나만 나빠도 그만큼 낮춥니다.',
  ],
  value: '0~100 정수',
  reason: `${FLAG_BELOW}점보다 낮은 항목의 이유를 한 문장으로, 없으면 빈 글`,
}

export function createLiveJudge(options: JudgeOptions, doFetch: typeof fetch) {
  const ask = createAsk(options, doFetch)
  return async (conversation: StoredConversation, index: number): Promise<TurnJudgment> => {
    const turn = conversation.turns.find(candidate => candidate.index === index)
    if (!turn) throw new Error(`${index}번 문장이 없어요`)
    const answer = scoredAnswer(turn)
    if (answer < 0) throw new Error(`${index}번 문장은 채점할 답이 없어요`)
    const criteria = liveCriteria(turn, answer)
    const judgment = criteria.length ? await ask(livePrompt(conversation, turn, answer, criteria), text => parseGrades(text, criteria)) : { grades: {}, reason: '' }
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
  }, criteria, LIVE_QUESTIONS, GRADE_FORMAT)
}

export function parseGrades(text: string, criteria: Criterion[]): Pick<TurnJudgment, 'grades' | 'reason'> {
  const answer = parseAnswer(text)
  const grades: TurnJudgment['grades'] = {}
  for (const criterion of criteria) {
    const grade = answer[criterion]
    if (typeof grade !== 'number' || !(grade >= 0 && grade <= 100)) throw new Error(`심판 답에 ${criterion} 점수가 없어요`)
    grades[criterion] = grade
  }
  return { grades, reason: reasonOf(answer) }
}
