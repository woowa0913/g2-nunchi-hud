// HUD 상태 관리: 탭 예시 순환, 위로 밀기 모드 전환, 아래로 밀기 새 대화, 텍스트·음성 입력 디코딩.
// 두 번 탭은 실기기에서 Even 시스템의 '뒤로'라 쓰지 않는다.
// 화면 출력(render)과 디코딩(decode)을 주입받아 SDK 없이도 테스트할 수 있다.

import { GLASSES_HELP } from '../glasses/help'
import { MODE_LABEL, type Mode, type NuanceResult } from '../services/nuanceEngine'

export interface HudView {
  /** 신호 줄: signal · 현재 모드 + 가장 큰 감정 (대화 줄 바로 아래) */
  top: string
  /** 중앙: intent */
  mid: string
  /** 하단: 직접 말할 답변 대안 3가지. 답변마다 예상 호감도 변화를 붙인다 */
  bottom: string
  /** 하단 줄 중 가장 진하게 표시할 줄 번호(0부터). 호감도가 가장 높은 답변이다. 없으면 -1 */
  best: number
  /** 맨 위 한 줄: 상대가 한 말(실시간 대화). 가장 밝게 표시한다 */
  heard: string
}

export interface DemoUtterance {
  mode: Mode
  text: string
}

// 싱글탭 백업 데모 발화 4종 (회사 2, 연애 2)
export const DEMO_UTTERANCES: DemoUtterance[] = [
  { mode: 'WORK', text: '아, 네… 한번 생각해 볼게요.' },
  { mode: 'WORK', text: '와, 참 잘~한다. 대단하시네요.' },
  { mode: 'LOVE', text: '오빠는 참 좋은 사람이에요.' },
  { mode: 'LOVE', text: '나 뭐 달라진 거 없어?' },
]

/** 모드를 바꾼 직후 2초간 보여 주는 알림 */
export function modeNotice(mode: Mode): string {
  return `모드: ${MODE_LABEL[mode]}`
}

export const NOTICE_MS = 2000
/** 문맥으로 기억해 두는 대화 수 */
export const HISTORY_LIMIT = 6

/** 대화 한 줄에 들어가는 폭. 한글·한자 등은 2칸, 영문·숫자는 1칸으로 센다. */
export const HEARD_BUDGET = 44

function textWidth(text: string): number {
  return [...text].reduce((sum, ch) => sum + ((ch.codePointAt(0) ?? 0) > 0x2e7f ? 2 : 1), 0)
}

/** 신호와 모드·감정을 한 줄에 붙인다. 한 줄 폭을 넘으면 두 줄로 나눈다. */
export function joinSignalLine(signal: string, meta: string): string {
  const oneLine = `${signal} · ${meta}`
  return textWidth(oneLine) <= HEARD_BUDGET ? oneLine : `${signal}\n${meta}`
}

/** 답변 한 줄에 들어가는 폭 (한글 2칸·영문 1칸). */
export const REPLY_BUDGET = 50

/** 예상 호감도 변화 꼬리표. 예: (호감도 10% 상승) */
export function likabilityTag(delta: number, compact = false): string {
  const sign = delta > 0 ? '+' : delta < 0 ? '-' : ''
  const abs = Math.abs(delta)
  if (compact) return `(${sign}${abs}%)`
  if (delta > 0) return `(호감도 ${abs}% 상승)`
  if (delta < 0) return `(호감도 ${abs}% 하락)`
  return '(호감도 변화 없음)'
}

/** 번호 + 답변 + 호감도 꼬리표. 한 줄 폭을 넘으면 꼬리표를 짧은 형태로 바꾼다. */
export function replyLine(index: number, text: string, delta: number): string {
  const full = `${index}. ${text} ${likabilityTag(delta)}`
  return textWidth(full) <= REPLY_BUDGET ? full : `${index}. ${text} ${likabilityTag(delta, true)}`
}

/** 호감도가 가장 높은 답변의 번호(0부터). 같으면 앞의 것. 답변이 없으면 -1 */
export function bestReplyIndex(likability: number[]): number {
  let best = -1
  likability.forEach((value, i) => {
    if (best < 0 || value > likability[best]) best = i
  })
  return best
}

/** 상대 말을 한 줄에 맞춘다. 길면 앞을 자르고 가장 최근 부분을 보여 준다. */
export function fitHeard(text: string): string {
  const chars = [...(text ?? '').replace(/\s+/g, ' ').trim()]
  const width = (ch: string) => ((ch.codePointAt(0) ?? 0) > 0x2e7f ? 2 : 1)
  const total = chars.reduce((sum, ch) => sum + width(ch), 0)
  if (total <= HEARD_BUDGET) return chars.join('')
  let used = 1 // 말줄임표 자리
  let i = chars.length
  while (i > 0 && used + width(chars[i - 1]) <= HEARD_BUDGET) {
    used += width(chars[i - 1])
    i--
  }
  return '…' + chars.slice(i).join('').trimStart()
}

export interface HudState {
  mode: Mode
  utterance: string
  /** 말하는 도중의 글자(아직 확정 전). 없으면 빈 문자열 */
  live: string
  /** 지금까지 들은 말(오래된 것부터). 탭 데모는 서로 무관한 문장이라 여기에 쌓지 않는다 */
  history: string[]
  /** 현재 발화보다 앞선 대화. 디코딩할 때 문맥으로 넘긴다 */
  context: string[]
  result: NuanceResult | null
  notice: string | null
  demoIndex: number
}

export interface ControllerDeps {
  render: (view: HudView, state: HudState) => void
  /** context = 현재 발화보다 앞선 대화(오래된 것부터). LLM이 연결됐을 때만 분석에 쓰인다 */
  decode: (transcript: string, mode: Mode, context: string[]) => Promise<NuanceResult>
  setTimer?: (fn: () => void, ms: number) => unknown
  clearTimer?: (id: unknown) => void
}

export function buildView(state: HudState): HudView {
  const { mode, result, notice } = state
  const heard = fitHeard(state.live || state.utterance)
  if (notice) {
    return {
      top: notice,
      mid: mode === 'WORK' ? '회사 눈치 모드' : '연애 눈치 모드',
      bottom: `${GLASSES_HELP.next}\n${GLASSES_HELP.mode}\n${GLASSES_HELP.reset}`,
      best: -1,
      heard,
    }
  }
  if (!result) {
    return {
      top: `Nunchi HUD · [${MODE_LABEL[mode]}]`,
      mid: '상대 말을 기다리는 중',
      bottom: `${GLASSES_HELP.next}\n${GLASSES_HELP.mode}\n${GLASSES_HELP.reset}`,
      best: -1,
      heard,
    }
  }
  return {
    // 숨은 뜻을 못 찾았을 때는 감정 비율이 의미 없다("신호 불명확 · 확신 100%"처럼 모순돼 보임). 모드만 보인다.
    top: joinSignalLine(
      result.signal,
      result.ruleId === 'unclear' ? `[${MODE_LABEL[mode]}]` : `[${MODE_LABEL[mode]}] ${result.emotion} ${result.percent}%`,
    ),
    mid: result.intent,
    bottom: result.replies.map((g, i) => replyLine(i + 1, g, result.likability[i] ?? 0)).join('\n'),
    best: bestReplyIndex(result.likability),
    heard,
  }
}

export function createController(deps: ControllerDeps) {
  const setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms))
  const clearTimer = deps.clearTimer ?? (id => clearTimeout(id as ReturnType<typeof setTimeout>))

  const state: HudState = { mode: 'WORK', utterance: '', live: '', history: [], context: [], result: null, notice: null, demoIndex: -1 }
  let seq = 0
  let noticeTimer: unknown = null

  function paint() {
    deps.render(buildView(state), { ...state })
  }

  function clearNotice() {
    if (noticeTimer !== null) clearTimer(noticeTimer)
    noticeTimer = null
    state.notice = null
  }

  async function decodeCurrent() {
    const mine = ++seq
    if (!state.utterance) {
      state.result = null
      paint()
      return
    }
    const result = await deps.decode(state.utterance, state.mode, state.context)
    if (mine !== seq) return // 더 새로운 요청이 있으면 버린다
    state.result = result
    paint()
  }

  return {
    get state(): HudState {
      return { ...state }
    },
    /** 새 대화를 시작할 때 문맥을 비운다. */
    resetContext() {
      state.history = []
      state.context = []
    },
    start() {
      paint()
    },
    /** 탭: 예시 문장을 순환 실행한다. 발화의 모드로 맞춘다. */
    async tap() {
      clearNotice()
      state.demoIndex = (state.demoIndex + 1) % DEMO_UTTERANCES.length
      const demo = DEMO_UTTERANCES[state.demoIndex]
      state.mode = demo.mode
      state.utterance = demo.text
      state.live = ''
      // 데모 발화는 이어지는 대화가 아니므로 문맥을 비운다.
      state.history = []
      state.context = []
      await decodeCurrent()
    },
    /** 새 대화: 문맥과 화면의 지난 말을 비우고 첫 화면으로 돌아간다. 모드는 그대로 둔다. */
    newConversation() {
      clearNotice()
      ++seq // 진행 중인 디코딩 결과는 버린다
      state.history = []
      state.context = []
      state.utterance = ''
      state.live = ''
      state.result = null
      paint()
    },
    /** 회사 ↔ 연애 전환, 2초간 모드 알림 후 현재 발화를 다시 디코딩한다. */
    async toggleMode() {
      clearNotice()
      state.mode = state.mode === 'WORK' ? 'LOVE' : 'WORK'
      state.notice = modeNotice(state.mode)
      paint()
      const mine = ++seq
      let pending = Boolean(state.utterance)
      noticeTimer = setTimer(() => {
        noticeTimer = null
        // 새 모드로 다시 해석하는 중이면 알림을 남겨 둔다. 지우면 옛 모드 결과가 새 모드 이름으로 잠깐 보인다.
        if (pending && mine === seq) return
        state.notice = null
        paint()
      }, NOTICE_MS)
      if (!pending) {
        state.result = null
        return
      }
      const result = await deps.decode(state.utterance, state.mode, state.context)
      pending = false
      if (mine !== seq) return
      state.result = result
      if (noticeTimer === null) {
        state.notice = null // 알림 시간이 이미 지났으면 결과와 함께 지운다
        paint()
      }
    },
    /** 말하는 도중의 글자를 대화 줄에만 바로 보여 준다. 디코딩은 문장이 확정되면 한다. */
    hear(text: string) {
      state.live = text.trim()
      paint()
    },
    /** 상대 말을 직접 입력(또는 음성 인식 결과)해서 디코딩한다. */
    async submit(text: string) {
      const trimmed = text.trim()
      if (!trimmed) return
      clearNotice()
      state.context = state.history.slice(-HISTORY_LIMIT)
      state.history = [...state.history, trimmed].slice(-(HISTORY_LIMIT + 1))
      state.utterance = trimmed
      state.live = ''
      await decodeCurrent()
    },
  }
}

export type Controller = ReturnType<typeof createController>
