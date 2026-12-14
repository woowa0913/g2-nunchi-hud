// 마이크 경로 고르기. 순수 함수라 SDK·브라우저 없이 테스트한다.
// - Even 앱(실기기)·공식 시뮬레이터: 안경 브리지가 있으면 G2 안경 마이크(Even 앱 WebView는 웹 마이크 권한을 주지 않음)
// - G2 Simulator 로컬(맥북) 모드: 브리지가 있어도 맥 마이크 대용(window.__g2simSpeech)이 들어오므로 웹 음성
// - 일반 브라우저: 웹 음성(Chrome)
export type MicRoute = 'g2' | 'web' | 'none'

export interface MicEnv {
  /** 안경 브리지 연결(createStartUpPageContainer 성공) */
  glasses: boolean
  /** G2 Simulator 로컬 모드가 넣은 Web Speech 대용 */
  simSpeechShim: boolean
  /** SpeechRecognition / webkitSpeechRecognition 존재 */
  webSpeech: boolean
}

export function chooseMicRoute(env: MicEnv): MicRoute {
  if (env.simSpeechShim && env.webSpeech) return 'web'
  if (env.glasses) return 'g2'
  if (env.webSpeech) return 'web'
  return 'none'
}

/** 다른 경로로 넘어갈 수 있는가 */
export function fallbackRoute(failed: MicRoute, env: MicEnv): MicRoute {
  if (failed === 'g2' && env.webSpeech) return 'web'
  if (failed === 'web' && env.glasses && !env.simSpeechShim) return 'g2'
  return 'none'
}

export const ROUTE_LABEL: Record<MicRoute, string> = { g2: 'G2 안경 마이크', web: '폰·브라우저 마이크', none: '마이크' }

/** 모든 경로가 실패했을 때 화면에 보여 줄 문장. 경로별 이유를 그대로 붙인다. */
export function micFailureText(reasons: Array<[MicRoute, string]>): string {
  if (!reasons.length) return '이 환경에서는 마이크를 쓸 수 없어요. 아래 입력창에 말을 적어 주세요'
  const detail = reasons.map(([r, why]) => `${ROUTE_LABEL[r]}: ${why}`).join(' / ')
  return `마이크를 쓸 수 없어요 — ${detail}. 아래 입력창에 적어도 돼요`
}
