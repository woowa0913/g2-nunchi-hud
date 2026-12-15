// 화자 라벨 코퍼스를 컨트롤러에 넣어 판정을 모은다(테스트와 npm run corpus가 같이 쓴다). 대화가 없는 모드는 빈 배열이다.
import { createController, type ControllerDeps } from '../../src/hud/controller'
import type { Mode } from '../../src/services/nuanceEngine'
import { SPEAKER_DIALOGUES } from './speakerDialogues'

export interface SpeakerRow {
  mode: Mode
  situation: string
  text: string
  who: string
  db: number | null
  got: string
  by: string
  /** 이 말로 새 해석을 화면에 냈는가와 그 ruleId */
  shown: string | null
}

export async function runSpeakerCorpus(decode: ControllerDeps['decode'], mode: Mode): Promise<SpeakerRow[]> {
  const rows: SpeakerRow[] = []
  for (const d of SPEAKER_DIALOGUES.filter(dialogue => dialogue.mode === mode)) {
    const decisions: Array<{ speaker: string; by: string }> = []
    const c = createController({ render: () => {}, decode, onSpeaker: dec => decisions.push(dec) })
    c.enter(d.mode, false)
    for (const t of d.turns) {
      const before = c.state.result
      // 추천 읽기 문장은 룰 추천 기준으로 적어 두었다. LLM 추천이 화면에 떠 있으면 실제처럼 그 1번 답을 읽는다(띄어쓰기는 받아쓰기처럼 흔들어 둠)
      const text = t.reads && before?.source === 'llm' ? before.replies[0].replace(/ /g, (m, i) => (i % 2 ? '' : m)) : t.text
      await c.submit(text, t.db === undefined ? undefined : { dbfs: t.db, peakDbfs: t.db + 12, gapMs: t.gapMs ?? null })
      const dec = decisions.at(-1)!
      const after = c.state.result
      rows.push({ mode: d.mode, situation: d.situation, text, who: t.who, db: t.db ?? null, got: dec.speaker, by: dec.by, shown: after && after !== before ? after.ruleId : null })
    }
  }
  return rows
}

export function speakerStats(rows: SpeakerRow[]) {
  const right = rows.filter(r => r.got === r.who).length
  const swapped = rows.filter(r => r.got !== 'unsure' && r.got !== r.who).length
  const unsure = rows.filter(r => r.got === 'unsure').length
  return { n: rows.length, right, swapped, unsure }
}
