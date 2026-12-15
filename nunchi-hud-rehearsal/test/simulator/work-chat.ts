import { drawHud } from '../../src/glasses/menuCanvas'
import type { Conversation } from '../../src/hud/conversation'
import type { HudView } from '../../src/hud/controller'

// 회사 모드 대화 기록 화면 시안(브라우저에서 576×288 그대로 확인)
const common: Conversation = { mode: 'WORK', layout: 'chat', title: '회사', status: '듣는 중', page: 0, turns: [], badge: '상사 · 회의 · 유형 1/3' }
const choices: Conversation['suggestion'] = {
  kind: 'choices', preferred: 0,
  items: ['금요일까지 꼭 제출하겠습니다.', '혹시 더 필요한 부분 있으신가요?', '확인해주셔서 감사합니다.'],
  reasons: ['확실한 약속 강조', '상사 의견 재확인', '감사 표현으로 부드럽게'],
}
const scenes: Conversation[] = [
  { ...common, turns: [{ who: 'other', text: '이번 자료는 조금 아쉽네요.' }] },
  { ...common, suggestion: choices, turns: [
    { who: 'other', text: '이번 자료는 조금 아쉽네요.' },
    { who: 'me', text: '아, 네. 한번 생각해 볼게요.' },
    { who: 'other', text: '금요일까지 수정본 다시 보내 줄 수 있어요?' },
  ] },
  { ...common, badge: '상사 · 회의 · 일잘러', status: 'AI 분석 중…', suggestion: choices, turns: [
    { who: 'other', text: '지난번 거는 어떻게 됐어요?' },
    { who: 'me', text: '네, 일정 확인 후 바로 말씀드리겠습니다.' },
    { who: 'other', text: '그리고 다음 주 고객사 미팅 자료도 같이 준비해야 하는데 담당자를 아직 못 정했어요. 누가 하면 좋을까요?' },
    { who: 'unsure', text: '제가 맡을' },
  ] },
  { ...common, suggestion: { ...choices, items: [choices.items[0], choices.items[1], choices.items[2], '하나 더'], reasons: [...choices.reasons!, ''] }, selected: 1, turns: [
    { who: 'me', text: '네' }, { who: 'me', text: '알겠습니다' }, { who: 'other', text: '좋아요' },
  ] },
]
for (const c of scenes) {
  const canvas = document.createElement('canvas')
  document.querySelector('#list')!.append(canvas)
  const v: HudView = { heard: '', top: '', mid: '', bottom: '', best: -1, conversation: c }
  drawHud(canvas, v, true)
}
