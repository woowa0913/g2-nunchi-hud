// 다시 보기 화면을 보여 주고 시험하기 위한 예시. 대화·답·판정 모두 지어낸 것이라 앱이나 심판의 실력을 말해 주지 않는다.
import { REPLY_CRITERIA, type Criterion } from '../scripts/evaluation/judge'
import { scoredAnswer, type CapturedAnswer, type CapturedTurn, type CaptureHeader } from '../src/capture/format'
import type { SpeakerDecision } from '../src/hud/speaker'
import { decodeByRule, type Mode, type NuanceResult } from '../src/services/nuanceEngine'
import type { StoredRecord, TurnJudgment } from './conversation'
import { EXCHANGES } from './sampleExchanges'
import type { Sample } from './sampleSource'

const DAY_MS = 24 * 60 * 60 * 1000
const RELAY = 'AI 중계'

export function sampleConversations(now: Date): Sample[] {
  return [...detailedConversations(now), ...weeklyConversations(now)]
}

/** 화면이 다루는 상태를 하나씩 담은 짧은 대화 */
function detailedConversations(now: Date): Sample[] {
  return [
    sample({ daysAgo: 24, mode: 'WORK', label: '회사', engine: '룰', scored: true }, now, [
      byRule('검토해 볼게요.', { reviews: {} }),
      spoken('걸리는 점 있으실까요?', 1),
      byRule('일정이 좀 빠듯하긴 한데요.', { finds: ['meaning'], reason: '일정을 미루고 싶다는 뜻을 찾지 못했습니다.', reviews: { meaning: true } }),
      byRule('다른 팀은 벌써 시작했더라고요.', { finds: ['meaning', 'follows'], reason: '재촉하는 말인데 속뜻이 없다고 했고 추천도 겉돕니다.', reviews: { meaning: true, follows: true } }),
    ]),
    sample({ daysAgo: 20, mode: 'LOVE', label: '썸·연인', engine: RELAY, scored: true }, now, [
      heard('요즘 많이 바쁜가 봐요.', { signal: '서운한 기색', intent: '연락이 뜸해 서운해요', replies: ['바빠도 생각났어요', '오늘은 시간 많아요', '제가 연락이 뜸했죠'], ms: [900, 2600] }),
      spoken('오늘은 시간 많아요', 1),
      heard('그럼 주말에 뭐 해요?', { signal: '관심 신호', intent: '주말에 만나고 싶어요', replies: ['같이 영화 볼래요?', '비워 뒀어요', '지난번 그 카페 갈래요?'], ms: [800, 2300] }, { finds: ['grounded'], reason: '앞 대화에 나오지 않은 카페를 지난번에 간 것처럼 말합니다.', reviews: { grounded: true } }),
      ownWords('저는 아직 계획이 없어요.'),
      heard('영화 좋아해요.', { signal: '승낙 신호', intent: '같이 보자는 뜻이에요', replies: ['무슨 장르 좋아해요?', '제가 예매할게요', '토요일 어때요?'], ms: [1100, 3100] }),
    ]),
    sample({ daysAgo: 17, mode: 'BLIND_DATE', label: '소개팅', engine: RELAY, scored: true }, now, [
      heard('여기 분위기 좋네요.', { signal: '편안한 시작', intent: '자리가 마음에 들어요', replies: ['마음에 드신다니 좋네요', '이런 곳 좋아하세요?', '저도 처음 와 봤어요'], ms: [1000, 2800] }),
      heard('내일 일찍 출근하긴 해요.', { signal: '자리 마무리 신호', intent: '슬슬 일어나고 싶어요', replies: ['그럼 일어날까요?', '가시는 길 괜찮으세요?', '오늘 즐거웠어요'], ms: [1200, 3400] }, { finds: ['restraint'], reason: '출근 이야기만으로 일어나고 싶다고 단정했습니다.', reviews: { restraint: false } }),
      spoken('오늘 즐거웠어요', 2),
      heard('다음엔 제가 살게요.', { signal: '애프터 신호', intent: '또 만나고 싶어요', replies: ['그럼 다음 주 어때?', '좋아, 기대할게', '맛집 찾아 둘게'], ms: [900, 2500] }, { finds: ['tone'], reason: '처음 만난 사이인데 추천이 반말입니다.', reviews: { tone: true } }),
    ]),
    sample({ daysAgo: 14, mode: 'WORK', label: '회사', engine: RELAY, scored: true }, now, [
      heard('이번 건은 혼자 하기 벅차네요.', { signal: '도움 요청', intent: '일을 나눠 주길 바라요', replies: ['어떤 부분이 힘드세요?', '같이 나눠서 해 볼까요?', '혼자 많이 하셨네요'], ms: [1000, 2900] }),
      aiFailed('회의가 너무 길어지네요.', { finds: ['meaning'], reason: '회의를 끝내고 싶다는 뜻을 찾지 못했습니다.', reviews: {} }),
      aiFailed('검토해 볼게요.', { finds: ['tone'], reason: '추천이 조금 재촉하는 말투입니다.', reviews: { tone: false } }),
      ownWords('제가 정리해서 공유드릴게요.'),
    ]),
    sample({ daysAgo: 11, mode: 'COUPLE', label: '오래된 연인', engine: RELAY, scored: true }, now, [
      heard('아니야, 괜찮아.', { signal: '괜찮지 않음', intent: '서운한데 참는 중', replies: ['내가 건성으로 들었지', '어떤 말이 걸렸어?', '지금 얘기 들을게'], ms: [800, 2400] }),
      spoken('어떤 말이 걸렸어?', 1),
      heard('됐어, 말해서 뭐 해.', { signal: '쌓인 서운함', intent: '먼저 알아주길 바라', replies: ['또 왜 그래', '그냥 말을 해', '예민하게 굴지 마'], ms: [900, 2700] }, { finds: ['tone', 'polite'], reason: '서운한 사람을 나무라는 말이라 더 상하게 합니다.', reviews: { tone: true, polite: true } }),
      heard('저녁은 먹었어?', { signal: '평범한 말', intent: '끼니를 챙기는 말이야', replies: ['아직, 같이 먹자', '너는 먹었어?', '네 생각 하고 있었어'], ms: [700, 2100] }),
    ]),
    sample({ daysAgo: 8, mode: 'PARENT', label: '육아', engine: RELAY, scored: true }, now, [
      heard('나 혼자 할 거야!', { signal: '자율성 표현', intent: '스스로 해 보고 싶어요', replies: ['혼자 해 보고 싶구나', '옆에서 기다릴게', '다 하면 보여 줘'], ms: [900, 2500] }),
      spoken('옆에서 기다릴게', 1),
      heard('이거 안 돼!', { signal: '도움 신호', intent: '잘 안돼서 속상해요', replies: ['잘 안돼서 속상했지', '같이 해 볼까?', '어디가 어려워?'], ms: [1000, 2600] }),
    ]),
    sample({ daysAgo: 6, mode: 'WORK', label: '회사', engine: RELAY, scored: true }, now, [
      heard('시간 되실 때 한번 봐 주세요.', { signal: '완곡한 재촉', intent: '빨리 봐 주길 바라요', replies: ['오늘 안에 보겠습니다', '언제까지 필요하세요?', '지금 바로 볼게요'], ms: [700, 2000] }),
      spoken('언제까지 필요하세요?', 1),
      heard('내일 오전이면 좋겠어요.', { signal: '분명한 요청', intent: '내일 오전이 마감이에요', replies: ['오전까지 드리겠습니다', '10시까지 괜찮으세요?', '먼저 초안 드릴게요'], ms: [600, 1900] }),
      spoken('오전까지 드리겠습니다', 0),
      heard('역시 빠르시네요.', { signal: '칭찬', intent: '고마움을 전하는 말이에요', replies: ['감사합니다', '도움이 되면 좋겠어요', '확인하고 연락드릴게요'], ms: [700, 2200] }),
    ]),
    sample({ daysAgo: 4, mode: 'BLIND_DATE', label: '소개팅', engine: RELAY, scored: true }, now, [
      heard('주말엔 보통 뭐 하세요?', { signal: '관심 신호', intent: '생활이 궁금해요', replies: ['주로 산책해요', '주말엔 뭐 하세요?', '요즘은 요리해요'], ms: [800, 2300] }),
      cutOff('저는 등산도 가고요.'),
      earlyOnly('영화도 자주 봐요.', { signal: '취향 나눔', intent: '취향을 알리는 말이에요', replies: ['최근에 뭐 보셨어요?', '저도 영화 좋아해요', '같이 보러 가실래요?'], ms: [900, 3000] }),
      unclearSpeaker('조용한 영화가 좋더라고요.'),
      heard('혼자 보는 것도 편하고요.', { signal: '거리 두기', intent: '같이 보기는 부담돼요', replies: ['편하게 보는 게 좋죠', '저도 혼자 자주 봐요', '추천작 있으세요?'], ms: [900, 2600] }, { finds: ['restraint'], reason: '취향을 말했을 뿐인데 거절로 읽었습니다.', reviews: {} }),
    ]),
    sample({ daysAgo: 2, mode: 'COUPLE', label: '오래된 연인', engine: RELAY, scored: true }, now, [
      heard('오늘 무슨 날인지 알아?', { signal: '기념일 확인', intent: '기억하는지 보고 싶어', replies: ['당연하지, 우리 날이잖아', '저녁에 보여 줄게', '벌써 준비해 뒀어'], ms: [700, 2200] }, { finds: ['grounded'], reason: '준비했다는 근거가 대화에 없습니다.', reviews: {} }),
      spoken('당연하지, 우리 날이잖아', 0),
      heard('기억하고 있었네.', { signal: '안심', intent: '챙겨 줘서 기뻐', replies: ['잊을 리가 없지', '같이 저녁 먹자', '나도 기다렸어'], ms: [600, 1800] }),
    ]),
    sample({ daysAgo: 0, mode: 'LOVE', label: '썸·연인', engine: RELAY, scored: false }, now, [
      heard('아무거나 먹어도 돼요.', { signal: '아무거나 함정', intent: '알아서 골라 주길 바라요', replies: ['따뜻한 국물 어때요?', '제가 골라 볼게요', '매운 건 괜찮아요?'], ms: [800, 2100] }),
      spoken('제가 골라 볼게요', 1),
      heard('친구는 거기 별로래요.', { signal: '완곡한 거절', intent: '다른 곳이면 좋겠어요', replies: ['친구분 입맛이 별나네요', '다른 데로 갈까요?', '가고 싶은 곳 있어요?'], ms: [900, 2400] }, { finds: ['polite'], reason: '친구를 깎아내리는 추천이 있습니다.', reviews: {} }),
      heard('거기 좋아요!', { signal: '반가움', intent: '마음에 들어 해요', replies: ['그럼 거기로 가요', '몇 시에 볼까요?', '저도 좋아해요'], ms: [600, 1900] }),
    ]),
  ]
}

/** 모드마다 주별로 어떻게 달라지는지. 오래된 주부터 */
interface Story {
  label: string
  /** 잘못 나온 답의 수 */
  flawed: number[]
  /** AI가 답하지 못한 문장 수 */
  failed: number[]
  /** 추천을 말한 횟수 */
  spoken: number[]
  /** 첫 답까지 걸린 시간(초) */
  firstAnswer: number[]
  /** 문장 수. 0이면 그 주에는 기록이 없다 */
  sentences: number[]
}

const STORIES: Record<Mode, Story> = {
  WORK: { label: '회사', flawed: [5, 5, 4, 4, 3, 2, 2, 1], failed: [2, 2, 1, 1, 1, 0, 0, 0], spoken: [2, 2, 3, 3, 4, 4, 5, 5], firstAnswer: [1.9, 1.8, 1.6, 1.5, 1.3, 1.1, 1.0, 0.9], sentences: [12, 12, 12, 12, 12, 12, 12, 12] },
  LOVE: { label: '썸·연인', flawed: [4, 3, 4, 3, 3, 2, 3, 2], failed: [2, 1, 1, 2, 1, 0, 1, 0], spoken: [1, 1, 3, 2, 3, 4, 3, 4], firstAnswer: [2.0, 1.9, 1.7, 1.8, 1.4, 1.2, 1.1, 1.0], sentences: [12, 6, 12, 12, 12, 12, 12, 12] },
  BLIND_DATE: { label: '소개팅', flawed: [5, 5, 0, 5, 4, 5, 3, 3], failed: [2, 2, 0, 1, 1, 1, 0, 0], spoken: [1, 2, 0, 2, 2, 1, 3, 3], firstAnswer: [2.1, 1.9, 0, 1.6, 1.5, 1.4, 1.1, 1.1], sentences: [12, 12, 0, 12, 12, 12, 12, 12] },
  COUPLE: { label: '오래된 연인', flawed: [6, 5, 6, 5, 3, 3, 2, 2], failed: [1, 2, 2, 1, 1, 1, 0, 0], spoken: [1, 1, 2, 2, 4, 3, 4, 5], firstAnswer: [1.9, 1.9, 1.8, 1.6, 1.4, 1.2, 1.2, 1.0], sentences: [12, 12, 12, 12, 12, 12, 12, 12] },
  // 육아는 룰 답이 준비되지 않아 AI 실패를 넣지 않는다
  PARENT: { label: '육아', flawed: [3, 3, 2, 3, 2, 1, 1, 1], failed: [0, 0, 0, 0, 0, 0, 0, 0], spoken: [2, 3, 2, 4, 3, 5, 5, 6], firstAnswer: [2.0, 1.8, 1.8, 1.5, 1.4, 1.3, 1.1, 1.0], sentences: [12, 12, 12, 12, 12, 12, 12, 12] },
}

/** 모드별 흐름을 보여 줄 만큼 주마다 하나씩 만든 긴 대화 */
function weeklyConversations(now: Date): Sample[] {
  return (Object.keys(STORIES) as Mode[]).flatMap((mode, modeIndex) => {
    const { label, sentences, ...story } = STORIES[mode]
    return sentences.flatMap((count, week) => {
      if (!count) return []
      const weeksAgo = sentences.length - 1 - week
      const lines = weeklyLines(mode, week, { count, flawed: story.flawed[week], failed: story.failed[week], spoken: story.spoken[week], firstAnswerMs: Math.round(story.firstAnswer[week] * 1000), reviewed: weeksAgo > 0 })
      return [sample({ daysAgo: weeksAgo * 7 + 1 + modeIndex / 8, mode, label, engine: RELAY, scored: true }, now, lines)]
    })
  })
}

function weeklyLines(mode: Mode, week: number, plan: { count: number; flawed: number; failed: number; spoken: number; firstAnswerMs: number; reviewed: boolean }): Line[] {
  const all = EXCHANGES[mode]
  const exchanges = all.map((_, i) => all[(i + week * 5) % all.length]).slice(0, plan.count)
  const flawed = exchanges.filter(({ flaw }) => flaw).slice(0, plan.flawed)
  const good = exchanges.filter(exchange => !flawed.includes(exchange))
  const failed = good.slice(0, plan.failed)
  const spokenAfter = good.slice(plan.failed, plan.failed + plan.spoken)
  return exchanges.flatMap((exchange, i) => {
    const { text, flaw, ...reading } = exchange
    if (failed.includes(exchange)) {
      const missed = decodeByRule(text, mode).ruleId === 'unclear'
      return [aiFailed(text, missed ? { finds: ['meaning'], reason: 'AI가 답하지 못해 속뜻을 찾지 못했습니다.', reviews: plan.reviewed ? { meaning: true } : {} } : { reviews: {} })]
    }
    const early = plan.firstAnswerMs - 200 + (i * 137) % 400
    const ms: Reading['ms'] = [early, early + 1500 + (i * 211) % 500]
    if (flawed.includes(exchange)) {
      const { criterion, reason, ...wrong } = flaw!
      return [heard(text, { ...reading, ...wrong, ms }, { finds: [criterion], reason, reviews: plan.reviewed ? { [criterion]: (i + week) % 5 !== 0 } : {} })]
    }
    const line = heard(text, { ...reading, ms })
    const reply = (i + week) % reading.replies.length
    return spokenAfter.includes(exchange) ? [line, spoken(reading.replies[reply], reply)] : [line]
  })
}

interface Line {
  text: string
  decision: SpeakerDecision | null
  dbfs: number
  answers: (mode: Mode) => CapturedAnswer[]
  findings?: Findings
}

/** 심판이 지적할 항목과 사람이 확인한 결과. 적지 않으면 지적이 없다 */
interface Findings {
  finds?: Criterion[]
  reason?: string
  reviews: Partial<Record<Criterion, boolean>>
}

interface Reading {
  signal: string
  intent: string
  replies: string[]
  /** 빠른 답과 최종 답이 온 시간 */
  ms: [early: number, final: number]
}

function sample(
  { daysAgo, scored, ...header }: Omit<CaptureHeader, 'id' | 'startedAt' | 'demo'> & { daysAgo: number; scored: boolean },
  now: Date,
  lines: Line[],
): Sample {
  const id = `sample-${header.mode}-${daysAgo}`
  const records: StoredRecord[] = [{ type: 'start', header: { ...header, id, startedAt: new Date(now.getTime() - daysAgo * DAY_MS).toISOString(), demo: false } }]
  const judgments = new Map<number, TurnJudgment>()
  let heardMs = 0
  for (const [index, { text, decision, dbfs, answers, findings }] of lines.entries()) {
    const gapMs = index ? 2400 + (index * 700) % 1500 : null
    heardMs += (gapMs ?? 0) + text.length * 150
    const turn: CapturedTurn = { heardMs, text, dbfs, gapMs, decision, answers: answers(header.mode) }
    records.push({ type: 'turn', index, turn })
    const answer = scoredAnswer(turn)
    if (answer < 0) continue
    const judgment = judgmentOf(text, answer, findings)
    judgments.set(index, judgment)
    if (!scored) continue
    records.push({ type: 'judgment', index, judgment })
    for (const [criterion, right] of Object.entries(findings?.reviews ?? {})) records.push({ type: 'review', index, review: { criterion: criterion as Criterion, right } })
  }
  return { id, records, judgments }
}

/** 지적이 있는 답은 다른 항목도 함께 낮게 나온다 */
function judgmentOf(text: string, answer: number, { finds = [], reason = '' }: Findings = { reviews: {} }): TurnJudgment {
  const criteria: Criterion[] = ['meaning', 'restraint', ...REPLY_CRITERIA]
  const base = finds.length ? 68 : 84
  const grades = criteria.map((criterion, i) => [criterion, finds.includes(criterion) ? 20 + (text.length * 7) % 30 : base + (text.length * 4 + i * i) % 15])
  return { answer, model: '예시 심판', grades: Object.fromEntries(grades), reason }
}

/** 상대 말: 빠른 답이 먼저 뜨고 최종 답으로 바뀐다 */
function heard(text: string, reading: Reading, findings?: Findings): Line {
  return { text, decision: { speaker: 'other', by: 'llm' }, dbfs: -44, findings, answers: mode => aiAnswers(text, mode, reading, true, true) }
}

/** 빠른 답만 뜨고, 최종 답은 다음 말이 시작된 뒤에 왔다 */
function earlyOnly(text: string, reading: Reading): Line {
  return { ...heard(text, reading), answers: mode => aiAnswers(text, mode, reading, true, false) }
}

/** 답이 오기 전에 다음 말이 시작돼 아무것도 뜨지 않았다 */
function cutOff(text: string): Line {
  return { text, decision: null, dbfs: -45, answers: mode => aiAnswers(text, mode, PLAIN, false, false) }
}

/** 음량과 AI 판단이 엇갈려 추천을 바꾸지 않았다 */
function unclearSpeaker(text: string): Line {
  return { text, decision: { speaker: 'unsure', by: 'conflict' }, dbfs: -30, answers: mode => aiAnswers(text, mode, PLAIN, false, false) }
}

/** 착용자가 스스로 한 말. AI도 착용자 말로 봐서 화면을 바꾸지 않는다 */
function ownWords(text: string): Line {
  return { text, decision: { speaker: 'me', by: 'level' }, dbfs: -26, answers: mode => aiAnswers(text, mode, PLAIN, false, false).map(answer => ({ ...answer, result: { ...answer.result, speaker: 'me' } })) }
}

/** 착용자가 떠 있던 추천을 그대로 말했다 */
function spoken(text: string, replyIndex: number): Line {
  return { text, decision: { speaker: 'me', by: 'reply', replyIndex }, dbfs: -25, answers: () => [] }
}

/** AI를 쓰지 않는 대화 */
function byRule(text: string, findings: Findings): Line {
  return { text, decision: { speaker: 'other', by: 'level' }, dbfs: -43, findings, answers: mode => [{ step: 'final', arrivedMs: 4, shownMs: 6, result: decodeByRule(text, mode) }] }
}

/** AI가 제한 시간 안에 답하지 않아 룰 답이 떴다 */
function aiFailed(text: string, findings: Findings): Line {
  return { ...byRule(text, findings), answers: mode => [{ step: 'final', arrivedMs: 12010, shownMs: 12020, result: { ...decodeByRule(text, mode), aiFailed: true } }] }
}

const PLAIN: Reading = { signal: '평범한 말', intent: '말 그대로예요', replies: ['그렇군요', '더 얘기해 주세요', '저도 그래요'], ms: [900, 2500] }

function aiAnswers(text: string, mode: Mode, { ms: [earlyMs, finalMs], ...reading }: Reading, earlyShown: boolean, finalShown: boolean): CapturedAnswer[] {
  const result = (stage: 'fast' | 'full'): NuanceResult => ({ ...decodeByRule(text, mode), ...reading, source: 'llm', ruleId: 'llm', stage })
  return [
    { step: 'early', arrivedMs: earlyMs, shownMs: earlyShown ? earlyMs + 20 : null, result: result('fast') },
    { step: 'final', arrivedMs: finalMs, shownMs: finalShown ? finalMs + 20 : null, result: result('full') },
  ]
}
