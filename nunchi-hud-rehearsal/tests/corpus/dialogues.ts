// 해석 로직 평가용 텍스트 대화 코퍼스(시뮬레이터·음성 없이 엔진 함수에 바로 넣는다).
// 상황마다 상대가 한 말을 순서대로 둔다. expect는 지금 룰이 꼭 잡아야 하는 문장에만 단다(회귀 방지).
// expect가 없는 문장은 커버리지 측정용(실제 대화처럼 룰 밖 문장 포함). 앞으로 화자 구분 시험도 여기에 문장을 더한다.
export interface Turn {
  text: string
  kind: string
  expect?: string
}
export interface Dialogue {
  mode: 'WORK' | 'LOVE'
  situation: string
  turns: Turn[]
}

export const DIALOGUES: Dialogue[] = [
  { mode: 'WORK', situation: '기획안 피드백 회의', turns: [
    { kind: '애매함', text: '음, 방향은 좋은데 조금 더 다듬어 보면 좋겠어요.' },
    { kind: '직설', text: '솔직히 말해서 이건 좀 아닌 것 같아요.', expect: 'work-no-filter' },
    { kind: '보류', text: '검토해 볼게요.', expect: 'work-soft-no' },
    { kind: '미루기', text: '다른 팀 의견도 들어 봐야 할 것 같아요.' },
  ] },
  { mode: 'WORK', situation: '마감 요청', turns: [
    { kind: '질문', text: '이거 혹시 오늘까지 가능할까요?' },
    { kind: '일정 미루기', text: '이번 주는 좀 바빠서요, 다음에 다시 얘기해요.' },
    { kind: '거절', text: '그건 좀 어려울 것 같아요.', expect: 'work-soft-no' },
    { kind: '배려', text: '급한 건 아니니까 편할 때 주세요.' },
  ] },
  { mode: 'WORK', situation: '실수 뒤', turns: [
    { kind: '반어 칭찬', text: '와, 참 잘한다. 대단하시네요.', expect: 'work-irony' },
    { kind: '화남', text: '제가 몇 번을 말씀드렸는지 모르겠네요.' },
    { kind: '서운함 숨김', text: '괜찮아요, 신경 쓰지 마세요.' },
    { kind: '요청', text: '다음부터는 미리 말해 주세요.' },
  ] },
  { mode: 'WORK', situation: '점심·회식', turns: [
    { kind: '빈말 약속', text: '언제 밥 한번 먹어요.', expect: 'work-meal' },
    { kind: '떠넘기기', text: '저는 아무거나 괜찮아요.' },
    { kind: '농담', text: '회의가 이렇게 길면 점심은 저녁에 먹겠네요.' },
  ] },
  { mode: 'WORK', situation: '평가', turns: [
    { kind: '칭찬', text: '이번 보고서 정말 잘 쓰셨어요.' },
    { kind: '미지근함', text: '나쁘지 않네요.' },
    { kind: '애매한 칭찬', text: '역시 경력자는 다르네요.' },
  ] },
  { mode: 'WORK', situation: '퇴근 무렵', turns: [
    { kind: '마무리', text: '시간이 벌써 이렇게 됐네요.', expect: 'work-wrap-up' },
    { kind: '마무리', text: '그럼 이만 들어가 보세요.', expect: 'work-wrap-up' },
    { kind: '인사', text: '바쁘실 텐데 시간 내 주셔서 감사해요.', expect: 'work-wrap-up' },
  ] },
  { mode: 'WORK', situation: '상사 자기 얘기', turns: [
    { kind: '자기 얘기', text: '나 때는 말이야, 이 정도는 밤새서 했어.', expect: 'work-monologue' },
    { kind: '공감 가로채기', text: '저도 예전에 그런 적 있어요.', expect: 'work-monologue' },
  ] },
  { mode: 'WORK', situation: '정정', turns: [
    { kind: '정정', text: '정확히는 3시가 아니고 4시예요.', expect: 'work-miss-point' },
    { kind: '정정', text: '아니 그게 아니라, 제 말은 예산 얘기예요.', expect: 'work-miss-point' },
    { kind: '긴 지적', text: '솔직히 말해서 이번 일정은 처음부터 무리였다고 생각해요, 기분 나쁘게 듣지는 마세요.', expect: 'work-no-filter' },
  ] },
  { mode: 'WORK', situation: '받아쓰기 흔들림(Whisper·맥 받아쓰기 실제 출력)', turns: [
    { kind: '띄어쓰기', text: '검토 해볼게요', expect: 'work-soft-no' },
    { kind: '숫자 표기', text: '아, 네, 1번 생각해 볼게요', expect: 'work-soft-no' },
    { kind: '받아쓰기 오류', text: '그간 좀 어려울 것 같아요.', expect: 'work-soft-no' },
  ] },
  { mode: 'LOVE', situation: '소개팅 뒤', turns: [
    { kind: '선 긋기', text: '오빠는 참 좋은 사람이에요.', expect: 'love-friendzone' },
    { kind: '호감', text: '다음에 또 만나면 좋겠어요.' },
    { kind: '인사', text: '오늘 즐거웠어요, 조심히 들어가세요.' },
  ] },
  { mode: 'LOVE', situation: '서운한 날', turns: [
    { kind: '화남', text: '됐어, 아무것도 아니야.', expect: 'love-not-ok' },
    { kind: '서운함 숨김', text: '괜찮아, 신경 쓰지 마.', expect: 'love-not-ok' },
    { kind: '정답 있는 질문', text: '나 뭐 달라진 거 없어?', expect: 'love-test' },
  ] },
  { mode: 'LOVE', situation: '메뉴 고르기', turns: [
    { kind: '떠넘기기', text: '아무거나.', expect: 'love-whatever' },
    { kind: '조건 붙은 아무거나', text: '아무거나 괜찮은데 파스타는 빼고.', expect: 'love-whatever' },
    { kind: '양보', text: '너 먹고 싶은 거 먹자.' },
  ] },
  { mode: 'LOVE', situation: '연락', turns: [
    { kind: '일정 미루기', text: '요즘 좀 바빠서, 나중에 연락할게.', expect: 'love-busy' },
    { kind: '기약 없음', text: '다음에 시간 되면 보자.', expect: 'love-someday' },
    { kind: '관심', text: '주말에 뭐 해?', expect: 'love-interest' },
  ] },
  { mode: 'LOVE', situation: '질투', turns: [
    { kind: '긴 떠보기', text: '어제 친구들이랑 술 마셨는데 걔가 계속 연락해서 좀 짜증났어, 너는 그런 적 없지?' },
    { kind: '질투', text: '그 여자 누구야?', expect: 'love-jealous' },
    { kind: '질투', text: '너 은근 인기 많더라.', expect: 'love-jealous' },
  ] },
  { mode: 'LOVE', situation: '호감 표현', turns: [
    { kind: '호감', text: '너랑 있으면 시간 가는 줄 모르겠다.' },
    { kind: '농담', text: '너 그러다 진짜 나한테 반하겠다.' },
    { kind: '칭찬', text: '오늘 옷 진짜 잘 어울린다.' },
  ] },
  { mode: 'LOVE', situation: '애매한 답', turns: [
    { kind: '애매함', text: '글쎄, 나도 잘 모르겠어.' },
    { kind: '어장', text: '아직 잘 모르겠어, 다른 분도 만나 보고 있어서.', expect: 'love-keeping-options' },
    { kind: '피곤', text: '오늘 좀 피곤해서 먼저 잘게.', expect: 'love-good-night' },
  ] },
]
