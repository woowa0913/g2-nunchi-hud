import { waitForEvenAppBridge, type EvenAppBridge } from '@evenrealities/even_hub_sdk'
import { createG2Mic } from './asr/g2Mic'
import { createMicController } from './asr/micController'
import { createDebouncer, toGlassesAction } from './glasses/input'
import { createGlassesPage } from './glasses/render'
import { buildView, createController, type HudState, type HudView } from './hud/controller'
import { decodeNuance } from './services/nuanceEngine'
import { mountUi, renderPreview, setMic, setStatus } from './ui'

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
    console.log(
      'NUNCHI_RENDER ' +
        JSON.stringify({ mode: state.mode, notice: state.notice, utterance: state.utterance, ...view }),
    )
  },
})

// 말 → 대화 줄(실시간) → 문장 확정 시 디코딩. 경로(G2 안경 마이크 / 웹 음성)는 micController가 고른다.
const mic = createMicController(
  { hear: t => controller.hear(t), submit: t => void controller.submit(t) },
  { setMic },
)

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
  glasses = await createGlassesPage(b, buildView(controller.state))
  if (!glasses) {
    // 안경·시뮬레이터 없이 일반 브라우저로 열면 여기로 온다. 미리보기 화면은 그대로 동작한다.
    setStatus('브라우저 미리보기', 'warn')
    mic.attachNone()
    return
  }
  glasses.render(buildView(controller.state))
  mic.attachGlasses(createG2Mic(b, mic.g2Handlers()))

  let cleanedUp = false
  const fresh = createDebouncer()
  const unsubscribe = b.onEvenHubEvent(event => {
    if (event.audioEvent) mic.receive(event)
    const action = toGlassesAction(event)
    if (action === 'none' || !fresh(action)) return
    if (action === 'next') void controller.tap()
    else if (action === 'mode') void controller.toggleMode()
    else if (action === 'reset') newConversation()
    else cleanup()
  })
  function cleanup() {
    if (cleanedUp) return
    cleanedUp = true
    mic.dispose()
    unsubscribe()
  }
  window.addEventListener('beforeunload', cleanup)
  setStatus(LLM_ON ? '안경 연결됨 · LLM' : '안경 연결됨 · 룰 폴백', 'ok')
}

const connected = await connectBridge(3000)
if (connected) {
  await startGlasses(connected)
} else {
  setStatus('브라우저 미리보기', 'warn')
  mic.attachNone()
}
console.log('NUNCHI_READY')
