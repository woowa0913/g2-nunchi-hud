// 대화가 끝나면 안경에 띄우는 요약. 세기만 하고 대화 글자는 갖지 않는다.
import { MODE_LABEL, type Mode } from '../services/nuanceEngine'
import type { HudView } from './controller'
import type { Speaker, SpeakerDecision } from './speaker'

export interface RecapFigure {
  label: string
  value: string
}

/** 지금 안경에 보일 눈치 점수 */
export interface ScoreStatus {
  /** 채점하는 대화인가. 아니면 점수 칸을 두지 않는다 */
  on: boolean
  /** 0~100. 채점한 문장이 없으면 null */
  value: number | null
  /** 점수가 없거나 아직 바뀔 수 있는 까닭. 없으면 빈 문자열 */
  note: string
}

interface Sentence {
  heardAt: number
  speaker: Speaker
  /** 답이 뜨기까지 걸린 시간. 뜨지 않았으면 null */
  answerMs: number | null
}

interface Tally {
  mode: Mode
  variant?: string
  demo: boolean
  startedAt: number
  endedAt: number | null
  sentences: Sentence[]
  said: number
  /** 떠 있는 추천을 아직 말하지 않았는가 */
  replyWaiting: boolean
}

export type Recap = ReturnType<typeof createRecap>

export function createRecap(now: () => number = () => performance.now()) {
  let tally: Tally | null = null
  /** 대화를 마친 뒤에 온 답과 판정은 세지 않는다 */
  const open = () => (tally && tally.endedAt === null ? tally : null)

  return {
    /** 새 대화를 시작할 때. 앞에서 센 것은 버린다 */
    begin({ mode, variant, demo }: Pick<Tally, 'mode' | 'variant' | 'demo'>) {
      tally = { mode, variant, demo, startedAt: now(), endedAt: null, sentences: [], said: 0, replyWaiting: false }
    },
    /** 문장이 확정됐을 때. controller.submit보다 먼저 부른다. expected = 해석이 끝나기 전에 짐작한 화자 */
    heard(expected: Speaker) {
      open()?.sentences.push({ heardAt: now(), speaker: expected, answerMs: null })
    },
    /** newer = 그 말 뒤에 확정된 문장 수 */
    decided({ speaker, by }: SpeakerDecision, newer: number) {
      const current = open()
      if (!current) return
      current.sentences.at(-1 - newer)!.speaker = speaker
      if (by === 'reply' && current.replyWaiting) {
        current.said++
        current.replyWaiting = false
      }
    },
    answered(newer: number) {
      const current = open()
      if (!current) return
      const sentence = current.sentences.at(-1 - newer)!
      sentence.answerMs = now() - sentence.heardAt
      current.replyWaiting = true
    },
    /** 처음 부를 때 대화를 마친다. 다시 부르면 같은 대화를 지금 점수로 그린다. score = 채점 기능이 없는 앱이면 null */
    finish(score: ScoreStatus | null): HudView {
      if (!tally) throw new Error('시작하지 않은 대화는 요약할 수 없어요')
      tally.endedAt ??= now()
      return recapView(tally, tally.endedAt - tally.startedAt, score)
    },
  }
}

function recapView({ mode, variant, demo, sentences, said }: Tally, lastedMs: number, score: ScoreStatus | null): HudView {
  const others = sentences.filter(({ speaker }) => speaker === 'other')
  const answerMs = others.map(sentence => sentence.answerMs).filter(ms => ms !== null)
  return {
    menu: true,
    parentIcon: mode,
    heard: [MODE_LABEL[mode], variant, demo && '데모', minutes(lastedMs)].filter(Boolean).join(' · '),
    top: '',
    mid: '',
    bottom: '탭하면 메뉴로',
    best: -1,
    recap: [
      ...(score?.on ? [{ label: '눈치 점수', value: score.value === null ? '–' : String(score.value) }] : []),
      { label: '상대 말', value: String(others.length) },
      { label: '말한 추천', value: String(said) },
      { label: '답까지 보통', value: answerMs.length ? `${(median(answerMs) / 1000).toFixed(1)}초` : '–' },
    ],
    recapNote: others.length ? score?.note ?? '' : silence(sentences.length),
  }
}

/** 상대 말이 하나도 없던 까닭 */
function silence(heard: number): string {
  return heard ? `들은 ${heard}문장이 내 말이거나 애매해서 상대 말이 없어요` : '들은 말이 없어요'
}

function minutes(ms: number): string {
  return ms < 60_000 ? '1분 미만' : `${Math.floor(ms / 60_000)}분`
}

function median(values: number[]): number {
  return [...values].sort((a, b) => a - b)[Math.ceil(values.length / 2) - 1]
}
