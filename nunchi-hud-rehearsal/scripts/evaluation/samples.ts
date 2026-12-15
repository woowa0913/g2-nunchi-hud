// 코퍼스 문장을 앱과 같은 해석기에 넣어 안경에 뜨는 결과와 걸린 시간을 모은다.
import type { ControllerDeps } from '../../src/hud/controller'
import { suggestionOf, type Suggestion } from '../../src/hud/conversation'
import type { Entry } from '../../src/hud/modes'
import { MAX_CONTEXT_TURNS, MODE_LABEL, type ContextTurn, type Mode, type NuanceResult } from '../../src/services/nuanceEngine'
import type { Dialogue, ModeCorpus, Turn } from '../../tests/corpus/dialogues'

export type Decode = ControllerDeps['decode']

/** 점수표 한 줄이 되는 평가 대상 */
export interface Target {
  label: string
  mode: Mode
  /** 항목이 직접 가진 해석기. 없으면 공용 엔진으로 해석한다 */
  decode?: Decode
}

export interface Sample {
  situation: string
  turn: Turn
  context: ContextTurn[]
  result: NuanceResult
  suggestion?: Suggestion
  elapsedMs: number
}

/** 공용 엔진을 쓰는 항목은 해석 모드마다 하나로 묶고, 자기 해석기가 있는 항목은 따로 평가한다 */
export function evaluationTargets(entries: Entry[]): Target[] {
  const targets = entries.map(({ mode, variant, decode }): Target =>
    decode ? { label: [MODE_LABEL[mode], variant].filter(Boolean).join(' · '), mode, decode } : { label: MODE_LABEL[mode], mode })
  return targets.filter((target, i) => target.decode || targets.findIndex(other => !other.decode && other.mode === target.mode) === i)
}

export function corpusOf(mode: Mode, corpus: Record<Mode, ModeCorpus>): ModeCorpus {
  const found = corpus[mode]
  if (!found || ('dialogues' in found && !found.dialogues.length)) {
    throw new Error(`${mode} 모드의 평가 대화가 없어요. tests/corpus/dialogues.ts에 대화나 평가하지 않는 이유를 적어 주세요`)
  }
  return found
}

export async function collectSamples(
  dialogues: Dialogue[],
  mode: Mode,
  decode: Decode,
  { repeats, paceMs }: { repeats: number; paceMs: number },
): Promise<Sample[]> {
  const samples: Sample[] = []
  for (const { situation, turns } of dialogues) {
    for (let repeat = 0; repeat < repeats; repeat++) {
      let shownReplies: string[] = []
      for (const [i, turn] of turns.entries()) {
        const context = turns.slice(0, i).slice(-MAX_CONTEXT_TURNS).map((t): ContextTurn => ({ who: 'other', text: t.text }))
        await sleep(paceMs)
        const start = performance.now()
        // 코퍼스는 모두 상대 말이다. 화자 구분은 화자 코퍼스가 따로 잰다
        const result = await decode(turn.text, mode, context, { hint: 'other', gapMs: null, shownReplies })
        const elapsedMs = performance.now() - start
        const suggestion = suggestionOf(result)
        shownReplies = suggestion?.kind === 'choices' ? suggestion.items : []
        samples.push({ situation, turn, context, result, suggestion, elapsedMs })
      }
    }
  }
  return samples
}

export function sleep(ms: number): Promise<void> {
  return ms > 0 ? new Promise(resolve => setTimeout(resolve, ms)) : Promise.resolve()
}
