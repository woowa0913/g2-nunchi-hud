import { parseLlmJson, type Mode } from '../src/services/nuanceEngine'
import { suggestionOf, type Suggestion } from '../src/hud/conversation'
import type { HudView } from '../src/hud/controller'

export interface ReplayTurn {
  who: 'me' | 'other'
  text: string
  /** [시작 초, 낱말] */
  words: [number, string][]
  start: number
  end: number
  /** 상대 말에 대해 저장해 둔 AI 결과(회사·연애) */
  result?: unknown
  /** 육아 장면의 한 줄 조언 */
  cue?: Suggestion
  /** 내 대사: 바로 앞 상대 말의 추천 중 몇 번째(0부터)를 골라 말했는지 */
  pick?: number
}

export interface ReplayScene {
  i: number
  name: string
  mode: Mode
  turns: ReplayTurn[]
}

/** 상대 말이 끝나고 추천이 뜨기까지 */
export const CUE_DELAY = 0.18
/** 내가 고른 번호를 말하기 시작하기 조금 전부터 ✓로 보여 준다 */
export const PICK_LEAD = 0.35

/** 다시보기 time초 시점의 G2 화면. 상대 말 → 추천 1·2·3 → 고른 번호 ✓ → 내가 그 답을 말하는 순서로 보인다. */
export function replayView(s: ReplayScene, time: number, title: string): HudView {
  const rows = s.turns.filter(t => t.start <= time)
  const turns = rows.slice(-2).map(t => ({ who: t.who, text: t.words.filter(w => w[0] <= time).map(w => w[1]).join(' ') }))
  let at = -1
  s.turns.forEach((t, i) => { if ((t.result || t.cue) && time >= t.end + CUE_DELAY) at = i })
  const cue = s.turns[at]
  const suggestion = cue?.cue ?? (cue ? suggestionOf(parseLlmJson(JSON.stringify(cue.result), s.mode, 0)) : undefined)
  const answer = s.turns[at + 1]
  const picked = cue && suggestion?.kind === 'choices' && answer?.who === 'me' && answer.pick !== undefined && time >= answer.start - PICK_LEAD
    ? answer.pick : undefined
  const status = picked === undefined || time > answer.end + 0.4 ? '다시보기' : `${picked + 1}번 답 말하는 중`
  return {
    top: '', mid: '', bottom: '', best: -1, heard: '',
    conversation: { mode: s.mode, title, turns, align: 'split', suggestion, page: 0, status, ...(picked === undefined ? {} : { selected: picked }) },
  }
}
