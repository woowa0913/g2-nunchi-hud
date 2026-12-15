import { drawIcon } from './glasses/icons'
import { drawHud } from './glasses/menuCanvas'
// 폰/브라우저 쪽 화면. 576×288 HUD 미리보기 + 텍스트 입력 + 버튼.
// 시뮬레이터가 안 뜰 때 이 화면이 시연 폴백이 된다.

import { GLASSES_HELP } from './glasses/help'
import type { MicPrefer } from './asr/route'
import type { HudState, HudView } from './hud/controller'

export interface UiHandlers {
  onTap: () => void
  onUp: () => void
  onBack: () => void
  onMode: () => void
  onSubmit: (text: string) => void
  onMic: () => void
  onMicSource: (prefer: MicPrefer) => void
  onReset: () => void
}

let topEl: HTMLDivElement
let midEl: HTMLDivElement
let bottomEl: HTMLDivElement
let hudHeardEl: HTMLDivElement
let statusEl: HTMLDivElement
let heardEl: HTMLDivElement
let micBtn: HTMLButtonElement
let micNoteEl: HTMLDivElement
let micSourceEl: HTMLFieldSetElement
let diagEl: HTMLPreElement

export function mountUi(handlers: UiHandlers) {
  const app = document.querySelector<HTMLDivElement>('#app')!
  app.innerHTML = `
    <main class="panel">
      <header>
        <h1><canvas id="brand" width="64" height="64" aria-hidden="true"></canvas>눈치코치</h1>
        <div id="status" class="status">연결 중…</div>
      </header>
      <section class="hud" aria-live="polite">
        <canvas id="menu-preview"></canvas>
        <div id="hud-heard" class="zone zone-heard"></div>
        <div id="hud-top" class="zone zone-top"></div>
        <div id="hud-mid" class="zone zone-mid"></div>
        <div id="hud-bottom" class="zone zone-bottom"></div>
      </section>
      <div id="heard" class="heard"></div>
      <form id="say">
        <input id="say-input" type="text" autocomplete="off" placeholder="상대가 한 말을 입력하세요" />
        <button type="submit">디코딩</button>
      </form>
      <div class="mic">
        <button id="btn-mic" type="button">마이크 듣기 시작</button>
        <div id="mic-note" class="mic-note"></div>
        <fieldset id="mic-source" class="mic-source" hidden>
          <label hidden><input type="radio" name="mic-source" value="mac" /> 맥 마이크(시뮬레이터)</label>
          <label><input type="radio" name="mic-source" value="glasses" checked /> 안경 마이크</label>
          <label><input type="radio" name="mic-source" value="phone" /> 폰 마이크</label>
        </fieldset>
      </div>
      <pre id="mic-diag" class="mic-diag" aria-label="마이크 진단"></pre>
      <div class="buttons">
        <button id="btn-up" type="button">위로 밀기</button>
        <button id="btn-mode" type="button">아래로 밀기</button>
        <button id="btn-tap" type="button">탭</button>
        <button id="btn-back" type="button">두 번 탭</button>
        <button id="btn-reset" type="button">새 대화<small>대화 기록 비움</small></button>
      </div>
      <label><input type="checkbox" id="demo-mode"> 회사·연애 진입 시 맥 음성 데모 실행</label>
      <p class="help">안경 조작 · ${GLASSES_HELP.menu} · ${GLASSES_HELP.next} · ${GLASSES_HELP.mic} · ${GLASSES_HELP.back} · ${GLASSES_HELP.exit}</p>
    </main>
  `
  drawIcon(app.querySelector<HTMLCanvasElement>('#brand')!.getContext('2d')!, 'brand', 0, 0, 64, '#69e990')
  topEl = app.querySelector('#hud-top')!
  midEl = app.querySelector('#hud-mid')!
  bottomEl = app.querySelector('#hud-bottom')!
  hudHeardEl = app.querySelector('#hud-heard')!
  micBtn = app.querySelector('#btn-mic')!
  micNoteEl = app.querySelector('#mic-note')!
  micBtn.addEventListener('click', handlers.onMic)
  micSourceEl = app.querySelector('#mic-source')!
  diagEl = app.querySelector('#mic-diag')!
  micSourceEl.addEventListener('change', e => {
    const value = (e.target as HTMLInputElement).value
    if (value === 'glasses' || value === 'phone' || value === 'mac') handlers.onMicSource(value)
  })
  statusEl = app.querySelector('#status')!
  heardEl = app.querySelector('#heard')!

  const input = app.querySelector<HTMLInputElement>('#say-input')!
  app.querySelector<HTMLFormElement>('#say')!.addEventListener('submit', e => {
    e.preventDefault()
    handlers.onSubmit(input.value)
    input.value = ''
  })
  app.querySelector('#btn-tap')!.addEventListener('click', handlers.onTap)
  app.querySelector('#btn-up')!.addEventListener('click', handlers.onUp)
  app.querySelector('#btn-back')!.addEventListener('click', handlers.onBack)
  app.querySelector('#btn-mode')!.addEventListener('click', handlers.onMode)
  app.querySelector('#btn-reset')!.addEventListener('click', handlers.onReset)
  injectStyles()
}

export function setStatus(text: string, kind: 'ok' | 'warn' = 'ok') {
  if (!statusEl) return
  statusEl.textContent = text
  statusEl.className = `status status-${kind}`
}

export function setMic(listening: boolean, note: string, disabled = false) {
  if (!micBtn) return
  micBtn.textContent = listening ? '마이크 듣기 중지' : '마이크 듣기 시작'
  micBtn.classList.toggle('on', listening)
  micBtn.disabled = disabled
  micNoteEl.textContent = note
}

/** Even 앱(브리지 있음)에서만 소리 출처를 고르게 한다. 안경 화면이 없으면 폰 마이크만.
 *  mac = G2 Simulator 로컬 모드에서만 보이는 맥 마이크(받아쓰기 대용). current = 지금 고른 출처 */
export function setMicSourceVisible(visible: boolean, glasses: boolean, mac = false, current: MicPrefer = 'glasses') {
  if (!micSourceEl) return
  micSourceEl.hidden = !visible
  const input = (v: MicPrefer) => micSourceEl.querySelector<HTMLInputElement>(`input[value="${v}"]`)!
  input('mac').parentElement!.hidden = !mac
  input('glasses').disabled = !glasses
  const pick: MicPrefer = !glasses && current === 'glasses' ? 'phone' : current
  input(pick).checked = true
}

export function setDiag(text: string) {
  if (diagEl && diagEl.textContent !== text) diagEl.textContent = text
}

export function renderPreview(view: HudView, state: HudState) {
  if (!topEl) return
  topEl.parentElement!.classList.toggle('menu', !!view.menu || !!view.conversation)
  if (view.menu || view.conversation) drawHud(document.querySelector<HTMLCanvasElement>('#menu-preview')!, view, true)
  for (const id of ['btn-reset','btn-mic','say-input']) {
    document.querySelector<HTMLButtonElement>('#' + id)!.disabled = !!view.menu
  }
  topEl.textContent = view.top
  midEl.textContent = view.mid
  // 답변을 한 줄씩 그리고, 호감도가 가장 높은 줄만 진하게 표시한다.
  bottomEl.replaceChildren(
    ...view.bottom.split('\n').map((line, i) => {
      const el = document.createElement('div')
      el.textContent = line
      if (i === view.best) el.className = 'best'
      return el
    }),
  )
  hudHeardEl.textContent = view.heard
  if (view.menu) { heardEl.textContent = ''; return }
  const r = state.result
  const source = !r
    ? ''
    : r.source === 'llm'
      ? `LLM · 앞 대화 ${r.contextTurns}개 반영`
      : '룰 폴백 · 문맥 미반영 (AI 연결 필요)'
  heardEl.textContent = state.utterance ? `들은 말: ${state.utterance}${source ? ` · ${source}` : ''}` : ''
}

function injectStyles() {
  const css = `
    :root { color-scheme: dark; }
    html, body { margin: 0; height: 100%; background: #232323; color: #E5E5E5;
      font: 16px/1.4 -apple-system, BlinkMacSystemFont, 'Apple SD Gothic Neo', 'Helvetica Neue', system-ui, sans-serif;
      touch-action: manipulation; -webkit-text-size-adjust: 100%; overscroll-behavior: none; }
    #app { display: flex; min-height: 100%; }
    .panel { display: flex; flex-direction: column; gap: 14px; width: 100%; max-width: 640px;
      margin: 0 auto; padding: 24px; box-sizing: border-box; }
    header { display: flex; align-items: center; justify-content: space-between; }
    #brand { width: 28px; height: 28px; }
    h1 { display: flex; align-items: center; gap: 9px; font-size: 18px; font-weight: 600; margin: 0; }
    .status { font-size: 12px; padding: 4px 10px; border-radius: 999px; border: 1px solid #3E3E3E; color: #A7A7A7; }
    .status-ok { color: #3CFA44; border-color: #3CFA44; }
    .status-warn { color: #FFB020; border-color: #FFB020; }
    .hud { position: relative; width: 576px; max-width: 100%; aspect-ratio: 2 / 1; align-self: center;
      background: #000; border: 1px solid #3E3E3E; border-radius: 8px; overflow: hidden;
      color: #3CFA44; container-type: inline-size; }
    /* 글자 크기를 HUD 폭에 비례시켜 창이 좁아도 영역이 겹치지 않게 한다 (576px 기준 22px = 3.82cqw). */
    .zone { position: absolute; left: 0; right: 0; padding: 0.7cqw 1.4cqw; box-sizing: border-box;
      white-space: pre-wrap; overflow: hidden; font-size: 3.82cqw; line-height: 1.25; }
    /* 상대 말만 가장 진하게, 나머지 세 줄은 신호 줄과 같은 크기·진하기(작고 흐리게). */
    .zone { font-size: 3.3cqw; font-weight: 400; opacity: 0.55; }
    .zone-heard { top: 0; height: 13.9%; display: flex; align-items: center; white-space: nowrap;
      border-bottom: 1px dashed #1f5a22; opacity: 1; font-weight: 800; font-size: 4.3cqw; }
    .zone-top { top: 15.3%; height: 20.8%; }
    .zone-mid { top: 36.8%; height: 13.2%; display: flex; align-items: center; }
    .zone-bottom { top: 50.7%; height: 35.4%; opacity: 1; }
    .zone-bottom > div { opacity: 0.55; }
    .zone-bottom > div.best { opacity: 1; font-weight: 800; }
    #menu-preview, .menu .zone { display: none; }
    .menu #menu-preview { display: block; width: 100%; }
    .heard { min-height: 20px; font-size: 13px; color: #A7A7A7; }
    form { display: flex; gap: 8px; }
    input { flex: 1; min-width: 0; padding: 10px 12px; border-radius: 8px; border: 1px solid #3E3E3E;
      background: #2E2E2E; color: #E5E5E5; font-size: 16px; }
    button { padding: 10px 14px; border-radius: 8px; border: 1px solid #3E3E3E; background: #2E2E2E;
      color: #E5E5E5; font-size: 14px; cursor: pointer; }
    button:hover { border-color: #7B7B7B; }
    .mic { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
    .mic button.on { color: #3CFA44; border-color: #3CFA44; }
    .mic button:disabled { opacity: 0.5; cursor: default; }
    .mic-note { font-size: 13px; color: #A7A7A7; }
    .mic-source { display: flex; gap: 12px; border: 0; padding: 0; margin: 0; font-size: 13px; }
    .mic-diag { margin: 0; padding: 8px 10px; border: 1px dashed #3E3E3E; border-radius: 8px;
      font: 12px/1.5 ui-monospace, Menlo, monospace; color: #A7A7A7; white-space: pre-wrap; }
    .mic-diag:empty { display: none; }
    .buttons { display: flex; gap: 8px; }
    .buttons button { flex: 1; display: flex; flex-direction: column; align-items: center; gap: 2px; }
    .buttons small { font-size: 11px; color: #A7A7A7; }
    .help { margin: 0; font-size: 12px; color: #7B7B7B; }
  `
  const style = document.createElement('style')
  style.textContent = css
  document.head.appendChild(style)
}
