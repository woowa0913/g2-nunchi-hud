// SDK 0.0.16·시뮬레이터는 받은 이벤트 전체(오디오 PCM 배열 포함)를 콘솔에 찍고, 콘솔은 실기기 로그 중계로 맥에 전달된다.
// 원음이 로그에 남지 않게 기록 직전에 막는다(CheckGlass src/bridgePrivacy.ts와 같은 규칙 + 오디오 이벤트 객체).
// main.ts가 가장 먼저 불러야 SDK보다 앞에 깔린다.
export function isAudioPayload(args: unknown[]): boolean {
  return args.some(a => {
    if (typeof a === 'string') return /^\[EvenAppBridge\]\s*EvenHub event\b/i.test(a) || a.includes('audioPcm')
    if (a && typeof a === 'object') return 'audioEvent' in a || 'audioPcm' in a
    return false
  })
}

for (const level of ['debug', 'info', 'log', 'warn', 'error'] as const) {
  const original = console[level].bind(console)
  console[level] = (...args: unknown[]) => {
    if (!isAudioPayload(args)) original(...args)
  }
}
