// [마이크 듣기] 버튼 하나로 환경에 맞는 경로를 고르고, 실패하면 다른 경로를 한 번 더 시도한다.
// 둘 다 안 되면 경로별 이유를 화면에 그대로 보여 준다.
import type { EvenHubEvent } from '@evenrealities/even_hub_sdk'
import { createBrowserSpeech } from './browserSpeech'
import type { G2Mic, MicHandlers } from './g2Mic'
import { chooseMicRoute, fallbackRoute, micFailureText, type MicEnv, type MicRoute } from './route'

export interface MicView {
  setMic(listening: boolean, note: string, disabled?: boolean): void
}

export function createMicController(speech: { hear(t: string): void; submit(t: string): void }, view: MicView) {
  let g2: G2Mic | null = null
  let route: MicRoute | null = null
  let reasons: Array<[MicRoute, string]> = []

  const env = (): MicEnv => ({
    glasses: g2 !== null,
    simSpeechShim: Boolean((globalThis as Record<string, unknown>).__g2simSpeech),
    webSpeech: web.supported,
  })

  const web = createBrowserSpeech({
    onInterim: t => speech.hear(t),
    onFinal: t => speech.submit(t),
    onState: listening => {
      if (listening) view.setMic(true, '폰 마이크로 듣는 중… 상대 말이 HUD 맨 위에 나옵니다')
      else if (route === 'web') {
        route = null
        view.setMic(false, '')
      }
    },
    // 웹 음성은 시작 뒤에 비동기로 실패한다(Even 앱 WebView: not-allowed). 그때 G2로 넘어간다.
    onError: message => void fail('web', message),
  })

  async function fail(r: MicRoute, why: string) {
    if (route === r) route = null
    reasons.push([r, why])
    const next = fallbackRoute(r, env())
    if (next !== 'none' && !reasons.some(([x]) => x === next)) {
      await begin(next)
      return
    }
    view.setMic(false, micFailureText(reasons))
  }

  async function begin(r: MicRoute) {
    route = r
    if (r === 'web') {
      web.start('ko-KR')
      return
    }
    if (r === 'g2' && g2) {
      const why = await g2.start()
      if (why) await fail('g2', why)
      else if (route !== 'g2') await g2.stop() // 모델을 읽는 동안 사용자가 다시 눌러 취소함
      return
    }
    route = null
    view.setMic(false, micFailureText(reasons))
  }

  return {
    /** 안경이 연결되면 G2 마이크를 붙인다 */
    attachGlasses(mic: G2Mic) {
      g2 = mic
      refresh()
    },
    /** 안경 없이 시작할 때(일반 브라우저) 버튼 상태를 정한다 */
    attachNone() {
      refresh()
    },
    /** g2Mic 생성에 넘길 핸들러 */
    g2Handlers(): MicHandlers {
      return {
        onInterim: t => speech.hear(t),
        onFinal: t => speech.submit(t),
        onState: (listening, note) => view.setMic(listening, note ?? ''),
        onError: message => void fail('g2', message),
      }
    },
    receive(event: EvenHubEvent) {
      g2?.receive(event)
    },
    get listening() {
      return route !== null
    },
    async toggle() {
      if (route === 'web') return web.stop()
      if (route === 'g2') {
        route = null
        return g2?.stop()
      }
      reasons = []
      const first = chooseMicRoute(env())
      if (first === 'none') return view.setMic(false, micFailureText([]))
      await begin(first)
    },
    dispose() {
      web.stop()
      g2?.dispose()
    },
  }

  function refresh() {
    const r = chooseMicRoute(env())
    if (r === 'none') view.setMic(false, '이 환경에서는 마이크를 쓸 수 없어요 (Chrome 또는 Even 앱에서 열어 주세요)', true)
    else view.setMic(false, r === 'g2' ? '버튼을 누르면 G2 안경 마이크로 듣습니다' : '', false)
  }
}
