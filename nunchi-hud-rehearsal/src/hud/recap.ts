// 대화가 끝나면 안경에 잠깐 띄우는 요약. 세기만 하고 대화 글자는 갖지 않는다.
import { MODE_LABEL, type Mode } from '../services/nuanceEngine'
import type { HudView } from './controller'
import type { SpeakerDecision } from './speaker'

/** 상대 말이 이보다 적으면 요약을 띄우지 않는다 */
export const MIN_HEARD = 3

export interface RecapFigure {
  label: string
  value: string
}

interface Tally {
  mode: Mode
  variant?: string
  startedAt: number
  /** 문장마다 확정된 때 */
  heardAt: number[]
  /** 상대 말마다 답이 뜨기까지 걸린 시간 */
  answerMs: number[]
  said: number
  /** 떠 있는 추천을 아직 말하지 않았는가 */
  replyWaiting: boolean
}

export function createRecap(now: () => number = () => performance.now()) {
  let tally: Tally | null = null

  return {
    /** 새 대화를 시작할 때. 앞에서 센 것은 버린다 */
    begin({ mode, variant }: Pick<Tally, 'mode' | 'variant'>) {
      tally = { mode, variant, startedAt: now(), heardAt: [], answerMs: [], said: 0, replyWaiting: false }
    },
    /** 문장이 확정됐을 때. controller.submit보다 먼저 부른다 */
    heard() {
      tally?.heardAt.push(now())
    },
    /** 상대 말로 정해지는 순간 새 답이 화면에 뜬다. newer = 그 말 뒤에 확정된 문장 수. 탭 예시는 화자를 정하지 않아 세지 않는다 */
    decided({ speaker, by }: SpeakerDecision, newer = 0) {
      if (!tally) return
      if (speaker === 'other') {
        tally.answerMs.push(now() - tally.heardAt.at(-1 - newer)!)
        tally.replyWaiting = true
      } else if (by === 'reply' && tally.replyWaiting) {
        tally.said++
        tally.replyWaiting = false
      }
    },
    /** 대화를 마치고 요약 화면을 돌려준다. 짧은 대화면 null */
    finish(): HudView | null {
      const done = tally
      tally = null
      return done && done.answerMs.length >= MIN_HEARD ? recapView(done, now() - done.startedAt) : null
    },
  }
}

function recapView({ mode, variant, answerMs, said }: Tally, lastedMs: number): HudView {
  return {
    menu: true,
    parentIcon: mode,
    heard: [MODE_LABEL[mode], variant, minutes(lastedMs)].filter(Boolean).join(' · '),
    top: '',
    mid: '',
    bottom: '탭하면 메뉴로',
    best: -1,
    recap: [
      { label: '상대 말', value: String(answerMs.length) },
      { label: '말한 추천', value: String(said) },
      { label: '답까지 보통', value: `${(median(answerMs) / 1000).toFixed(1)}초` },
    ],
  }
}

function minutes(ms: number): string {
  return ms < 60_000 ? '1분 미만' : `${Math.floor(ms / 60_000)}분`
}

function median(values: number[]): number {
  return [...values].sort((a, b) => a - b)[Math.ceil(values.length / 2) - 1]
}
