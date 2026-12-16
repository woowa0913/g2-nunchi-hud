import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { replayView, PICK_LEAD, type ReplayScene } from '../showcase/replayView'

const load = (i: number): ReplayScene => JSON.parse(readFileSync(new URL(`../showcase/neural/${i}.json`, import.meta.url), 'utf8'))
const talk = [1, 2, 3, 4].map(load)
const strip = (t: string) => t.replace(/[\s.,?!]/g, '')

describe('발표 다시보기: 상대 말 → 추천 1·2·3 → 내가 고른 답', () => {
  it('회사·연애 장면의 내 대사는 모두 바로 앞 추천 중 하나를 그대로 말한다', () => {
    for (const s of talk) {
      s.turns.forEach((t, i) => {
        if (t.who !== 'me') return
        const before = s.turns[i - 1]
        expect(before?.who, `${s.name} ${i}`).toBe('other')
        const items = replayView(s, before.end + 0.5, '').conversation?.suggestion
        expect(items?.kind).toBe('choices')
        if (items?.kind !== 'choices') return
        expect(items.items).toHaveLength(3)
        expect(strip(items.items[t.pick!])).toBe(strip(t.text))
      })
    }
  })

  it('1번만이 아니라 2번·3번 추천을 골라 말하는 장면이 있다', () => {
    const picks = talk.flatMap(s => s.turns.filter(t => t.who === 'me').map(t => t.pick))
    expect(picks).toContain(1)
    expect(picks).toContain(2)
    expect(picks.every(p => p === 0 || p === 1 || p === 2)).toBe(true)
  })

  it('추천이 먼저 뜨고, 말하기 직전부터 고른 번호에 ✓와 상태가 붙는다', () => {
    const s = talk[0]
    const me = s.turns.findIndex(t => t.who === 'me' && t.pick === 1)
    const other = s.turns[me - 1], answer = s.turns[me]
    const waiting = replayView(s, other.end + 0.3, '상사 · 회의').conversation!
    expect(waiting.suggestion?.kind).toBe('choices')
    expect(waiting.selected).toBeUndefined()
    expect(answer.start - PICK_LEAD).toBeGreaterThan(other.end + 0.3)
    const speaking = replayView(s, answer.end, '상사 · 회의').conversation!
    expect(speaking.selected).toBe(1)
    expect(speaking.status).toBe('2번 답 말하는 중')
    expect(speaking.turns.at(-1)).toEqual({ who: 'me', text: answer.text })
  })

  it('녹음은 마지막 대사보다 길고, 시간표는 앞으로만 간다', () => {
    for (const s of talk) {
      const wav = readFileSync(new URL(`../showcase/neural/${s.i}.wav`, import.meta.url))
      expect(wav.readUInt32LE(40) / 32000).toBeGreaterThan(s.turns.at(-1)!.end)
      s.turns.forEach((t, i) => i && expect(t.start).toBeGreaterThanOrEqual(s.turns[i - 1].end))
    }
  })

  it('육아 장면은 한 줄 조언을 그대로 보여 준다', () => {
    const s = load(5)
    const cue = s.turns.find(t => t.cue)!
    const view = replayView(s, cue.end + 0.5, '육아 · 양치').conversation!
    expect(view.suggestion).toEqual(cue.cue)
    expect(view.selected).toBeUndefined()
  })
})
