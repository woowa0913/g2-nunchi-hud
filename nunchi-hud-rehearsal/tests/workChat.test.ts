import { describe, expect, it } from 'vitest'
import { CHAT_BOTTOM, CHAT_TOP, groupTurns, layoutChat } from '../src/glasses/chatCanvas'
import { wrapAdvice } from '../src/glasses/conversationCanvas'
import { conversation } from '../src/hud/conversation'
import { createController } from '../src/hud/controller'
import { decodeByRule, type ContextTurn, type Mode } from '../src/services/nuanceEngine'
import { drawConversation } from '../src/glasses/conversationCanvas'
import { recorder } from './drawRecorder'

const wrap = (t: string) => wrapAdvice(t, s => s.length * 18, 440)
const turn = (who: ContextTurn['who'], text: string): ContextTurn => ({ who, text })

describe('회사 대화 기록 화면', () => {
  it('아래 정렬로 쌓고 영역을 넘지 않는다', () => {
    const turns = [turn('other', '하나'), turn('me', '둘'), turn('other', '셋'), turn('me', '넷'), turn('other', '다섯')]
    const rows = layoutChat(turns, wrap)
    expect(rows.length).toBe(3)
    expect(rows.map(r => r.lines[0])).toEqual(['셋', '넷', '다섯'])
    expect(rows[0].top).toBeGreaterThanOrEqual(CHAT_TOP)
    expect(rows.at(-1)!.latest).toBe(true)
    const last = rows.at(-1)!
    expect(last.top + 8 + last.lines.length * 21).toBe(CHAT_BOTTOM)
    for (let i = 1; i < rows.length; i++) expect(rows[i].top).toBeGreaterThan(rows[i - 1].top)
  })
  it('긴 발화는 뒤쪽 두 줄만 남기고 앞에 줄임표를 붙인다', () => {
    const rows = layoutChat([turn('other', '가'.repeat(80))], wrap)
    expect(rows[0].lines).toHaveLength(2)
    expect(rows[0].lines[0].startsWith('…')).toBe(true)
  })
  it('같은 사람이 이어 말하면 한 말풍선, 미확정 전사는 따로', () => {
    expect(groupTurns([turn('me', '네'), turn('me', '알겠습니다'), turn('unsure', '좋'), turn('unsure', '아요')]))
      .toEqual([turn('me', '네 알겠습니다'), turn('unsure', '좋'), turn('unsure', '아요')])
  })
  it('회사만 대화 기록 화면을 쓰고 최근 6턴까지 넘긴다. 다른 모드는 두 줄 그대로', () => {
    const state = createController({ render: () => {}, decode: async () => decodeByRule('안녕', 'WORK') }).state
    state.history = Array.from({ length: 8 }, (_, i) => turn(i % 2 ? 'me' : 'other', '말' + i))
    for (const mode of ['LOVE', 'PARENT', 'BLIND_DATE', 'COUPLE'] as Mode[]) {
      state.mode = mode
      const c = conversation(state, '듣는 중', 0, '')
      expect(c.layout).toBeUndefined()
      expect(c.turns).toHaveLength(2)
    }
    state.mode = 'WORK'
    const c = conversation(state, '듣는 중', 0, '')
    expect(c.layout).toBe('chat')
    expect(c.turns.map(t => t.text)).toEqual(['말2', '말3', '말4', '말5', '말6', '말7'])
  })
  it('말풍선 테두리는 ink 180 이상, 2px 이상', () => {
    const r = recorder()
    drawConversation(r.ctx, { mode: 'WORK', layout: 'chat', title: '회사', status: '듣는 중', page: 0, turns: [turn('other', '안녕'), turn('me', '네')] }, n => 'g' + n)
    const strokes = r.calls.filter(c => (c as unknown[])[0] === 'set' && (c as unknown[])[1] === 'strokeStyle').map(c => (c as unknown[])[2])
    expect(strokes).toContain('g180')
    const widths = r.calls.filter(c => (c as unknown[])[1] === 'lineWidth').map(c => (c as unknown[])[2] as number)
    expect(Math.min(...widths.slice(-2))).toBeGreaterThanOrEqual(2)
  })
})
