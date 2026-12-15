import './bridgePrivacy' // 반드시 첫 줄: SDK 이벤트 로그에서 원음(PCM)을 막는다
import { waitForEvenAppBridge, type EvenAppBridge } from '@evenrealities/even_hub_sdk'
import { loadCalib, mountCalib } from './calibUi'
import { createAppFlow, type AppFlow, type FlowInput } from './hud/appFlow'
import { createDemo, demoVoiceAvailable, macSay } from './hud/demo'
import { createDiagStore } from './asr/diag'
import { startDiagPainter } from './asr/diagPainter'
import { createMicController } from './asr/micController'
import { createDebouncer, toGlassesAction } from './glasses/input'
import { createGlassesPage } from './glasses/render'
import { createConversationPresenter } from './hud/conversation'
import { createRecap } from './hud/recap'
import { createController, type ControllerDeps, type HudState, type HudView } from './hud/controller'
import { expectedSpeaker, type SpeechMeta } from './hud/speaker'
import { decodeNuance } from './services/nuanceEngine'
import { mountUi, renderPreview, setDiag, setMic, setMicSourceVisible, setStatus } from './ui'

import { CLOUD_STT_ON, LLM_LABEL, LLM_ON, LLM_OPTIONS, RELAY_CODE } from './services/llmConfig'
import { createRelayStt } from './services/relayStt'
import { RELAY_BASE, warmRelay } from './services/relayDecode'
import { createCloudStt } from './asr/cloudStt'

let glasses: Awaited<ReturnType<typeof createGlassesPage>> = null
const diag = createDiagStore()
let calib = loadCalib()
let bridge: EvenAppBridge | null = null
// 화면 흐름(모드 선택 ↔ 대화). 컨트롤러보다 늦게 만들어지므로 늦게 묶는다.
let flow: AppFlow | null = null
// 모드 선택·시작 질문·요약 화면이 떠 있는 동안은 대화 화면을 그리지 않는다
const inChat = () => flow?.screen === 'chat'

const chat = createConversationPresenter((frame, state) => {
  renderPreview(frame, state)
  glasses?.render(frame)
})

// 평가용 대화 기록은 개발 서버에만 있다. 빌드에서는 이 분기가 통째로 빠져 기록 코드가 들어가지 않는다
const capture = import.meta.env.DEV
  ? (await import('./capture/liveCapture')).createLiveCapture({
      conversation: () => flow?.screen === 'chat' || flow?.screen === 'ask' ? { mode: flow.mode.mode, label: flow.mode.label, demo: flow.mode.demo, engine: LLM_ON ? LLM_LABEL : '룰' } : null,
      onScore: showScore,
    })
  : null

const decodeForEntry: ControllerDeps['decode'] = (transcript, mode, context, extra) =>
  flow?.mode.decode?.(transcript, mode, context, extra) ??
  // 앞 대화 문맥은 LLM 키가 있을 때만 분석에 쓰인다. 키가 없으면 마지막 한 문장만 룰로 본다.
  decodeNuance(transcript, mode, { ...LLM_OPTIONS, turns: context, hint: extra?.hint ?? null, gapMs: extra?.gapMs ?? null, shownReplies: extra?.shownReplies, onEarly: extra?.onEarly, ctx: extra?.ctx })

const recap = createRecap()

function showScore() {
  const { on, value } = capture!.scoreStatus()
  chat.setScore(on ? `눈치 ${value ?? '–'}` : '')
  flow?.refreshRecap()
}

const controller = createController({
  calib: () => calib,
  // 데모는 맥 스피커 하나에서 두 역할이 나와 음량 차이가 없다 → 추천 일치만 내 말
  speakerPolicy: () => (flow?.mode.demo ? 'replyOnly' : 'full'),
  decode: capture ? capture.decoding(decodeForEntry) : decodeForEntry,
  onSpeaker: (decision, newer) => {
    capture?.decided(decision, newer)
    recap.decided(decision, newer)
    diag.speaker(decision.speaker)
    console.log('NUNCHI_SPEAKER ' + JSON.stringify(decision)) // 판정만(발화 내용은 남기지 않음)
  },
  onAnswer: recap.answered,
  render: (view: HudView, state: HudState) => {
    if (!inChat()) return // 모드 선택·요약 화면이 떠 있는 동안 대화 화면을 그리지 않는다
    chat.update(view, state)
    capture?.rendered(state)
    // AI를 켰는데 응답이 없어 룰로 해석했으면(게이트웨이 접속 불가·시간 초과) 상태 표시도 사실대로 바꾼다.
    if (LLM_ON && state.result) {
      const ok = state.result.source === 'llm'
      setStatus(ok ? `안경 연결됨 · ${LLM_LABEL}` : 'AI 응답 없음 · 룰로 해석', ok ? 'ok' : 'warn')
    }
    console.log(
      'NUNCHI_RENDER ' +
        JSON.stringify({
          mode: state.mode,
          notice: state.notice,
          utterance: state.utterance,
          source: state.result?.source ?? null,
          ruleId: state.result?.ruleId ?? null,
          stage: state.result?.stage ?? null,
          aiFailed: state.result?.aiFailed ?? false,
          analyzing: state.analyzing ?? false,
          heardText: state.heardText ?? '',
          replies: state.result?.replies ?? [],
          reasons: state.result?.suggestion?.kind === 'choices' ? (state.result.suggestion.reasons ?? []) : [],
          heardWho: state.heardWho ?? null,
          selected: state.selected ?? -1,
          // 회사 모드: 상단 표시·추천별 유형·상대/자리/유형 판단(시뮬레이터 시험용)
          badge: state.badge ?? null,
          styles: state.result?.styles ?? [],
          work: workSnapshot(),
          ...view,
        }),
    )
  },
})

function workSnapshot() {
  const c = controller.coach
  return c ? { partner: c.partner, partnerBy: c.partnerBy, place: c.place, placeBy: c.placeBy, style: c.style, picks: c.picks.length, turns: c.turns } : null
}

function submitHeard(text: string, meta?: SpeechMeta) {
  if (!text.trim()) return
  // 시작 질문에 답하지 않고 대화가 시작되면 남은 질문은 건너뛴다(상대·자리는 AI가 대화로 판단)
  flow?.skipAsk()
  capture?.heard(text, meta)
  recap.heard(expectedSpeaker(meta, appFlow.mode.demo ? null : calib))
  void controller.submit(text, meta)
}

// 말 → 대화 줄(실시간) → 문장 확정 시 디코딩. 경로(G2 안경 마이크 / SDK 폰 마이크 / 웹 음성)는 micController가 고른다.
const mic = createMicController(
  { hear: (t, who) => controller.hear(t, who), submit: submitHeard },
  { setMic(listening, note, disabled) {
    setMic(listening, note, disabled)
    const status = listening ? (note.includes('모델 준비') ? '준비 중' : '듣는 중') : '마이크 꺼짐'
    chat.setStatus(status)
  } },
  diag,
  CLOUD_STT_ON ? createCloudStt({ relay: createRelayStt({ relayBase: RELAY_BASE, relayCode: RELAY_CODE }) }) : undefined,
)

startDiagPainter(diag, () => {}, setDiag)

function newConversation() {
  capture?.leaveChat()
  capture?.enterChat()
  recap.begin(appFlow.mode)
  mic.forget()
  controller.newConversation()
  setStatus('새 대화 시작 · 문맥 비움', 'ok')
}

const demo = createDemo({
  say: macSay,
  state: () => controller.state,
  note: text => {
    setStatus(text, 'ok')
    console.log('NUNCHI_DEMO ' + text)
  },
})

/** 데모 시작 전: 마이크가 열리고 (SDK 경로면) 받아쓰기 모델이 준비될 때까지, 최대 40초 */
async function waitMicReady() {
  const end = Date.now() + 40000
  while (Date.now() < end) {
    const d = diag.value
    const webReady = (d.source === 'web' || d.source === 'mac') && d.open === 'on'
    if (webReady || (d.open === 'on' && d.model === 'ready')) return
    await new Promise(r => setTimeout(r, 300))
  }
}

// 중계 함수 깨우기: 앱을 열 때와 대화 화면에 들어갈 때(콜드 스타트를 첫 문장 전에 치른다)
warmRelay(RELAY_BASE, RELAY_CODE)
flow = createAppFlow({
  controller,
  onEnterChat: () => {
    warmRelay(RELAY_BASE, RELAY_CODE)
    capture?.enterChat()
    recap.begin(appFlow.mode)
  },
  recap: () => recap.finish(capture?.scoreStatus() ?? null),
  mic,
  demo,
  scroll: chat.scroll,
  showMenu: view => {
    if (appFlow.screen !== 'ask') capture?.leaveChat()
    chat.reset()
    renderPreview(view, controller.state)
    glasses?.render(view)
    console.log('NUNCHI_MENU ' + JSON.stringify(view))
  },
  demoEnabled: () => document.querySelector<HTMLInputElement>("#demo-mode")?.checked ?? false,
  demoAvailable: () => demoVoiceAvailable(),
  waitMicReady,
  notice: text => controller.hear(text),
  exitConfirm: () => {
    // 루트(모드 선택) 두 번 누르기 = 시스템 종료 확인 창(심사 필수). 사용자가 확인하면 SYSTEM_EXIT_EVENT가 온다.
    console.log('NUNCHI_EXIT_CONFIRM')
    void bridge?.shutDownPageContainer(1).catch(err => console.warn('shutDownPageContainer 실패:', err))
  },
  log: line => console.log(line),
})
const appFlow = flow
const FLOW_INPUT: Partial<Record<string, FlowInput>> = { next: 'tap', mode: 'up', reset: 'down', 'exit-confirm': 'double', mic: 'mic', resume: 'resume' }

mountUi({
  onTap: () => void appFlow.handle('tap'),
  onMode: () => void appFlow.handle('down'),
  onUp: () => void appFlow.handle('up'),
  onBack: () => void appFlow.handle('double'),
  // 시작 질문 중에 입력하면 질문을 건너뛰고 대화를 시작한다
  onSubmit: text => { if (inChat() || flow?.screen === 'ask') submitHeard(text) },
  onReset: newConversation,
  onMic: () => void appFlow.handle('mic'),
  onMicSource: prefer => void mic.setPrefer(prefer),
})
capture?.mount(document.querySelector('#demo-mode')!.parentElement!)
mountCalib(document.querySelector('#mic-diag')!, next => (calib = next))
appFlow.start()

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
  bridge = b
  glasses = await createGlassesPage(b, appFlow.menu())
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
    const input = FLOW_INPUT[action]
    if (input) void appFlow.handle(input)
    else cleanup()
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
    if (document.visibilityState === 'visible') void appFlow.handle('resume')
  })

  if (!glasses) {
    setStatus('안경 화면을 만들지 못함 · 폰 미리보기', 'warn')
    return
  }
  if (inChat()) chat.refresh()
  else glasses.render(appFlow.menu())
  setStatus(LLM_ON ? `안경 연결됨 · ${LLM_LABEL}` : '안경 연결됨 · 룰 폴백', 'ok')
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
