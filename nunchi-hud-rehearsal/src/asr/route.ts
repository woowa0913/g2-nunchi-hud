// 마이크 경로 고르기. 순수 함수라 SDK·브라우저 없이 테스트한다.
// - Even 앱(실기기)·공식 시뮬레이터: 브리지가 있으면 SDK 마이크(audioControl). Even 앱 WebView는 웹 마이크 권한을 주지 않는다.
//   안경 마이크(g2)가 기본이고, 폰 화면에서 '폰 마이크'를 고르면 SDK 폰 마이크(phone)
// - G2 Simulator 로컬(맥북) 모드: 맥 마이크 대용(window.__g2simSpeech)이 들어온다. 기본 출처 'mac' = 웹 음성(맥 받아쓰기).
//   폰 화면에서 안경·폰 마이크를 고르면 실기기와 같은 SDK 경로(audioControl → PCM → Whisper)를 시뮬레이터로 시험한다
// - 일반 브라우저(로컬·Chrome): 웹 음성
export type MicRoute = 'g2' | 'phone' | 'web' | 'none'
export type MicPrefer = 'glasses' | 'phone' | 'mac'

export interface MicEnv {
  /** 안경 시작 페이지 생성 성공(createStartUpPageContainer). 안경 마이크는 이 뒤에만 열 수 있다 */
  glasses: boolean
  /** Even 브리지 있음(폰 마이크는 시작 페이지 없이도 된다) */
  bridge: boolean
  /** G2 Simulator 로컬 모드가 넣은 Web Speech 대용 */
  simSpeechShim: boolean
  /** SpeechRecognition / webkitSpeechRecognition 존재 */
  webSpeech: boolean
  /** 폰 화면에서 고른 소리 출처. 'mac'은 G2 Simulator 대용이 있을 때만 뜻이 있다 */
  prefer: MicPrefer
}

export function chooseMicRoute(env: MicEnv): MicRoute {
  if (env.prefer === 'mac' && env.simSpeechShim && env.webSpeech) return 'web'
  if (env.glasses && env.prefer !== 'phone') return 'g2'
  if (env.bridge) return 'phone'
  if (env.webSpeech) return 'web'
  return 'none'
}

/** 처음 고를 출처: G2 Simulator 대용이 있으면 맥 마이크, 아니면 안경 마이크 */
export function defaultPrefer(simSpeechShim: boolean): MicPrefer {
  return simSpeechShim ? 'mac' : 'glasses'
}

/** 다른 경로로 넘어갈 수 있는가. Even 앱 안에서는 웹 음성으로 넘어가지 않는다(어차피 권한 거부). */
export function fallbackRoute(failed: MicRoute, env: MicEnv): MicRoute {
  if (failed === 'g2' && env.bridge) return 'phone'
  if (failed === 'phone' && env.glasses) return 'g2'
  if (failed === 'web' && !env.simSpeechShim) {
    if (env.glasses) return 'g2'
    if (env.bridge) return 'phone'
  }
  return 'none'
}

export const ROUTE_LABEL: Record<MicRoute, string> = {
  g2: 'G2 안경 마이크',
  phone: '폰 마이크',
  web: '브라우저 음성',
  none: '마이크',
}

/** 모든 경로가 실패했을 때 화면에 보여 줄 문장. 경로별 이유를 그대로 붙인다. */
export function micFailureText(reasons: Array<[MicRoute, string]>): string {
  if (!reasons.length) return '이 환경에서는 마이크를 쓸 수 없어요. 아래 입력창에 말을 적어 주세요'
  const detail = reasons.map(([r, why]) => `${ROUTE_LABEL[r]}: ${why}`).join(' / ')
  return `마이크를 쓸 수 없어요 — ${detail}. 아래 입력창에 적어도 돼요`
}
