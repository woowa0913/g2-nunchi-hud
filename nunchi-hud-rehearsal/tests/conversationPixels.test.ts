import { readFileSync, writeFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { drawConversation } from '../src/glasses/conversationCanvas'
import type { Conversation } from '../src/hud/conversation'
import type { Mode } from '../src/services/nuanceEngine'
import { recorder } from './drawRecorder'

// 회사 외 모드 화면은 회사 대화 화면 변경 전과 그리기 호출이 완전히 같아야 한다.
const FIXTURE = new URL('./fixtures/conversation-draw.json', import.meta.url)
const ink = (n: number) => 'g' + n
const choices = { kind: 'choices' as const, items: ['그럼 같이 해 볼까?', '조금만 더 놀고 싶었구나.', '내일 또 하자.', '네 번째'], reasons: ['제안', '공감', ''], preferred: 1 }

function samples(mode: Mode): Record<string, Conversation> {
  const base = { mode, title: '모드', status: '듣는 중', page: 0 }
  return {
    empty: { ...base, turns: [] },
    one: { ...base, turns: [{ who: 'other', text: '아직 안 잘래' }], suggestion: { kind: 'message', text: '먼저 마음을 알아주세요.', reason: '공감' } },
    two: { ...base, turns: [{ who: 'me', text: '양치하자' }, { who: 'other', text: '더 놀래 아주 아주 길게 말하는 문장이 계속 이어집니다 끝까지' }], suggestion: choices },
    live: { ...base, turns: [{ who: 'other', text: '그래' }, { who: 'unsure', text: '뭉치랑' }], suggestion: { ...choices, reasons: undefined, reason: '요약' }, page: 1 },
    picked: { ...base, turns: [{ who: 'me', text: '응' }], suggestion: choices, selected: 0 },
    long: { ...base, turns: [], suggestion: { kind: 'message', text: '첫 줄\n둘째 줄 아주 길게 이어지는 조언 문장입니다 계속 계속 계속 계속 계속 계속' } },
  }
}

describe('회사 외 모드 대화 화면 보호', () => {
  const modes: Mode[] = ['LOVE', 'PARENT', 'BLIND_DATE', 'COUPLE']
  const now: Record<string, unknown> = {}
  for (const mode of modes) for (const [name, c] of Object.entries(samples(mode))) {
    const r = recorder()
    drawConversation(r.ctx, c, ink)
    now[mode + ':' + name] = r.calls
  }
  it('그리기 호출이 기준과 같다', () => {
    if (process.env.UPDATE_DRAW_FIXTURE) writeFileSync(FIXTURE, JSON.stringify(now, null, 1))
    expect(now).toEqual(JSON.parse(readFileSync(FIXTURE, 'utf8')))
  })
})
