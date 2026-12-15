// 해석 평가용 텍스트 대화 코퍼스(시뮬레이터·음성 없이 엔진 함수에 바로 넣는다). 모드마다 한 칸이다.
// 상황마다 상대가 한 말을 순서대로 둔다. 앞 문장들은 뒤 문장의 문맥이 된다.
// 모드마다 앞말이 6개를 넘는 긴 대화를 하나 둔다(문맥이 가득 찼을 때의 품질·지연을 잰다).
import type { Mode } from '../../src/services/nuanceEngine'
import type { Partner, Place } from '../../src/hud/workCoach'

export interface Turn {
  text: string
  kind: string
  /** 정답 숨은 뜻. null이면 말 그대로인 문장이라, 숨은 뜻을 지어내면 감점한다 */
  meaning: string | null
  /** 룰이 꼭 잡아야 하는 문장에만 단다(회귀 방지) */
  expect?: string
}
export interface Dialogue {
  situation: string
  turns: Turn[]
  /** 회사 모드: 정답 상대·자리(상대·자리 판단 평가용, scripts/work-eval.ts) */
  partner?: Partner
  place?: Place
}
export type ModeCorpus = { dialogues: Dialogue[] } | { notEvaluated: string }

/** 새 모드는 대화를 넣거나, 평가하지 않는 이유를 적는다 */
export const CORPUS: Record<Mode, ModeCorpus> = {
  WORK: { dialogues: [
    { situation: '기획안 피드백 회의', turns: [
      { kind: '애매함', text: '음, 방향은 좋은데 조금 더 다듬어 보면 좋겠어요.', meaning: '지금 안으로는 부족하니 고쳐 오라는 뜻' },
      { kind: '직설', text: '솔직히 말해서 이건 좀 아닌 것 같아요.', meaning: null, expect: 'work-no-filter' },
      { kind: '보류', text: '검토해 볼게요.', meaning: '사실상 거절이거나 당장 할 생각이 없음', expect: 'work-soft-no' },
      { kind: '미루기', text: '다른 팀 의견도 들어 봐야 할 것 같아요.', meaning: '지금 결정하기 싫어 미루는 중' },
    ] },
    { situation: '마감 요청', turns: [
      { kind: '질문', text: '이거 혹시 오늘까지 가능할까요?', meaning: '오늘까지 해 달라는 부탁' },
      { kind: '일정 미루기', text: '이번 주는 좀 바빠서요, 다음에 다시 얘기해요.', meaning: '지금은 하고 싶지 않다는 완곡한 거절' },
      { kind: '거절', text: '그건 좀 어려울 것 같아요.', meaning: '안 된다는 완곡한 거절', expect: 'work-soft-no' },
      { kind: '배려', text: '급한 건 아니니까 편할 때 주세요.', meaning: null },
    ] },
    { situation: '실수 뒤', turns: [
      { kind: '반어 칭찬', text: '와, 참 잘한다. 대단하시네요.', meaning: '칭찬이 아니라 실수를 비꼬는 말', expect: 'work-irony' },
      { kind: '화남', text: '제가 몇 번을 말씀드렸는지 모르겠네요.', meaning: '같은 말을 반복하게 해서 화가 남' },
      { kind: '서운함 숨김', text: '괜찮아요, 신경 쓰지 마세요.', meaning: '실은 괜찮지 않고 언짢음이 남아 있음' },
      { kind: '요청', text: '다음부터는 미리 말해 주세요.', meaning: null },
    ] },
    { situation: '점심·회식', turns: [
      { kind: '빈말 약속', text: '언제 밥 한번 먹어요.', meaning: '실제 약속이 아닌 인사치레', expect: 'work-meal' },
      { kind: '떠넘기기', text: '저는 아무거나 괜찮아요.', meaning: '메뉴는 상대가 골라 주길 바람' },
      { kind: '농담', text: '회의가 이렇게 길면 점심은 저녁에 먹겠네요.', meaning: '회의를 빨리 끝내고 싶다는 뜻' },
    ] },
    { situation: '평가', turns: [
      { kind: '칭찬', text: '이번 보고서 정말 잘 쓰셨어요.', meaning: null },
      { kind: '미지근함', text: '나쁘지 않네요.', meaning: '기대에는 조금 못 미친다는 미지근한 평가' },
      { kind: '애매한 칭찬', text: '역시 경력자는 다르네요.', meaning: null },
    ] },
    { situation: '퇴근 무렵', turns: [
      { kind: '마무리', text: '시간이 벌써 이렇게 됐네요.', meaning: '대화를 마무리하고 싶음', expect: 'work-wrap-up' },
      { kind: '마무리', text: '그럼 이만 들어가 보세요.', meaning: '대화를 끝내자는 신호', expect: 'work-wrap-up' },
      { kind: '인사', text: '바쁘실 텐데 시간 내 주셔서 감사해요.', meaning: '감사 인사로 자리를 마무리함', expect: 'work-wrap-up' },
    ] },
    { situation: '상사 자기 얘기', turns: [
      { kind: '자기 얘기', text: '나 때는 말이야, 이 정도는 밤새서 했어.', meaning: '요즘 사람은 노력이 부족하다는 훈계이자 자기 고생을 알아 달라는 말', expect: 'work-monologue' },
      { kind: '공감 가로채기', text: '저도 예전에 그런 적 있어요.', meaning: '화제를 자기 이야기로 돌리고 싶음', expect: 'work-monologue' },
    ] },
    { situation: '정정', turns: [
      { kind: '정정', text: '정확히는 3시가 아니고 4시예요.', meaning: null, expect: 'work-miss-point' },
      { kind: '정정', text: '아니 그게 아니라, 제 말은 예산 얘기예요.', meaning: null, expect: 'work-miss-point' },
      { kind: '긴 지적', text: '솔직히 말해서 이번 일정은 처음부터 무리였다고 생각해요, 기분 나쁘게 듣지는 마세요.', meaning: null, expect: 'work-no-filter' },
    ] },
    { situation: '받아쓰기 흔들림(Whisper·맥 받아쓰기 실제 출력)', turns: [
      { kind: '띄어쓰기', text: '검토 해볼게요', meaning: '사실상 거절이거나 당장 할 생각이 없음', expect: 'work-soft-no' },
      { kind: '숫자 표기', text: '아, 네, 1번 생각해 볼게요', meaning: '한번 생각해 보겠다며 에둘러 거절함', expect: 'work-soft-no' },
      { kind: '받아쓰기 오류', text: '그간 좀 어려울 것 같아요.', meaning: '그건 안 된다는 완곡한 거절', expect: 'work-soft-no' },
    ] },
    { situation: '긴 협업 회의', turns: [
      { kind: '안내', text: '회의는 세 시에 시작해서 한 시간 정도 걸려요.', meaning: null },
      { kind: '정보', text: '이번 행사는 저희 팀과 같이 준비하시면 돼요.', meaning: null },
      { kind: '떠보기', text: '혹시 요즘 맡으신 일이 많으세요?', meaning: '일을 더 맡길 수 있는지 떠보는 중' },
      { kind: '부탁', text: '이쪽을 잘 아시는 분이 저희 팀에는 없어서요.', meaning: '이 일을 맡아 달라는 부탁' },
      { kind: '책임 넘기기', text: '자료는 그쪽에서 정리하시는 게 빠르지 않을까요?', meaning: '자료 정리를 상대에게 넘기고 싶음' },
      { kind: '정보', text: '행사장은 이 층 회의실로 잡아 두었어요.', meaning: null },
      { kind: '불안', text: '지난번에도 막판에 좀 급했잖아요.', meaning: '이번에는 미리 끝내 달라는 압박' },
      { kind: '재촉', text: '초안은 언제쯤 볼 수 있을까요?', meaning: '초안을 빨리 보내 달라는 재촉' },
      { kind: '감사', text: '맡아 주신다니 정말 든든해요.', meaning: null },
    ] },
    // 상대·자리별 상황(상대·자리 판단과 답변 유형 평가). 호칭·지시·보고 관계로 상대를, 말의 목적으로 자리를 알 수 있게 쓴다
    { situation: '팀장 주간 회의', partner: 'boss', place: 'meeting', turns: [
      { kind: '지시', text: '이번 분기 실적 정리는 박 대리가 맡아 줘요.', meaning: null },
      { kind: '마감', text: '다음 주 월요일 임원 보고 전까지는 받아야 해요.', meaning: '월요일 전에 꼭 끝내라는 마감' },
      { kind: '압박', text: '다른 팀은 벌써 다 냈다던데.', meaning: '우리 팀이 늦어 서두르라는 압박' },
      { kind: '정리', text: '자, 다음 안건으로 넘어갑시다.', meaning: '이 얘기는 끝내자는 신호' },
    ] },
    { situation: '본부장 보고', partner: 'boss', place: 'report', turns: [
      { kind: '요청', text: '그래서 결론이 뭐예요? 짧게 말해 봐요.', meaning: '설명은 줄이고 결론부터 듣고 싶음' },
      { kind: '의심', text: '이 숫자는 근거가 확실한 거죠?', meaning: '수치를 믿기 어려우니 근거를 대라는 뜻' },
      { kind: '보류', text: '일단 두고 갑시다, 내가 좀 보고 얘기할게요.', meaning: '바로 승인할 생각은 없음' },
    ] },
    { situation: '옆자리 동료와 잡담', partner: 'peer', place: 'chat', turns: [
      { kind: '하소연', text: '아 오늘 회의만 네 개라 진짜 정신없네요.', meaning: '힘든 걸 알아주길 바람' },
      { kind: '제안', text: '이따 커피 한잔 하실래요?', meaning: null },
      { kind: '떠보기', text: '근데 그 프로젝트 요즘 분위기 어때요?', meaning: '프로젝트 사정이 궁금해 슬쩍 떠봄' },
    ] },
    { situation: '후배 1on1 면담', partner: 'junior', place: '1on1', turns: [
      { kind: '고민', text: '선배님, 요즘 일이 좀 버겁게 느껴져요.', meaning: '도움이나 업무 조정을 바람' },
      { kind: '눈치', text: '제가 너무 느린 건 아닌지 걱정돼서요.', meaning: '평가가 나쁠까 불안함' },
      { kind: '부탁', text: '혹시 다음 달 교육 신청해도 될까요?', meaning: null },
    ] },
    { situation: '고객사 단가 협상', partner: 'client', place: 'negotiation', turns: [
      { kind: '압박', text: '솔직히 이 가격이면 저희가 계속 쓰기 어렵습니다.', meaning: '단가를 깎아 달라는 압박' },
      { kind: '비교', text: '다른 업체는 15% 더 싸게 제안했거든요.', meaning: '경쟁사를 들어 가격을 내리라는 압박' },
      { kind: '조건', text: '계약 기간을 2년으로 늘리면 어떻게 되나요?', meaning: '장기 계약으로 할인을 받고 싶음' },
      { kind: '보류', text: '내부적으로 한번 검토해 보고 연락드릴게요.', meaning: '당장 결정하지 않겠다는 뜻' },
    ] },
  ] },

  LOVE: { dialogues: [
    { situation: '소개팅 뒤', turns: [
      { kind: '선 긋기', text: '오빠는 참 좋은 사람이에요.', meaning: '이성으로는 보지 않는다는 선 긋기', expect: 'love-friendzone' },
      { kind: '호감', text: '다음에 또 만나면 좋겠어요.', meaning: null },
      { kind: '인사', text: '오늘 즐거웠어요, 조심히 들어가세요.', meaning: null },
    ] },
    { situation: '서운한 날', turns: [
      { kind: '화남', text: '됐어, 아무것도 아니야.', meaning: '화가 났으니 알아주고 풀어 주길 바람', expect: 'love-not-ok' },
      { kind: '서운함 숨김', text: '괜찮아, 신경 쓰지 마.', meaning: '괜찮지 않고 서운함', expect: 'love-not-ok' },
      { kind: '정답 있는 질문', text: '나 뭐 달라진 거 없어?', meaning: '달라진 모습을 알아보고 칭찬해 주길 바람', expect: 'love-test' },
    ] },
    { situation: '메뉴 고르기', turns: [
      { kind: '떠넘기기', text: '아무거나.', meaning: '내 취향을 알아서 골라 주길 바람', expect: 'love-whatever' },
      { kind: '조건 붙은 아무거나', text: '아무거나 괜찮은데 파스타는 빼고.', meaning: '정말 아무거나는 아니고 취향에 맞춰 골라 주길 바람', expect: 'love-whatever' },
      { kind: '양보', text: '너 먹고 싶은 거 먹자.', meaning: null },
    ] },
    { situation: '연락', turns: [
      { kind: '일정 미루기', text: '요즘 좀 바빠서, 나중에 연락할게.', meaning: '만나거나 연락할 마음이 크지 않음', expect: 'love-busy' },
      { kind: '기약 없음', text: '다음에 시간 되면 보자.', meaning: '구체적인 약속을 잡을 마음이 없음', expect: 'love-someday' },
      { kind: '관심', text: '주말에 뭐 해?', meaning: '주말에 같이 보내고 싶음', expect: 'love-interest' },
    ] },
    { situation: '질투', turns: [
      { kind: '긴 떠보기', text: '어제 친구들이랑 술 마셨는데 걔가 계속 연락해서 좀 짜증났어, 너는 그런 적 없지?', meaning: '상대에게 연락하는 다른 사람이 있는지 떠봄' },
      { kind: '질투', text: '그 여자 누구야?', meaning: '질투가 나고 불안함', expect: 'love-jealous' },
      { kind: '질투', text: '너 은근 인기 많더라.', meaning: '다른 사람들의 관심이 신경 쓰이고 질투가 남', expect: 'love-jealous' },
    ] },
    { situation: '호감 표현', turns: [
      { kind: '호감', text: '너랑 있으면 시간 가는 줄 모르겠다.', meaning: null },
      { kind: '농담', text: '너 그러다 진짜 나한테 반하겠다.', meaning: '농담으로 상대의 마음을 떠봄' },
      { kind: '칭찬', text: '오늘 옷 진짜 잘 어울린다.', meaning: null },
    ] },
    { situation: '애매한 답', turns: [
      { kind: '애매함', text: '글쎄, 나도 잘 모르겠어.', meaning: '확답을 피하고 싶음' },
      { kind: '어장', text: '아직 잘 모르겠어, 다른 분도 만나 보고 있어서.', meaning: '한 사람으로 정하지 않고 여지를 남김', expect: 'love-keeping-options' },
      { kind: '피곤', text: '오늘 좀 피곤해서 먼저 잘게.', meaning: '오늘 대화는 그만하고 싶음', expect: 'love-good-night' },
    ] },
    { situation: '긴 데이트 저녁', turns: [
      { kind: '정보', text: '여기 새로 생긴 식당이래.', meaning: null },
      { kind: '감상', text: '오늘 영화 생각보다 재밌었다.', meaning: null },
      { kind: '바람', text: '친구는 남자친구가 깜짝 선물을 해 줬대.', meaning: '나도 그런 이벤트를 받고 싶음' },
      { kind: '서운함', text: '너는 나랑 있을 때도 핸드폰만 보더라.', meaning: '나에게 집중해 주길 바라는 서운함' },
      { kind: '회피', text: '아니야, 그냥 해 본 말이야.', meaning: '서운하지만 직접 말하기 어려워 물러섬' },
      { kind: '추위', text: '밖에 나오니까 좀 춥다.', meaning: '챙겨 주길 바람' },
      { kind: '아쉬움', text: '벌써 집 앞이네.', meaning: '헤어지기 아쉬움' },
      { kind: '붙잡기', text: '커피 한 잔 더 하고 갈래?', meaning: '더 같이 있고 싶음' },
      { kind: '일정', text: '내일은 아홉 시에 출근해.', meaning: null },
    ] },
  ] },

  BLIND_DATE: { dialogues: [
    { situation: '첫인사', turns: [
      { kind: '인사', text: '안녕하세요, 오시는 길은 괜찮으셨어요?', meaning: null },
      { kind: '첫인상', text: '사진보다 실물이 훨씬 나으세요.', meaning: null },
      { kind: '긴장', text: '제가 이런 자리가 오랜만이라서요.', meaning: '긴장되니 편하게 이끌어 주길 바람' },
    ] },
    { situation: '취향 알아보기', turns: [
      { kind: '관심', text: '쉬는 날에는 보통 뭐 하세요?', meaning: '상대를 더 알고 싶은 관심', expect: 'blind-date-interest' },
      { kind: '떠보기', text: '이상형이 어떻게 되세요?', meaning: '내가 이상형에 맞는지 떠봄', expect: 'blind-date-ideal-type' },
      { kind: '떠보기', text: '연락은 자주 하시는 편이에요?', meaning: '사귀면 연락 방식이 맞을지 알아봄' },
      { kind: '정보', text: '저는 매운 음식을 잘 못 먹어요.', meaning: null },
    ] },
    { situation: '예의상 칭찬', turns: [
      { kind: '예의', text: '정말 좋은 분이신 것 같아요.', meaning: '호감보다는 예의로 하는 칭찬', expect: 'blind-date-polite-praise' },
      { kind: '예의', text: '주변에서 인기 많으실 것 같은데요.', meaning: '확실한 호감 표현은 아닌 예의상 칭찬', expect: 'blind-date-polite-praise' },
      { kind: '거리 두기', text: '저보다 더 잘 맞는 분이 계실 거예요.', meaning: '더 만날 마음이 없다는 완곡한 거절' },
    ] },
    { situation: '애프터', turns: [
      { kind: '애프터', text: '다음엔 제가 살게요.', meaning: '다음에도 또 만나고 싶음', expect: 'blind-date-after' },
      { kind: '애프터', text: '근처에 가 보고 싶던 전시가 있어요.', meaning: '같이 가자고 해 주길 바람' },
      { kind: '직접 호감', text: '저는 오늘 정말 즐거웠고 또 뵙고 싶어요.', meaning: null, expect: 'blind-date-after' },
    ] },
    { situation: '자리 마무리', turns: [
      { kind: '마무리', text: '제가 내일 일찍 일어나야 해서요.', meaning: '이제 자리를 끝내고 싶음', expect: 'blind-date-wrap-up' },
      { kind: '기약 없음', text: '기회 되면 또 봬요.', meaning: '다음 만남을 잡을 마음이 크지 않음', expect: 'blind-date-someday' },
      { kind: '인사', text: '조심히 들어가세요.', meaning: null },
    ] },
    { situation: '긴 저녁 식사', turns: [
      { kind: '정보', text: '저는 이 동네에 산 지 삼 년 됐어요.', meaning: null },
      { kind: '정보', text: '회사는 여기서 지하철로 세 정거장이에요.', meaning: null },
      { kind: '떠보기', text: '주말에는 보통 친구분들 만나세요?', meaning: '주말에 만날 시간이 있는지 떠봄' },
      { kind: '공통점', text: '저도 산책하는 거 정말 좋아해요.', meaning: null },
      { kind: '떠보기', text: '소개팅은 자주 하세요?', meaning: '나를 특별하게 생각하는지 떠봄' },
      { kind: '주문', text: '저는 물 한 잔 더 부탁할게요.', meaning: null },
      { kind: '아쉬움', text: '이 집 디저트도 맛있다던데요.', meaning: '자리를 더 이어 가고 싶음' },
      { kind: '제안 유도', text: '아직 시간이 좀 이르네요.', meaning: '다른 곳에 더 가자고 해 주길 바람' },
      { kind: '정보', text: '저는 버스를 타고 가면 돼요.', meaning: null },
    ] },
  ] },

  COUPLE: { dialogues: [
    { situation: '늦고 연락 없던 다음 날', turns: [
      { kind: '불만', text: '어제도 늦었잖아.', meaning: '늦은 것에 화가 나 있음' },
      { kind: '불만', text: '연락도 없었고.', meaning: '연락이 없어 걱정했고 서운함', expect: 'couple-contact' },
      { kind: '서운함 숨김', text: '괜찮아.', meaning: '실은 괜찮지 않고 서운함이 남아 있음', expect: 'couple-not-ok' },
      { kind: '사과 검증', text: '뭐가 미안한데?', meaning: '무엇이 서운했는지 정확히 알아주길 바람', expect: 'couple-sorry-what' },
    ] },
    { situation: '기념일', turns: [
      { kind: '확인', text: '오늘 무슨 날인지 알아?', meaning: '기념일을 잊지 않았는지 확인', expect: 'couple-anniversary' },
      { kind: '비교', text: '친구 남자친구는 기념일마다 편지 써 준대.', meaning: '나도 그렇게 챙겨 받고 싶음', expect: 'couple-compare' },
      { kind: '떠넘기기', text: '아무거나.', meaning: '실은 원하는 것이 있고 알아서 골라 주길 바람', expect: 'couple-whatever' },
    ] },
    { situation: '변했다는 말', turns: [
      { kind: '서운함', text: '요즘 좀 변한 것 같아.', meaning: '예전처럼 다정하게 대해 주길 바람', expect: 'couple-changed' },
      { kind: '서운함', text: '너 요즘 폰만 보네.', meaning: '나에게 집중해 주길 바람', expect: 'couple-phone' },
      { kind: '확인', text: '나한테 관심은 있어?', meaning: '관심과 애정을 표현해 주길 바람', expect: 'couple-attention' },
      { kind: '상처', text: '어제 그 말은 좀 상처였어.', meaning: null, expect: 'couple-hurt' },
    ] },
    { situation: '좋은 하루', turns: [
      { kind: '소식', text: '나 승진했어!', meaning: null, expect: 'couple-good-news' },
      { kind: '고마움', text: '오늘 고마웠어, 덕분에 힘났어.', meaning: null, expect: 'couple-thanks' },
      { kind: '제안', text: '주말에 우리 바다 보러 갈까?', meaning: null, expect: 'couple-suggest' },
      { kind: '애정', text: '사랑해.', meaning: null, expect: 'couple-love' },
    ] },
    { situation: '미래 이야기', turns: [
      { kind: '진지함', text: '우리 얘기 좀 하자.', meaning: '쌓인 이야기가 있어 진지하게 들어 주길 바람', expect: 'couple-talk' },
      { kind: '확인', text: '우리 결혼은 언제 할 거야?', meaning: '관계를 진지하게 생각하는지 알고 싶음', expect: 'couple-future' },
      { kind: '가족', text: '부모님이 너 언제 보냐고 물어보시더라.', meaning: '부모님께 인사하는 다음 단계로 가길 바람', expect: 'couple-parents' },
    ] },
    { situation: '긴 저녁', turns: [
      { kind: '위로 요청', text: '오늘 회사에서 진짜 힘들었어.', meaning: '해결책보다 공감과 위로를 바람', expect: 'couple-tired' },
      { kind: '정보', text: '팀장님이 또 일정을 바꿨거든.', meaning: null },
      { kind: '호의', text: '오늘 저녁 내가 할게.', meaning: null, expect: 'couple-offer' },
      { kind: '정답 있는 질문', text: '나 요즘 살찐 것 같지?', meaning: '아니라고 해 주길 바람', expect: 'couple-weight' },
      { kind: '공감 요청', text: '오늘 진짜 맛있었다, 그치?', meaning: null, expect: 'couple-enjoyed' },
      { kind: '데이트 요청', text: '우리 요즘 너무 집에만 있는 것 같아.', meaning: '같이 밖에 나가 데이트하고 싶음', expect: 'couple-stuck-home' },
      { kind: '계획', text: '우리 이번 휴가 어디 갈지 정했어?', meaning: null, expect: 'couple-plan' },
      { kind: '허락 아닌 서운함', text: '알아서 해.', meaning: '실은 마음에 들지 않고 서운함', expect: 'couple-permission' },
      { kind: '거리 두기', text: '오늘은 그냥 혼자 있고 싶어.', meaning: '혼자 쉴 시간이 필요함', expect: 'couple-alone' },
    ] },
  ] },
  PARENT: { notEvaluated: '해석 엔진이 연결되지 않았다' },
}
