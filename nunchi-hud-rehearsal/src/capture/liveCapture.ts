// 평가용 대화 기록과 실시간 채점 스위치. 개발 서버에서만 불러온다(main.ts). 대화마다 켜야 하고, 대화가 끝나면 꺼진다.
import type { ControllerDeps, HudState } from '../hud/controller'
import type { ScoreStatus } from '../hud/recap'
import type { SpeakerDecision, SpeechMeta } from '../hud/speaker'
import { CAPTURE_PATH, type CaptureHeader, type CaptureRecord } from './format'
import { createLiveScore, type LiveScore } from './liveScore'
import { createRecorder, type Recorder } from './recorder'

const RETRY_MS = 3000
const FINISHED_NOTE = '기록을 마쳤어요 · 맥에서 localhost의 /replay/ 를 열어 보세요'

export interface LiveCaptureDeps {
  /** 대화 중이면(시작 질문 포함) 그 대화의 정보, 아니면 null */
  conversation: () => Omit<CaptureHeader, 'id' | 'startedAt'> | null
  /** 안경에 보일 점수가 바뀌었다 */
  onScore: () => void
  fetchImpl?: typeof fetch
}

export type LiveCapture = ReturnType<typeof createLiveCapture>

export function createLiveCapture({ conversation, onScore, fetchImpl = (...input) => fetch(...input) }: LiveCaptureDeps) {
  let on = false
  let scoring = false
  /** saved = 맥에 저장된 줄. 도중에 채점을 켜면 앞 문장부터 채점한다 */
  let recording: { id: string; recorder: Recorder; saved: CaptureRecord[] } | null = null
  /** 지금 대화나 방금 끝난 대화의 점수. 끝난 뒤에도 남은 채점을 이어 받는다 */
  let score: LiveScore | null = null
  let captureNote = ''
  let refresh = () => {}
  let showScoreNote: (note: string) => void = () => {}

  function show(note: string) {
    captureNote = note
    refresh()
  }

  function setOn(next: boolean) {
    if (!next) {
      dropScore()
      recording?.recorder.stop()
      return finish(recording ? FINISHED_NOTE : '')
    }
    on = true
    show('대화를 시작하면 기록해요. 상대에게 먼저 알려 주세요')
    begin()
  }

  /** 심판은 저장된 기록을 읽으므로 기록도 함께 켠다 */
  function setScoring(next: boolean) {
    scoring = next
    if (!next) return dropScore()
    if (!on) setOn(true)
    else beginScore()
  }

  function begin() {
    const info = conversation()
    if (!on || recording || !info) return
    const header: CaptureHeader = { id: captureId(new Date()), startedAt: new Date().toISOString(), ...info }
    const saved: CaptureRecord[] = []
    const sender = createSender(header.id, fetchImpl, {
      saved: record => {
        saved.push(record)
        show(recording ? '● 기록 중 · 글자만 맥에 저장돼요' : FINISHED_NOTE)
        if (score?.id === header.id) score.saved(record)
      },
      retrying: () => show('저장 안 됨 · 맥 개발 서버에 다시 연결하는 중'),
      rejected: reason => {
        if (recording?.id !== header.id) return
        recording.recorder.stop()
        finish(`기록을 멈췄어요 · ${reason}`)
      },
    })
    recording = { id: header.id, recorder: createRecorder(header, sender), saved }
    beginScore()
  }

  function beginScore() {
    if (!scoring || !recording) return
    showScoreNote('')
    score = createLiveScore(recording.id, fetchImpl, { changed: onScore, failed: reason => showScoreNote(`채점하지 못했어요 · ${reason}`) })
    for (const record of recording.saved) score.saved(record)
    onScore()
  }

  function dropScore() {
    scoring = false
    score = null
    refresh()
    onScore()
  }

  /** 기록기를 멈추지 않고 놓으면, 이미 들은 문장의 늦은 답까지는 남는다 */
  function finish(note: string) {
    recording = null
    on = scoring = false
    show(note)
  }

  return {
    mount(after: Element) {
      const box = document.createElement('div')
      box.innerHTML = `<label><input type="checkbox" id="capture"> 이 대화를 평가용으로 기록(개발용)</label>
        <div id="capture-note" role="status" style="color:#FF6B6B;font-size:13px"></div>
        <label><input type="checkbox" id="live-score"> 눈치 점수도 실시간으로(개발용 · 상대 말과 앞 대화를 채점 AI로 보내요)</label>
        <div id="live-score-note" role="status" style="color:#FF6B6B;font-size:13px"></div>`
      after.insertAdjacentElement('afterend', box)
      const captureInput = box.querySelector<HTMLInputElement>('#capture')!
      const scoreInput = box.querySelector<HTMLInputElement>('#live-score')!
      refresh = () => {
        captureInput.checked = on
        scoreInput.checked = scoring
        box.querySelector('#capture-note')!.textContent = captureNote
      }
      showScoreNote = note => { box.querySelector('#live-score-note')!.textContent = note }
      captureInput.addEventListener('change', () => setOn(captureInput.checked))
      scoreInput.addEventListener('change', () => setScoring(scoreInput.checked))
    },
    setOn,
    setScoring,
    /** 새 대화. 앞 대화의 점수는 버린다 */
    enterChat() {
      score = null
      begin()
      onScore()
    },
    leaveChat() {
      if (recording) finish(FINISHED_NOTE)
    },
    scoreStatus(): ScoreStatus {
      if (score) return score.status()
      return { on: false, value: null, note: '눈치 점수는 폰 화면에서 실시간 채점을 켜면 나와요' }
    },
    heard: (text: string, meta?: SpeechMeta) => { if (text.trim()) recording?.recorder.heard(text, meta) },
    decoding: (decode: ControllerDeps['decode']): ControllerDeps['decode'] => (...input) => (recording ? recording.recorder.decoding(decode) : decode)(...input),
    decided: (decision: SpeakerDecision, newer: number) => recording?.recorder.decided(decision, newer),
    rendered: (state: HudState) => recording?.recorder.rendered(state),
  }
}

/** 순서대로 하나씩 보낸다. 연결이 끊기면 쌓아 두고 다시 보내고, 서버가 거절하면 멈춘다 */
function createSender(id: string, fetchImpl: typeof fetch, on: { saved(record: CaptureRecord): void; retrying(): void; rejected(reason: string): void }) {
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
      on.saved(queue.shift()!)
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
