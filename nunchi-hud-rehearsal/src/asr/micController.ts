// [마이크 듣기] 버튼·안경 길게 누르기·안경 메뉴가 모두 여기로 온다. 환경에 맞는 경로를 고르고,
// 마이크를 못 열면 다른 경로를 한 번 더 시도한다. 둘 다 안 되면 경로별 이유를 화면에 그대로 보여 준다.
import { AudioInputSource, type EvenAppBridge, type EvenHubEvent } from '@evenrealities/even_hub_sdk'
import { createBrowserSpeech } from './browserSpeech'
import type { CloudStt } from './cloudStt'
import type { SpeechMeta } from '../hud/speaker'
import type { DiagStore } from './diag'
import { createLocalWhisper } from './localWhisper'
import { createSdkMic, type MicHandlers, type SdkMic } from './sdkMic'
import { ROUTE_LABEL, chooseMicRoute, defaultPrefer, fallbackRoute, micFailureText, type MicEnv, type MicPrefer, type MicRoute } from './route'

export interface MicView {
  setMic(listening: boolean, note: string, disabled?: boolean): void
}

export function createMicController(
  speech: { hear(t: string, who?: SpeechMeta['glassesRole']): void; submit(t: string, meta?: SpeechMeta): void },
  view: MicView,
  diag: DiagStore,
  /** ElevenLabs 받아쓰기(안경·폰 SDK 마이크만). 한 번에 한 마이크만 열리므로 같이 쓴다 */
  cloud?: CloudStt,
) {
  const whisper = createLocalWhisper() // 안경·폰 마이크가 모델 하나를 같이 쓴다
  let g2: SdkMic | null = null
  let phone: SdkMic | null = null
  const simSpeechShim = () => Boolean((globalThis as Record<string, unknown>).__g2simSpeech)
  let prefer: MicPrefer = defaultPrefer(simSpeechShim())
  let route: MicRoute | null = null
  let reasons: Array<[MicRoute, string]> = []
  let webStopping = false

  const env = (): MicEnv => ({
    glasses: g2 !== null,
    bridge: phone !== null,
    simSpeechShim: simSpeechShim(),
    webSpeech: web.supported,
    prefer,
  })

  const web = createBrowserSpeech({
    onInterim: t => speech.hear(t),
    onFinal: t => {
      diag.asr(0, true) // 웹 음성은 받아쓴 문장 수만 센다(시간은 브라우저·맥이 잰다)
      speech.submit(t)
    },
    onState: listening => {
      if (listening) {
        // 웹 음성은 조용하면 스스로 끝나고 다시 열린다. 다시 열릴 때 진단 숫자를 지우지 않는다.
        const src = env().simSpeechShim ? 'mac' : 'web'
        if (diag.value.open === 'off' || diag.value.source !== src) diag.begin(src)
        diag.opened(true)
        const who = src === 'mac' ? '맥 마이크(G2 Simulator 받아쓰기)' : '브라우저 음성'
        view.setMic(true, `${who}로 듣는 중… 상대 말이 HUD 맨 위에 나옵니다`)
      } else if (route === 'web' || (webStopping && route === null)) {
        // 사용자가 끄면 stopCurrent가 route를 먼저 비우고, 웹 음성의 end는 나중에(비동기로) 온다.
        // 그때도 버튼·진단을 꺼야 한다. 오류로 끝난 경우(실패 문장 유지)와 다른 경로로 넘어간 뒤의 늦은 end는 무시한다
        // (출처를 바꿔 이미 안경·폰 마이크가 열렸으면 그 경로를 지우지 않는다).
        webStopping = false
        route = null
        diag.stopped()
        view.setMic(false, '')
      }
    },
    // 웹 음성은 시작 뒤에 비동기로 실패한다(Even 앱 WebView: not-allowed). 그때 SDK 마이크로 넘어간다.
    onError: message => {
      diag.error(message)
      void fail('web', message)
    },
  })

  const handlers = (): MicHandlers => ({
    onInterim: (t, who) => speech.hear(t, who),
    onFinal: (t, meta) => speech.submit(t, meta),
    onState: (listening, note) => view.setMic(listening, note ?? ''),
    onError: message => void fail(route ?? 'g2', message),
    onFatal: message => {
      void stopCurrent()
      view.setMic(false, `받아쓰기를 할 수 없어요 — ${message}. 아래 입력창에 적어도 돼요`)
    },
  })

  const mic = (r: MicRoute) => (r === 'g2' ? g2 : r === 'phone' ? phone : null)

  async function fail(r: MicRoute, why: string) {
    if (route === r) route = null
    reasons.push([r, why])
    const next = fallbackRoute(r, env())
    if (next !== 'none' && !reasons.some(([x]) => x === next)) {
      await begin(next)
      return
    }
    // 안경만 보고도 알 수 있게 진단 줄에도 남긴다(폰 화면 문장과 같은 이유).
    diag.error(reasons.map(([x, w]) => `${ROUTE_LABEL[x]}: ${w}`).join(' / '))
    view.setMic(false, micFailureText(reasons))
  }

  async function begin(r: MicRoute) {
    route = r
    if (r === 'web') {
      webStopping = false
      web.start('ko-KR')
      return
    }
    const m = mic(r)
    if (m) {
      const why = await m.start()
      if (why) await fail(r, why)
      else if (route !== r) await m.stop() // 여는 동안 사용자가 다시 눌러 취소함
      return
    }
    route = null
    view.setMic(false, micFailureText(reasons))
  }

  async function stopCurrent() {
    const r = route
    route = null
    if (r === 'web') {
      webStopping = true
      web.stop()
    }
    else await mic(r ?? 'none')?.stop()
  }

  function refresh() {
    const r = chooseMicRoute(env())
    if (r === 'none') view.setMic(false, '이 환경에서는 마이크를 쓸 수 없어요 (Chrome 또는 Even 앱에서 열어 주세요)', true)
    else view.setMic(false, `버튼을 누르면 ${r === 'web' && env().simSpeechShim ? '맥 마이크' : ROUTE_LABEL[r]}로 듣습니다`, false)
  }

  return {
    /** Even 브리지가 있으면 SDK 마이크를 붙인다. glasses = 안경 시작 페이지를 만들었는가 */
    attachBridge(bridge: Pick<EvenAppBridge, 'audioControl'>, glasses: boolean) {
      phone = createSdkMic(bridge, AudioInputSource.Phone, whisper, handlers(), diag, cloud)
      g2 = glasses ? createSdkMic(bridge, AudioInputSource.Glasses, whisper, handlers(), diag, cloud) : null
      refresh()
    },
    /** 브리지 없이 시작할 때(일반 브라우저) 버튼 상태를 정한다 */
    attachNone() {
      refresh()
    },
    get prefer() {
      return prefer
    },
    /** G2 Simulator 로컬 모드(맥 마이크 대용 있음) */
    get simSpeech() {
      return simSpeechShim() && web.supported
    },
    get hasBridge() {
      return phone !== null
    },
    /** 폰 화면에서 소리 출처를 바꾼다. 듣는 중이면 멈춘 뒤 새 출처로 다시 듣는다 */
    async setPrefer(next: MicPrefer) {
      if (next === prefer) return
      const wasOn = route !== null
      if (wasOn) await stopCurrent()
      prefer = next
      refresh()
      if (wasOn) await this.toggle()
    },
    /** 앱이 다시 앞으로 왔을 때 듣는 중이던 SDK 마이크를 되살린다 */
    async recover() {
      await mic(route ?? 'none')?.recover()
    },
    /** 대화가 바뀔 때: 하던 말과 아직 받아쓰는 말을 버려 다음 대화에 섞이지 않게 한다 */
    forget() {
      web.forget()
      g2?.forget()
      phone?.forget()
    },
    receive(event: EvenHubEvent) {
      if (route === 'g2') g2?.receive(event)
      else if (route === 'phone') phone?.receive(event)
    },
    get listening() {
      return route !== null
    },
    async toggle() {
      if (route !== null) return stopCurrent()
      reasons = []
      const first = chooseMicRoute(env())
      if (first === 'none') return view.setMic(false, micFailureText([]))
      await begin(first)
    },
    dispose() {
      web.stop()
      g2?.dispose()
      phone?.dispose()
      whisper.dispose()
    },
  }
}
