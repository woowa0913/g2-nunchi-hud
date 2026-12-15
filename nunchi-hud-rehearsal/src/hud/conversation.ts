import { MODE_LABEL, type Mode, type ContextTurn, type NuanceResult } from '../services/nuanceEngine'
import { AI_FAILED_NOTE, ANALYZING_NOTE, bestReplyIndex, type HudState, type HudView } from './controller'

export type Suggestion =
  | { kind: 'message'; text: string; reason?: string }
  | { kind: 'choices'; items: string[]; reasons?: readonly string[]; preferred?: number; reason?: string }

export interface Conversation {
  drawTranscript?: (g: CanvasRenderingContext2D, green: boolean) => void
  align?: 'split' | 'left'
  /** 'chat': 여러 줄 대화 기록(회사 모드). 없으면 최근 두 줄 */
  layout?: 'chat'
  mode: Mode
  title: string
  status: string
  turns: ContextTurn[]
  suggestion?: Suggestion
  page: number
  selected?: number
  /** 상단 가운데 작은 표시(눈치 점수, 회사 모드의 상대 · 자리 · 답변 유형). 없으면 그리지 않는다 */
  badge?: string
}

export const PAGE_SIZE = 3

export function suggestionOf(r: NuanceResult | null): Suggestion | undefined {
  if (!r) return
  if (r.suggestion) return r.suggestion
  const reason = r.ruleId === 'unclear' ? '' : r.intent
  if (r.replies.length > 1) return { kind: 'choices', items: r.replies, preferred: bestReplyIndex(r.likability), reason }
  const text = r.replies[0] || reason
  if (text) return { kind: 'message', text, reason: r.replies.length ? reason : '' }
}

export function pages(s?: Suggestion) {
  return s?.kind === 'choices' ? Math.max(1, Math.ceil(s.items.length / PAGE_SIZE)) : 1
}

/** score = 눈치 점수 표시. 채점하지 않는 대화면 빈 문자열 */
export function conversation(state: HudState, status: string, page: number, score: string): Conversation {
  // 회사는 화면에 들어가는 만큼(최대 6턴) 대화 기록을 쌓고, 다른 모드는 최근 두 줄
  const chat = state.mode === 'WORK'
  const turns = state.history.slice(chat ? -6 : -2)
  if (!turns.length && state.utterance) turns.push({ who: 'other', text: state.utterance })
  if (state.live && state.live !== '(듣는 중…)') turns.push({ who: state.liveWho ?? 'unsure', text: state.live })
  const suggestion = suggestionOf(state.result)
  // 문장이 끝나 AI가 해석하는 동안과, AI가 실패해 규칙 답을 보여 줄 때는 상태 줄에 그대로 알린다
  const aiNote = state.analyzing ? ANALYZING_NOTE : state.result?.aiFailed ? `${AI_FAILED_NOTE} · 규칙 답` : ''
  const badge = [score, state.badge].filter(Boolean).join(' · ')
  return {
    mode: state.mode,
    title: [MODE_LABEL[state.mode], state.variant, state.demo && '데모'].filter(Boolean).join('  ·  '),
    status: aiNote || status, turns: chat ? turns : turns.slice(-2), suggestion, selected: state.selected,
    page: Math.max(0, Math.min(page, pages(suggestion) - 1)),
    ...(badge ? { badge } : {}),
    ...(chat ? { layout: 'chat' as const } : {}),
  }
}

// 모드별 화면이 마이크 상태와 페이지 위치를 따로 관리할 필요가 없다.
export function createConversationPresenter(render: (view: HudView, state: HudState) => void) {
  let last: { view: HudView; state: HudState } | undefined
  let status = '마이크 꺼짐'
  let score = ''
  let page = 0

  function refresh() {
    if (!last) return
    const { view, state } = last
    render({ ...view, conversation: conversation(state, status, page, score) }, state)
  }

  return {
    refresh,
    reset() {
      last = undefined
      page = 0
    },
    update(view: HudView, state: HudState) {
      if (last?.state.result !== state.result) page = 0
      last = { view, state }
      refresh()
    },
    setStatus(next: string) {
      if (status === next) return
      status = next
      refresh()
    },
    setScore(next: string) {
      if (score === next) return
      score = next
      refresh()
    },
    scroll(delta: number) {
      if (!last) return
      const count = pages(suggestionOf(last.state.result))
      const next = Math.max(0, Math.min(page + delta, count - 1))
      if (page === next) return
      page = next
      refresh()
    },
  }
}
