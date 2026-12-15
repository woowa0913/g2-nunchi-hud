import type { AppMode } from '../hud/modes'

// 회사: 하위 메뉴(일잘러·경청) 대신 답변 유형을 대화에서 정한다(추천 1·2·3번 = 일잘러·경청·관계 다지기,
// 착용자가 3번 답하면 가장 많이 고른 유형으로 확정, src/hud/workCoach.ts). 시작할 때 상대와 자리를 묻는다.
export const work: AppMode = {
  key: 'work', mode: 'WORK', label: '회사',
  ask: [
    { key: 'partner', title: '상대는?', options: [
      { value: 'boss', label: '상사' }, { value: 'peer', label: '동료' }, { value: 'junior', label: '후배' },
      { value: 'client', label: '고객' }, { value: null, label: '건너뛰기' },
    ] },
    { key: 'place', title: '어떤 자리?', options: [
      { value: 'meeting', label: '회의' }, { value: '1on1', label: '1on1' }, { value: 'report', label: '보고' },
      { value: 'negotiation', label: '협상' }, { value: 'chat', label: '잡담' }, { value: null, label: '건너뛰기' },
    ] },
  ],
}
