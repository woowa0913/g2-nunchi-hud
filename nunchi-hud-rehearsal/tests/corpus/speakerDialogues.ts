// 화자 구분 평가용 대화(텍스트). who = 실제 화자(정답), db = 그 말이 안경 마이크에 들어온 가상 음량(dBFS).
// 착용자 말은 입이 가까워 크고(-22~-30), 상대는 작다(-42~-50). 일부러 애매한 음량(-33~-39)과
// 추천 답을 받아쓰기 오류째 읽은 말, 상대가 추천과 비슷한 말을 하는 함정도 넣었다.
// db가 없는 대화는 웹·맥 받아쓰기 경로(음량 없음)를 흉내 낸다.
import type { Speaker } from '../../src/hud/speaker'
import type { Mode } from '../../src/services/nuanceEngine'

export interface SpeakerTurn {
  who: Exclude<Speaker, 'unsure'>
  text: string
  db?: number
  gapMs?: number
  /** 이 말이 추천 답을 읽은 것인지(정답 표시용) */
  reads?: boolean
}
export interface SpeakerDialogue {
  mode: Mode
  situation: string
  turns: SpeakerTurn[]
}

export const SPEAKER_DIALOGUES: SpeakerDialogue[] = [
  { mode: 'WORK', situation: '제안 보류(추천 그대로 읽기)', turns: [
    { who: 'other', text: '음, 검토해 볼게요.', db: -45 },
    { who: 'me', text: '천천히 생각해보세요', db: -26, gapMs: 900, reads: true },
    { who: 'other', text: '네, 다음 주에 다시 얘기해요.', db: -44, gapMs: 1200 },
    { who: 'me', text: '네 그럼 다음 주에 뵐게요.', db: -27, gapMs: 700 },
  ] },
  { mode: 'WORK', situation: '실수 뒤(받아쓰기 오류째 읽기)', turns: [
    { who: 'other', text: '와, 참 잘한다. 대단하시네요.', db: -43 },
    { who: 'me', text: '불편 하셨다면 죄송해요', db: -28, gapMs: 1100, reads: true },
    { who: 'other', text: '아니 그게 아니라 이 숫자가 틀렸잖아요.', db: -46, gapMs: 400 },
    { who: 'me', text: '정확히 짚어 주셨네요.', db: -25, gapMs: 1500, reads: true },
    { who: 'other', text: '다음부터는 미리 말해 주세요.', db: -47, gapMs: 900 },
  ] },
  { mode: 'WORK', situation: '애매한 음량(옆자리 동료·소음)', turns: [
    { who: 'other', text: '이번 주는 좀 바빠서요.', db: -36 },
    { who: 'me', text: '그럼 금요일 오후는 어떠세요?', db: -34, gapMs: 800 },
    { who: 'other', text: '그건 좀 어려울 것 같아요.', db: -44, gapMs: 1000 },
    { who: 'me', text: '걸리는 점 있으실까요', db: -29, gapMs: 600, reads: true },
  ] },
  { mode: 'WORK', situation: '상대가 추천과 비슷한 말(함정)', turns: [
    { who: 'other', text: '음, 방향은 좋은데 조금 더 다듬어 보면 좋겠어요.', db: -45 },
    { who: 'other', text: '제가 이해한 게 맞는지 모르겠네요.', db: -44, gapMs: 300 },
    { who: 'me', text: '조금 더 말씀해 주세요.', db: -27, gapMs: 900, reads: true },
  ] },
  { mode: 'WORK', situation: '맥 마이크(음량 없음)', turns: [
    { who: 'other', text: '바쁘실 텐데 시간 내 주셔서 감사해요.' },
    { who: 'me', text: '오늘 시간 감사했어요', reads: true },
    { who: 'other', text: '그럼 이만 들어가 볼게요.' },
  ] },
  { mode: 'LOVE', situation: '소개팅 마무리(추천 읽기)', turns: [
    { who: 'other', text: '오늘 즐거웠어요, 다음에 봐요.', db: -44 },
    { who: 'me', text: '토요일 어때요?', db: -24, gapMs: 1000, reads: true },
    { who: 'other', text: '토요일은 친구랑 약속이 있어서요.', db: -45, gapMs: 1300 },
    { who: 'me', text: '그럼 다음 주는 어때요?', db: -26, gapMs: 800 },
  ] },
  { mode: 'LOVE', situation: '서운함(받아쓰기 띄어쓰기 흔들림)', turns: [
    { who: 'other', text: '괜찮아, 신경 쓰지 마.', db: -43 },
    { who: 'me', text: '제가 마음쓰이게 했죠', db: -27, gapMs: 900, reads: true },
    { who: 'other', text: '아니야, 됐어.', db: -46, gapMs: 1500 },
    { who: 'me', text: '서운했다면 미안해요.', db: -25, gapMs: 700, reads: true },
  ] },
  { mode: 'LOVE', situation: '썸 대화(애매한 음량)', turns: [
    { who: 'other', text: '주말에 뭐 해요?', db: -42 },
    { who: 'me', text: '아직 계획 없어요, 왜요?', db: -35, gapMs: 600 },
    { who: 'other', text: '그냥 궁금해서요.', db: -38, gapMs: 900 },
    { who: 'me', text: '주말에 같이 밥 먹을래요?', db: -28, gapMs: 1200, reads: true },
  ] },
  { mode: 'LOVE', situation: '연인 질투(맥 마이크·음량 없음)', turns: [
    { who: 'other', text: '어제 누구랑 있었어?' },
    { who: 'me', text: '궁금했죠 다 말해 줄게요', reads: true },
    { who: 'other', text: '그 사람 누군데?' },
  ] },
]
