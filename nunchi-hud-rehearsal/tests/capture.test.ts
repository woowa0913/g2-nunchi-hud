import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { createServer, request } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { lastShownAnswer, parseConversation, unjudgedTurns, type StoredConversation, type StoredRecord, type StoredTurn } from '../replay/conversation'
import { findings, summarize, usedReplies } from '../replay/summary'
import { captureMiddleware, isThisComputer } from '../scripts/captureServer'
import { livePrompt } from '../scripts/evaluation/liveJudge'
import { CAPTURE_PATH, type CaptureHeader, type CaptureRecord } from '../src/capture/format'
import { createLiveCapture } from '../src/capture/liveCapture'
import { createRecorder } from '../src/capture/recorder'
import { createController, type ControllerDeps } from '../src/hud/controller'
import { decodeByRule, type NuanceResult } from '../src/services/nuanceEngine'

const header: CaptureHeader = { id: '20000101000000-abcdef', startedAt: '2000-01-01T00:00:00.000Z', mode: 'WORK', label: '시험', demo: false, engine: '시험' }
const answer = (over: Partial<NuanceResult> = {}): NuanceResult => ({ ...decodeByRule('가나다', 'WORK'), replies: ['네, 알겠습니다', '조금 더 생각해 볼게요', '다음에 말씀해 주세요'], source: 'llm', ...over })
const afterFlush = () => new Promise(resolve => setTimeout(resolve, 5))

/** 실제 컨트롤러에 기록기를 앱과 같은 순서로 끼운다 */
function recordedController(decode: ControllerDeps['decode']) {
  let clock = 1000
  const records: CaptureRecord[] = []
  const recorder = createRecorder(header, record => records.push(record), () => clock)
  const controller = createController({ decode: recorder.decoding(decode), onSpeaker: recorder.decided, render: (_view, state) => recorder.rendered(state) })
  return {
    controller, recorder,
    wait: (ms: number) => { clock += ms },
    say(text: string) { recorder.heard(text); return controller.submit(text) },
    async saved() { await afterFlush(); return parseConversation(records.map(record => JSON.stringify(record)).join('\n')) },
  }
}

describe('대화 기록기', () => {
  it('빠른 답과 최종 답이 실제로 뜬 시간, 말한 추천을 남긴다', async () => {
    const early = answer({ signal: '빠른' })
    const final = answer({ signal: '다듬은' })
    const session = recordedController(async (_text, _mode, _context, extra) => {
      session.wait(700)
      extra?.onEarly?.(early)
      session.wait(800)
      return final
    })
    session.wait(5000)
    await session.say('가나다')
    await session.say('조금 더 생각해 볼게요')
    const { turns, ...saved } = await session.saved()
    expect(saved).toEqual(header)
    expect(turns[0]).toMatchObject({ heardMs: 5000, text: '가나다', decision: { speaker: 'other' } })
    expect(turns[0].answers.map(({ step, shownMs, result }) => [step, shownMs, result.signal])).toEqual([['early', 700, '빠른'], ['final', 1500, '다듬은']])
    expect(turns[1]).toMatchObject({ text: '조금 더 생각해 볼게요', decision: { speaker: 'me', by: 'reply', replyIndex: 1 }, answers: [] })
    expect([...usedReplies(turns)]).toEqual([[0, { answer: 1, reply: 1 }]])
  })

  it('다듬은 답이 뜬 뒤에 읽은 빠른 답은 빠른 답의 줄로 남긴다', async () => {
    const session = recordedController(async (_text, _mode, _context, extra) => {
      extra?.onEarly?.(answer({ replies: ['빠른 첫째 답이에요', '서두르는 둘째 줄', '급하게 만든 셋째'] }))
      session.wait(800)
      return answer()
    })
    await session.say('가나다')
    session.wait(800)
    await session.say('서두르는 둘째 줄')
    const { turns } = await session.saved()
    expect([...usedReplies(turns)]).toEqual([[0, { answer: 0, reply: 1 }]])
  })

  it('내가 말하는 동안 온 답은 그 답을 부른 상대 말에 남기고, 그 전에 읽은 추천은 앞 답에 남긴다', async () => {
    let finish: (result: NuanceResult) => void = () => {}
    const before = answer({ replies: ['먼저 떠 있던 답', '둘째 자리 문장', '셋째 자리 글귀'] })
    const session = recordedController(text => (text === '가나다' ? Promise.resolve(before) : new Promise(resolve => { finish = resolve })))
    await session.say('가나다')
    session.wait(1000)
    const late = session.say('라마바')
    session.wait(1000)
    await session.say('먼저 떠 있던 답')
    session.wait(1000)
    finish(answer())
    await late
    const { turns } = await session.saved()
    expect(turns.map(({ decision }) => decision?.speaker)).toEqual(['other', 'other', 'me'])
    expect(turns[1].answers.map(({ shownMs }) => shownMs)).toEqual([2000])
    expect([...usedReplies(turns)]).toEqual([[0, { answer: 0, reply: 0 }]])
  })

  it('다음 말이 먼저 시작돼 화면에 못 뜬 답은 안 뜬 것으로 남긴다', async () => {
    const finish: Array<(result: NuanceResult) => void> = []
    const session = recordedController(() => new Promise(resolve => finish.push(resolve)))
    const first = session.say('가나다')
    const second = session.say('라마바')
    finish[1](answer())
    finish[0](answer())
    await Promise.all([first, second])
    const { turns } = await session.saved()
    expect(turns.map(turn => turn.answers.map(({ shownMs }) => shownMs))).toEqual([[null], [0]])
    expect(turns.map(({ decision }) => decision?.speaker)).toEqual(['other', 'other'])
  })

  it('내 말로 판정돼 화면을 바꾸지 않은 답은 안 뜬 것으로 남긴다', async () => {
    const session = recordedController(async () => answer({ speaker: 'me' }))
    await session.say('가나다')
    expect((await session.saved()).turns[0]).toMatchObject({ decision: { speaker: 'me', by: 'llm' }, answers: [{ shownMs: null }] })
  })

  it('탭 예시는 들은 말이 아니므로 기록하지 않는다', async () => {
    const session = recordedController(async () => answer())
    await session.say('가나다')
    await session.controller.tap()
    expect((await session.saved()).turns.map(turn => turn.answers.length)).toEqual([1])
  })
})

describe('기록 스위치', () => {
  function setup(respond: () => Response = () => new Response('{}')) {
    const sent: CaptureRecord[] = []
    let screen: 'menu' | 'chat' = 'menu'
    const capture = createLiveCapture({
      conversation: () => screen === 'chat' ? { mode: 'WORK', label: '시험', demo: false, engine: '시험' } : null,
      fetchImpl: async (_url, init) => { sent.push(JSON.parse(String(init?.body))); return respond() },
    })
    const enter = () => { screen = 'chat'; capture.enterChat() }
    const texts = () => sent.flatMap(record => record.type === 'turn' ? [record.turn.text] : [])
    return { capture, enter, sent, texts }
  }

  it('켜지 않으면 아무것도 보내지 않는다', async () => {
    const { capture, enter, sent } = setup()
    enter()
    capture.heard('가나다')
    await afterFlush()
    expect(sent).toEqual([])
  })

  it('한 대화만 기록하고, 대화가 끝나면 다음 대화는 다시 켜야 한다', async () => {
    const { capture, enter, sent, texts } = setup()
    capture.setOn(true)
    expect(sent).toEqual([])
    enter()
    capture.heard('가나다')
    capture.leaveChat()
    enter()
    capture.heard('라마바')
    await afterFlush()
    expect(texts()).toEqual(['가나다'])
  })

  it('맥이 거절하면 기록을 멈춘다', async () => {
    const { capture, enter, sent } = setup(() => new Response('없음', { status: 404 }))
    capture.setOn(true)
    enter()
    await afterFlush()
    capture.heard('가나다')
    await afterFlush()
    expect(sent.map(record => record.type)).toEqual(['start'])
  })
})

describe('맥 저장소', () => {
  let directory: string
  let server: ReturnType<typeof createServer>
  let host: string
  let environment: Record<string, string>
  let judgeSaw: string[]
  let judgeAnswer: () => Promise<Record<string, unknown>>
  beforeEach(async () => {
    directory = join(mkdtempSync(join(tmpdir(), 'capture-')), 'captures')
    environment = { JUDGE_API_FORMAT: 'openai', JUDGE_API_URL: 'https://judge.example/v1', JUDGE_API_KEY: 'synthetic-key', JUDGE_MODEL: 'synthetic' }
    judgeSaw = []
    judgeAnswer = async () => ({})
    const middleware = captureMiddleware({ directory, environment, fetchImpl: async (_url, init) => {
      judgeSaw.push(String(init?.body))
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(await judgeAnswer()) } }] }))
    } })
    server = createServer((req, res) => middleware(req, res, () => { res.writeHead(418); res.end() }))
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    host = `127.0.0.1:${(server.address() as AddressInfo).port}`
  })
  afterEach(() => {
    server.close()
    rmSync(join(directory, '..'), { recursive: true })
  })

  // fetch는 Host를 바꿀 수 없어 http.request로 보낸다
  const call = (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
    new Promise<{ status: number; text: string }>((resolve, reject) => {
      const req = request(`http://${host}${path}`, { method, headers: { origin: `http://${host}`, ...headers } }, res => {
        let text = ''
        res.on('data', chunk => (text += chunk)).on('end', () => resolve({ status: res.statusCode!, text }))
      })
      req.on('error', reject)
      req.end(body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body))
    })
  const path = `${CAPTURE_PATH}/${header.id}`
  const turn = { heardMs: 0, text: '가나다', dbfs: null, gapMs: null, decision: null, answers: [] }
  const answered = { ...turn, answers: [{ step: 'final', arrivedMs: 5, shownMs: 5, result: answer() }] }
  const stored = async () => JSON.parse((await call('GET', CAPTURE_PATH)).text) as StoredConversation[]
  const PASS = { meaning: true, restraint: true, follows: true, grounded: true, tone: true, polite: true, reason: '' }

  it('이어 쓰고, 같은 문장은 마지막 것으로 읽고, 지운다', async () => {
    expect((await call('POST', path, { type: 'start', header })).status).toBe(200)
    await call('POST', path, { type: 'turn', index: 0, turn })
    await call('POST', path, { type: 'turn', index: 0, turn: { ...turn, dbfs: -40 } })
    expect(await stored()).toEqual([{ ...header, turns: [{ ...turn, dbfs: -40, index: 0, reviews: {} }] }])
    expect(statSync(join(directory, `${header.id}.jsonl`)).mode & 0o777).toBe(0o600)
    expect((await call('DELETE', path)).status).toBe(200)
    expect(readdirSync(directory)).toEqual([])
    expect((await call('POST', path, { type: 'turn', index: 0, turn })).status).toBe(404)
  })

  it('다른 사이트의 요청과 이름을 바꿔 들어온 읽기를 막는다', async () => {
    await call('POST', path, { type: 'start', header })
    const other = { origin: 'http://example.test' }
    expect((await call('POST', path, { type: 'turn', index: 0, turn }, other)).status).toBe(403)
    expect((await call('DELETE', path, undefined, other)).status).toBe(403)
    expect((await call('GET', CAPTURE_PATH, undefined, { host: 'example.test' })).status).toBe(403)
    expect(readFileSync(join(directory, `${header.id}.jsonl`), 'utf8').trim().split('\n')).toHaveLength(1)
  })

  it('같은 와이파이의 다른 기기는 읽을 수 없다', () => {
    const from = (remoteAddress: string, hostHeader = 'localhost:5173') => isThisComputer({ socket: { remoteAddress }, headers: { host: hostHeader } })
    expect([from('127.0.0.1'), from('::1'), from('::ffff:127.0.0.1')]).toEqual([true, true, true])
    expect([from('192.0.2.10'), from('::ffff:192.0.2.10'), from('127.0.0.1', '192.0.2.1:5173')]).toEqual([false, false, false])
  })

  it('한 문장을 채점해 저장하고, 지적한 항목만 사람의 확인을 받는다', async () => {
    await call('POST', path, { type: 'start', header })
    await call('POST', path, { type: 'turn', index: 0, turn: answered })
    judgeAnswer = async () => ({ ...PASS, tone: false, reason: '이유' })
    expect((await call('POST', `${path}/judgments`, { index: 0 })).status).toBe(200)
    expect(judgeSaw).toHaveLength(1)
    expect((await stored())[0].turns[0]).toMatchObject({ judgment: { answer: 0, model: 'synthetic', verdicts: { tone: false, polite: true }, reason: '이유' }, reviews: {} })
    expect((await call('POST', `${path}/reviews`, { index: 0, criterion: 'polite', right: true })).status).toBe(400)
    await call('POST', `${path}/reviews`, { index: 0, criterion: 'tone', right: true })
    expect((await call('POST', `${path}/reviews`, { index: 0, criterion: 'tone', right: false })).status).toBe(200)
    expect((await stored())[0].turns[0].reviews).toEqual({ tone: false })
  })

  it('채점하는 동안 지운 대화를 되살리지 않는다', async () => {
    await call('POST', path, { type: 'start', header })
    await call('POST', path, { type: 'turn', index: 0, turn: answered })
    judgeAnswer = async () => { await call('DELETE', path); return PASS }
    expect((await call('POST', `${path}/judgments`, { index: 0 })).status).toBe(404)
    expect(readdirSync(directory)).toEqual([])
  })

  it('심판 설정이 빠지면 무엇이 없는지 알리고, 키는 내보내지 않는다', async () => {
    const { text } = await call('GET', `${CAPTURE_PATH}/judge`)
    expect(JSON.parse(text)).toEqual({ host: 'judge.example', model: 'synthetic' })
    environment.JUDGE_API_KEY = ''
    expect(await call('GET', `${CAPTURE_PATH}/judge`)).toEqual({ status: 500, text: '.env에 JUDGE_API_KEY가 없어요' })
  })

  it('다른 사이트와 다른 기기는 채점을 시작할 수 없다', async () => {
    await call('POST', path, { type: 'start', header })
    await call('POST', path, { type: 'turn', index: 0, turn: answered })
    for (const headers of [{ origin: 'http://example.test' }, { host: '192.0.2.1:5173', origin: 'http://192.0.2.1:5173' }]) {
      expect((await call('POST', `${path}/judgments`, { index: 0 }, headers)).status).toBe(403)
    }
    expect(judgeSaw).toEqual([])
  })

  it('이름·형식이 다르거나 너무 큰 기록은 받지 않는다', async () => {
    expect((await call('POST', `${CAPTURE_PATH}/escape`, { type: 'start', header: { ...header, id: 'escape' } })).status).toBe(400)
    expect((await call('POST', path, '{')).status).toBe(400)
    expect((await call('POST', path, { type: 'start', header: { ...header, id: 'other' } })).status).toBe(400)
    expect((await call('POST', path, { type: 'start', header, filler: 'x'.repeat(70_000) })).status).toBe(413)
    expect((await call('GET', '/other')).status).toBe(418)
  })
})

describe('저장한 대화 읽기', () => {
  const base = { heardMs: 0, text: '가', dbfs: null, gapMs: null }
  const other = { speaker: 'other' as const, by: 'llm' as const }
  const shown = (shownMs: number | null, over: Partial<NuanceResult> = {}) => ({ step: 'final' as const, arrivedMs: 0, shownMs, result: answer(over) })
  const read = (...records: StoredRecord[]) => parseConversation([{ type: 'start', header }, ...records].map(record => JSON.stringify(record)).join('\n'))
  const judgment = (answered: number) => ({ answer: answered, model: 'synthetic', verdicts: { meaning: true, tone: false, polite: false }, reason: '이유' })

  it('마지막으로 뜬 답이 바뀌면 앞 답의 채점과 확인은 버리고 다시 채점할 문장으로 돌린다', () => {
    const records: StoredRecord[] = [
      { type: 'turn', index: 0, turn: { ...base, decision: other, answers: [shown(300)] } },
      { type: 'judgment', index: 0, judgment: judgment(0) },
      { type: 'review', index: 0, review: { criterion: 'tone', right: true } },
    ]
    expect(read(...records).turns[0]).toMatchObject({ judgment: judgment(0), reviews: { tone: true } })
    expect(unjudgedTurns(read(...records))).toEqual([])
    const changed: StoredRecord = { type: 'turn', index: 0, turn: { ...base, decision: other, answers: [shown(300), shown(900)] } }
    const late = read(...records, changed)
    expect(late.turns[0]).toMatchObject({ judgment: undefined, reviews: {} })
    expect(unjudgedTurns(late)).toHaveLength(1)
    expect(read(...records, changed, { type: 'judgment', index: 0, judgment: judgment(1) }).turns[0]).toEqual(expect.objectContaining({ judgment: judgment(1), reviews: {} }))
  })

  it('안경에 뜨지 않은 답은 채점하지 않는다', () => {
    expect(lastShownAnswer({ ...base, decision: other, answers: [shown(300), shown(null)] })).toBe(0)
    expect(unjudgedTurns(read({ type: 'turn', index: 0, turn: { ...base, decision: null, answers: [shown(null)] } }))).toEqual([])
  })

  it('심판에게 정답 없이, 앞 대화의 화자와 뜬 답만 보낸다', () => {
    const conversation = read(
      { type: 'turn', index: 0, turn: { ...base, text: '앞말', decision: { speaker: 'me', by: 'level' }, answers: [] } },
      { type: 'turn', index: 1, turn: { ...base, text: '지금 말', decision: other, answers: [shown(300, { intent: '뜬 해석' }), shown(null, { intent: '안 뜬 해석' })] } },
      { type: 'turn', index: 2, turn: { ...base, text: '뒷말', decision: other, answers: [] } },
    )
    const prompt = livePrompt(conversation, conversation.turns[1], 0, ['meaning', 'tone'])
    for (const present of ['"나: 앞말"', '지금 말', '뜬 해석', '정중한 업무 말투']) expect(prompt).toContain(present)
    for (const absent of ['정답', '안 뜬 해석', '뒷말']) expect(prompt).not.toContain(absent)
  })

  it('뜬 추천·말한 추천·AI 실패·애매한 화자·지적을 세고 첫 답 시간의 중앙값을 낸다', () => {
    const turns: Omit<StoredTurn, 'index' | 'reviews'>[] = [
      { ...base, decision: other, answers: [{ ...shown(300), step: 'early' }, shown(900)], judgment: judgment(1) },
      { ...base, decision: { speaker: 'unsure', by: 'conflict' }, answers: [shown(null)] },
      { ...base, decision: { speaker: 'me', by: 'reply', replyIndex: 2 }, answers: [] },
      { ...base, decision: other, answers: [shown(1200, { aiFailed: true, source: 'rule' })], judgment: { ...judgment(0), verdicts: { meaning: true } } },
      { ...base, decision: other, answers: [shown(500)], judgment: { ...judgment(0), verdicts: { meaning: true } } },
    ]
    const conversation: StoredConversation = { ...header, turns: turns.map((turn, index) => ({ ...turn, index, heardMs: index * 10000, reviews: index === 0 ? { polite: false } : {} })) }
    expect(summarize([conversation])).toEqual({ heard: 5, unsure: 1, shown: 3, used: 1, aiAsked: 4, aiFailed: 1, medianFirstShownMs: 500, judged: 3, passed: 2, score: 67 })
    expect(summarize([{ ...conversation, turns: conversation.turns.map(turn => ({ ...turn, judgment: undefined })) }])).toMatchObject({ judged: 0, score: null })
    expect([...usedReplies(conversation.turns)]).toEqual([[0, { answer: 1, reply: 2 }]])
    expect(findings([conversation]).map(({ turn, criterion, right }) => [turn.index, criterion, right])).toEqual([[0, 'tone', undefined], [0, 'polite', false]])
  })
})
