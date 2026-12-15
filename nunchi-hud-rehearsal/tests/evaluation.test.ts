import { describe, expect, it, vi } from 'vitest'
import { ENGINES } from '../scripts/evaluation/engines'
import { createJudge, criteriaOf, judgePrompt, parseJudgment, type Judgment } from '../scripts/evaluation/judge'
import { checkAiAnswers, collectSamples, corpusOf, evaluationTargets, type Decode, type Sample } from '../scripts/evaluation/samples'
import { percentile, qualityIndex, scorecard } from '../scripts/evaluation/score'
import type { Entry } from '../src/hud/modes'
import { decodeByRule, decodeNuance, type NuanceResult } from '../src/services/nuanceEngine'
import { RELAY_DECODE_URL } from '../src/services/relayDecode'
import { CORPUS, type Turn } from './corpus/dialogues'

const ruleDecode: Decode = async (text, mode) => decodeByRule(text, mode)
const result = (over: Partial<NuanceResult> = {}): NuanceResult => ({ ...decodeByRule('가나다', 'WORK'), ...over })
const turn = (meaning: string | null): Turn => ({ text: '가나다', kind: '시험', meaning })
const sample = (over: Partial<Sample> = {}): Sample => ({
  situation: '시험', turn: turn('뜻'), context: [], result: result(), suggestion: { kind: 'choices', items: ['답'] }, firstAnswerMs: over.elapsedMs ?? 100, elapsedMs: 100, ...over,
})
const REPLIES_PASS = { follows: true, grounded: true, tone: true, polite: true }
const judged = (verdicts: Judgment['verdicts']): Judgment => ({ verdicts, reason: '' })

describe('평가 대상', () => {
  it('공용 엔진 항목은 모드마다 하나로 묶고, 자기 해석기가 있는 항목은 따로 둔다', () => {
    const entries: Entry[] = [
      { key: 'a/1', label: '하나', mode: 'WORK', variant: '하나' },
      { key: 'a/2', label: '둘', mode: 'WORK', variant: '둘', decode: ruleDecode },
      { key: 'a/3', label: '셋', mode: 'WORK', variant: '셋' },
      { key: 'b', label: '연애', mode: 'LOVE' },
    ]
    expect(evaluationTargets(entries)).toEqual([
      { label: '회사', mode: 'WORK' },
      { label: '회사 · 둘', mode: 'WORK', decode: ruleDecode },
      { label: '연애', mode: 'LOVE' },
    ])
  })

  it('대화도 이유도 없는 모드는 멈춘다', () => {
    const { LOVE: _, ...missing } = CORPUS
    expect(() => corpusOf('LOVE', missing as typeof CORPUS)).toThrow('LOVE')
    expect(() => corpusOf('LOVE', { ...CORPUS, LOVE: { dialogues: [] } })).toThrow('LOVE')
    expect(corpusOf('LOVE', { ...CORPUS, LOVE: { notEvaluated: '이유' } })).toEqual({ notEvaluated: '이유' })
  })
})

describe('표본 모으기', () => {
  it('앞 문장을 문맥으로, 직전에 화면에 뜬 추천을 shownReplies로 넘기고 반복마다 새로 시작한다', async () => {
    const calls: { text: string; context: string[]; shown?: string[] }[] = []
    const decode: Decode = async (text, _mode, context, extra) => {
      calls.push({ text, context: context.map(t => t.text), shown: extra?.shownReplies })
      return result({ replies: [`${text}1`, `${text}2`], likability: [1, 2] })
    }
    const turns = ['가', '나'].map(text => ({ ...turn(null), text }))
    const samples = await collectSamples([{ situation: '시험', turns }], 'WORK', decode, { repeats: 2, paceMs: 0 })
    const once = [{ text: '가', context: [], shown: [] }, { text: '나', context: ['가'], shown: ['가1', '가2'] }]
    expect(calls).toEqual([...once, ...once])
    expect(samples).toHaveLength(4)
    expect(samples[0].suggestion).toMatchObject({ kind: 'choices', items: ['가1', '가2'] })
  })
})

describe('AI 경로', () => {
  it('중계 설정만으로 앱과 같은 중계 주소를 불러 AI 답을 받는다', async () => {
    const urls: string[] = []
    const fetchImpl: typeof fetch = async url => {
      urls.push(String(url))
      return new Response(JSON.stringify({ result: { signal: '신호', intent: '뜻', replies: ['가', '나', '다'] } }))
    }
    const answer = await decodeNuance('가나다', 'WORK', { ...ENGINES.relay.options({ NUNCHI_ACCESS_CODE: 'synthetic' }), fetchImpl })
    expect(answer.source).toBe('llm')
    expect(new Set(urls)).toEqual(new Set([RELAY_DECODE_URL]))
    await expect(decodeNuance('가나다', 'WORK', { apiFormat: 'relay', relayCode: 'synthetic' })).rejects.toThrow('apiUrl')
  })

  it('AI가 답하지 않으면 긴 실행을 시작하지 않는다', async () => {
    await expect(checkAiAnswers(ruleDecode, 'WORK', '가나다')).rejects.toThrow('AI가 답하지 않아')
    await checkAiAnswers(async () => result({ source: 'llm' }), 'WORK', '가나다')
  })

  it('먼저 뜬 빠른 답과 최종 답의 시간을 따로 잰다', async () => {
    let clock = 0
    const now = vi.spyOn(performance, 'now').mockImplementation(() => clock)
    const decode: Decode = async (_text, _mode, _context, extra) => {
      clock += 700
      extra?.onEarly?.(result({ source: 'llm' }))
      clock += 1800
      return result({ source: 'llm' })
    }
    const samples = await collectSamples([{ situation: '시험', turns: [turn(null)] }], 'WORK', decode, { repeats: 1, paceMs: 0 })
    now.mockRestore()
    expect(samples[0]).toMatchObject({ firstAnswerMs: 700, elapsedMs: 2500 })
    const card = scorecard(samples, null, true)
    expect(card.latency.firstAnswer?.medianMs).toBe(700)
    expect(card.latency.all?.medianMs).toBe(2500)
    expect(card.inTimeRate).toBe(1)
  })
})

describe('심판', () => {
  const options = { apiFormat: 'openai' as const, apiUrl: 'http://localhost/judge', apiKey: '', model: 'synthetic' }
  const reply = (content: string) => new Response(JSON.stringify({ choices: [{ message: { content } }] }))

  it('문장 종류와 화면에 뜬 것에 맞는 항목만 묻는다', () => {
    expect(criteriaOf(sample())).toEqual(['meaning', 'follows', 'grounded', 'tone', 'polite'])
    expect(criteriaOf(sample({ turn: turn(null), suggestion: undefined }))).toEqual(['restraint'])
    expect(criteriaOf(sample({ result: result({ signal: '', intent: '' }) }))).toEqual(['follows', 'grounded', 'tone', 'polite'])
  })

  it('장면과 말투는 모드마다 다르고, 앱 안에 프롬프트가 없는 육아도 있다', () => {
    expect(judgePrompt(sample(), 'BLIND_DATE', ['tone'])).toContain('처음 만난 소개팅 자리')
    expect(judgePrompt(sample(), 'WORK', ['tone'])).toContain('정중한 업무 말투')
    expect(judgePrompt(sample(), 'PARENT', ['tone'])).toContain('아이 눈높이의 다정하고 짧은 반말')
  })

  it('판정이 빠졌거나 예/아니오가 아니면 받아들이지 않는다', () => {
    expect(parseJudgment('답: {"tone":false,"reason":"이유"}', ['tone'])).toEqual({ verdicts: { tone: false }, reason: '이유' })
    expect(() => parseJudgment('{"tone":"yes"}', ['tone'])).toThrow('tone')
    expect(() => parseJudgment('{}', ['tone'])).toThrow('tone')
  })

  it('OpenAI 요청은 생각까지 담을 max_completion_tokens를 쓰고, 추론 모델이 거절할 수 있는 값은 보내지 않는다', async () => {
    let body: Record<string, unknown> = {}
    const judge = createJudge(options, async (_url, init) => {
      body = JSON.parse(String(init?.body))
      return reply(JSON.stringify({ meaning: true, ...REPLIES_PASS }))
    })
    await judge(sample(), 'WORK')
    expect(body).toMatchObject({ model: 'synthetic', max_completion_tokens: 25000 })
    expect(body).not.toHaveProperty('max_tokens')
    expect(body).not.toHaveProperty('temperature')
  })

  it('잘못된 답은 다시 묻고, 계속 실패하면 점수를 지어내지 않고 멈춘다', async () => {
    const answers = [() => reply('모름'), () => reply(JSON.stringify({ meaning: true, ...REPLIES_PASS }))]
    const judge = createJudge(options, async () => answers.shift()!())
    expect((await judge(sample(), 'WORK')).verdicts).toEqual({ meaning: true, ...REPLIES_PASS })
    await expect(createJudge(options, async () => new Response('', { status: 401 }))(sample(), 'WORK')).rejects.toThrow('HTTP 401')
  })
})

describe('점수표', () => {
  it('부분 점수를 가중 평균하고, 없는 부분은 가중치에서 뺀다', () => {
    expect(qualityIndex({ meaning: 1, restraint: 0, replies: 0.5 })).toBeCloseTo(60)
    expect(qualityIndex({ meaning: null, restraint: null, replies: 0.5 })).toBeCloseTo(50)
    expect(qualityIndex({ meaning: null, restraint: null, replies: null })).toBeNull()
  })

  it('숨은 뜻·절제는 해당 문장만, 추천은 네 항목의 평균으로 낸다', () => {
    const samples = [sample(), sample(), sample({ turn: turn(null) })]
    const card = scorecard(samples, [
      judged({ meaning: true, ...REPLIES_PASS }),
      judged({ meaning: false, ...REPLIES_PASS }),
      judged({ restraint: true, ...REPLIES_PASS, tone: false, polite: false }),
    ], false)
    expect(card.parts.meaning).toBeCloseTo(0.5)
    expect(card.parts.restraint).toBe(1)
    expect(card.parts.replies).toBeCloseTo(2.5 / 3)
  })

  it('추천이 일부 문장에서만 빠지면 0점, 모드가 추천을 아예 안 보이면 채점하지 않는다', () => {
    const silent = sample({ suggestion: undefined })
    expect(scorecard([sample(), silent], [judged({ meaning: true, ...REPLIES_PASS }), judged({ meaning: true })], false).parts.replies).toBe(0.5)
    expect(scorecard([silent], [judged({ meaning: true })], false).parts.replies).toBeNull()
  })

  it('룰이 대신 답한 호출은 지연에 남고 제때 답한 것으로 치지 않는다', () => {
    const ai = sample({ result: result({ source: 'llm' }), elapsedMs: 500 })
    const slowAi = sample({ result: result({ source: 'llm' }), elapsedMs: 2500 })
    const fallback = sample({ elapsedMs: 10 })
    const card = scorecard([ai, slowAi, fallback, fallback], null, true)
    expect(card.aiAnswerRate).toBe(0.5)
    expect(card.inTimeRate).toBe(0.25)
    expect(card.latency.all).toEqual({ count: 4, medianMs: 10, p95Ms: 2500 })
    expect(card.latency.fullContext).toBeNull()
    expect(card.index).toBeNull()
  })

  it('백분위수는 최근접 순위로 고른다', () => {
    const sorted = Array.from({ length: 20 }, (_, i) => i + 1)
    expect(percentile(sorted, 0.5)).toBe(10)
    expect(percentile(sorted, 0.95)).toBe(19)
    expect(percentile([7], 0.95)).toBe(7)
  })
})
