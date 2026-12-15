// 대화 하나를 듣고 → 해석하고 → 안경에 띄운 과정을 문장별로 모은다. 소리는 받지 않는다.
import type { ControllerDeps, HudState } from '../hud/controller'
import type { SpeakerDecision, SpeechMeta } from '../hud/speaker'
import type { NuanceResult } from '../services/nuanceEngine'
import type { CapturedAnswer, CapturedTurn, CaptureHeader, CaptureRecord } from './format'

export type Recorder = ReturnType<typeof createRecorder>

export function createRecorder(header: CaptureHeader, send: (record: CaptureRecord) => void, now: () => number = () => performance.now()) {
  const startedAt = now()
  const turns: CapturedTurn[] = []
  const changed = new Set<CapturedTurn>()
  let stopped = false
  send({ type: 'start', header })

  /** 한 번에 이어지는 변화(답 도착 → 화자 판정 → 화면)를 한 줄로 묶어 보낸다 */
  function touch(turn: CapturedTurn) {
    if (stopped) return
    if (!changed.size) setTimeout(flush, 0)
    changed.add(turn)
  }

  function flush() {
    for (const turn of changed) send({ type: 'turn', index: turns.indexOf(turn), turn: structuredClone(turn) })
    changed.clear()
  }

  return {
    /** 문장이 확정됐을 때. controller.submit보다 먼저 부른다 */
    heard(text: string, meta?: SpeechMeta) {
      const turn: CapturedTurn = { heardMs: Math.round(now() - startedAt), text: text.trim(), dbfs: meta?.dbfs ?? null, gapMs: meta?.gapMs ?? null, decision: null, answers: [] }
      turns.push(turn)
      touch(turn)
    },

    decoding(decode: ControllerDeps['decode']): ControllerDeps['decode'] {
      return async (text, mode, context, extra) => {
        const turn = turns.at(-1)
        // extra 없이 부르는 해석은 탭 예시라 들은 말이 아니다
        if (!turn || !extra) return decode(text, mode, context, extra)
        const askedAt = now()
        const add = (step: CapturedAnswer['step'], result: NuanceResult) => {
          turn.answers.push({ step, arrivedMs: Math.round(now() - askedAt), shownMs: null, result })
          touch(turn)
        }
        const result = await decode(text, mode, context, {
          ...extra,
          onEarly: early => {
            add('early', early)
            extra.onEarly?.(early)
          },
        })
        add('final', result)
        return result
      }
    },

    /** newer = 그 말 뒤에 확정된 문장 수 */
    decided(decision: SpeakerDecision, newer: number) {
      const turn = turns.at(-1 - newer)
      if (!turn) return
      turn.decision = decision
      touch(turn)
    },

    /** 화면을 그릴 때마다. 실제로 뜬 답만 뜬 시간을 적는다 */
    rendered(state: Pick<HudState, 'result'>) {
      for (const turn of turns) {
        for (const answer of turn.answers) {
          if (answer.shownMs !== null || answer.result !== state.result) continue
          answer.shownMs = Math.round(now() - startedAt - turn.heardMs)
          touch(turn)
        }
      }
    },

    stop() {
      flush()
      stopped = true
    },
  }
}
