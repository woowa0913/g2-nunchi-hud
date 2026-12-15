import type { AppMode } from '../hud/modes'

export const work: AppMode = {
  key: 'work', mode: 'WORK', label: '회사',
  children: [
    { key: 'pro', label: '일잘러' },
    { key: 'listen', label: '경청 모드' },
  ],
}
