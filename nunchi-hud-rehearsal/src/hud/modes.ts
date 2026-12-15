// 모드 선택 화면(루트 페이지). 위/아래 밀기로 고르고 탭으로 들어간다. 여기서 두 번 탭 = 앱 종료 확인(Even Hub 규정).
// 대화 화면에서는 밀기로 모드가 바뀌지 않는다(실기기에서 링이 자주 스쳐 모드가 바뀌었음, 2026-12-15 오너 피드백).
import type { HudView } from './controller'
import type { Mode } from '../services/nuanceEngine'

export interface AppMode {
  key: string
  mode: Mode
  demo: boolean
  label: string
}

export const APP_MODES: AppMode[] = [
  { key: 'work', mode: 'WORK', demo: false, label: '회사' },
  { key: 'love', mode: 'LOVE', demo: false, label: '연애' },
  { key: 'work-demo', mode: 'WORK', demo: true, label: '회사(데모)' },
  { key: 'love-demo', mode: 'LOVE', demo: true, label: '연애(데모)' },
]

/** 위(-1)/아래(+1)로 고르기. 끝에서 반대쪽으로 돈다 */
export function moveMenu(index: number, delta: number): number {
  const n = APP_MODES.length
  return (((index + delta) % n) + n) % n
}

/** 안경 답변 칸이 3줄이라 4개 중 고른 줄이 보이게 3개씩 창을 둔다 */
export function menuView(index: number): HudView {
  const start = Math.min(Math.max(0, index - 1), APP_MODES.length - 3)
  const items = APP_MODES.slice(start, start + 3)
  return {
    heard: 'Nunchi Coach · 모드 선택',
    top: '위/아래로 밀어 고르고 탭으로 시작\n두 번 탭: 앱 종료',
    mid: start > 0 ? '▲' : ' ',
    bottom: items.map((m, i) => `${start + i === index ? '>' : ' '} ${start + i + 1}. ${m.label}${m.demo ? ' · 맥 스피커 대화' : ''}`).join('\n'),
    best: index - start,
  }
}
