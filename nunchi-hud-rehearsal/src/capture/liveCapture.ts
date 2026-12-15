// 평가용 대화 기록 스위치. 개발 서버에서만 불러온다(main.ts). 대화마다 켜야 하고, 대화가 끝나면 꺼진다.
import type { ControllerDeps, HudState } from '../hud/controller'
import type { SpeakerDecision, SpeechMeta } from '../hud/speaker'
import { CAPTURE_PATH, type CaptureHeader, type CaptureRecord } from './format'
import { createRecorder, type Recorder } from './recorder'

const RETRY_MS = 3000
const FINISHED_NOTE = '기록을 마쳤어요 · 맥에서 localhost의 /replay/ 를 열어 보세요'

export interface LiveCaptureDeps {
  /** 지금 대화 화면이면 그 대화의 정보, 모드 선택 화면이면 null */
  conversation: () => Omit<CaptureHeader, 'id' | 'startedAt'> | null
  fetchImpl?: typeof fetch
}

export type LiveCapture = ReturnType<typeof createLiveCapture>

export function createLiveCapture({ conversation, fetchImpl = (...input) => fetch(...input) }: LiveCaptureDeps) {
  let on = false
  let recorder: Recorder | null = null
  let show: (on: boolean, note: string) => void = () => {}

  function setOn(next: boolean) {
    on = next
    if (!next) return finish(recorder ? FINISHED_NOTE : '')
    show(true, '대화를 시작하면 기록해요. 상대에게 먼저 알려 주세요')
    begin()
  }

  function begin() {
    const info = conversation()
    if (!on || recorder || !info) return
    const header: CaptureHeader = { id: captureId(new Date()), startedAt: new Date().toISOString(), ...info }
    const sender = createSender(header.id, fetchImpl, {
      saved: () => (recorder ? show(true, '● 기록 중 · 글자만 맥에 저장돼요') : show(false, FINISHED_NOTE)),
      retrying: () => show(on, '저장 안 됨 · 맥 개발 서버에 다시 연결하는 중'),
      rejected: reason => finish(`기록을 멈췄어요 · ${reason}`),
    })
    recorder = createRecorder(header, sender)
  }

  function finish(note: string) {
    recorder?.stop()
    recorder = null
    on = false
    show(false, note)
  }

  return {
    mount(after: Element) {
      const box = document.createElement('div')
      box.innerHTML = '<label><input type="checkbox" id="capture"> 이 대화를 평가용으로 기록(개발용)</label><div id="capture-note" role="status" style="color:#FF6B6B;font-size:13px"></div>'
      after.insertAdjacentElement('afterend', box)
      const input = box.querySelector<HTMLInputElement>('#capture')!
      const noteElement = box.querySelector<HTMLDivElement>('#capture-note')!
      show = (checked, note) => {
        input.checked = checked
        noteElement.textContent = note
      }
      input.addEventListener('change', () => setOn(input.checked))
    },
    setOn,
    enterChat: begin,
    leaveChat() {
      if (recorder) finish(FINISHED_NOTE)
    },
    heard: (text: string, meta?: SpeechMeta) => { if (text.trim()) recorder?.heard(text, meta) },
    decoding: (decode: ControllerDeps['decode']): ControllerDeps['decode'] => (...input) => (recorder ? recorder.decoding(decode) : decode)(...input),
    decided: (decision: SpeakerDecision, newer: number) => recorder?.decided(decision, newer),
    rendered: (state: HudState) => recorder?.rendered(state),
  }
}

/** 순서대로 하나씩 보낸다. 연결이 끊기면 쌓아 두고 다시 보내고, 서버가 거절하면 멈춘다 */
function createSender(id: string, fetchImpl: typeof fetch, on: { saved(): void; retrying(): void; rejected(reason: string): void }) {
  const queue: CaptureRecord[] = []
  let busy = false

  async function drain() {
    if (busy) return
    busy = true
    while (queue.length) {
      let response: Response
      try {
        response = await fetchImpl(`${CAPTURE_PATH}/${id}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(queue[0]) })
      } catch {
        on.retrying()
        await new Promise(resolve => setTimeout(resolve, RETRY_MS))
        continue
      }
      if (!response.ok) {
        queue.length = 0
        on.rejected(await response.text())
        break
      }
      queue.shift()
      on.saved()
    }
    busy = false
  }

  return (record: CaptureRecord) => {
    queue.push(record)
    void drain()
  }
}

function captureId(at: Date): string {
  return `${at.toISOString().replace(/\D/g, '').slice(0, 14)}-${Math.random().toString(36).slice(2, 8).padEnd(6, '0')}`
}
