import './bridgePrivacy' // 반드시 첫 줄: SDK 이벤트 로그에서 원음(PCM)을 막는다
import { waitForEvenAppBridge, type EvenAppBridge } from '@evenrealities/even_hub_sdk'
import { createDiagStore, hudDiagLine, phoneDiagText } from './asr/diag'
import { createMicController } from './asr/micController'
import { createDebouncer, toGlassesAction } from './glasses/input'
import { createGlassesPage } from './glasses/render'
import { buildView, createController, type HudState, type HudView } from './hud/controller'
import { decodeNuance } from './services/nuanceEngine'
import { mountUi, renderPreview, setDiag, setMic, setMicSourceVisible, setStatus } from './ui'

const LLM_API_KEY = (import.meta.env.VITE_LLM_API_KEY as string | undefined) || undefined
// 사내 LLM 게이트웨이(OpenAI 호환)는 개발 서버 프록시(/llm)로 부른다. 키는 프록시가 붙이므로 브라우저에 실리지 않는다.
declare const __LLM_PROXY__: boolean
declare const __LLM_MODEL__: string
declare const __LLM_TIMEOUT_MS__: number
const LLM_PROXY = typeof __LLM_PROXY__ !== 'undefined' && __LLM_PROXY__
const LLM_ON = LLM_PROXY || Boolean(LLM_API_KEY)
const LLM_OPTIONS = LLM_PROXY
  ? { keyViaProxy: true, apiFormat: 'openai' as const, apiUrl: '/llm/chat/completions', model: __LLM_MODEL__, timeoutMs: __LLM_TIMEOUT_MS__ }
  : { apiKey: LLM_API_KEY }

let glasses: Awaited<ReturnType<typeof createGlassesPage>> = null

const controller = createController({
  // 앞 대화 문맥은 LLM 키가 있을 때만 분석에 쓰인다. 키가 없으면 마지막 한 문장만 룰로 본다.
  decode: (transcript, mode, context) => decodeNuance(transcript, mode, { ...LLM_OPTIONS, history: context }),
  render: (view: HudView, state: HudState) => {
    renderPreview(view, state)
    glasses?.render(view)
    // AI를 켰는데 응답이 없어 룰로 해석했으면(게이트웨이 접속 불가·시간 초과) 상태 표시도 사실대로 바꾼다.
    if (LLM_ON && state.result) {
      const ok = state.result.source === 'llm'
      setStatus(ok ? '안경 연결됨 · LLM' : 'AI 응답 없음 · 룰로 해석', ok ? 'ok' : 'warn')
    }
    console.log(
      'NUNCHI_RENDER ' +
        JSON.stringify({
          mode: state.mode,
          notice: state.notice,
          utterance: state.utterance,
          source: state.result?.source ?? null,
          ruleId: state.result?.ruleId ?? null,
          ...view,
        }),
    )
  },
})

// 말 → 대화 줄(실시간) → 문장 확정 시 디코딩. 경로(G2 안경 마이크 / SDK 폰 마이크 / 웹 음성)는 micController가 고른다.
const diag = createDiagStore()
const mic = createMicController(
  { hear: t => controller.hear(t), submit: t => void controller.submit(t) },
  { setMic },
  diag,
)

// 진단은 오디오마다 바뀌므로 1초에 한 번만 그린다(안경 BLE 큐를 막지 않게).
// WebView가 모델을 읽다 메모리 부족으로 죽으면 페이지가 새로 뜬다. 그래서 마지막 진단을 남겨 두고 다음 실행 때 보여 준다.
const LAST_DIAG_KEY = 'nunchi.lastMicDiag'
let lastDiag = ''
try {
  lastDiag = localStorage.getItem(LAST_DIAG_KEY) ?? ''
} catch {
  // 저장소를 못 쓰는 환경이면 지난 진단 없이 시작한다
}
function paintDiag() {
  const d = diag.value
  glasses?.renderDiag(hudDiagLine(d))
  const idle = d.open === 'off' && !d.error && !d.modelError && d.chunks === 0
  if (idle) {
    if (lastDiag) setDiag(`지난 실행의 마지막 진단(마이크를 켠 채 앱이 다시 시작됨):\n${lastDiag}`)
    return
  }
  const text = phoneDiagText(d)
  setDiag(text)
  try {
    // 웹 음성(브라우저·G2 Simulator 맥 마이크)은 모델을 읽지 않아 페이지가 죽을 일이 없으므로 남기지 않는다.
    const webSpeech = d.source === 'web' || d.source === 'mac'
    if (webSpeech || (d.open === 'off' && !d.error && !d.modelError)) localStorage.removeItem(LAST_DIAG_KEY) // 정상으로 끔
    else localStorage.setItem(LAST_DIAG_KEY, text)
  } catch {
    // 무시: 진단 보조 기능
  }
}
setInterval(paintDiag, 1000)
diag.subscribe(() => queueMicrotask(paintDiag))

function newConversation() {
  controller.newConversation()
  setStatus('새 대화 시작 · 문맥 비움', 'ok')
}

mountUi({
  onTap: () => void controller.tap(),
  onMode: () => void controller.toggleMode(),
  onSubmit: text => void controller.submit(text),
  onReset: newConversation,
  onMic: () => void mic.toggle(),
  onMicSource: prefer => void mic.setPrefer(prefer),
})
controller.start()

// 일반 브라우저에는 브리지가 없다. 기다리다 멈추지 않게 시간 제한을 둔다.
async function connectBridge(timeoutMs: number): Promise<EvenAppBridge | null> {
  try {
    return await Promise.race([
      waitForEvenAppBridge(),
      new Promise<null>(resolve => setTimeout(() => resolve(null), timeoutMs)),
    ])
  } catch (err) {
    console.warn('bridge unavailable:', err)
    return null
  }
}

async function startGlasses(b: EvenAppBridge) {
  glasses = await createGlassesPage(b, buildView(controller.state), hudDiagLine(diag.value))
  // 폰 마이크(SDK)는 시작 페이지 없이도 되므로 브리지만 있으면 붙이고, 오디오를 받으려고 구독도 항상 한다.
  mic.attachBridge(b, glasses !== null)
  setMicSourceVisible(true, glasses !== null, mic.simSpeech, mic.prefer)

  let cleanedUp = false
  const fresh = createDebouncer()
  const unsubscribe = b.onEvenHubEvent(event => {
    if (event.audioEvent) return mic.receive(event)
    const action = toGlassesAction(event)
    if (action === 'none' || !fresh(action)) return
    console.log('NUNCHI_INPUT ' + action)
    if (action === 'resume') void mic.recover()
    else if (action === 'next') void controller.tap()
    else if (action === 'mode') void controller.toggleMode()
    else if (action === 'reset') newConversation()
    else if (action === 'mic') void mic.toggle()
    // 루트 페이지 두 번 누르기 = 시스템 종료 확인 창(심사 필수). 사용자가 확인하면 SYSTEM_EXIT_EVENT가 온다.
    else if (action === 'exit-confirm') {
      console.log('NUNCHI_EXIT_CONFIRM')
      void b.shutDownPageContainer(1).catch(err => console.warn('shutDownPageContainer 실패:', err))
    } else cleanup()
  })
  function cleanup() {
    if (cleanedUp) return
    cleanedUp = true
    mic.dispose()
    unsubscribe()
  }
  window.addEventListener('beforeunload', cleanup)
  // 폰 잠금·백그라운드 뒤 WebView가 돌아오면 끊긴 마이크를 다시 연다(안경 쪽 복귀는 위 'resume').
  document.addEventListener('visibilitychange', () => {
    console.log('NUNCHI_VISIBILITY ' + document.visibilityState)
    if (document.visibilityState === 'visible') void mic.recover()
  })

  if (!glasses) {
    setStatus('안경 화면을 만들지 못함 · 폰 미리보기', 'warn')
    return
  }
  glasses.render(buildView(controller.state))
  setStatus(LLM_ON ? '안경 연결됨 · LLM' : '안경 연결됨 · 룰 폴백', 'ok')
}

const startedAt = performance.now()
const connected = await connectBridge(3000)
if (connected) {
  await startGlasses(connected)
} else {
  setStatus('브라우저 미리보기', 'warn')
  mic.attachNone()
}
// 실기기 로그에서 시작이 끝났는지와 어떤 경로로 시작했는지 본다.
console.log('NUNCHI_STARTUP ' + JSON.stringify({ bridge: connected !== null, glasses: glasses !== null, ms: Math.round(performance.now() - startedAt) }))
console.log('NUNCHI_READY')
