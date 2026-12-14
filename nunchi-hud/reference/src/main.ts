import {
  waitForEvenAppBridge,
  TextContainerProperty,
  CreateStartUpPageContainer,
  TextContainerUpgrade,
  OsEventTypeList,
  type EvenAppBridge,
} from '@evenrealities/even_hub_sdk'
import { createBrowserSpeech } from './asr/browserSpeech'
import { startSttStream } from './asr/stt'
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
const STT_API_KEY = (import.meta.env.VITE_STT_API_KEY as string | undefined) || ''

// HUD 배치 (576×288): 상대 말(맨 위) → 신호·감정 → 숨은 의도 → 직접 말할 답변 3줄.
// 안경은 글자 크기·굵기가 한 가지라 강조는 밝기(textColor 0~4, SDK 0.0.14+)로 한다.
// 답변은 한 줄씩 따로 컨테이너를 둬서 호감도가 가장 높은 줄만 밝게 할 수 있게 한다.
const BRIGHT = 4
const DIM = 2
const ZONES = [
  { key: 'heard', id: 4, name: 'heard', y: 0, height: 40 },
  { key: 'top', id: 1, name: 'top', y: 44, height: 60 },
  { key: 'mid', id: 2, name: 'mid', y: 106, height: 38 },
  { key: 'reply1', id: 3, name: 'reply1', y: 146, height: 34 },
  { key: 'reply2', id: 5, name: 'reply2', y: 180, height: 34 },
  { key: 'reply3', id: 6, name: 'reply3', y: 214, height: 34 },
] as const
type ZoneKey = (typeof ZONES)[number]['key']
interface Cell {
  content: string
  brightness: number
}

// 빈 문자열 대신 공백 한 칸을 보낸다 (빈 내용은 이전 글자가 남을 수 있다).
const glassText = (text: string) => text || ' '

/** 화면 내용을 컨테이너별 글자와 밝기로 나눈다. */
function toCells(view: HudView): Record<ZoneKey, Cell> {
  const lines = view.bottom.split('\n')
  const reply = (i: number): Cell => ({
    content: glassText(lines[i] ?? ''),
    brightness: i === view.best ? BRIGHT : DIM,
  })
  return {
    heard: { content: glassText(view.heard), brightness: BRIGHT },
    top: { content: glassText(view.top), brightness: DIM },
    mid: { content: glassText(view.mid), brightness: DIM },
    reply1: reply(0),
    reply2: reply(1),
    reply3: reply(2),
  }
}

const same = (a: Cell | undefined, b: Cell | undefined) =>
  a !== undefined && b !== undefined && a.content === b.content && a.brightness === b.brightness

let bridge: EvenAppBridge | null = null
const shown: Partial<Record<ZoneKey, Cell>> = {}
let pending: Partial<Record<ZoneKey, Cell>> = {}
let flushing = false

// 안경 쪽 렌더링. BLE 큐가 느리므로 바뀐 영역만, 한 번에 하나씩 보낸다.
// 말하는 도중처럼 갱신이 몰리면 중간 값은 건너뛰고 영역별 최신 값만 보낸다.
function renderGlasses(view: HudView) {
  if (!bridge) return
  pending = toCells(view)
  if (!flushing) void flushGlasses(bridge)
}

async function flushGlasses(b: EvenAppBridge) {
  flushing = true
  try {
    for (;;) {
      const zone = ZONES.find(z => pending[z.key] !== undefined && !same(pending[z.key], shown[z.key]))
      if (!zone) break
      const cell = pending[zone.key]!
      shown[zone.key] = cell
      await b.textContainerUpgrade(
        new TextContainerUpgrade({
          containerID: zone.id,
          containerName: zone.name,
          content: cell.content,
          textColor: cell.brightness,
        }),
      )
    }
  } catch (err) {
    console.error('glasses render failed:', err)
  } finally {
    flushing = false
  }
}

let micError = ''

// 노트북 마이크 → 브라우저 내장 음성 인식 → 대화 줄(실시간) → 문장 확정 시 디코딩
const speech = createBrowserSpeech({
  onInterim: text => controller.hear(text),
  onFinal: text => void controller.submit(text),
  onState: listening => {
    // 오류로 끝난 경우에는 오류 안내를 지우지 않는다.
    if (listening) micError = ''
    setMic(listening, listening ? '듣는 중… 상대 말이 아래 줄에 나옵니다' : micError)
  },
  onError: message => {
    micError = message
    setMic(false, message)
  },
})

const controller = createController({
  // 앞 대화 문맥은 LLM 키가 있을 때만 분석에 쓰인다. 키가 없으면 마지막 한 문장만 룰로 본다.
  decode: (transcript, mode, context) => decodeNuance(transcript, mode, { ...LLM_OPTIONS, history: context }),
  render: (view: HudView, state: HudState) => {
    renderPreview(view, state)
    renderGlasses(view)
    console.log(
      'NUNCHI_RENDER ' +
        JSON.stringify({ mode: state.mode, notice: state.notice, utterance: state.utterance, ...view }),
    )
  },
})

mountUi({
  onTap: () => void controller.tap(),
  onDoubleTap: () => void controller.doubleTap(),
  onSubmit: text => void controller.submit(text),
  onReset: () => {
    controller.resetContext()
    setStatus('새 대화 시작 · 문맥 비움', 'ok')
  },
  onMic: () => {
    if (speech.listening) speech.stop()
    else speech.start('ko-KR')
  },
})
if (!speech.supported) setMic(false, '이 브라우저는 음성 인식을 지원하지 않아요 (Chrome에서 열어 주세요)', true)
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

function eventTypeOf(envelope?: { eventType?: OsEventTypeList }): OsEventTypeList | null {
  if (!envelope) return null
  // CLICK_EVENT는 0이라 protobuf가 생략한다. envelope가 있을 때만 CLICK으로 본다.
  return envelope.eventType ?? OsEventTypeList.CLICK_EVENT
}

async function startGlasses(b: EvenAppBridge) {
  const first = toCells(buildView(controller.state))
  const containers = ZONES.map(
    zone =>
      new TextContainerProperty({
        xPosition: 0,
        yPosition: zone.y,
        width: 576,
        height: zone.height,
        borderWidth: 0,
        borderColor: 5,
        paddingLength: 3,
        containerID: zone.id,
        containerName: zone.name,
        content: first[zone.key].content,
        textColor: first[zone.key].brightness,
        // 이벤트를 받는 컨테이너는 하나만 둔다.
        isEventCapture: zone.key === 'top' ? 1 : 0,
      }),
  )
  const created = await b.createStartUpPageContainer(
    new CreateStartUpPageContainer({ containerTotalNum: containers.length, textObject: containers }),
  )
  if (created !== 0) {
    // 안경·시뮬레이터 없이 일반 브라우저로 열면 여기로 온다. 미리보기 화면은 그대로 동작한다.
    setStatus('브라우저 미리보기', 'warn')
    console.warn('createStartUpPageContainer returned', created, '— 브라우저 미리보기로 동작')
    return
  }
  for (const zone of ZONES) shown[zone.key] = first[zone.key]
  bridge = b
  renderGlasses(buildView(controller.state))

  // 음성 인식: 템플릿 기본값은 스텁이다. 구현돼 있으면 최종 문장을 엔진에 넘긴다.
  let stt: ReturnType<typeof startSttStream> | null = null
  try {
    let lastFinal = ''
    stt = startSttStream(
      STT_API_KEY,
      ({ finalText }) => {
        const text = finalText.trim()
        if (!text || text === lastFinal) return
        const fresh = text.startsWith(lastFinal) ? text.slice(lastFinal.length).trim() : text
        lastFinal = text
        if (fresh) void controller.submit(fresh)
      },
      err => console.warn('STT error:', err),
    )
    await b.audioControl(true)
  } catch (err) {
    console.warn('STT 미구현 — 탭 데모와 텍스트 입력으로 시연:', (err as Error)?.message ?? err)
  }

  let cleanedUp = false
  function cleanup() {
    if (cleanedUp) return
    cleanedUp = true
    if (stt) {
      b.audioControl(false)
      stt.close()
    }
    unsubscribe()
  }

  // 더블클릭은 템플릿 기본값(종료) 대신 모드 전환으로 쓴다. DOUBLE을 CLICK보다 먼저 확인한다.
  const unsubscribe = b.onEvenHubEvent(event => {
    const pcm = event.audioEvent?.audioPcm
    if (pcm) stt?.sendPcm(pcm)

    const sysType = eventTypeOf(event.sysEvent)
    const textType = eventTypeOf(event.textEvent)

    if (sysType === OsEventTypeList.DOUBLE_CLICK_EVENT || textType === OsEventTypeList.DOUBLE_CLICK_EVENT) {
      void controller.doubleTap()
      return
    }
    if (sysType === OsEventTypeList.CLICK_EVENT || textType === OsEventTypeList.CLICK_EVENT) {
      void controller.tap()
      return
    }
    if (sysType === OsEventTypeList.SYSTEM_EXIT_EVENT || sysType === OsEventTypeList.ABNORMAL_EXIT_EVENT) {
      cleanup()
    }
  })
  window.addEventListener('beforeunload', cleanup)
  setStatus(LLM_ON ? '안경 연결됨 · LLM' : '안경 연결됨 · 룰 폴백', 'ok')
}

const connected = await connectBridge(3000)
if (connected) {
  await startGlasses(connected)
} else {
  setStatus('브라우저 미리보기', 'warn')
}
console.log('NUNCHI_READY')
