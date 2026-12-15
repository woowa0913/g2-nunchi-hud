// 뉘앙스 디코딩 엔진.
// 입력: transcript, mode(Mode). 모든 모드가 한국어다.
// 출력: signal / intent 각 1줄 + 직접 말할 답변 대안 3가지 + 감정 정량화.
// 답변은 행동 지침이 아니라 그대로 소리 내어 말할 수 있는 문장이고, 상대 기분이 상하지 않게 쓴다.
// LLM 키가 없거나 호출이 실패·지연되면 룰 기반 폴백이 같은 형식으로 답한다.

import { decodeTwoStage } from './relayDecode'
import type { Speaker } from '../hud/speaker'
import { isStyle, readJudgment, type ReplyStyle, type WorkCtx, type WorkJudgment } from '../hud/workCoach'

export type Mode = 'WORK' | 'LOVE' | 'PARENT' | 'BLIND_DATE' | 'COUPLE'

/** 화면에 보이는 모드 이름 */
export const MODE_LABEL: Record<Mode, string> = { WORK: '회사', LOVE: '연애', PARENT: '육아', BLIND_DATE: '소개팅', COUPLE: '연인' }

export const EMOTIONS = ['긍정', '부정', '호감', '비호감', '궁금', '확신', '적개심', '질의'] as const
export type Emotion = (typeof EMOTIONS)[number]

export const MAX_LINE = 20
/** 답은 소리 내어 읽으므로 MAX_LINE에서 끊지 않는다. 화면 폭을 넘는 답은 대화 화면이 …로 줄인다 */
export const MAX_REPLY = 40
/** 직접 말할 답변은 항상 대안 3가지를 낸다. */
export const REPLY_COUNT = 3

export interface NuanceResult {
  suggestion?: import('../hud/conversation').Suggestion
  signal: string
  intent: string
  /** 상대에게 그대로 말할 수 있는 답변 대안 3가지 (기분 상하지 않게) */
  replies: string[]
  /** 답변별 예상 호감도 변화(퍼센트포인트, replies와 같은 순서). 양수는 상승, 음수는 하락 */
  likability: number[]
  /** 가장 큰 감정 */
  emotion: Emotion
  /** 가장 큰 감정의 비율(0~100, 전체 합 100 기준) */
  percent: number
  /** 전체 감정 분포(합 100) */
  emotions: Record<Emotion, number>
  source: 'rule' | 'llm'
  /** 분석에 반영한 앞 대화 수. 문맥 분석은 LLM 경로에서만 한다. 룰 폴백은 항상 0 */
  contextTurns: number
  /** 매칭된 룰 id. 룰에 안 걸리면 'unclear' */
  ruleId: string
  /** LLM이 판단한 마지막 말의 화자. 룰 폴백은 정하지 않는다 */
  speaker?: Speaker
  /** 중계 2단계 중 어느 답인가(fast = 먼저 띄운 빠른 답, full = 다듬은 답) */
  stage?: 'fast' | 'full'
  /** AI를 불렀는데 실패해서 규칙으로 답했다("AI 응답 없음" 표시) */
  aiFailed?: boolean
  /** 회사 모드: 추천 답마다의 유형(replies와 같은 순서, 모르면 undefined) */
  styles?: (ReplyStyle | undefined)[]
  /** 회사 모드: 다듬는 단계가 낸 상대·자리 판단과 상태 메모 */
  work?: WorkJudgment
}

/** 앞 대화 한 줄과 잠정 화자 */
export interface ContextTurn {
  who: Speaker
  text: string
}

type Weights = Partial<Record<Emotion, number>>

interface Rule {
  id: string
  mode: Mode
  pattern: RegExp
  signal: string
  intent: string
  replies: string[]
  /** 답변별 예상 호감도 변화. 측정값이 아니라 말투 유형으로 정한 어림값이다 (공감·감사 15, 부드러운 질문 10, 화제 전환 5) */
  likability: number[]
  emotions: Weights
}

// 위에서부터 먼저 걸리는 룰이 이긴다. 구체적인 신호를 위에 둔다.
export const RULES: Rule[] = [
  // ── 회사 모드: 사회적 지능 낮은 말투 3종 ─────────────────────────────
  {
    id: 'work-no-filter',
    mode: 'WORK',
    pattern: /솔직히 말해서|기분 나쁘게 듣지|팩트는|살\s?쪘|늙어 보|못생|내가 틀린 말/,
    signal: '필터 없음',
    intent: '솔직함 아닌 무례함',
    replies: ["그 말은 조금 아프네요", "걱정해 줘서 고마워요", "다른 얘기 해볼까요?"],
    likability: [5, 15, 5],
    emotions: { 비호감: 45, 적개심: 30, 확신: 25 },
  },
  {
    id: 'work-monologue',
    mode: 'WORK',
    pattern: /나도 그런 적|나 때는|저도 예전에|내 얘기|내가 말이야|나는 말이야|그건 아무것도 아니야/,
    signal: '혼자 떠듦',
    intent: '대화를 자기 얘기로',
    replies: ["그랬군요, 힘드셨겠어요", "제 얘기도 들어주실래요?", "아까 얘기로 돌아가도 돼요?"],
    likability: [15, 5, 5],
    emotions: { 확신: 45, 비호감: 30, 긍정: 25 },
  },
  {
    id: 'work-miss-point',
    mode: 'WORK',
    pattern: /정확히는|엄밀히|아니 그게 아니라|\d+\s?(분|개|명|원|시|퍼센트|%)?\s?(이|가)?\s?아니(고|라)/,
    signal: '맥 못 짚음',
    intent: '표면 단어에 집착 중',
    replies: ["정확히 짚어주셨네요", "제 뜻은 이거였어요", "중요한 건 이 부분이에요"],
    likability: [15, 5, 10],
    emotions: { 확신: 50, 부정: 30, 비호감: 20 },
  },
  // ── 회사 모드: 반어법·돌려 말하기·마무리 신호 ────────────────────────
  {
    id: 'work-irony',
    mode: 'WORK',
    pattern: /잘[~\s]*한다|잘[~\s]*하는 짓|참 잘했|대단하시네|퍽이나|가관이/,
    signal: '반어법 감지',
    intent: '칭찬 아닌 불만 표현',
    replies: ["제가 놓친 게 있었네요", "불편하셨다면 죄송해요", "어떤 점이 아쉬우셨어요?"],
    likability: [10, 15, 10],
    emotions: { 부정: 45, 적개심: 35, 비호감: 20 },
  },
  {
    id: 'work-meal',
    mode: 'WORK',
    pattern: /(언제|조만간|다음에)\s?(밥|술|커피)\s?한\s?번/,
    signal: '인사치레',
    intent: '실제 약속은 아니에요',
    replies: ["좋죠, 저도 반가웠어요", "네, 조만간 연락드릴게요", "말씀만으로도 감사해요"],
    likability: [15, 10, 10],
    emotions: { 긍정: 50, 호감: 30, 확신: 20 },
  },
  {
    id: 'work-soft-no',
    mode: 'WORK',
    pattern: /생각해\s?(볼|보)|검토해\s?(볼|보)|고민해\s?(볼|보)|어려울 것 같|좀 그렇/,
    signal: '완곡한 거절',
    intent: '사실상 거절이에요',
    replies: ["천천히 생각해 보세요", "걸리는 점 있으실까요?", "다른 안도 준비해 볼게요"],
    likability: [15, 10, 5],
    emotions: { 부정: 55, 비호감: 25, 확신: 20 },
  },
  {
    id: 'work-wrap-up',
    mode: 'WORK',
    pattern: /바쁘실 텐데|시간이 벌써|늦었네|그럼 이만|다음에 또|들어가 보(셔야|세요)/,
    signal: '대화 마무리 신호',
    intent: '이제 끝내고 싶어요',
    replies: ["오늘 시간 감사했어요", "남은 건 메일로 드릴게요", "다음에 또 뵙겠습니다"],
    likability: [15, 5, 10],
    emotions: { 부정: 40, 확신: 35, 긍정: 25 },
  },
  // ── 연애 모드: 썸·연인 사이의 돌려 말하기 ───────────────
  {
    id: 'love-friendzone',
    mode: 'LOVE',
    pattern: /좋은 (사람|분|오빠|친구)|편한 (사람|오빠|친구|사이)|친구로 (지내|남)/,
    signal: '친구 선 긋기',
    intent: '이성으로는 아직이에요',
    replies: ["편하게 봐줘서 고마워요", "저는 조금 더 궁금해요", "천천히 알아가도 될까요?"],
    likability: [10, 5, 15],
    emotions: { 부정: 45, 호감: 30, 확신: 25 },
  },
  {
    id: 'love-keeping-options',
    mode: 'LOVE',
    pattern: /다른 분도|여러 (명|분)|아직 (잘 )?모르겠|마음을? 못 정|최종 선택/,
    signal: '어장 관리 주의',
    intent: '아직 마음 못 정했어요',
    replies: ["솔직히 말해줘서 고마워요", "저는 마음이 정해졌어요", "천천히 결정해도 돼요"],
    likability: [10, 15, 10],
    emotions: { 부정: 40, 궁금: 35, 확신: 25 },
  },
  {
    id: 'love-jealous',
    mode: 'LOVE',
    pattern: /인기 많|누구랑 (있었|갔|만났|먹었)|그 (여자|남자|사람) 누구|다른 (여자|남자)/,
    signal: '질투 신호',
    intent: '확신을 듣고 싶어요',
    replies: ["제 눈엔 한 사람뿐이에요", "궁금했죠? 다 말해 줄게요", "신경 쓰이게 해서 미안해요"],
    likability: [15, 10, 10],
    emotions: { 궁금: 40, 부정: 35, 호감: 25 },
  },
  {
    id: 'love-test',
    mode: 'LOVE',
    pattern: /달라진 거|뭐 바뀐|살\s?(쪘|찐)|나 어때|어느 쪽이 (나아|예뻐)/,
    signal: '정답 있는 질문',
    intent: '알아봐 주길 바라요',
    replies: ["오늘 분위기 더 좋아요", "머리 바꿨죠? 잘 어울려요", "매일 봐도 새로워요"],
    likability: [10, 15, 10],
    emotions: { 궁금: 45, 호감: 30, 확신: 25 },
  },
  {
    id: 'love-whatever',
    mode: 'LOVE',
    pattern: /아무거나|다 좋아|상관없어|알아서 해|네 마음대로/,
    signal: '아무거나 함정',
    intent: '사실 원하는 게 있어요',
    replies: ["파스타 어때요, 괜찮아요?", "지난번 그 집 갈까요?", "두 개 중에 골라 볼래요?"],
    likability: [10, 15, 10],
    emotions: { 부정: 40, 궁금: 35, 확신: 25 },
  },
  {
    id: 'love-not-ok',
    mode: 'LOVE',
    pattern: /괜찮(아|다니까|다고)|됐어|아니야,? 됐|신경 쓰지 마|아무것도 아니/,
    signal: '괜찮지 않음',
    intent: '서운한데 참는 중',
    replies: ["제가 마음 쓰이게 했죠?", "편할 때 얘기해 줘요", "서운했다면 미안해요"],
    likability: [10, 10, 15],
    emotions: { 부정: 50, 비호감: 25, 적개심: 25 },
  },
  {
    id: 'love-busy',
    mode: 'LOVE',
    pattern: /요즘 (좀 |너무 )?바빠|바빠서|일이 많아|시간이 안/,
    signal: '바쁨 핑계',
    intent: '우선순위가 아니에요',
    replies: ["바쁜데 답 줘서 고마워요", "여유 될 때 연락 줘요", "무리하지 말고 쉬어요"],
    likability: [15, 10, 10],
    emotions: { 부정: 50, 비호감: 25, 확신: 25 },
  },
  {
    id: 'love-good-night',
    mode: 'LOVE',
    pattern: /피곤|졸려|먼저 잘게|이만 잘게|자야겠/,
    signal: '대화 종료 신호',
    intent: '오늘은 여기까지예요',
    replies: ["오늘 얘기 즐거웠어요", "푹 자고 내일 얘기해요", "잘 자요, 좋은 꿈 꿔요"],
    likability: [10, 10, 15],
    emotions: { 부정: 35, 확신: 35, 긍정: 30 },
  },
  {
    id: 'love-someday',
    mode: 'LOVE',
    pattern: /다음에 (봐|보자|봬)|시간 (되면|나면|날 때) (봐|보자|봬|연락)|나중에 연락|연락할게|언제 한\s?번 (봐|보자)/,
    signal: '기약 없는 약속',
    intent: '다음이 없을 수 있어요',
    replies: ["오늘 정말 즐거웠어요", "토요일 어때요?", "연락 기다릴게요"],
    likability: [15, 10, 5],
    emotions: { 부정: 40, 긍정: 35, 확신: 25 },
  },
  {
    id: 'love-interest',
    mode: 'LOVE',
    pattern: /뭐 해|밥은? 먹었|잘 들어갔|주말에 뭐|보고 싶/,
    signal: '관심 신호',
    intent: '더 얘기하고 싶어요',
    replies: ["마침 생각하고 있었어요", "저도 궁금했어요, 뭐 해요?", "주말에 같이 밥 먹을래요?"],
    likability: [15, 10, 10],
    emotions: { 호감: 50, 궁금: 30, 긍정: 20 },
  },
  // ── 소개팅 모드: 처음 만난 자리의 예의와 속마음 ───────────────
  {
    id: 'blind-date-after',
    mode: 'BLIND_DATE',
    pattern: /다음(엔|에는|에|번엔|번에는)\s?제가\s?(살|사|낼|쏠)|다음(엔|에는|에)\s?(같이|거기)|또\s?(뵙고|보고|만나고)\s?싶/,
    signal: '애프터 신호',
    intent: '또 만나고 싶어요',
    replies: ["좋아요, 저도 기대돼요", "그럼 언제가 편하세요?", "저도 또 뵙고 싶어요"],
    likability: [15, 10, 10],
    emotions: { 호감: 50, 긍정: 30, 확신: 20 },
  },
  {
    id: 'blind-date-polite-praise',
    mode: 'BLIND_DATE',
    pattern: /좋은\s?분\s?(이신|이세요|이시|같|인 것)|인기\s?많으(시|실)|성격(이)?\s?좋으(시|세)/,
    signal: '예의상 칭찬',
    intent: '호감보다 예의에 가까워요',
    replies: ["좋게 봐 주셔서 감사해요", "저도 편하게 얘기했어요", "어떤 점이 그랬어요?"],
    likability: [15, 10, 10],
    emotions: { 긍정: 45, 확신: 30, 부정: 25 },
  },
  {
    id: 'blind-date-wrap-up',
    mode: 'BLIND_DATE',
    pattern: /내일\s?(일찍|출근)|시간이\s?벌써|많이\s?늦었|슬슬\s?(일어|가)|이만\s?(일어|들어)|들어가\s?봐야/,
    signal: '자리 마무리 신호',
    intent: '이제 일어나고 싶어요',
    replies: ["오늘 시간 내주셔서 감사해요", "조심히 들어가세요", "벌써 시간이 이렇게 됐네요"],
    likability: [15, 10, 5],
    emotions: { 부정: 40, 확신: 35, 긍정: 25 },
  },
  {
    id: 'blind-date-someday',
    mode: 'BLIND_DATE',
    pattern: /기회\s?(가)?\s?되면|언제\s?한\s?번\s?(봬|뵈|봐|보)|나중에\s?(연락|봬|뵈)|연락\s?(드릴게요|할게요)/,
    signal: '기약 없는 약속',
    intent: '다음 약속은 미정이에요',
    replies: ["네, 오늘 즐거웠어요", "편하실 때 연락 주세요", "연락 기다릴게요"],
    likability: [15, 10, 5],
    emotions: { 부정: 40, 긍정: 35, 확신: 25 },
  },
  {
    id: 'blind-date-ideal-type',
    mode: 'BLIND_DATE',
    pattern: /이상형|어떤\s?(사람|스타일|분)(이|을)?\s?(좋아|만나)/,
    signal: '떠보는 질문',
    intent: '내가 맞는지 보는 중',
    replies: ["대화 잘 통하는 분이 좋아요", "편안한 사람이 좋더라고요", "어떤 분이 좋으세요?"],
    likability: [15, 10, 10],
    emotions: { 궁금: 50, 호감: 25, 확신: 25 },
  },
  {
    id: 'blind-date-interest',
    mode: 'BLIND_DATE',
    pattern: /주말에(는)?\s?(보통\s?)?뭐\s?하|쉬는\s?날(에|엔|에는)?\s?(보통\s?)?뭐|취미(가|는)?\s?(뭐|어떻게)|좋아하는\s?(음식|영화|음악)/,
    signal: '관심 신호',
    intent: '당신이 더 궁금해요',
    replies: ["물어봐 주셔서 좋네요", "저도 그게 궁금했어요", "뭐 좋아하시는지 궁금해요"],
    likability: [15, 10, 10],
    emotions: { 호감: 50, 궁금: 30, 긍정: 20 },
  },
  // ── 오래된 연인 모드: 1년 넘게 사귄 사이의 돌려 말하기. 답변은 편한 반말 ───────────────
  {
    id: 'couple-empty-sorry',
    mode: 'COUPLE',
    pattern: /미안하면 다|말로만|맨날 미안/,
    signal: '말뿐인 사과에 화남',
    intent: '행동으로 보여 줘',
    replies: ["말로만 한 거 맞아", "이번엔 행동으로 보여 줄게", "뭐부터 바꾸면 좋을지 말해 줘"],
    likability: [10, 15, 10],
    emotions: { 부정: 45, 적개심: 35, 질의: 20 },
  },
  {
    id: 'couple-angry-joke',
    mode: 'COUPLE',
    pattern: /재밌어\?|재밌냐|웃겨\?|장난해\?|장난이야\?|진지해|웃지 마/,
    signal: '장난에 화남',
    intent: '장난으로 넘기지 마',
    replies: ["장난이 지나쳤어, 그만할게", "진지하게 들을게", "기분 상했지, 안 그럴게"],
    likability: [15, 10, 10],
    emotions: { 부정: 45, 적개심: 35, 비호감: 20 },
  },
  {
    id: 'couple-dismissive',
    mode: 'COUPLE',
    pattern: /그게 끝이야|(항상|맨날|늘) 그런 식|너무한다|너무하네|성의(가)? ?없|귀찮아\?|건성/,
    signal: '무심함에 화남',
    intent: '성의를 보여 달라는 뜻',
    replies: ["내가 건성으로 넘겼네", "다시 제대로 들을게", "지금부터 제대로 챙길게"],
    likability: [15, 10, 10],
    emotions: { 부정: 50, 적개심: 30, 비호감: 20 },
  },
  {
    id: 'couple-sorry-what',
    mode: 'COUPLE',
    pattern: /뭐가 미안|뭘 잘못|왜 화났는지|뭐가 문제인지/,
    signal: '사과 검증',
    intent: '이유를 알길 바라',
    replies: ["건성으로 넘긴 거 맞아", "내가 뭘 놓쳤는지 알려 줘", "이번엔 끝까지 들을게"],
    likability: [10, 15, 10],
    emotions: { 부정: 45, 적개심: 30, 질의: 25 },
  },
  {
    id: 'couple-apology',
    mode: 'COUPLE',
    pattern: /(예민|짜증|화내서|심했).*미안|미안.*(예민|짜증|심했)/,
    signal: '미안함 표현',
    intent: '받아 주길 바라',
    replies: ["괜찮아, 그럴 수 있어", "무슨 일 있었어?", "오늘은 내가 옆에 있을게"],
    likability: [15, 10, 10],
    emotions: { 부정: 35, 호감: 35, 긍정: 30 },
  },
  {
    id: 'couple-compare',
    mode: 'COUPLE',
    pattern: /남들은|다른 커플|(친구|걔)\S*(는|네) |(남자|여자)친구는|부럽|(써|해|사) ?(준대|줬대)/,
    signal: '비교로 돌려 말하기',
    intent: '나도 그렇게 해 줘',
    replies: ["나도 그렇게 해 주고 싶어", "우리도 이번 주에 해 볼까?", "내가 좀 더 챙길걸 그랬다"],
    likability: [15, 10, 10],
    emotions: { 부정: 45, 궁금: 30, 호감: 25 },
  },
  {
    id: 'couple-anniversary',
    mode: 'COUPLE',
    pattern: /무슨 날|기념일|며칠 됐|몇 주년|며칠째/,
    signal: '기념일 확인',
    intent: '잊었을까 봐 불안해',
    replies: ["당연히 알지, 우리 날이잖아", "저녁은 내가 예약할게", "너랑 보낼 생각뿐이었어"],
    likability: [15, 10, 10],
    emotions: { 궁금: 45, 부정: 30, 호감: 25 },
  },
  {
    id: 'couple-irony',
    mode: 'COUPLE',
    pattern: /잘[~\s]*한다|잘했네|대단하다|퍽이나|참 좋겠다|어련하시겠어/,
    signal: '반어법 감지',
    intent: '칭찬 아닌 서운함',
    replies: ["내가 깜빡한 거 맞아", "지금 바로 할게", "다음엔 미리 챙길게"],
    likability: [10, 15, 10],
    emotions: { 부정: 45, 적개심: 35, 비호감: 20 },
  },
  {
    id: 'couple-hurt',
    mode: 'COUPLE',
    pattern: /상처|서운했|속상했|기분 나빴|마음 아팠/,
    signal: '상처 고백',
    intent: '사과와 공감을 원해',
    replies: ["그 말은 내가 심했어", "어떤 말이 걸렸는지 말해 줘", "상처 줘서 미안해"],
    likability: [15, 10, 10],
    emotions: { 부정: 55, 비호감: 25, 호감: 20 },
  },
  {
    id: 'couple-listen',
    mode: 'COUPLE',
    pattern: /듣고 있(긴|어|니|는)|내 말 (안 )?듣|내 얘기 (안 )?듣/,
    signal: '경청 요구',
    intent: '집중해 달라는 뜻',
    replies: ["딴생각했어, 다시 말해 줘", "지금부터 집중할게", "끝까지 들을게"],
    likability: [15, 10, 10],
    emotions: { 부정: 50, 적개심: 25, 질의: 25 },
  },
  {
    id: 'couple-attention',
    mode: 'COUPLE',
    pattern: /관심(은|이|도)? ?(있|없)|나 안 좋아하|사랑하긴 해|나한테 신경/,
    signal: '관심 확인',
    intent: '표현해 주길 바라',
    replies: ["당연하지, 표현을 못 했어", "요즘 내가 좀 소홀했지", "오늘은 네 얘기만 들을게"],
    likability: [15, 10, 10],
    emotions: { 부정: 50, 궁금: 25, 질의: 25 },
  },
  {
    id: 'couple-phone',
    mode: 'COUPLE',
    pattern: /폰만|핸드폰만|휴대폰만|게임만|유튜브만/,
    signal: '관심 요구',
    intent: '나를 봐 달라는 뜻',
    replies: ["알겠어, 폰 내려놓을게", "지금부터 너만 볼게", "우리 얘기하자"],
    likability: [15, 10, 10],
    emotions: { 부정: 50, 비호감: 25, 확신: 25 },
  },
  {
    id: 'couple-alone',
    mode: 'COUPLE',
    pattern: /혼자 있고 싶|혼자 있을래|내버려 ?둬|말 걸지 마/,
    signal: '거리 두기 요청',
    intent: '쉴 시간이 필요해',
    replies: ["알겠어, 푹 쉬어", "필요하면 언제든 불러", "기다릴게, 편하게 있어"],
    likability: [15, 10, 10],
    emotions: { 부정: 45, 확신: 30, 비호감: 25 },
  },
  {
    id: 'couple-not-ok',
    mode: 'COUPLE',
    pattern: /괜찮(아|다니까|다고)|됐어|아니야,? 됐|신경 쓰지 마|아무것도 아니|말 안 할래/,
    signal: '괜찮지 않음',
    intent: '서운한데 참는 중',
    replies: ["내가 서운하게 했지?", "말해 줄 때까지 기다릴게", "아까 내 말이 걸렸구나"],
    likability: [15, 10, 10],
    emotions: { 부정: 50, 비호감: 25, 적개심: 25 },
  },
  {
    id: 'couple-whatever',
    mode: 'COUPLE',
    pattern: /아무거나|다 좋아|상관없어/,
    signal: '아무거나 함정',
    intent: '사실 원하는 게 있어',
    replies: ["네가 좋아하는 걸로 하자", "둘 중에 하나만 골라 줘", "오늘은 내가 정해 볼게"],
    likability: [15, 10, 10],
    emotions: { 부정: 40, 궁금: 35, 확신: 25 },
  },
  {
    id: 'couple-permission',
    mode: 'COUPLE',
    pattern: /알아서 해|네 마음대로|하고 싶은 (대로|거) 해|맘대로 해/,
    signal: '허락 아닌 서운함',
    intent: '사실은 싫다는 뜻',
    replies: ["싫으면 말해 줘, 안 할게", "너랑 같이 정하고 싶어", "네 마음이 더 중요해"],
    likability: [10, 15, 10],
    emotions: { 부정: 50, 비호감: 25, 확신: 25 },
  },
  {
    id: 'couple-weight',
    mode: 'COUPLE',
    pattern: /살\s?(쪘|찐|빠)|뚱뚱|못생/,
    signal: '정답 있는 질문',
    intent: '아니라고 해 주길 바라',
    replies: ["아니, 전혀 모르겠는데", "지금 그대로 예뻐", "난 지금이 제일 좋아"],
    likability: [15, 10, 10],
    emotions: { 궁금: 45, 부정: 30, 질의: 25 },
  },
  {
    id: 'couple-test',
    mode: 'COUPLE',
    pattern: /달라진 거|뭐 바뀐|나 어때|어느 (쪽|게) (더 )?(나아|예뻐)/,
    signal: '정답 있는 질문',
    intent: '알아봐 주길 바라',
    replies: ["오늘 분위기 더 좋은데?", "뭔가 달라졌네, 잘 어울려", "매일 봐도 새로워"],
    likability: [10, 15, 10],
    emotions: { 궁금: 45, 호감: 30, 확신: 25 },
  },
  {
    id: 'couple-changed',
    mode: 'COUPLE',
    pattern: /변했|변한 것|예전(엔|에는|이랑|처럼)|처음(엔|에는)|요즘 (왜|좀) 그래|식었/,
    signal: '애정 확인 요청',
    intent: '예전처럼 대해 줘',
    replies: ["내가 요즘 좀 무심했지", "어떤 게 제일 달라졌어?", "이번 주말은 너랑만 있을게"],
    likability: [15, 10, 10],
    emotions: { 부정: 45, 궁금: 30, 호감: 25 },
  },
  {
    id: 'couple-contact',
    mode: 'COUPLE',
    pattern: /연락(이|도|을)? ?(없|안)|왜 (답|전화|연락)|답장|읽씹|전화(도|를)? ?안/,
    signal: '연락 서운함',
    intent: '걱정했고 서운했어',
    replies: ["걱정했겠다, 내가 늦었어", "다음엔 먼저 연락할게", "무슨 일 있었는지 말할게"],
    likability: [10, 15, 10],
    emotions: { 부정: 50, 궁금: 25, 적개심: 25 },
  },
  {
    id: 'couple-jealous',
    mode: 'COUPLE',
    pattern: /누구랑 (있었|갔|만났|먹었)|그 (여자|남자|사람) 누구|다른 (여자|남자)|걔랑|여사친|남사친/,
    signal: '질투 신호',
    intent: '확신을 듣고 싶어',
    replies: ["내 눈엔 너밖에 없어", "궁금했지? 다 말해 줄게", "숨기는 거 없어, 물어봐"],
    likability: [15, 10, 10],
    emotions: { 궁금: 40, 부정: 35, 호감: 25 },
  },
  {
    id: 'couple-talk',
    mode: 'COUPLE',
    pattern: /얘기 좀 (해|하자)|할 말(이)? 있|우리 (사이|관계)|진지하게/,
    signal: '진지한 대화 신호',
    intent: '쌓인 얘기가 있어',
    replies: ["응, 지금 다 들을게", "무슨 얘기든 괜찮아", "천천히 말해 줘"],
    likability: [15, 10, 10],
    emotions: { 부정: 40, 확신: 35, 궁금: 25 },
  },
  {
    id: 'couple-parents',
    mode: 'COUPLE',
    pattern: /(부모님|어머님|아버님|엄마|아빠)\S* .*(보|뵙|인사|만나|물어)/,
    signal: '가족 만남 신호',
    intent: '다음 단계를 바라',
    replies: ["좋아, 인사드리러 가자", "언제가 좋을지 같이 정하자", "나도 뵙고 싶었어"],
    likability: [15, 10, 10],
    emotions: { 궁금: 45, 호감: 30, 확신: 25 },
  },
  {
    id: 'couple-future',
    mode: 'COUPLE',
    pattern: /결혼|우리 (나중|앞으로)|언제까지 이렇게|미래/,
    signal: '미래 확인 질문',
    intent: '진지한지 알고 싶어',
    replies: ["나도 너랑 미래를 생각해", "같이 천천히 정해 보자", "네 생각 먼저 듣고 싶어"],
    likability: [15, 10, 10],
    emotions: { 궁금: 45, 호감: 30, 확신: 25 },
  },
  {
    id: 'couple-stuck-home',
    mode: 'COUPLE',
    pattern: /집에만|맨날 집|데이트(도|를)? ?안|어디 좀 가/,
    signal: '데이트 요청',
    intent: '같이 나가고 싶어',
    replies: ["이번 주말에 같이 나가자", "어디 가고 싶어?", "나도 답답했어, 나가자"],
    likability: [15, 10, 10],
    emotions: { 부정: 40, 궁금: 30, 호감: 30 },
  },
  {
    id: 'couple-busy',
    mode: 'COUPLE',
    pattern: /바빠|바쁘(지|구나|네|잖아)|시간(이)? ?(안|없)|일이 (그렇게 )?중요/,
    signal: '우선순위 확인',
    intent: '나한테 시간 내 줘',
    replies: ["오늘 저녁은 비울게", "너보다 중요한 일 없어", "기다리게 해서 미안해"],
    likability: [15, 10, 10],
    emotions: { 부정: 50, 비호감: 25, 확신: 25 },
  },
  {
    id: 'couple-tired',
    mode: 'COUPLE',
    pattern: /피곤|힘들(어|었)|지쳤|스트레스/,
    signal: '위로 요청',
    intent: '해결 말고 공감해 줘',
    replies: ["오늘 많이 힘들었구나", "아무것도 하지 말고 쉬어", "내가 맛있는 거 사 갈게"],
    likability: [15, 10, 10],
    emotions: { 부정: 40, 호감: 30, 긍정: 30 },
  },
  {
    id: 'couple-good-news',
    mode: 'COUPLE',
    pattern: /승진|합격|붙었어|해냈어|성공했|뽑혔/,
    signal: '기쁜 소식',
    intent: '같이 기뻐해 줘',
    replies: ["축하해, 진짜 대단해", "고생했어, 자랑스러워", "오늘은 내가 살게"],
    likability: [15, 10, 10],
    emotions: { 긍정: 55, 호감: 25, 확신: 20 },
  },
  {
    id: 'couple-love',
    mode: 'COUPLE',
    pattern: /사랑해|좋아해|네가 있어서/,
    signal: '애정 표현',
    intent: '같은 말을 듣고 싶어',
    replies: ["나도 사랑해", "나도 네가 있어서 좋아", "더 자주 말해 줄게"],
    likability: [15, 10, 10],
    emotions: { 호감: 55, 긍정: 30, 확신: 15 },
  },
  {
    id: 'couple-thanks',
    mode: 'COUPLE',
    pattern: /고마(워|웠어)|덕분에/,
    signal: '고마움 표현',
    intent: '진심으로 고마워해',
    replies: ["나도 고마워", "네가 힘나서 다행이야", "언제든 말해"],
    likability: [15, 10, 10],
    emotions: { 긍정: 50, 호감: 35, 확신: 15 },
  },
  {
    id: 'couple-memory',
    mode: 'COUPLE',
    pattern: /기억나|기억해\?|처음 만난/,
    signal: '추억 확인',
    intent: '그때처럼 설레고 싶어',
    replies: ["당연히 기억하지", "그날 진짜 떨렸어", "어떻게 잊어, 생생해"],
    likability: [15, 10, 10],
    emotions: { 호감: 50, 궁금: 30, 긍정: 20 },
  },
  {
    id: 'couple-gift',
    mode: 'COUPLE',
    pattern: /선물/,
    signal: '선물 기대',
    intent: '기대하고 있어',
    replies: ["비밀이야, 기대해", "뭐 받고 싶은지 말해 줘", "깜짝 놀라게 해 줄게"],
    likability: [15, 10, 10],
    emotions: { 궁금: 50, 호감: 30, 긍정: 20 },
  },
  {
    id: 'couple-plan',
    mode: 'COUPLE',
    pattern: /정했어\?|어디 갈지|뭐 할지|계획(은|이)? ?(있|세웠|짰)|준비했어\?/,
    signal: '계획 확인',
    intent: '같이 정하고 싶어',
    replies: ["아직이야, 같이 정하자", "가고 싶은 데 있어?", "오늘 같이 찾아보자"],
    likability: [15, 10, 10],
    emotions: { 궁금: 50, 긍정: 25, 질의: 25 },
  },
  {
    id: 'couple-offer',
    mode: 'COUPLE',
    pattern: /내가 (할게|해 줄게|살게|쏠게|준비할게|데리러)/,
    signal: '호의 표현',
    intent: '고마워해 주길 바라',
    replies: ["고마워, 기대할게", "진짜? 너무 좋다", "같이 하자, 나도 도울게"],
    likability: [15, 10, 10],
    emotions: { 긍정: 50, 호감: 35, 확신: 15 },
  },
  {
    id: 'couple-enjoyed',
    mode: 'COUPLE',
    pattern: /(맛있|재밌|재미있|좋았|행복했)\S*,? ?그치|진짜 (맛있었|재밌었|좋았)/,
    signal: '공감 요청',
    intent: '같이 좋았다고 해 줘',
    replies: ["응, 나도 진짜 좋았어", "다음에 또 오자", "너랑 와서 더 좋았어"],
    likability: [15, 10, 10],
    emotions: { 긍정: 55, 호감: 30, 확신: 15 },
  },
  {
    id: 'couple-suggest',
    mode: 'COUPLE',
    pattern: /(갈까|볼까|할까|먹을까|갈래|할래|가자|보자)[?.!~]*$/,
    signal: '같이 하자는 제안',
    intent: '함께하고 싶어',
    replies: ["좋아, 그러자", "나도 그러고 싶었어", "언제가 좋을까?"],
    likability: [15, 10, 10],
    emotions: { 긍정: 45, 호감: 35, 궁금: 20 },
  },
  {
    id: 'couple-miss',
    mode: 'COUPLE',
    pattern: /보고 싶|뭐 해|밥은? 먹었|언제 (와|끝나)|빨리 와/,
    signal: '애정 표현',
    intent: '관심 가져 달라는 뜻',
    replies: ["나도 보고 싶었어", "끝나면 바로 갈게", "지금 전화할까?"],
    likability: [15, 10, 10],
    emotions: { 호감: 50, 궁금: 30, 긍정: 20 },
  },
]

const UNCLEAR: Record<Mode, Pick<NuanceResult, 'signal' | 'intent' | 'replies' | 'likability'>> = {
  PARENT: { signal: '', intent: '육아 모드 준비 중', replies: [], likability: [] },
  WORK: { signal: '신호 불명확', intent: '숨은 뜻 안 보여요', replies: ["네, 그렇군요", "조금 더 말씀해 주세요", "제가 이해한 게 맞을까요?"], likability: [5, 10, 10] },
  LOVE: { signal: '신호 불명확', intent: '숨은 뜻 안 보여요', replies: ["그렇구나, 더 듣고 싶어요", "그때 기분이 어땠어요?", "제가 잘 이해한 걸까요?"], likability: [10, 10, 5] },
  BLIND_DATE: { signal: '신호 불명확', intent: '숨은 뜻 안 보여요', replies: ["아, 그러셨군요", "조금 더 듣고 싶어요", "그때 어떠셨어요?"], likability: [5, 10, 10] },
  COUPLE: { signal: '신호 불명확', intent: '숨은 뜻 안 보여요', replies: ["그랬구나, 더 말해 줘", "그때 기분이 어땠어?", "내가 잘 이해한 거 맞아?"], likability: [10, 10, 5] },
}

/** 공백 포함 글자 수(코드포인트 기준) */
export function lineLength(s: string): number {
  return [...s].length
}

/** max자 이내·비어 있지 않게 강제한다. */
export function clampLine(s: unknown, fallback: string, max = MAX_LINE): string {
  const text = typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : ''
  const base = text || fallback
  return [...base].slice(0, max).join('').trim() || fallback
}

/** 답 한 줄. 이유·유형을 답 글자로 찾으므로 답을 다듬는 곳은 모두 이것을 쓴다 */
function clampReply(text: unknown): string {
  return clampLine(text, '', MAX_REPLY)
}

export const LIKABILITY_LIMIT = 30
const LIKABILITY_DEFAULT = 5

/** 호감도 변화를 -30~30의 정수로 맞춘다. 숫자가 아니면 기본값을 쓴다. */
export function clampLikability(value: unknown): number {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : NaN
  if (!Number.isFinite(n)) return LIKABILITY_DEFAULT
  return Math.max(-LIKABILITY_LIMIT, Math.min(LIKABILITY_LIMIT, Math.round(n)))
}

export type ReplySet = Pick<NuanceResult, 'replies' | 'likability'>

/**
 * 답변을 정확히 3개로 맞추고 답변마다 호감도 변화를 붙인다.
 * list 항목은 문자열이거나 { text, likability } 객체다. 모자라면 대체 문구로 채운다.
 */
export function buildReplies(list: unknown, effects: unknown, fallback: ReplySet): ReplySet {
  const items = Array.isArray(list) ? list : typeof list === 'string' ? [list] : []
  const replies: string[] = []
  const likability: number[] = []
  items.forEach((item, i) => {
    if (replies.length === REPLY_COUNT) return
    const isObj = typeof item === 'object' && item !== null
    const obj = item as { text?: unknown; likability?: unknown }
    const line = clampReply(isObj ? obj.text : item)
    if (!line || replies.includes(line)) return
    replies.push(line)
    likability.push(clampLikability(isObj ? obj.likability : Array.isArray(effects) ? effects[i] : undefined))
  })
  fallback.replies.forEach((line, i) => {
    if (replies.length === REPLY_COUNT || replies.includes(line)) return
    replies.push(line)
    likability.push(clampLikability(fallback.likability[i]))
  })
  return { replies, likability }
}

function emptyScores(): Record<Emotion, number> {
  return { 긍정: 0, 부정: 0, 호감: 0, 비호감: 0, 궁금: 0, 확신: 0, 적개심: 0, 질의: 0 }
}

/** 가중치를 합 100의 퍼센트로 정규화하고 가장 큰 감정을 고른다. 결정적이다. */
export function quantify(weights: Weights): Pick<NuanceResult, 'emotion' | 'percent' | 'emotions'> {
  const scores = emptyScores()
  for (const e of EMOTIONS) {
    const v = Number(weights[e])
    scores[e] = Number.isFinite(v) && v > 0 ? v : 0
  }
  let total = EMOTIONS.reduce((sum, e) => sum + scores[e], 0)
  if (total <= 0) {
    scores.확신 = 1
    total = 1
  }
  const emotions = emptyScores()
  let top: Emotion = EMOTIONS[0]
  for (const e of EMOTIONS) {
    emotions[e] = Math.round((scores[e] / total) * 100)
    if (scores[e] > scores[top]) top = e // 동점이면 EMOTIONS 순서상 앞이 이긴다
  }
  return { emotion: top, percent: emotions[top], emotions }
}

/** 문장 표면 단서(물음표·느낌표·긍부정 단어)로 감정 가중치를 보정한다. */
function lexicalCues(text: string): Weights {
  const w: Weights = {}
  if (/[?？]/.test(text)) {
    w.질의 = 30
    w.궁금 = 15
  }
  if (/[!！]/.test(text)) w.확신 = 10
  if (/좋아|감사|고마|thank|great|glad/i.test(text)) w.긍정 = 15
  if (/싫|짜증|화나|hate|annoy|terrible/i.test(text)) w.적개심 = 15
  return w
}

function mergeWeights(a: Weights, b: Weights): Weights {
  const out: Weights = { ...a }
  for (const e of EMOTIONS) {
    if (b[e]) out[e] = (out[e] ?? 0) + (b[e] ?? 0)
  }
  return out
}

/** 룰 기반 디코딩. 네트워크·키 없이 항상 동작한다. */
export function decodeByRule(transcript: string, mode: Mode): NuanceResult {
  const text = (transcript ?? '').trim()
  // 받아쓰기는 띄어쓰기가 흔들린다("검토 해볼게요"). 공백을 뺀 문장으로도 한 번 더 맞춰 본다.
  const compact = text.replace(/\s+/g, '')
  const rule = RULES.find(r => r.mode === mode && (r.pattern.test(text) || r.pattern.test(compact)))
  if (rule) {
    return {
      signal: clampLine(rule.signal, UNCLEAR[mode].signal),
      intent: clampLine(rule.intent, UNCLEAR[mode].intent),
      ...buildReplies(rule.replies, rule.likability, UNCLEAR[mode]),
      ...quantify(mergeWeights(rule.emotions, lexicalCues(text))),
      source: 'rule',
      contextTurns: 0,
      ruleId: rule.id,
    }
  }
  return {
    ...UNCLEAR[mode],
    ...quantify(mergeWeights({ 확신: 20 }, lexicalCues(text))),
    source: 'rule',
    contextTurns: 0,
    ruleId: 'unclear',
  }
}

/** 문맥으로 넘기는 앞 대화의 최대 개수와 한 문장 최대 길이 */
export const MAX_CONTEXT_TURNS = 6
/** 회사 모드 기억 창: 7턴(새 턴이 오면 가장 오래된 1턴을 버린다). 다른 모드는 6턴 그대로 */
export const WORK_CONTEXT_TURNS = 7
export function contextLimit(mode: Mode): number {
  return mode === 'WORK' ? WORK_CONTEXT_TURNS : MAX_CONTEXT_TURNS
}
const MAX_CONTEXT_CHARS = 200

export interface DecodeOptions {
  apiKey?: string
  /**
   * 'anthropic'(기본): Anthropic Messages API.
   * 'openai': OpenAI 호환 chat/completions (사내 LLM 게이트웨이 등).
   * 'relay': 눈치코치 중계 서버의 /api/nunchi(2단계). 키는 서버에만 있고 앱은 접근 코드만 보낸다. 프롬프트는 서버가 만든다
   */
  apiFormat?: 'anthropic' | 'openai' | 'relay'
  /** relay 접근 코드(비공개 베타 코드, OpenAI 키 아님) */
  relayCode?: string
  /** relay: 빠른 1단계 답이 다듬은 답보다 먼저 오면 부른다 */
  onEarly?: (r: NuanceResult) => void
  /** 화자 붙은 앞 대화. 있으면 history 대신 쓴다 */
  turns?: ContextTurn[]
  /** 음량으로 본 잠정 화자(없으면 null) */
  hint?: Speaker | null
  /** 앞 말과의 쉼(ms) */
  gapMs?: number | null
  /** 직전에 안경에 보여 준 추천 답 */
  shownReplies?: string[]
  /** 회사 모드 상대·자리·답변 유형·메모(중계만 쓴다) */
  ctx?: WorkCtx
  /** 개발 서버 프록시가 키를 붙여 주는 경우 true. 이때는 apiKey 없이도 LLM을 부른다 */
  keyViaProxy?: boolean
  /** 이 발화보다 앞서 들은 말들(오래된 것부터). LLM 경로에서만 쓰인다 */
  history?: string[]
  /** 기본 1500ms. 넘으면 룰 폴백 */
  timeoutMs?: number
  fetchImpl?: typeof fetch
  apiUrl?: string
  model?: string
}

const DEFAULT_API_URL = 'https://api.anthropic.com/v1/messages'
const DEFAULT_MODEL = 'claude-haiku-5-5'

function trimHistory(history: string[] | undefined): string[] {
  return (history ?? [])
    .map(h => [...(h ?? '').replace(/\s+/g, ' ').trim()].slice(0, MAX_CONTEXT_CHARS).join(''))
    .filter(Boolean)
    .slice(-MAX_CONTEXT_TURNS)
}

const WHO: Record<Speaker, string> = { me: '나(착용자)', other: '상대', unsure: '누군지 모름' }

/** 화자 붙은 앞 대화를 프롬프트용 문자열로 */
export function turnsToHistory(turns: ContextTurn[]): string[] {
  return turns.map(t => `${WHO[t.who]}: ${t.text}`)
}

export interface PromptProfile {
  /** 어떤 자리의 대화인지 */
  scene: string
  /** signal 이름의 참고 예시 */
  examples: string
  /** 답변 말투 */
  tone: string
  /** 속뜻(intent) 예시. 없으면 존댓말 기본 예시를 쓴다 */
  intentExample?: string
  /** 답 길이 예시. 없으면 존댓말 기본 예시를 쓴다 */
  replyExample?: string
  /** 이 모드에만 덧붙이는 판단 기준 */
  guide?: string
}

/** 모드별 LLM 프롬프트 재료. null인 모드는 LLM을 부르지 않고 룰로만 해석한다. */
export const PROMPT_PROFILE: Record<Exclude<Mode, 'PARENT'>, PromptProfile> & { PARENT: null } = {
  WORK: {
    scene: '직장·업무 대화',
    examples: '완곡한 거절, 반어법, 인사치레, 대화 마무리 신호, 맥 못 짚음, 혼자 떠듦, 필터 없음',
    tone: '정중한 업무 말투(존댓말)',
  },
  LOVE: {
    scene: '썸·연인 사이의 대화',
    examples: '친구 선 긋기, 어장 관리, 질투, 정답 있는 질문, 아무거나 함정, 괜찮지 않음, 바쁨 핑계, 기약 없는 약속, 관심 신호',
    tone: '다정하고 설레는 말투. 부담스럽거나 느끼하지 않게. 상대가 존댓말이면 존댓말, 반말이면 부드러운 반말',
  },
  PARENT: null,
  BLIND_DATE: {
    scene: '처음 만난 소개팅 자리의 대화',
    examples: '애프터 신호, 예의상 칭찬, 자리 마무리 신호, 기약 없는 약속, 떠보는 질문, 관심 신호',
    tone: '처음 만난 사이의 예의 바른 존댓말. 가볍고 편안하게, 부담스럽거나 느끼하지 않게',
  },
  COUPLE: {
    scene: '1년 넘게 사귀어 서로를 잘 아는 연인 사이의 대화(익숙해져서 생긴 무심함, 쌓인 서운함, 확인받고 싶은 마음이 섞여 있지만 평범한 말을 싸움의 신호로 과하게 읽지는 않음)',
    examples: '괜찮지 않음, 아무거나 함정, 정답 있는 질문, 기념일 확인, 애정 확인 요청, 연락 서운함, 질투, 비교로 돌려 말하기, 진지한 대화 신호, 미래 확인 질문, 우선순위 확인, 위로 요청, 사과 검증, 반어법, 애정 표현',
    tone: '오래 사귄 연인답게 편하고 다정한 반말. 상대가 존댓말을 쓸 때만 존댓말. 변명하지 않고, 상대가 왜 그런 말을 하는지 구체적으로 짚고 행동으로 답한다. 습관처럼 하는 사과는 피하고, 부담스럽거나 느끼하지 않게',
    intentExample: '"서운한데 참는 중", "확신을 듣고 싶어"',
    replyExample: '"내가 무심했지, 미안해" 12자',
    guide: [
      '오래된 연인 사이의 판단 기준:',
      '- 다른 커플·친구의 연인과 비교하는 말, "관심은 있어?", "예전엔 ~했잖아", "요즘 ~만 하네" 같은 말은 칭찬이나 호감이 아니라 서운함입니다. emotions에서 부정을 가장 크게 둡니다.',
      '- 화가 났거나 서운한 사람에게 "미안해"만 되풀이하면 성의 없이 들립니다. replies 3개 중 사과("미안", "잘못했어")가 들어간 답은 많아야 1개이고, 무엇이 미안한지 구체적으로 짚을 때만 씁니다. 앞 대화에서 착용자가 이미 사과했다면 다시 사과하지 않습니다.',
      '- 사과 대신 (1) 상대가 화난 이유를 구체적으로 짚는 말("장난이 지나쳤지", "건성으로 들었네") (2) 지금 바로 할 행동 (3) 상대 얘기를 더 듣겠다는 말("어떤 말이 걸렸어?")을 섞습니다. 가장 높은 likability는 이유를 짚거나 행동을 말하는 답에 줍니다. 이유와 행동은 앞 대화에 실제로 나온 일에서 가져오고, 대화에 없는 일은 지어내지 않습니다.',
      '- replies 3개를 다 쓴 뒤 "미안"이 들어간 답을 세어 보고, 2개 이상이면 1개만 남기고 나머지는 이유를 짚는 말이나 행동으로 바꿉니다.',
      '- 착용자의 무심한 태도나 장난 때문에 상대가 화난 상황이면, 농담·애교로 넘기거나 "왜 그래", "왜 물어봐", "예민하네"처럼 되묻고 변명하는 답은 넣지 않습니다.',
      '- 고마움·애정·좋은 소식·같이 하자는 제안처럼 좋은 말은 숨은 뜻을 찾지 말고 그대로 받아 같이 기뻐하는 답을 가장 높게 둡니다.',
      '- "나 뭐 달라진 거 없어?", "나 살쪘지?"처럼 정답이 있는 질문에는 사과가 아니라 알아봐 주는 말이나 칭찬을 가장 높게 둡니다.',
      '- "미안하면 다야?", "뭐가 미안한데?"는 착용자가 한 사과가 말뿐이라 상대가 더 화난 것입니다. 착용자가 상대에게 사과를 요구하거나 따지는 답("뭐가 미안한지 말해 봐", "그럼 어떻게 할까")은 넣지 않고, 착용자가 무엇을 바꿀지 말하는 답을 가장 높게 둡니다.',
      '- 서운한 사람은 상대입니다. "내가 서운했겠네"처럼 주어를 뒤바꾸지 않습니다.',
      '- 각 reply는 공백 포함 14자 이내의 한 문장입니다. 쉼표로 두 문장을 잇지 않습니다. 길어지면 뒤가 잘려 뜻이 사라집니다.',
      '- intent와 replies는 모두 반말로 씁니다("~요"로 끝내지 않습니다).',
    ].join('\n'),
  },
}

function buildPrompt(transcript: string, { scene, examples, tone, intentExample, replyExample, guide }: PromptProfile, history: string[], hint: Speaker | null = null, gapMs: number | null = null): string {
  return [
    `당신은 ${scene}에서 상대가 방금 한 말의 속뜻을 읽어 주는 눈치 코치입니다. 듣는 사람(안경 착용자)이 바로 소리 내어 말할 답을 골라 줍니다.`,
    `아래 순서대로 판단하고, 설명 없이 JSON 객체 하나만 출력하세요.`,
    `0) speaker: 마이크에는 착용자 자신의 말도 들어옵니다. 마지막 말이 상대면 "other", 착용자면 "me", 판단이 어려우면 "unsure". 앞 대화 흐름과 쉼·음량 힌트를 봅니다.`,
    `1) want: 상대가 지금 이 말로 듣는 사람에게 바라는 것을 한 문장으로 적습니다. 앞 대화가 있으면 반드시 그 흐름에서 읽습니다.`,
    `2) signal: 신호 종류. 말 그대로의 뜻이 진심이면 억지로 숨은 뜻을 만들지 말고 "진심 어린 호감", "직접적인 불만", "솔직한 칭찬"처럼 있는 그대로 적습니다. 참고 예시(${examples})는 실제로 들어맞을 때만 쓰고, 맞지 않으면 직접 이름을 붙입니다.`,
    `3) intent: 속뜻을 16자 이내의 완결된 짧은 말로 (예: ${intentExample ?? '"헤어지기 아쉬워요", "사실상 거절이에요"'}). 길게 풀어 쓰지 않습니다.`,
    `4) replies: 서로 다른 답 3개. 각각 상대의 마지막 말에 바로 이어서 할 수 있는 대답이어야 합니다. 대화에 나오지 않은 장소·물건·사람·약속을 지어내지 않습니다. 비난·비꼼·훈계 없이 ${tone}로 씁니다.`,
    `5) likability: 그 답을 들었을 때 상대의 호감이 몇 퍼센트포인트 오르내릴지 -30~30 정수로 어림합니다. want를 가장 잘 채워 주고 앞 대화 흐름에 가장 잘 맞는 답에 가장 높은 값을 주고, 3개의 값은 서로 다르게 합니다. 화제를 돌리거나 want를 비켜 가는 답은 낮게 줍니다.`,
    `6) emotions: 상대의 감정 분포. 정수이고 합이 100입니다.`,
    `signal, intent, 각 reply의 text는 한국어로 씁니다. 안경 화면이 좁아서 공백 포함 ${MAX_LINE}자를 넘으면 뒤가 잘립니다. 각각 8~16자의 짧은 한 문장으로 끝맺으세요 (예: ${replyExample ?? '"저도 더 있고 싶어요" 10자'}).`,
    ...(guide ? [guide] : []),
    `출력 형식: {"speaker":"other","want":"...","signal":"...","intent":"...","replies":[{"text":"...","likability":10},{"text":"...","likability":5},{"text":"...","likability":15}],"emotions":{"긍정":0,"부정":0,"호감":0,"비호감":0,"궁금":0,"확신":0,"적개심":0,"질의":0}}`,
    ...(history.length
      ? [
          `Earlier in this same conversation, oldest first (마이크에 들린 말이라 듣는 사람 자신의 말이 섞여 있을 수 있습니다): ${JSON.stringify(history)}`,
          `감정 퍼센트와 답 3개는 마지막 말 하나가 아니라 위 대화가 흘러온 방향에 맞아야 합니다.`,
        ]
      : [`앞 대화는 없습니다. 마지막 말만 보고 판단하되, 모르는 상황을 지어내지 않습니다.`]),
    ...(hint ? [`마이크 음량으로 본 잠정 화자: ${WHO[hint]}. 착용자 입이 마이크에 가까워 착용자 말이 훨씬 크게 들리므로 강한 근거입니다. 대화 흐름이 분명히 반대일 때만 뒤집고, 헷갈리면 "unsure".`] : []),
    ...(gapMs !== null ? [`앞 말과의 쉼: ${(gapMs / 1000).toFixed(1)}초.`] : []),
    `Latest utterance to decode: ${JSON.stringify(transcript)}`,
  ].join('\n')
}

const SORRY_TAIL = /[,\s]*(정말 |진짜 )?(미안(해요|해|하다)?|잘못했어)[.!~]*$/
const SORRY_HEAD = /^(정말 |진짜 )?(미안(해요|해|하다)?|잘못했어)[,.!\s]+/

/**
 * 오래된 연인 모드: 답 3개 중 사과는 하나만 남긴다. "미안해"만 되풀이하면 화난 상대에게 성의 없이 들린다.
 * 둘째 사과부터는 앞뒤에 붙은 사과 말만 떼고 나머지(이유를 짚는 말)를 남긴다. 떼면 너무 짧아지는 답은 그대로 둔다.
 */
export function limitApologies(replies: unknown): unknown {
  if (!Array.isArray(replies)) return replies
  let kept = false
  return replies.map(item => {
    const isObj = Boolean(item) && typeof item === 'object'
    const text = isObj ? (item as { text?: unknown }).text : item
    if (typeof text !== 'string' || !/미안|잘못했어/.test(text)) return item
    if (!kept) {
      kept = true
      return item
    }
    const rest = text.replace(SORRY_TAIL, '').replace(SORRY_HEAD, '').trim()
    if ([...rest].length < 5 || /미안|잘못했어/.test(rest)) return item
    return isObj ? { ...(item as object), text: rest } : rest
  })
}

/** AI가 답마다 붙인 이유(why)를 공용 대화 HUD의 선택지 이유로 옮긴다. 이유가 하나도 없으면 붙이지 않는다 */
function replyReasons(list: unknown, set: ReplySet, intent: string): Pick<NuanceResult, 'suggestion'> {
  if (!Array.isArray(list) || !set.replies.length) return {}
  const why = new Map<string, string>()
  for (const item of list) {
    const o = item as { text?: unknown; why?: unknown }
    if (o && typeof o === 'object' && typeof o.why === 'string') why.set(clampReply(o.text), clampLine(o.why, ''))
  }
  const reasons = set.replies.map(r => why.get(r) ?? '')
  if (!reasons.some(Boolean)) return {}
  const preferred = set.likability.reduce((best, v, i) => (v > set.likability[best] ? i : best), 0)
  return { suggestion: { kind: 'choices', items: set.replies, reasons, preferred, reason: intent } }
}

export function parseLlmJson(raw: string, mode: Mode, contextTurns: number): NuanceResult | null {
  const start = raw.indexOf('{')
  const end = raw.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  let obj: Record<string, unknown>
  try {
    obj = JSON.parse(raw.slice(start, end + 1))
  } catch {
    return null
  }
  if (typeof obj.signal !== 'string' || typeof obj.intent !== 'string') {
    return null
  }
  const weights = obj.emotions && typeof obj.emotions === 'object' ? (obj.emotions as Weights) : {}
  const intent = clampLine(obj.intent, UNCLEAR[mode].intent)
  const rawReplies = obj.replies ?? obj.guides ?? obj.guide
  // 오래된 연인 모드는 사과를 하나만 남긴다. 이유(why)도 고친 답의 글자로 찾도록 같은 목록을 넘긴다
  const replyList = mode === 'COUPLE' ? limitApologies(rawReplies) : rawReplies
  const replySet = buildReplies(replyList, obj.likability, UNCLEAR[mode])
  return {
    signal: clampLine(obj.signal, UNCLEAR[mode].signal),
    intent,
    ...replySet,
    ...replyReasons(obj.replies ? replyList : obj.replies, replySet, intent),
    ...quantify(weights),
    source: 'llm',
    contextTurns,
    ruleId: 'llm',
    ...(obj.speaker === 'me' || obj.speaker === 'other' || obj.speaker === 'unsure' ? { speaker: obj.speaker } : {}),
    ...(mode === 'WORK' ? workFields(obj, replySet.replies) : {}),
  }
}

/** 회사 모드: 답마다 붙은 유형(style)을 고친 답 글자로 찾아 같은 순서로 맞추고, 판단·메모를 읽는다 */
function workFields(obj: Record<string, unknown>, replies: string[]): Pick<NuanceResult, 'styles' | 'work'> {
  const byText = new Map<string, ReplyStyle>()
  if (Array.isArray(obj.replies)) {
    for (const item of obj.replies) {
      const o = item as { text?: unknown; style?: unknown }
      if (o && typeof o === 'object' && isStyle(o.style)) byText.set(clampReply(o.text), o.style)
    }
  }
  const styles = replies.map(r => byText.get(r))
  return { ...(styles.some(Boolean) ? { styles } : {}), ...(readJudgment(obj) ? { work: readJudgment(obj) } : {}) }
}

/** 중계 응답 제한 시간(다듬은 답 full 기준). 서버 첫 호출(콜드 스타트)과 모델 응답을 합친 시간을 덮는다. 빠른 답은 서버가 6초에 끊는다 */
export const RELAY_TIMEOUT_MS = 12000
/** 개발 게이트웨이 응답 제한 시간. .env의 LLM_TIMEOUT_MS가 비어 있을 때의 값 */
export const GATEWAY_TIMEOUT_MS = 4000

async function decodeByLlm(transcript: string, mode: Mode, profile: PromptProfile, opts: DecodeOptions): Promise<NuanceResult | null> {
  const doFetch = opts.fetchImpl ?? globalThis.fetch
  if (!doFetch || !llmEnabled(opts)) return null
  const openai = opts.apiFormat === 'openai'
  const history = trimHistory(opts.turns ? turnsToHistory(opts.turns) : opts.history)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 1500)
  try {
    // 게이트웨이 모델은 생각 과정(reasoning)에 토큰을 먼저 쓴다. 생각을 끄지 않으면 답이 잘리고 2초 이상 걸린다.
    const sampling = openai ? { max_tokens: 600, temperature: 0.2, chat_template_kwargs: { enable_thinking: false } } : { max_tokens: 400 }
    const prompt = buildPrompt(transcript, profile, history, opts.hint ?? null, opts.gapMs ?? null)
    const text = await completeText(prompt, opts, sampling, doFetch, controller.signal)
    return parseLlmJson(text, mode, history.length)
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

/** 프롬프트 하나를 모델에 보내고 답 글을 돌려준다. HTTP 오류면 던진다. sampling은 요청 본문에 그대로 얹는다 */
export async function completeText(
  prompt: string,
  opts: Pick<DecodeOptions, 'apiFormat' | 'apiKey' | 'apiUrl' | 'model'>,
  sampling: Record<string, unknown>,
  doFetch: typeof fetch,
  signal: AbortSignal,
): Promise<string> {
  const openai = opts.apiFormat === 'openai'
  const res = await doFetch(opts.apiUrl ?? DEFAULT_API_URL, {
    method: 'POST',
    signal,
    headers: openai
      ? { 'content-type': 'application/json', ...(opts.apiKey ? { authorization: `Bearer ${opts.apiKey}` } : {}) }
      : {
          'content-type': 'application/json',
          'x-api-key': opts.apiKey ?? '',
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true',
        },
    body: JSON.stringify({ model: opts.model ?? DEFAULT_MODEL, ...sampling, messages: [{ role: 'user', content: prompt }] }),
  })
  if (!res.ok) throw new Error(`LLM 응답 HTTP ${res.status}`)
  const data = (await res.json()) as {
    content?: Array<{ type?: string; text?: string }>
    choices?: Array<{ message?: { content?: string } }>
  }
  return openai ? (data.choices?.[0]?.message?.content ?? '') : (data.content ?? []).map(b => b.text ?? '').join('')
}

/**
 * 앞 대화 문맥(opts.history)을 반영한 감정 퍼센트와 답변은 LLM이 연결됐을 때만 나온다.
 * 룰 폴백은 마지막 한 문장만 보고 답한다 (contextTurns = 0).
 */
/** LLM을 먼저 시도하고, 키 없음·실패·시간 초과·형식 오류면 룰 폴백으로 답한다. 던지지 않는다. */
function llmEnabled(opts: DecodeOptions): boolean {
  return Boolean(opts.apiKey || opts.keyViaProxy || (opts.apiFormat === 'relay' && opts.relayCode))
}

export async function decodeNuance(transcript: string, mode: Mode, opts: DecodeOptions = {}): Promise<NuanceResult> {
  // 중계(눈치코치 서버)는 모든 모드를 2단계 AI로 본다(육아 포함, 오너 결정 2026-12-15). 규칙 답은 AI 실패 때 폴백.
  // 개발 게이트웨이는 앱 안 프롬프트가 있는 모드만(육아는 규칙)
  if (!llmEnabled(opts)) return decodeByRule(transcript, mode)
  const profile = PROMPT_PROFILE[mode]
  let llm: NuanceResult | null
  if (opts.apiFormat === 'relay') {
    if (!opts.apiUrl) throw new Error('중계 주소(apiUrl)가 없어요')
    llm = await decodeTwoStage(
      { transcript, mode, turns: (opts.turns ?? []).slice(-contextLimit(mode)), hint: opts.hint ?? null, gapMs: opts.gapMs ?? null, shownReplies: opts.shownReplies ?? [], ...(opts.ctx ? { ctx: opts.ctx } : {}) },
      { url: opts.apiUrl, code: opts.relayCode ?? '', fetchImpl: opts.fetchImpl, timeoutMs: opts.timeoutMs ?? RELAY_TIMEOUT_MS, parse: parseLlmJson, onEarly: opts.onEarly },
    )
  } else if (profile) {
    llm = await decodeByLlm(transcript, mode, profile, opts)
  } else {
    return decodeByRule(transcript, mode)
  }
  // AI를 불렀는데 실패: 규칙으로 답하되 화면에 "AI 응답 없음"을 붙인다
  return llm ?? { ...decodeByRule(transcript, mode), aiFailed: true }
}
