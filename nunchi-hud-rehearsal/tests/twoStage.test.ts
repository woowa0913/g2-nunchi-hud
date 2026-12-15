import { describe, expect, it } from 'vitest'
import { buildView, createController, type HudState, type HudView } from '../src/hud/controller'
import { decodeByRule, decodeNuance, type NuanceResult } from '../src/services/nuanceEngine'

const llmJson = (signal: string, replies: string[], speaker = 'other') => ({
  speaker,
  signal,
  intent: '속뜻',
  replies: replies.map((text, i) => ({ text, likability: 10 - i * 5 })),
  emotions: { 궁금: 60, 긍정: 40 },
})

/** stage별로 지연·응답을 정하는 가짜 중계 */
function fakeRelay(plan: Record<'fast' | 'full', { ms: number; status?: number; body?: unknown }>) {
  const calls: Array<{ stage: string; code: string; body: Record<string, unknown> }> = []
  const fetchImpl = (async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body))
    calls.push({ stage: body.stage, code: (init.headers as Record<string, string>)['x-nunchi-code'], body })
    const p = plan[body.stage as 'fast' | 'full']
    await new Promise(r => setTimeout(r, p.ms))
    return { ok: (p.status ?? 200) < 300, status: p.status ?? 200, json: async () => ({ result: p.body }) } as Response
  }) as unknown as typeof fetch
  return { fetchImpl, calls }
}

const relayOpts = (fetchImpl: typeof fetch) => ({ apiFormat: 'relay' as const, relayCode: 'code', apiUrl: 'https://x/api/nunchi', timeoutMs: 1000, fetchImpl })

describe('중계 2단계 해석', () => {
  it('빠른 답이 먼저 오면 onEarly로 띄우고, 다듬은 답을 최종으로 돌려준다', async () => {
    const { fetchImpl, calls } = fakeRelay({ fast: { ms: 5, body: llmJson('빠른 신호', ['a1', 'a2', 'a3']) }, full: { ms: 30, body: llmJson('다듬은 신호', ['b1', 'b2', 'b3']) } })
    const early: NuanceResult[] = []
    const r = await decodeNuance('금요일까지 가능할까요?', 'WORK', { ...relayOpts(fetchImpl), onEarly: e => early.push(e), shownReplies: ['x'] })
    expect(early.map(e => [e.signal, e.stage])).toEqual([['빠른 신호', 'fast']])
    expect([r.signal, r.stage, r.source]).toEqual(['다듬은 신호', 'full', 'llm'])
    expect(calls.map(c => c.stage).sort()).toEqual(['fast', 'full'])
    expect(calls[0].code).toBe('code')
    expect(calls[0].body.shownReplies).toEqual(['x'])
  })

  it('다듬은 답이 실패하면 빠른 답, 둘 다 실패하면 규칙 + AI 응답 없음', async () => {
    const one = fakeRelay({ fast: { ms: 1, body: llmJson('빠른 신호', ['a1', 'a2', 'a3']) }, full: { ms: 2, status: 504 } })
    expect((await decodeNuance('네', 'WORK', relayOpts(one.fetchImpl))).signal).toBe('빠른 신호')
    const none = fakeRelay({ fast: { ms: 1, status: 429 }, full: { ms: 1, status: 502 } })
    const r = await decodeNuance('아, 네… 한번 생각해 볼게요.', 'WORK', relayOpts(none.fetchImpl))
    expect(r.source).toBe('rule')
    expect(r.aiFailed).toBe(true)
    // AI를 켜지 않았으면(키 없음) 'AI 응답 없음'이 아니다
    expect(decodeByRule('네', 'WORK').aiFailed).toBeUndefined()
  })
})

describe('컨트롤러: 분석 중 → 빠른 답 → 다듬은 답', () => {
  it('문장이 끝나면 바로 분석 중을 띄우고, 빠른 답으로 화자를 정한 뒤 다듬은 답으로 바꾼다', async () => {
    const views: Array<{ view: HudView; state: HudState }> = []
    let finish: (r: NuanceResult) => void = () => {}
    const fast = { ...decodeByRule('금요일까지 가능할까요?', 'WORK'), source: 'llm' as const, signal: '빠른', speaker: 'other' as const, stage: 'fast' as const }
    const full = { ...fast, signal: '다듬은', replies: ['다', '듬', '음'], stage: 'full' as const }
    const controller = createController({
      render: (view, state) => views.push({ view, state }),
      decode: (_t, _m, _c, extra) =>
        new Promise(resolve => {
          finish = resolve
          setTimeout(() => extra?.onEarly?.(fast), 0)
        }),
    })
    const done = controller.submit('금요일까지 가능할까요?')
    expect(views.at(-1)!.view.top).toContain('AI 분석 중')
    await new Promise(r => setTimeout(r, 1))
    expect(views.at(-1)!.view.top).toContain('빠른')
    expect(controller.state.heardWho).toBe('other')
    finish(full)
    await done
    expect(views.at(-1)!.view.top).toContain('다듬은')
    expect(views.at(-1)!.view.bottom).toContain('1. 다')
  })

  it('AI가 실패한 규칙 답에는 AI 응답 없음을 붙인다', () => {
    const result = { ...decodeByRule('아, 네… 한번 생각해 볼게요.', 'WORK'), aiFailed: true }
    const view = buildView({ mode: 'WORK', utterance: 'x', live: '', history: [], context: [], result, notice: null, demoIndex: -1 })
    expect(view.top).toMatch(/^AI 응답 없음 · /)
  })
})

describe('공용 대화 HUD 상태 줄', () => {
  it('분석 중과 AI 응답 없음을 마이크 상태 대신 보여 준다', async () => {
    const { conversation } = await import('../src/hud/conversation')
    const base = { mode: 'WORK' as const, utterance: 'x', live: '', history: [], context: [], notice: null, demoIndex: -1 }
    expect(conversation({ ...base, result: null, analyzing: true }, '듣는 중', 0).status).toBe('AI 분석 중…')
    const failed = { ...decodeByRule('아, 네… 한번 생각해 볼게요.', 'WORK'), aiFailed: true }
    expect(conversation({ ...base, result: failed }, '듣는 중', 0).status).toBe('AI 응답 없음 · 규칙 답')
    expect(conversation({ ...base, result: decodeByRule('네', 'WORK') }, '듣는 중', 0).status).toBe('듣는 중')
  })
})

describe('AI 답별 이유 → 선택지 이유', () => {
  it('why를 공용 HUD 선택지 이유로 옮기고 가장 높은 답을 추천으로 둔다', async () => {
    const { parseLlmJson } = await import('../src/services/nuanceEngine')
    const r = parseLlmJson(JSON.stringify({ signal: '아쉬움', intent: '더 놀고 싶어요', replies: [{ text: '더 놀고 싶었구나', likability: 20, why: '공감부터' }, { text: '양치 노래 부를까?', likability: 10, why: '놀이로 연결' }, { text: '이제 자야 해', likability: -10 }] }), 'PARENT', 0)!
    expect(r.suggestion).toEqual({ kind: 'choices', items: r.replies, reasons: ['공감부터', '놀이로 연결', ''], preferred: 0, reason: '더 놀고 싶어요' })
    expect(parseLlmJson(JSON.stringify({ signal: 's', intent: 'i', replies: ['a', 'b', 'c'] }), 'WORK', 0)!.suggestion).toBeUndefined()
  })

  it('육아도 중계 AI로 보내고, 실패하면 규칙 + AI 응답 없음', async () => {
    const { fetchImpl, calls } = fakeRelay({ fast: { ms: 1, status: 502 }, full: { ms: 1, status: 502 } })
    const r = await decodeNuance('싫어! 더 놀고 싶어.', 'PARENT', relayOpts(fetchImpl))
    expect(calls.map(c => c.body.mode)).toEqual(['PARENT', 'PARENT'])
    expect(r.aiFailed).toBe(true)
  })
})
