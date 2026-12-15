// 텍스트 대화 코퍼스로 해석 로직을 검증한다(시뮬레이터·음성 없음). 모드별 점수표는 npm run corpus.
import { describe, expect, it } from 'vitest'
import { buildView } from '../src/hud/controller'
import { decodeByRule, MAX_CONTEXT_TURNS, MODE_LABEL, type Mode } from '../src/services/nuanceEngine'
import { corpusOf } from '../scripts/evaluation/samples'
import { CORPUS } from './corpus/dialogues'

const corpora = (Object.keys(MODE_LABEL) as Mode[]).flatMap(mode => {
  const corpus = corpusOf(mode, CORPUS)
  return 'dialogues' in corpus ? [{ mode, dialogues: corpus.dialogues }] : []
})
const turns = corpora.flatMap(({ mode, dialogues }) => dialogues.flatMap(d => d.turns.map(t => ({ ...t, mode, situation: d.situation }))))

describe('텍스트 대화 코퍼스(룰 폴백 = 키 없는 배포본 엔진)', () => {
  it.each(corpora)('$mode: 15문장·6상황 이상, 숨은 뜻과 말 그대로인 문장, 문맥이 가득 차는 대화가 있다', ({ dialogues }) => {
    const sentences = dialogues.flatMap(d => d.turns)
    expect(sentences.length).toBeGreaterThanOrEqual(15)
    expect(dialogues.length).toBeGreaterThanOrEqual(6)
    expect(sentences.some(t => t.meaning === null)).toBe(true)
    expect(sentences.some(t => t.meaning !== null)).toBe(true)
    expect(dialogues.some(d => d.turns.length > MAX_CONTEXT_TURNS)).toBe(true)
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
