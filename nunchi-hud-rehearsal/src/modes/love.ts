import type { AppMode } from '../hud/modes'

export const love: AppMode = {
  key: 'love', mode: 'LOVE', label: '연애',
  children: [
    { key: 'dating', label: '썸·연인' },
    { key: 'blind-date', mode: 'BLIND_DATE', label: '소개팅' },
    { key: 'couple', mode: 'COUPLE', label: '오래된 연인' },
  ],
}
