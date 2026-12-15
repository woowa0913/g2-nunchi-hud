import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { createServer, request } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { summarize, usedReplies } from '../replay/summary'
import { captureMiddleware, isThisComputer } from '../scripts/captureServer'
import { CAPTURE_PATH, parseCapture, type CaptureHeader, type CaptureRecord, type CapturedConversation } from '../src/capture/format'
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
    async saved() { await afterFlush(); return parseCapture(records.map(record => JSON.stringify(record)).join('\n')) },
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
    expect([...usedReplies(turns)]).toEqual([[0, 1]])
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
    expect(turns[0].decision).toBeNull()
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
  beforeEach(async () => {
    directory = join(mkdtempSync(join(tmpdir(), 'capture-')), 'captures')
    const middleware = captureMiddleware(directory)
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

  it('이어 쓰고, 같은 문장은 마지막 것으로 읽고, 지운다', async () => {
    expect((await call('POST', path, { type: 'start', header })).status).toBe(200)
    await call('POST', path, { type: 'turn', index: 0, turn })
    await call('POST', path, { type: 'turn', index: 0, turn: { ...turn, dbfs: -40 } })
    expect(JSON.parse((await call('GET', CAPTURE_PATH)).text)).toEqual([{ ...header, turns: [{ ...turn, dbfs: -40 }] }])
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

  it('이름·형식이 다르거나 너무 큰 기록은 받지 않는다', async () => {
    expect((await call('POST', `${CAPTURE_PATH}/escape`, { type: 'start', header: { ...header, id: 'escape' } })).status).toBe(400)
    expect((await call('POST', path, '{')).status).toBe(400)
    expect((await call('POST', path, { type: 'start', header: { ...header, id: 'other' } })).status).toBe(400)
    expect((await call('POST', path, { type: 'start', header, filler: 'x'.repeat(70_000) })).status).toBe(413)
    expect((await call('GET', '/other')).status).toBe(418)
  })
})

describe('다시 보기 숫자', () => {
  it('뜬 추천·말한 추천·AI 실패·애매한 화자를 세고 첫 답 시간의 중앙값을 낸다', () => {
    const base = { heardMs: 0, text: '가', dbfs: null, gapMs: null }
    const shown = (shownMs: number | null, over: Partial<NuanceResult> = {}) => ({ step: 'final' as const, arrivedMs: 0, shownMs, result: answer(over) })
    const other = { speaker: 'other' as const, by: 'llm' as const }
    const conversation: CapturedConversation = { ...header, turns: [
      { ...base, decision: other, answers: [{ ...shown(300), step: 'early' }, shown(900)] },
      { ...base, decision: { speaker: 'unsure', by: 'conflict' }, answers: [shown(null)] },
      { ...base, decision: { speaker: 'me', by: 'reply', replyIndex: 2 }, answers: [] },
      { ...base, decision: other, answers: [shown(1200, { aiFailed: true, source: 'rule' })] },
      { ...base, decision: other, answers: [shown(500)] },
    ] }
    expect(summarize(conversation)).toEqual({ heard: 5, unsure: 1, shown: 3, used: 1, aiFailed: 1, medianFirstShownMs: 500 })
    expect([...usedReplies(conversation.turns)]).toEqual([[0, 2]])
  })
})
