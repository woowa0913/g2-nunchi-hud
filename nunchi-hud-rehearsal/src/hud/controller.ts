// HUD 상태 관리: 탭 예시 순환, 위로 밀기 모드 전환, 아래로 밀기 새 대화, 텍스트·음성 입력 디코딩.
// 두 번 탭은 실기기에서 Even 시스템의 '뒤로'라 쓰지 않는다.
// 화면 출력(render)과 디코딩(decode)을 주입받아 SDK 없이도 테스트할 수 있다.

import { GLASSES_HELP } from '../glasses/help'
import { MODE_LABEL, contextLimit, type ContextTurn, type Mode, type NuanceResult } from '../services/nuanceEngine'
import { DEFAULT_CALIB, SPEAKER_LABEL, classifyByLevel, decideSpeaker, matchReply, type LevelCalib, type Speaker, type SpeakerDecision, type SpeechMeta } from './speaker'
import { STYLE_MATCH, createWorkCoach, rollingWindow, type WorkCoach, type WorkCtx } from './workCoach'

export interface HudView {
  menu?: boolean
  menuIcons?: Mode[]
  parentIcon?: Mode
  conversation?: import('./conversation').Conversation
  /** 대화가 끝난 뒤의 요약 숫자. 있으면 안내는 bottom에 둔다 */
  recap?: import('./recap').RecapFigure[]
  /** 요약 숫자 아래 한 줄 설명 */
  recapNote?: string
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

// 싱글탭 백업 데모 발화. 모드마다 2종
export const DEMO_UTTERANCES: DemoUtterance[] = [
  { mode: 'WORK', text: '아, 네… 한번 생각해 볼게요.' },
  { mode: 'WORK', text: '와, 참 잘~한다. 대단하시네요.' },
  { mode: 'LOVE', text: '오빠는 참 좋은 사람이에요.' },
  { mode: 'LOVE', text: '나 뭐 달라진 거 없어?' },
  { mode: 'BLIND_DATE', text: '정말 좋은 분 같아요.' },
  { mode: 'BLIND_DATE', text: '다음엔 제가 살게요.' },
  { mode: 'COUPLE', text: '아니야, 괜찮아. 신경 쓰지 마.' },
  { mode: 'COUPLE', text: '미안하면 다야?' },
]

/** 모드를 바꾼 직후 2초간 보여 주는 알림 */
export function modeNotice(mode: Mode): string {
  return `모드: ${MODE_LABEL[mode]}`
}

export const NOTICE_MS = 2000
/** 문맥으로 기억해 두는 대화 수(회사 모드는 7, contextLimit) */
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
  liveWho?: Speaker
  live: string
  /** 지금까지 들은 말과 화자(오래된 것부터). 탭 데모는 서로 무관한 문장이라 여기에 쌓지 않는다 */
  history: ContextTurn[]
  /** 현재 발화보다 앞선 대화. 디코딩할 때 문맥으로 넘긴다 */
  context: ContextTurn[]
  result: NuanceResult | null
  notice: string | null
  demoIndex: number
  /** 착용자가 소리 내어 고른 추천 줄(0부터). 없으면 -1 */
  selected?: number
  /** 마지막으로 들은 말의 화자. 상대가 아니면 대화 줄 앞에 '나:'·'?:'를 붙인다 */
  heardWho?: Speaker | null
  /** 마지막으로 들은 말(화자 무관). utterance는 마지막 '상대' 말이라 모드 전환 때 다시 해석하는 대상이다 */
  heardText?: string
  /** 화자가 애매해 추천을 바꾸지 않았을 때 알림 */
  speakerNote?: string | null
  /** 데모 모드(맥 스피커 대화) */
  variant?: string
  demo?: boolean
  /** 문장을 받아 AI가 해석하는 중(첫 답이 오기 전) */
  analyzing?: boolean
  /** 회사 모드: 상단 가운데 작은 표시(상대 · 자리 · 답변 유형) */
  badge?: string
}

/** 화면에 붙는 모드 표시. 예: [회사], [연애 데모] */
export function modeTag(state: Pick<HudState, 'mode' | 'demo' | 'variant'>): string {
  return `[${MODE_LABEL[state.mode]}${state.variant ? " · " + state.variant : ""}${state.demo ? ' 데모' : ''}]`
}

export interface DecodeExtra {
  /** 음량으로 본 잠정 화자 */
  hint: Speaker | null
  gapMs: number | null
  /** 직전에 안경에 보여 준 추천 답(착용자가 읽을 수 있는 문장). LLM 화자 판단에 쓴다 */
  shownReplies?: string[]
  /** 빠른 1단계 답이 먼저 오면 부른다(중계 2단계) */
  onEarly?: (r: NuanceResult) => void
  /** 회사 모드 상대·자리·답변 유형·메모(다른 모드는 없음) */
  ctx?: WorkCtx
}

export interface ControllerDeps {
  render: (view: HudView, state: HudState) => void
  /** context = 현재 발화보다 앞선 대화(오래된 것부터). LLM이 연결됐을 때만 분석에 쓰인다 */
  decode: (transcript: string, mode: Mode, context: ContextTurn[], extra?: DecodeExtra) => Promise<NuanceResult>
  /** 문장마다 화자를 정할 때 한 번. 답이 뜨지 않는 상대 말도 부른다. newer = 그 말 뒤에 확정된 문장 수 */
  onSpeaker?: (decision: SpeakerDecision, newer: number) => void
  /** 상대 말의 첫 답을 띄울 때. newer = 그 말 뒤에 확정된 문장 수 */
  onAnswer?: (newer: number) => void
  /**
   * 'full'(기본): 추천 일치 → AI → 음량. 'replyOnly': 추천 일치만 내 말, 나머지는 상대(데모 모드 —
   * 맥 스피커 한 곳에서 두 역할이 나와 음량 차이가 없고, AI가 상대 대사를 내 말로 볼 수 있다)
   */
  speakerPolicy?: () => 'full' | 'replyOnly'
  /** 음량 문턱(실기기 보정값, 폰 화면에서 바꿀 수 있어 매번 읽는다). 없으면 기본값 */
  calib?: () => LevelCalib
  setTimer?: (fn: () => void, ms: number) => unknown
  clearTimer?: (id: unknown) => void
}

export const UNSURE_NOTE = '누가 말했는지 애매해요'
export const ANALYZING_NOTE = 'AI 분석 중…'
export const AI_FAILED_NOTE = 'AI 응답 없음'

export function buildView(state: HudState): HudView {
  const { mode, result, notice } = state
  const who = state.heardWho && state.heardWho !== 'other' ? `${SPEAKER_LABEL[state.heardWho]}: ` : ''
  const heard = fitHeard(state.live || (state.heardText ? who + state.heardText : state.utterance))
  const selected = state.selected ?? -1
  if (notice) {
    return {
      top: notice,
      mid: `${MODE_LABEL[mode]} 눈치 모드`,
      bottom: `${GLASSES_HELP.next}\n${GLASSES_HELP.mic}\n${GLASSES_HELP.back}`,
      best: -1,
      heard,
    }
  }
  if (!result) {
    return {
      top: state.analyzing ? joinSignalLine(ANALYZING_NOTE, modeTag(state)) : state.speakerNote ? joinSignalLine(state.speakerNote, modeTag(state)) : `눈치코치 · ${modeTag(state)}`,
      mid: state.analyzing ? '속뜻을 읽는 중' : '상대 말을 기다리는 중',
      bottom: `${state.demo ? GLASSES_HELP.demo : GLASSES_HELP.next}\n${GLASSES_HELP.mic}\n${GLASSES_HELP.back}`,
      best: -1,
      heard,
    }
  }
  return {
    // 숨은 뜻을 못 찾았을 때는 감정 비율이 의미 없다("신호 불명확 · 확신 100%"처럼 모순돼 보임). 모드만 보인다.
    // 새 문장을 해석하는 동안은 직전 추천을 남겨 두고 신호 줄만 '분석 중'으로 바꾼다(내 말이면 추천이 그대로 맞으므로)
    top: state.analyzing
      ? joinSignalLine(ANALYZING_NOTE, modeTag(state))
      : joinSignalLine(
          state.speakerNote ?? (result.aiFailed ? `${AI_FAILED_NOTE} · ${result.signal}` : result.signal),
          result.ruleId === 'unclear' || state.speakerNote || result.aiFailed ? modeTag(state) : `${modeTag(state)} ${result.emotion} ${result.percent}%`,
        ),
    mid: result.intent,
    // 착용자가 고른 줄은 앞에 '>'를 붙이고 가장 밝게 한다
    bottom: result.replies.map((g, i) => (i === selected ? '>' : '') + replyLine(i + 1, g, result.likability[i] ?? 0)).join('\n'),
    best: selected >= 0 ? selected : bestReplyIndex(result.likability),
    heard,
  }
}

/** 들은 문장 하나. 해석이 끝날 때까지 들고 다닌다 */
interface Utterance {
  text: string
  turn: ContextTurn
  context: ContextTurn[]
  /** 문장 번호(seq) */
  mine: number
}

interface Answer {
  to: Utterance
  result: NuanceResult
}

export function createController(deps: ControllerDeps) {
  const setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms))
  const clearTimer = deps.clearTimer ?? (id => clearTimeout(id as ReturnType<typeof setTimeout>))

  const state: HudState = { mode: 'WORK', utterance: '', live: '', history: [], context: [], result: null, notice: null, demoIndex: -1, selected: -1, heardWho: null, heardText: '', speakerNote: null }
  /** 새 해석·새 대화·데모 때 화자 표시를 지운다 */
  function clearSpeaker() {
    state.analyzing = false
    state.selected = -1
    state.heardWho = null
    state.heardText = ''
    state.speakerNote = null
  }
  let seq = 0
  /** 이 번호까지의 문장은 지난 대화나 탭 예시 앞의 말이다 */
  let droppedUpTo = 0
  /** 화면의 추천이 답하는 문장. 탭 예시·새 대화면 null */
  let answered: Utterance | null = null
  /** 다듬은 답으로 바뀌기 전의 빠른 답. 착용자가 이미 읽기 시작했을 수 있다 */
  let quick: NuanceResult | null = null
  /** 뒤에 온 말이 상대 말인지 아직 몰라 띄우지 않은 답 */
  let held: Answer | null = null
  function clearAnswers() {
    dropPending()
    quick = null
  }
  /** 진행 중인 해석만 버린다. 착용자가 읽고 있을 수 있는 빠른 답은 남긴다 */
  function dropPending() {
    droppedUpTo = ++seq
    answered = held = null
  }
  let noticeTimer: unknown = null
  /** 회사 모드 코치(상대·자리·답변 유형). 다른 모드는 null이라 예전과 같다 */
  let coach: WorkCoach | null = null
  function resetCoach() {
    coach = state.mode === 'WORK' ? createWorkCoach() : null
  }
  /** 착용자가 말한 답의 유형을 센다: 추천 일치 줄, 아니면 충분히 비슷한 추천 */
  function countPick(text: string, replyIndex: number | undefined) {
    if (!coach || !state.result) return
    const match = replyIndex === undefined ? matchShown(text, STYLE_MATCH) : { index: replyIndex, result: state.result }
    if (match) coach.pick(coach.stylesFor(match.result.styles)[match.index])
  }
  /** 지금 떠 있는 추천과 그 앞의 빠른 답 중 들은 말과 가장 비슷한 줄 */
  function matchShown(text: string, threshold?: number) {
    let best: { index: number; score: number; result: NuanceResult } | null = null
    for (const result of [state.result, quick]) {
      const match = result && matchReply(text, shownReplies(result), threshold)
      if (match && (!best || match.score > best.score)) best = { ...match, result }
    }
    return best
  }

  function paint() {
    state.badge = coach?.badge()
    deps.render(buildView(state), { ...state })
  }

  function clearNotice() {
    if (noticeTimer !== null) clearTimer(noticeTimer)
    noticeTimer = null
    state.notice = null
  }

  async function decodeCurrent() {
    clearAnswers()
    const mine = seq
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
      resetCoach()
    },
    /** 회사 모드 시작 질문의 답(null = 건너뛰기) */
    choose(kind: 'partner' | 'place', value: string | null) {
      coach?.choose(kind, value)
      paint()
    },
    get coach(): WorkCoach | null {
      return coach
    },
    start() {
      paint()
    },
    /** 탭: 예시 문장을 순환 실행한다. 발화의 모드로 맞춘다. */
    async tap() {
      clearNotice()
      // 지금 모드의 예시만 돈다(탭으로 모드가 바뀌지 않게)
      const pool = DEMO_UTTERANCES.filter(d => d.mode === state.mode)
      if (!pool.length) return
      state.demoIndex = (state.demoIndex + 1) % pool.length
      const demo = pool[state.demoIndex]
      state.utterance = demo.text
      state.live = ''
      clearSpeaker()
      // 데모 발화는 이어지는 대화가 아니므로 문맥을 비운다.
      state.history = []
      state.context = []
      resetCoach()
      await decodeCurrent()
    },
    /** 모드 선택 화면에서 고른 모드로 새 대화를 시작한다 */
    enter(mode: Mode, demo: boolean, variant?: string) {
      state.variant = variant
      clearNotice()
      clearAnswers()
      state.mode = mode
      state.demo = demo
      state.history = []
      state.context = []
      resetCoach()
      state.utterance = ''
      state.live = ''
      state.result = null
      clearSpeaker()
      paint()
    },
    /** 새 대화: 문맥과 화면의 지난 말을 비우고 첫 화면으로 돌아간다. 모드는 그대로 둔다. */
    newConversation() {
      clearNotice()
      clearAnswers()
      state.history = []
      state.context = []
      resetCoach()
      state.utterance = ''
      state.live = ''
      state.result = null
      clearSpeaker()
      paint()
    },
    /** 회사 ↔ 연애 전환, 2초간 모드 알림 후 현재 발화를 다시 디코딩한다. */
    async toggleMode() {
      clearNotice()
      state.mode = state.mode === 'WORK' ? 'LOVE' : 'WORK'
      resetCoach()
      state.notice = modeNotice(state.mode)
      paint()
      clearAnswers()
      const mine = seq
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
    hear(text: string, who?: Speaker) {
      if (who === 'me') {
        dropPending()
        state.analyzing = false
      }
      state.liveWho = who
      state.live = text.trim()
      paint()
    },
    /**
     * 들은 말(음성 인식 결과 또는 직접 입력). 화자를 정해 상대 말이면 해석하고,
     * 내 말이면 기록만(추천 답을 읽었으면 그 줄을 '선택함'), 애매하면 추천을 바꾸지 않는다.
     * meta = 덩어리 음량·쉼(안경·폰 SDK 마이크만). 직접 입력·웹 음성은 없음 → 추천 일치가 아니면 상대 말.
     */
    async submit(text: string, meta?: SpeechMeta) {
      const trimmed = text.trim()
      if (!trimmed) return
      clearNotice()
      state.live = ''
      const sdk = meta?.glassesRole
      if (sdk || meta?.transcriptOnly) dropPending()
      // 안경이 상대 말로 가렸거나 화자를 모른 채 받아쓰기만 한 글은 추천과 비슷해도 읽은 것으로 보지 않는다
      const replyMatch = sdk === 'me' || (!sdk && !meta?.transcriptOnly) ? matchShown(trimmed) : null
      const replyOnly = deps.speakerPolicy?.() === 'replyOnly'
      const level = sdk ?? (replyOnly ? null : classifyByLevel(meta, deps.calib?.() ?? DEFAULT_CALIB))
      const turn: ContextTurn = { who: replyMatch ? 'me' : (level ?? 'other'), text: trimmed }
      const limit = contextLimit(state.mode)
      const context = rollingWindow(state.history, limit)
      state.history = rollingWindow([...state.history, turn], limit + 1)
      const heard: Utterance = { text: trimmed, turn, context, mine: ++seq }
      if (replyMatch) {
        // 빠른 답을 읽었으면 그 답을 다시 띄워 읽은 줄을 표시한다
        const replaced = replyMatch.result === quick
        if (replaced) {
          state.result = quick
          quick = null
        }
        return settle(heard, { ...decideSpeaker({ replyMatch, level }), ...(replaced ? { quick: true } : {}) }, null)
      }
      if (meta?.transcriptOnly && sdk !== 'me') {
        turn.who = sdk ?? 'unsure'
        state.heardWho = turn.who
        state.heardText = trimmed
        state.analyzing = false
        paint()
        return
      }
      if (sdk === 'me') return settle(heard, { speaker: sdk, by: 'glasses' }, null)
      state.analyzing = true
      paint()
      let settled = false
      const decide = (result: NuanceResult) => {
        if (sdk) return { speaker: sdk, by: 'glasses' } as const
        const llm = result.source === 'llm' && !replyOnly ? (result.speaker ?? null) : null
        return decideSpeaker({ replyMatch: null, level, llm, firstTurn: context.length === 0 })
      }
      // 빠른 답이 먼저 오면 그것으로 화자를 정하고 바로 띄운다. 다듬은 답은 상대 말일 때만 추천을 바꾼다
      const onEarly = (early: NuanceResult) => {
        if (dropped(heard) || settled) return
        settled = true
        settle(heard, decide(early), early)
      }
      const ctx = coach?.request()
      const result = await deps.decode(trimmed, state.mode, context, { hint: level, gapMs: meta?.gapMs ?? null, shownReplies: shownReplies(state.result), onEarly, ...(ctx ? { ctx } : {}) })
      if (dropped(heard)) return
      if (heard.mine === seq) coach?.absorb(result.work)
      if (!settled) return settle(heard, decide(result), result)
      if (!result.aiFailed) refine(heard, result)
    },
  }

  /** 화자가 정해졌다. 뒤에 다른 말이 이미 들어왔으면 화면의 '마지막 말'은 건드리지 않는다 */
  function settle(heard: Utterance, decision: SpeakerDecision, result: NuanceResult | null) {
    const { text, turn, mine } = heard
    const latest = mine === seq
    turn.who = decision.speaker
    deps.onSpeaker?.(decision, seq - mine)
    if (latest) {
      state.analyzing = false
      state.heardWho = decision.speaker
      state.heardText = text
      state.speakerNote = decision.speaker === 'unsure' ? UNSURE_NOTE : null
    }
    if (decision.speaker === 'other' && result) answer({ to: heard, result })
    else if (latest && decision.speaker === 'me') {
      // 내 말은 기록만. 추천 답을 읽었으면 그 줄을 표시한다(회사 모드는 그 답의 유형을 센다)
      countPick(text, decision.replyIndex)
      if (decision.replyIndex !== undefined) state.selected = decision.replyIndex
    }
    if (decision.speaker !== 'other' && held) answer(held)
    paint()
  }

  /** 상대 말의 답을 띄운다. 뒤에 온 말도 상대 말로 보이면 그 화자가 정해질 때까지 미룬다 */
  function answer(next: Answer) {
    const { to, result } = next
    if (overtaken(to)) {
      if (!held || held.to.mine <= to.mine) held = next
      return
    }
    held = null
    deps.onAnswer?.(seq - to.mine)
    coach?.otherTurn()
    state.context = to.context
    state.utterance = to.text
    state.result = result
    state.selected = -1
    answered = to
    quick = null
  }

  /** 빠른 답을 다듬은 답으로 바꾼다. 착용자가 이미 추천을 말했으면 그대로 둔다 */
  function refine(to: Utterance, result: NuanceResult) {
    if (held?.to === to) held = { ...held, result }
    if (answered !== to || overtaken(to) || (state.selected ?? -1) >= 0) return
    quick = state.result
    state.result = result
    paint()
  }

  function dropped({ mine }: Utterance): boolean {
    return mine <= droppedUpTo
  }

  function overtaken({ turn }: Utterance): boolean {
    return state.history.slice(state.history.indexOf(turn) + 1).some(later => later.who === 'other')
  }
}

/** 안경에 보이는 추천 문장 */
function shownReplies(result: NuanceResult | null): string[] {
  const suggestion = result?.suggestion
  if (suggestion?.kind === 'choices') return suggestion.items
  return suggestion ? [suggestion.text] : result?.replies ?? []
}

export type Controller = ReturnType<typeof createController>
