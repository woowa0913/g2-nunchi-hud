// 회사 모드 코치: 답변 유형 확정(3번째 답), 상대·자리 판단 일정(2턴/4턴, 이후 2턴마다), 7턴 굴러가는 기억,
// 다른 모드 동작 불변(ctx 없음·6턴 창·유형 필드 무시)
import { describe, expect, it } from 'vitest'
import { createController } from '../src/hud/controller'
import { conversation } from '../src/hud/conversation'
import { LOCK_AFTER, createWorkCoach, judgeDue, judgePhase, lockStyle, rollingWindow, type WorkCtx } from '../src/hud/workCoach'
import { decodeTwoStage } from '../src/services/relayDecode'
import { decodeByRule, parseLlmJson, type ContextTurn, type Mode, type NuanceResult } from '../src/services/nuanceEngine'

const REPLIES = ['금요일까지 드릴게요', '어떤 부분이 급하세요?', '늘 챙겨 주셔서 감사해요']

function llm(mode: Mode, extra: Record<string, unknown> = {}, replies = REPLIES, styles = ['pro', 'listen', 'bond']): NuanceResult {
  const raw = { speaker: 'other', signal: '요청', intent: '마감 확인', replies: replies.map((text, i) => ({ text, likability: 10 - i, style: styles[i] })), ...extra }
  return parseLlmJson(JSON.stringify(raw), mode, 0)!
}

describe('답변 유형 확정', () => {
  it('3번째 답에서 가장 많이 고른 유형으로 확정하고, 동률이면 가장 최근 유형', () => {
    expect(LOCK_AFTER).toBe(3)
    expect(lockStyle(['pro', 'listen'])).toBeNull()
    expect(lockStyle(['pro', 'listen', 'pro'])).toBe('pro')
    expect(lockStyle(['pro', 'listen', 'bond'])).toBe('bond')
    expect(lockStyle(['listen', 'listen', 'bond'])).toBe('listen')
  })

  it('확정 전에는 1·2·3번이 서로 다른 유형, 확정 뒤에는 그 유형만 보내고 더 세지 않는다', () => {
    const c = createWorkCoach()
    expect(c.stylesFor()).toEqual(['pro', 'listen', 'bond'])
    c.pick('listen')
    c.pick('pro')
    expect(c.style).toBeNull()
    expect(c.badge()).toBe('유형 2/3')
    c.pick('listen')
    expect(c.style).toBe('listen')
    expect(c.request().style).toBe('listen')
    expect(c.stylesFor()).toEqual(['listen', 'listen', 'listen'])
    c.pick('bond')
    expect(c.picks).toHaveLength(3)
    expect(c.badge()).toBe('경청')
  })
})

describe('상대·자리 판단 일정', () => {
  it('정해지기 전에는 매 턴(2턴 안, 못 하면 4턴 안), 정해진 뒤에는 2턴마다 판단을 묻는다', () => {
    expect([1, 2, 3, 4].map(t => judgeDue(t, false))).toEqual([true, true, true, true])
    expect([3, 4, 5, 6, 7, 8].map(t => judgeDue(t, true))).toEqual([false, true, false, true, false, true])
    expect([1, 2, 3, 4, 5].map(judgePhase)).toEqual(['first', 'first', 'retry', 'retry', 'periodic'])
  })

  it('AI는 분명할 때만 채택하고, 2턴 안에 못 정하면 중립(모름)으로 4턴 안에 다시 판단한다', () => {
    const c = createWorkCoach()
    const turn = (j: Parameters<typeof c.absorb>[0]) => {
      const sent = c.request()
      c.absorb(j)
      c.otherTurn()
      return sent
    }
    expect(turn({ partner: 'boss', partnerSure: false }).judge).toBe(true) // 1턴: 짐작이라 버림
    expect(turn({ partner: 'unknown' }).judge).toBe(true) // 2턴: 모름
    expect(c.partner).toBeNull()
    expect(c.request().partner).toBeNull() // 3·4턴은 중립 답(상대 모름)
    turn({ partner: 'boss', partnerSure: true, place: 'meeting', placeSure: true }) // 3턴: 판단
    expect(c.partner).toBe('boss')
    expect(c.partnerBy).toBe('ai')
    expect(c.request().judge).toBe(true) // 4턴: 2턴마다 다시
    turn({ partner: 'client', partnerSure: true })
    expect(c.partner).toBe('client') // AI가 정한 값은 분명히 다르면 바로 바꾼다
    expect(c.request().judge).toBe(false) // 5턴: 쉬는 턴
    turn({ partner: 'peer', partnerSure: true })
    expect(c.partner).toBe('client')
  })

  it('확신 없는 짐작도 같은 값이 두 번 연속이면 채택하고, 정해진 칸은 짐작으로 바꾸지 않는다', () => {
    const c = createWorkCoach()
    const turn = (j: Parameters<typeof c.absorb>[0]) => {
      c.request()
      c.absorb(j)
      c.otherTurn()
    }
    turn({ place: 'meeting', placeSure: false })
    expect(c.place).toBeNull()
    turn({ place: 'report', placeSure: false })
    expect(c.place).toBeNull()
    turn({ place: 'report', placeSure: false })
    expect(c.place).toBe('report')
    turn({ place: 'chat', placeSure: false }) // 4턴(재판단): 짐작만으로는 바꾸지 않는다
    turn({ place: 'chat', placeSure: false })
    turn({ place: 'chat', placeSure: false })
    expect(c.place).toBe('report')
  })

  it('착용자가 고른 값은 AI가 2번 연속 분명히 다르게 볼 때만 바꾼다', () => {
    const c = createWorkCoach()
    c.choose('partner', 'boss')
    c.choose('place', null)
    expect(c.request().judge).toBe(true) // 자리는 모르므로 매 턴
    const at = (n: number, j: Parameters<typeof c.absorb>[0]) => {
      while (c.turns < n - 1) c.otherTurn()
      c.request()
      c.absorb(j)
    }
    at(2, { partner: 'junior', partnerSure: true })
    expect(c.partner).toBe('boss')
    at(4, { partner: 'boss', partnerSure: true }) // 다시 같다고 보면 의심을 지운다
    at(6, { partner: 'junior', partnerSure: true })
    expect(c.partner).toBe('boss')
    at(8, { partner: 'junior', partnerSure: true })
    expect(c.partner).toBe('junior')
    expect(c.partnerBy).toBe('ai')
  })

  it('메모는 판단을 묻지 않는 턴에도 갱신한다', () => {
    const c = createWorkCoach()
    c.choose('partner', 'boss')
    c.choose('place', 'report')
    expect(c.request().judge).toBe(false)
    c.absorb({ memo: '금요일까지 보고서', partner: 'peer', partnerSure: true })
    expect(c.notes).toBe('금요일까지 보고서')
    expect(c.partner).toBe('boss')
    expect(c.request().notes).toBe('금요일까지 보고서')
  })
})

describe('기억 창', () => {
  it('7턴을 유지하고 새 턴이 오면 가장 오래된 1턴을 버린다', () => {
    const turns = Array.from({ length: 9 }, (_, i) => i)
    expect(rollingWindow(turns, 7)).toEqual([2, 3, 4, 5, 6, 7, 8])
    expect(rollingWindow([...turns, 9], 7)).toEqual([3, 4, 5, 6, 7, 8, 9])
  })
})

/** 상대 말 → (추천 1번을 착용자가 읽음)을 되풀이하는 대화. decode가 받은 문맥·ctx를 남긴다 */
function talk(mode: Mode, make: (ctx?: WorkCtx) => NuanceResult) {
  const calls: { context: ContextTurn[]; ctx?: WorkCtx }[] = []
  const c = createController({
    render: () => {},
    decode: async (_t, _m, context, extra) => {
      calls.push({ context, ...(extra && 'ctx' in extra ? { ctx: extra.ctx } : {}) })
      return make(extra?.ctx)
    },
  })
  c.enter(mode, false)
  return { c, calls }
}

describe('컨트롤러 연결', () => {
  it('회사: 착용자가 3번 답하면 유형을 확정해 다음 요청에 보내고, 상단 표시에 띄운다', async () => {
    const { c, calls } = talk('WORK', () => llm('WORK', { partner: 'boss', partner_sure: true }))
    c.choose('place', 'meeting')
    for (let i = 0; i < 3; i++) {
      await c.submit(`상대 말 ${i}번째 문장이에요`)
      await c.submit(REPLIES[i === 2 ? 0 : 1]) // 경청, 경청, 일잘러
    }
    expect(c.coach?.style).toBe('listen')
    expect(c.state.badge).toBe('상사 · 회의 · 경청')
    expect(conversation(c.state, '듣는 중', 0, '').badge).toBe('상사 · 회의 · 경청')
    await c.submit('다음 상대 말이에요')
    expect(calls.at(-1)!.ctx).toMatchObject({ style: 'listen', partner: 'boss', place: 'meeting' })
    expect(calls[0].ctx).toMatchObject({ style: null, partner: null, judge: true })
  })

  it('회사: 문맥은 7턴 창, 다른 모드는 6턴 창 그대로', async () => {
    for (const [mode, limit] of [['WORK', 7], ['LOVE', 6]] as const) {
      const { c, calls } = talk(mode, () => llm(mode))
      for (let i = 0; i < 10; i++) await c.submit(`상대가 하는 말 ${i}번`)
      expect(calls.at(-1)!.context.map(t => t.text)).toEqual(Array.from({ length: limit }, (_, k) => `상대가 하는 말 ${9 - limit + k}번`))
    }
  })

  it('다른 모드: ctx를 보내지 않고, 상단 표시·유형이 없다(유형 필드가 와도 무시)', async () => {
    for (const mode of ['LOVE', 'PARENT', 'BLIND_DATE', 'COUPLE'] as const) {
      const { c, calls } = talk(mode, () => llm(mode, { partner: 'boss', partner_sure: true }))
      await c.submit('오늘 즐거웠어요 다음에 또 봐요')
      expect(calls[0]).not.toHaveProperty('ctx')
      expect(c.coach).toBeNull()
      expect(c.state.badge).toBeUndefined()
      expect(c.state.result?.styles).toBeUndefined()
      expect(c.state.result?.work).toBeUndefined()
      expect(conversation(c.state, '듣는 중', 0, '')).not.toHaveProperty('badge')
    }
  })

  it('규칙 폴백(AI 없음)이어도 회사 유형은 1·2·3번 기본 유형으로 센다', async () => {
    const { c } = talk('WORK', () => decodeByRule('검토해 볼게요', 'WORK'))
    await c.submit('검토해 볼게요')
    await c.submit(c.state.result!.replies[2])
    expect(c.coach?.picks).toEqual(['bond'])
  })
})

describe('중계 요청 본문', () => {
  it('회사만 ctx를 싣고, 다른 모드 본문은 예전과 같다', async () => {
    const bodies: Record<string, unknown>[] = []
    const fetchImpl = (async (_u: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)))
      return new Response(JSON.stringify({ result: { signal: 's', intent: 'i', replies: [] } }), { status: 200 })
    }) as unknown as typeof fetch
    const o = { url: 'http://relay.test', code: 'c', fetchImpl, timeoutMs: 1000, parse: parseLlmJson }
    const ctx: WorkCtx = { partner: 'boss', place: null, style: null, judge: true, notes: '' }
    await decodeTwoStage({ transcript: 't', mode: 'WORK', turns: [], hint: null, gapMs: null, shownReplies: [], ctx }, o)
    await decodeTwoStage({ transcript: 't', mode: 'LOVE', turns: [], hint: null, gapMs: null, shownReplies: [] }, o)
    expect(bodies.slice(0, 2).every(b => (b.ctx as WorkCtx).partner === 'boss')).toBe(true)
    expect(Object.keys(bodies[2]).sort()).toEqual(['gapMs', 'hint', 'history', 'mode', 'shownReplies', 'stage', 'transcript'])
  })
})
