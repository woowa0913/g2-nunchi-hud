// 텍스트 대화 코퍼스로 해석 로직을 검증한다(시뮬레이터·음성 없음). 표·unclear 비율은 npm run corpus.
import { describe, expect, it } from 'vitest'
import { buildView } from '../src/hud/controller'
import { decodeByRule } from '../src/services/nuanceEngine'
import { DIALOGUES } from './corpus/dialogues'

const turns = DIALOGUES.flatMap(d => d.turns.map(t => ({ ...t, mode: d.mode, situation: d.situation })))

describe('텍스트 대화 코퍼스(룰 폴백 = 키 없는 배포본 엔진)', () => {
  it('회사·연애 각 15문장 이상, 상황 6개 이상', () => {
    for (const mode of ['WORK', 'LOVE'] as const) {
      expect(turns.filter(t => t.mode === mode).length).toBeGreaterThanOrEqual(15)
      expect(DIALOGUES.filter(d => d.mode === mode).length).toBeGreaterThanOrEqual(6)
    }
  })

  it.each(turns.filter(t => t.expect))('$situation · $text → $expect', t => {
    expect(decodeByRule(t.text, t.mode).ruleId).toBe(t.expect)
  })

  it('모든 문장이 안경 화면에 그릴 수 있는 결과(신호·숨은 뜻·추천 3개·호감도 3개)를 낸다', () => {
    for (const t of turns) {
      const r = decodeByRule(t.text, t.mode)
      expect(r.signal, t.text).toBeTruthy()
      expect(r.intent, t.text).toBeTruthy()
      expect(r.replies, t.text).toHaveLength(3)
      expect(r.likability, t.text).toHaveLength(3)
      const view = buildView({ mode: t.mode, utterance: t.text, live: '', history: [], context: [], result: r, notice: null, demoIndex: 0 })
      expect(view.bottom.split('\n'), t.text).toHaveLength(3)
      expect(view.best, t.text).toBeGreaterThanOrEqual(0)
    }
  })
})
