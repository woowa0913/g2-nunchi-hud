import { describe, expect, it } from 'vitest'
import {
  EMOTIONS,
  REPLY_COUNT,
  MAX_LINE,
  RULES,
  clampLine,
  decodeByRule,
  decodeNuance,
  lineLength,
  parseLlmJson,
  quantify,
  type Mode,
  type NuanceResult,
} from '../src/services/nuanceEngine'
import {
  DEMO_UTTERANCES,
  HEARD_BUDGET,
  buildView,
  createController,
  fitHeard,
  bestReplyIndex,
  joinSignalLine,
  likabilityTag,
  replyLine,
  type HudView,
} from '../src/hud/controller'

function expectValidLines(r: NuanceResult) {
  expect(r.replies).toHaveLength(REPLY_COUNT)
  expect(new Set(r.replies).size).toBe(REPLY_COUNT)
  expect(r.likability).toHaveLength(REPLY_COUNT)
  for (const d of r.likability) {
    expect(Number.isInteger(d)).toBe(true)
    expect(Math.abs(d)).toBeLessThanOrEqual(30)
  }
  for (const line of [r.signal, r.intent, ...r.replies]) {
    expect(line.length).toBeGreaterThan(0)
    expect(lineLength(line)).toBeLessThanOrEqual(MAX_LINE)
  }
  expect(EMOTIONS).toContain(r.emotion)
  expect(r.percent).toBeGreaterThan(0)
  expect(r.percent).toBeLessThanOrEqual(100)
}

const WORK_FIXTURES: Array<[string, string]> = [
  ['아, 네… 한번 생각해 볼게요.', 'work-soft-no'],
  ['와, 참 잘~한다. 대단하시네요.', 'work-irony'],
  ['언제 밥 한번 먹어요.', 'work-meal'],
  ['바쁘실 텐데 오늘은 여기까지 하죠.', 'work-wrap-up'],
]

const LOVE_FIXTURES: Array<[string, string]> = [
  ['오빠는 참 좋은 사람이에요.', 'love-friendzone'],
  ['사실 다른 분도 알아보고 있어요.', 'love-keeping-options'],
  ['어제 누구랑 있었어?', 'love-jealous'],
  ['나 뭐 달라진 거 없어?', 'love-test'],
  ['저녁? 아무거나 먹자.', 'love-whatever'],
  ['아니야, 괜찮아. 신경 쓰지 마.', 'love-not-ok'],
  ['미안, 요즘 좀 바빠서.', 'love-busy'],
  ['오늘 피곤해서 먼저 잘게.', 'love-good-night'],
  ['다음에 보자, 연락할게.', 'love-someday'],
  ['지금 뭐 해?', 'love-interest'],
]

const BLIND_DATE_FIXTURES: Array<[string, string]> = [
  ['다음엔 제가 살게요.', 'blind-date-after'],
  ['정말 좋은 분 같아요.', 'blind-date-polite-praise'],
  ['내일 일찍 출근해야 해서요.', 'blind-date-wrap-up'],
  ['기회 되면 또 봬요.', 'blind-date-someday'],
  ['이상형이 어떻게 되세요?', 'blind-date-ideal-type'],
  ['주말에는 보통 뭐 하세요?', 'blind-date-interest'],
]

const COUPLE_FIXTURES: Array<[string, string]> = [
  ['뭐가 미안한데?', 'couple-sorry-what'],
  ['오늘 무슨 날인지 알아?', 'couple-anniversary'],
  ['와, 참 잘~한다.', 'couple-irony'],
  ['아니야, 괜찮아. 신경 쓰지 마.', 'couple-not-ok'],
  ['저녁? 아무거나 먹자.', 'couple-whatever'],
  ['나 뭐 달라진 거 없어?', 'couple-test'],
  ['요즘 좀 변한 것 같아.', 'couple-changed'],
  ['어제 왜 연락이 없었어?', 'couple-contact'],
  ['어제 누구랑 있었어?', 'couple-jealous'],
  ['다른 커플은 주말마다 여행 가던데.', 'couple-compare'],
  ['우리 얘기 좀 하자.', 'couple-talk'],
  ['우리 결혼은 언제 할 거야?', 'couple-future'],
  ['요즘 많이 바쁘지?', 'couple-busy'],
  ['오늘 진짜 피곤해.', 'couple-tired'],
  ['지금 뭐 해? 보고 싶어.', 'couple-miss'],
]

const LOW_SQ_FIXTURES: Array<[string, string, string]> = [
  ['아니 그게 아니라, 정확히는 10분이 아니고 12분 늦었잖아.', 'work-miss-point', '맥 못 짚음'],
  ['아 그래? 나도 그런 적 있는데, 나 때는 말이야 훨씬 심했어.', 'work-monologue', '혼자 떠듦'],
  ['기분 나쁘게 듣지 말고, 솔직히 말해서 너 요즘 살쪘더라.', 'work-no-filter', '필터 없음'],
]

describe('회사 모드 룰 디코딩', () => {
  it.each(WORK_FIXTURES)('%s → %s', (text, ruleId) => {
    const r = decodeByRule(text, 'WORK')
    expect(r.ruleId).toBe(ruleId)
    expect(r.source).toBe('rule')
    expectValidLines(r)
  })
})

describe('연애 모드 룰 디코딩', () => {
  it.each(LOVE_FIXTURES)('%s → %s', (text, ruleId) => {
    const r = decodeByRule(text, 'LOVE')
    expect(r.ruleId).toBe(ruleId)
    expectValidLines(r)
  })
})

describe('소개팅 모드 룰 디코딩', () => {
  it.each(BLIND_DATE_FIXTURES)('%s → %s', (text, ruleId) => {
    const r = decodeByRule(text, 'BLIND_DATE')
    expect(r.ruleId).toBe(ruleId)
    expectValidLines(r)
  })
})

describe('오래된 연인 모드 룰 디코딩', () => {
  it.each(COUPLE_FIXTURES)('%s → %s', (text, ruleId) => {
    const r = decodeByRule(text, 'COUPLE')
    expect(r.ruleId).toBe(ruleId)
    expectValidLines(r)
  })

  it('같은 말도 썸 단계와 오래된 연인은 다르게 읽고, 답은 편한 반말이다', () => {
    expect(decodeByRule('요즘 좀 바빠서.', 'LOVE').signal).toBe('바쁨 핑계')
    const r = decodeByRule('요즘 좀 바빠서.', 'COUPLE')
    expect(r.signal).toBe('우선순위 확인')
    expect(r.replies.every(line => !/요[?!.]?$/.test(line))).toBe(true)
  })

  it('오래된 연인 모드는 그 장면의 프롬프트로 LLM을 부른다', async () => {
    let prompt = ''
    const fetchImpl = (async (_url: unknown, init?: RequestInit) => {
      prompt = JSON.parse(String(init?.body)).messages[0].content
      return new Response('{}')
    }) as typeof fetch
    await decodeNuance('괜찮아.', 'COUPLE', { apiKey: 'test-key', fetchImpl })
    expect(prompt).toContain('1년 넘게 사귀어')
    expect(prompt).toContain('습관처럼 하는 사과는 피하고')
  })
})

describe('사회적 지능 낮은 말투 3종', () => {
  it.each(LOW_SQ_FIXTURES)('%s → %s', (text, ruleId, signal) => {
    const r = decodeByRule(text, 'WORK')
    expect(r.ruleId).toBe(ruleId)
    expect(r.signal).toBe(signal)
    expectValidLines(r)
  })
})

describe('20자 제한', () => {
  it('모든 룰의 줄이 비어 있지 않고 20자 이내, 답변은 서로 다른 3개', () => {
    for (const rule of RULES) {
      expect(rule.replies, rule.id).toHaveLength(REPLY_COUNT)
      expect(new Set(rule.replies).size, rule.id).toBe(REPLY_COUNT)
      expect(rule.likability, rule.id).toHaveLength(REPLY_COUNT)
      for (const line of [rule.signal, rule.intent, ...rule.replies]) {
        expect(line.length, `${rule.id}: ${line}`).toBeGreaterThan(0)
        expect(lineLength(line), `${rule.id}: ${line}`).toBeLessThanOrEqual(MAX_LINE)
      }
    }
  })

  it('룰에 안 걸리는 문장도 같은 형식으로 답한다', () => {
    for (const mode of ['WORK', 'LOVE', 'BLIND_DATE', 'COUPLE'] as Mode[]) {
      const r = decodeByRule('오늘 날씨가 맑네요', mode)
      expect(r.ruleId).toBe('unclear')
      expectValidLines(r)
    }
  })

  it('빈 입력에도 멈추지 않는다', () => {
    expectValidLines(decodeByRule('', 'WORK'))
  })

  it('clampLine은 긴 문장을 20자로 자르고 빈 값은 대체한다', () => {
    expect(lineLength(clampLine('가'.repeat(40), 'x'))).toBe(MAX_LINE)
    expect(clampLine('   ', '대체')).toBe('대체')
    expect(clampLine(undefined, '대체')).toBe('대체')
  })
})

describe('감정 정량화', () => {
  it('가장 큰 감정과 퍼센트를 낸다', () => {
    const q = quantify({ 부정: 60, 확신: 30, 긍정: 10 })
    expect(q.emotion).toBe('부정')
    expect(q.percent).toBe(60)
    expect(Object.keys(q.emotions)).toHaveLength(EMOTIONS.length)
  })

  it('같은 입력이면 항상 같은 결과(결정적)', () => {
    const a = decodeByRule('아, 네… 한번 생각해 볼게요.', 'WORK')
    const b = decodeByRule('아, 네… 한번 생각해 볼게요.', 'WORK')
    expect(a).toEqual(b)
    expect(a.emotion).toBe('부정')
    expect(a.percent).toBe(55)
  })

  it('반어법은 부정이 가장 크다', () => {
    const r = decodeByRule('와, 참 잘~한다. 대단하시네요.', 'WORK')
    expect(r.emotion).toBe('부정')
    expect(r.percent).toBe(45)
  })

  it('물음표가 있으면 질의 비중이 올라간다', () => {
    const r = decodeByRule('이거 언제까지 하면 돼요?', 'WORK')
    expect(r.emotion).toBe('질의')
    expect(r.emotions.질의).toBeGreaterThan(r.emotions.확신)
  })

  it('가중치가 없으면 0으로 나누지 않는다', () => {
    const q = quantify({})
    expect(q.percent).toBe(100)
  })
})

describe('LLM 경로와 폴백', () => {
  const text = '아, 네… 한번 생각해 볼게요.'

  it('API 키가 없으면 fetch 없이 룰 폴백', async () => {
    let called = false
    const fetchImpl = (async () => {
      called = true
      return new Response('{}')
    }) as typeof fetch
    const r = await decodeNuance(text, 'WORK', { fetchImpl })
    expect(called).toBe(false)
    expect(r.source).toBe('rule')
  })

  it('프롬프트가 없는 모드는 키가 있어도 fetch 없이 룰로 해석한다', async () => {
    let called = false
    const fetchImpl = (async () => {
      called = true
      return new Response('{}')
    }) as typeof fetch
    const r = await decodeNuance(text, 'PARENT', { apiKey: 'test-key', fetchImpl })
    expect(called).toBe(false)
    expect(r.source).toBe('rule')
  })

  it('소개팅 모드는 소개팅 장면의 프롬프트로 LLM을 부른다', async () => {
    let prompt = ''
    const fetchImpl = (async (_url: unknown, init?: RequestInit) => {
      prompt = JSON.parse(String(init?.body)).messages[0].content
      return new Response('{}')
    }) as typeof fetch
    await decodeNuance('정말 좋은 분 같아요.', 'BLIND_DATE', { apiKey: 'test-key', fetchImpl })
    expect(prompt).toContain('처음 만난 소개팅 자리')
  })

  it('네트워크 오류면 룰 폴백', async () => {
    const fetchImpl = (async () => {
      throw new Error('offline')
    }) as typeof fetch
    const r = await decodeNuance(text, 'WORK', { apiKey: 'test-key', fetchImpl })
    expect(r.source).toBe('rule')
    expect(r.ruleId).toBe('work-soft-no')
  })

  it('HTTP 오류(예: 401)면 룰 폴백', async () => {
    const fetchImpl = (async () => new Response('nope', { status: 401 })) as typeof fetch
    const r = await decodeNuance(text, 'WORK', { apiKey: 'test-key', fetchImpl })
    expect(r.source).toBe('rule')
  })

  it('시간 초과면 룰 폴백', async () => {
    const fetchImpl = ((_url: unknown, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')))
      })) as typeof fetch
    const r = await decodeNuance(text, 'WORK', { apiKey: 'test-key', fetchImpl, timeoutMs: 20 })
    expect(r.source).toBe('rule')
  })

  it('형식이 깨진 응답이면 룰 폴백', async () => {
    const body = JSON.stringify({ content: [{ type: 'text', text: '죄송하지만 모르겠어요' }] })
    const fetchImpl = (async () => new Response(body)) as typeof fetch
    const r = await decodeNuance(text, 'WORK', { apiKey: 'test-key', fetchImpl })
    expect(r.source).toBe('rule')
  })

  it('OpenAI 호환 게이트웨이: Bearer 키로 chat/completions를 부르고 choices에서 답을 읽는다', async () => {
    const payload = { signal: '친구 선 긋기', intent: '이성으로는 아직', replies: ['고마워요', '더 궁금해요', '천천히 알아가요'], emotions: { 부정: 60, 호감: 40 } }
    let url = ''
    let headers: Record<string, string> = {}
    let sent: { model?: string; messages?: Array<{ content: string }>; chat_template_kwargs?: { enable_thinking?: boolean } } = {}
    const fetchImpl = (async (u: unknown, init?: RequestInit) => {
      url = String(u)
      headers = init?.headers as Record<string, string>
      sent = JSON.parse(String(init?.body))
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(payload) } }] }))
    }) as typeof fetch
    const opts = { apiFormat: 'openai' as const, apiUrl: 'https://gw.example/v1/chat/completions', model: 'some-model', fetchImpl }
    const r = await decodeNuance('좋은 사람이에요.', 'LOVE', { ...opts, apiKey: 'test-key' })
    expect(url).toBe('https://gw.example/v1/chat/completions')
    expect(headers.authorization).toBe('Bearer test-key')
    expect(headers['x-api-key']).toBeUndefined()
    expect(sent.model).toBe('some-model')
    expect(sent.chat_template_kwargs?.enable_thinking).toBe(false) // 생각 과정을 꺼야 답이 안 잘린다
    expect(sent.messages?.[0].content).toContain('좋은 사람이에요.')
    expect(r.source).toBe('llm')
    expect(r.percent).toBe(60)
    // 프록시가 키를 붙이는 경우: 키 없이 부르고 인증 헤더를 넣지 않는다
    const viaProxy = await decodeNuance('좋은 사람이에요.', 'LOVE', { ...opts, keyViaProxy: true })
    expect(viaProxy.source).toBe('llm')
    expect(headers.authorization).toBeUndefined()
  })

  it('20자가 넘는 답에도 그 답의 이유와 유형이 붙는다', () => {
    const texts = ['이 답변은 스무 글자를 넘도록 일부러 길게 쓴 첫째 문장입니다', '이 답변은 스무 글자를 넘도록 일부러 길게 쓴 둘째 문장입니다', '짧은 답']
    const r = parseLlmJson(JSON.stringify({ signal: '신호', intent: '속뜻', replies: texts.map((text, i) => ({ text, why: `이유 ${i}`, style: ['bond', 'pro', 'listen'][i] })) }), 'WORK', 0)!
    expect(r.suggestion).toMatchObject({ items: texts, reasons: ['이유 0', '이유 1', '이유 2'] })
    expect(r.styles).toEqual(['bond', 'pro', 'listen'])
  })

  it('정상 응답은 LLM 결과를 쓰되 속뜻만 20자로 자르고 답은 끝까지 남긴다', async () => {
    const payload = {
      signal: '완곡한 거절',
      intent: '이 문장은 일부러 스무 글자를 훨씬 넘게 길게 쓴 숨은 의도입니다',
      replies: ['천천히 보세요', '걸리는 점 있으세요?', '이 답변은 스무 글자를 넘도록 일부러 길게 쓴 문장입니다'],
      emotions: { 부정: 70, 확신: 30 },
    }
    const body = JSON.stringify({ content: [{ type: 'text', text: '```json\n' + JSON.stringify(payload) + '\n```' }] })
    const fetchImpl = (async () => new Response(body)) as typeof fetch
    const r = await decodeNuance(text, 'WORK', { apiKey: 'test-key', fetchImpl })
    expect(r.source).toBe('llm')
    expect(r.emotion).toBe('부정')
    expect(r.percent).toBe(70)
    expect(lineLength(r.intent)).toBeLessThanOrEqual(MAX_LINE)
    expect(r.replies).toEqual(payload.replies)
  })
})

describe('직접 말할 답변', () => {
  it('지시문이 아니라 말하는 문장이다 (명사형 지침 금지)', () => {
    // "~하기", "~제시", "~전환" 같은 행동 지침 어미로 끝나면 안 된다.
    for (const rule of RULES) {
      for (const line of rule.replies) {
        expect(line, `${rule.id}: ${line}`).not.toMatch(/(하기|보기|묻기|짚기|말기|웃기|제시|전환|회수|경청|인사|확인|연락)$/)
        // 오래된 연인 모드의 답은 편한 반말이라 존댓말 어미 검사에서 뺀다
        if (rule.mode !== 'COUPLE') expect(line, `${rule.id}: ${line}`).toMatch(/(요|죠|다)[?!.]?$/)
      }
    }
  })
})

describe('대화 문맥 (LLM 연결 시에만)', () => {
  const llmBody = JSON.stringify({
    content: [{ type: 'text', text: JSON.stringify({ signal: '서운함 누적', intent: '계속 참아온 불만', replies: ['그동안 미안했어요'], emotions: { 부정: 80, 적개심: 20 } }) }],
  })

  it('LLM 요청에 앞 대화를 오래된 순서로 넣고, 반영한 개수를 결과에 적는다', async () => {
    let sent = ''
    const fetchImpl = (async (_url: unknown, init?: RequestInit) => {
      sent = JSON.parse(String(init?.body)).messages[0].content
      return new Response(llmBody)
    }) as typeof fetch
    const history = ['어제도 늦었잖아.', '연락도 없었고.']
    const r = await decodeNuance('괜찮아.', 'LOVE', { apiKey: 'test-key', fetchImpl, history })
    expect(sent).toContain('어제도 늦었잖아.')
    expect(sent.indexOf('어제도 늦었잖아.')).toBeLessThan(sent.indexOf('연락도 없었고.'))
    expect(sent.indexOf('연락도 없었고.')).toBeLessThan(sent.indexOf('Latest utterance'))
    expect(r.source).toBe('llm')
    expect(r.contextTurns).toBe(2)
    expect(r.percent).toBe(80)
  })

  it('앞 대화는 최근 6개까지만 보낸다', async () => {
    let sent = ''
    const fetchImpl = (async (_url: unknown, init?: RequestInit) => {
      sent = JSON.parse(String(init?.body)).messages[0].content
      return new Response(llmBody)
    }) as typeof fetch
    const history = Array.from({ length: 9 }, (_, i) => `말 ${i + 1}번`)
    const r = await decodeNuance('괜찮아.', 'LOVE', { apiKey: 'test-key', fetchImpl, history })
    expect(r.contextTurns).toBe(6)
    expect(sent).not.toContain('말 3번')
    expect(sent).toContain('말 4번')
  })

  it('LLM이 없으면 문맥을 줘도 룰 폴백은 마지막 문장만 본다 (결과가 같다)', async () => {
    const withContext = await decodeNuance('괜찮아.', 'LOVE', { history: ['어제도 늦었잖아.', '연락도 없었고.'] })
    const without = await decodeNuance('괜찮아.', 'LOVE')
    expect(withContext).toEqual(without)
    expect(withContext.source).toBe('rule')
    expect(withContext.contextTurns).toBe(0)
  })

  it('컨트롤러: 입력한 말은 문맥으로 쌓이고, 탭 데모와 새 대화는 문맥을 비운다', async () => {
    const seen: string[][] = []
    const controller = createController({
      render: () => {},
      decode: async (t, m, context) => {
        seen.push(context.map(c => c.text))
        return decodeByRule(t, m)
      },
    })
    await controller.submit('어제도 늦었잖아.')
    await controller.submit('연락도 없었고.')
    await controller.submit('괜찮아.')
    expect(seen).toEqual([[], ['어제도 늦었잖아.'], ['어제도 늦었잖아.', '연락도 없었고.']])
    await controller.tap()
    expect(seen.at(-1)).toEqual([])
    await controller.submit('그래서 어떻게 할 거야?')
    expect(seen.at(-1)).toEqual([])
    await controller.submit('말해 봐.')
    expect(seen.at(-1)).toEqual(['그래서 어떻게 할 거야?'])
    controller.resetContext()
    await controller.submit('안녕하세요.')
    expect(seen.at(-1)).toEqual([])
  })
})

describe('HUD 컨트롤러', () => {
  function setup() {
    const views: HudView[] = []
    const timers: Array<() => void> = []
    const controller = createController({
      render: view => views.push(view),
      decode: async (t, m) => decodeByRule(t, m),
      setTimer: fn => timers.push(fn),
      clearTimer: () => {},
    })
    return { controller, views, timers }
  }

  it('데모 발화는 회사·연애·소개팅·오래된 연인 2종씩', () => {
    for (const mode of ['WORK', 'LOVE', 'BLIND_DATE', 'COUPLE'] as Mode[]) {
      expect(DEMO_UTTERANCES.filter(d => d.mode === mode), mode).toHaveLength(2)
    }
    for (const demo of DEMO_UTTERANCES) {
      expect(decodeByRule(demo.text, demo.mode).ruleId).not.toBe('unclear')
    }
  })

  it('탭은 지금 모드의 예시만 돌고 모드를 바꾸지 않는다', async () => {
    const { controller, views } = setup()
    controller.start()
    const signals: string[] = []
    for (let i = 0; i < 3; i++) {
      await controller.tap()
      signals.push(views.at(-1)!.top.split(' · ')[0])
    }
    expect(signals).toEqual(['완곡한 거절', '반어법 감지', '완곡한 거절'])
    expect(controller.state.mode).toBe('WORK')
    controller.enter('LOVE', true)
    await controller.tap()
    expect(views.at(-1)!.top).toContain('[연애 데모]')
    expect(controller.state.mode).toBe('LOVE')
  })

  it('모드 전환(안경 위로 밀기)은 회사 ↔ 연애를 바꾸고 알림을 띄웠다가 지운다', async () => {
    const { controller, views, timers } = setup()
    controller.start()
    expect(views.at(-1)!.top).toBe('눈치코치 · [회사]')
    await controller.toggleMode()
    expect(controller.state.mode).toBe('LOVE')
    expect(views.at(-1)!.top).toBe('모드: 연애')
    timers.at(-1)!()
    expect(views.at(-1)!.top).toContain('[연애]')
    await controller.toggleMode()
    expect(controller.state.mode).toBe('WORK')
  })

  it('모드를 바꾸고 다시 해석이 늦으면 알림을 유지한다(옛 모드 결과를 새 모드 이름으로 보이지 않음)', async () => {
    const views: HudView[] = []
    const timers: Array<() => void> = []
    let release: () => void = () => {}
    const controller = createController({
      render: view => views.push(view),
      decode: async (t, m) => {
        if (m === 'LOVE') await new Promise<void>(r => (release = r)) // 느린 AI 응답 흉내
        return decodeByRule(t, m)
      },
      setTimer: fn => timers.push(fn),
      clearTimer: () => {},
    })
    await controller.submit('아, 네… 한번 생각해 볼게요.')
    expect(views.at(-1)!.top).toContain('완곡한 거절 · [회사]')
    const toggled = controller.toggleMode()
    timers.at(-1)!() // 알림 2초가 먼저 지남
    expect(views.at(-1)!.top).toBe('모드: 연애')
    expect(views.some(v => v.top.includes('완곡한 거절 · [연애]'))).toBe(false)
    release()
    await toggled
    expect(views.at(-1)!.top).toContain('[연애]')
    expect(views.at(-1)!.top).not.toContain('완곡한 거절')
  })

  it('대화 첫 화면 안내: 탭·길게(마이크)·두 번 탭(대화 끝내기). 밀기로 모드를 바꾼다는 안내는 없다', () => {
    const { controller, views } = setup()
    controller.start()
    const text = Object.values(views.at(-1)!).join('\n')
    expect(text).toContain('탭: 예시 문장')
    expect(text).toContain('길게 누르기: 마이크')
    expect(text).toContain('두 번 탭: 대화 끝내기')
    expect(text).not.toMatch(/밀기/)
    controller.enter('WORK', true)
    expect(Object.values(views.at(-1)!).join('\n')).toContain('탭: 데모 대화 시작')
  })

  it('새 대화(안경 아래로 밀기)는 지난 말·결과·문맥을 비우고 모드는 유지한다', async () => {
    const { controller, views } = setup()
    await controller.toggleMode()
    await controller.submit('나 뭐 달라진 거 없어?')
    expect(views.at(-1)!.heard).toBe('나 뭐 달라진 거 없어?')
    controller.newConversation()
    const s = controller.state
    expect(s.utterance).toBe('')
    expect(s.result).toBeNull()
    expect(s.history).toEqual([])
    expect(s.mode).toBe('LOVE')
    expect(views.at(-1)!.heard).toBe('')
    expect(views.at(-1)!.top).toBe('눈치코치 · [연애]')
  })

  it('같은 말도 모드에 따라 다르게 읽는다', () => {
    expect(decodeByRule('오빠는 참 좋은 사람이에요.', 'LOVE').signal).toBe('친구 선 긋기')
    expect(decodeByRule('오빠는 참 좋은 사람이에요.', 'WORK').ruleId).toBe('unclear')
    expect(decodeByRule('한번 생각해 볼게요.', 'LOVE').ruleId).toBe('unclear')
    expect(decodeByRule('정말 좋은 분 같아요.', 'LOVE').signal).toBe('친구 선 긋기')
    expect(decodeByRule('정말 좋은 분 같아요.', 'BLIND_DATE').signal).toBe('예의상 칭찬')
  })

  it('텍스트 입력을 디코딩해 3단에 표시한다', async () => {
    const { controller, views } = setup()
    await controller.submit('언제 밥 한번 먹어요.')
    const view = views.at(-1)!
    expect(view.top).toBe('인사치레 · [회사] 긍정 50%')
    expect(view.mid).toBe('실제 약속은 아니에요')
    expect(view.bottom).toBe(
      '1. 좋죠, 저도 반가웠어요 (호감도 15% 상승)\n2. 네, 조만간 연락드릴게요 (호감도 10% 상승)\n3. 말씀만으로도 감사해요 (호감도 10% 상승)',
    )
  })

  it('LLM이 답변을 1개만 주면 대체 문구로 3개를 채운다', async () => {
    const payload = { signal: '완곡한 거절', intent: '사실상 거절', replies: ['천천히 보세요'], emotions: { 부정: 100 } }
    const body = JSON.stringify({ content: [{ type: 'text', text: JSON.stringify(payload) }] })
    const fetchImpl = (async () => new Response(body)) as typeof fetch
    const r = await decodeNuance('아무 말', 'WORK', { apiKey: 'test-key', fetchImpl })
    expect(r.source).toBe('llm')
    expect(r.replies[0]).toBe('천천히 보세요')
    expect(r.replies).toHaveLength(REPLY_COUNT)
  })

  it('대화 줄: 말하는 도중에는 그 글자를, 확정되면 그 문장을 보여 준다', async () => {
    const { controller, views } = setup()
    controller.hear('언제 밥')
    expect(views.at(-1)!.heard).toBe('언제 밥')
    expect(views.at(-1)!.top).toContain('눈치코치') // 아직 디코딩 전
    await controller.submit('언제 밥 한번 먹어요.')
    expect(views.at(-1)!.heard).toBe('언제 밥 한번 먹어요.')
    expect(views.at(-1)!.top).toContain('인사치레')
  })

  it('대화 줄: 길면 앞을 자르고 최근 부분만 한 줄 폭 안에 보여 준다', () => {
    const width = (t: string) => [...t].reduce((n, ch) => n + ((ch.codePointAt(0) ?? 0) > 0x2e7f ? 2 : 1), 0)
    expect(fitHeard('  짧은   말  ')).toBe('짧은 말')
    expect(fitHeard('')).toBe('')
    const long = fitHeard('가나다라마바사 '.repeat(10) + '마지막 말이에요')
    expect(long.startsWith('…')).toBe(true)
    expect(long.endsWith('마지막 말이에요')).toBe(true)
    expect(width(long)).toBeLessThanOrEqual(HEARD_BUDGET)
    expect(width(fitHeard('The quick brown fox jumps over the lazy dog again and again and again'))).toBeLessThanOrEqual(HEARD_BUDGET)
  })

  it('신호 줄: 한 줄에 들어가면 붙이고, 넘치면 두 줄로 나눈다', () => {
    expect(joinSignalLine('완곡한 거절', '[회사] 부정 55%')).toBe('완곡한 거절 · [회사] 부정 55%')
    expect(joinSignalLine('가'.repeat(20), '[회사] 비호감 100%')).toBe('가'.repeat(20) + '\n[회사] 비호감 100%')
  })

  it('호감도 꼬리표: 상승·하락·변화 없음, 짧은 형태', () => {
    expect(likabilityTag(10)).toBe('(호감도 10% 상승)')
    expect(likabilityTag(-5)).toBe('(호감도 5% 하락)')
    expect(likabilityTag(0)).toBe('(호감도 변화 없음)')
    expect(replyLine(1, '천천히 생각해 보세요', 15)).toBe('1. 천천히 생각해 보세요 (호감도 15% 상승)')
    // 20자짜리 긴 답변은 한 줄에 안 들어가므로 짧은 꼬리표로 바뀐다
    expect(replyLine(2, '가'.repeat(20), 10)).toBe('2. ' + '가'.repeat(20) + ' (+10%)')
  })

  it('LLM이 준 답변별 호감도를 쓰고, 범위를 벗어나면 -30~30으로 자른다', async () => {
    const payload = {
      signal: '완곡한 거절',
      intent: '사실상 거절',
      replies: [
        { text: '천천히 보세요', likability: 12 },
        { text: '왜 안 되는데요?', likability: -80 },
        { text: '다음에 봬요', likability: '모름' },
      ],
      emotions: { 부정: 100 },
    }
    const body = JSON.stringify({ content: [{ type: 'text', text: JSON.stringify(payload) }] })
    const fetchImpl = (async () => new Response(body)) as typeof fetch
    const r = await decodeNuance('아무 말', 'WORK', { apiKey: 'test-key', fetchImpl })
    expect(r.replies).toEqual(['천천히 보세요', '왜 안 되는데요?', '다음에 봬요'])
    expect(r.likability).toEqual([12, -30, 5])
  })

  it('호감도가 가장 높은 답변을 진하게 표시할 줄로 고른다', async () => {
    expect(bestReplyIndex([10, 15, 5])).toBe(1)
    expect(bestReplyIndex([10, 10, 5])).toBe(0) // 같으면 앞의 것
    expect(bestReplyIndex([-5, -10, -20])).toBe(0)
    expect(bestReplyIndex([])).toBe(-1)
    const { controller, views } = setup()
    controller.start()
    expect(views.at(-1)!.best).toBe(-1) // 시작 화면에는 답변이 없다
    await controller.submit('와, 참 잘~한다. 대단하시네요.')
    const view = views.at(-1)!
    expect(view.best).toBe(1)
    expect(view.bottom.split('\n')[view.best]).toBe('2. 불편하셨다면 죄송해요 (호감도 15% 상승)')
  })

  it('연애 모드 화면: 모드 이름과 답변이 연애 말투로 나온다', () => {
    const result = decodeByRule('오빠는 참 좋은 사람이에요.', 'LOVE')
    const view = buildView({ mode: 'LOVE', utterance: 'x', live: '', history: [], context: [], result, notice: null, demoIndex: 0 })
    expect(view.top).toBe('친구 선 긋기 · [연애] 부정 45%')
    expect(view.bottom.split('\n')[view.best]).toBe('3. 천천히 알아가도 될까요? (호감도 15% 상승)')
  })

  it('숨은 뜻을 못 찾으면 감정 비율 없이 모드만 보인다(신호 불명확 · 확신 100% 모순 방지)', () => {
    const result = decodeByRule('괜찮아요. 신경 쓰지 마세요.', 'WORK')
    expect(result.ruleId).toBe('unclear')
    const view = buildView({ mode: 'WORK', utterance: 'x', live: '', history: [], context: [], result, notice: null, demoIndex: 0 })
    expect(view.top).not.toMatch(/%/)
    expect(view.top).toContain('[회사]')
  })
})

describe('오래된 연인 모드: 사과는 한 번만', () => {
  it('둘째 사과부터는 사과 말만 떼고 이유를 남긴다', async () => {
    const { limitApologies } = await import('../src/services/nuanceEngine')
    expect(limitApologies(['약속 잊은 게 미안해', '내가 무심했지, 미안해', '미안, 많이 기다렸지'])).toEqual(['약속 잊은 게 미안해', '내가 무심했지', '많이 기다렸지'])
    expect(limitApologies([{ text: '미안해', likability: 5 }, { text: '정말 미안해', likability: 3 }])).toEqual([{ text: '미안해', likability: 5 }, { text: '정말 미안해', likability: 3 }])
    expect(limitApologies(['나도 사랑해', '고마워'])).toEqual(['나도 사랑해', '고마워'])
  })
})
