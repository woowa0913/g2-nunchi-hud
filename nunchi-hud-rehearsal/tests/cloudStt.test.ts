import { afterEach, describe, expect, it, vi } from 'vitest'
import { createCloudStt } from '../src/asr/cloudStt'
import { createSegmenter } from '../src/asr/segmenter'
import type { SttToken } from '../src/services/relayStt'

class FakeSocket {
  static last: FakeSocket | null = null
  sent: Array<{ message_type: string; commit: boolean; audio_base_64: string }> = []
  url: string
  onopen: (() => void) | null = null
  onmessage: ((ev: { data: string }) => void) | null = null
  onerror: (() => void) | null = null
  onclose: (() => void) | null = null
  constructor(url: string) {
    this.url = url
    FakeSocket.last = this
  }
  send(m: string) {
    this.sent.push(JSON.parse(m))
  }
  close() {
    this.onclose?.()
  }
  open() {
    this.onopen?.()
  }
  reply(type: string, text = '') {
    this.onmessage?.({ data: JSON.stringify({ message_type: type, text }) })
  }
}

const token = (): Promise<SttToken> => Promise.resolve({ token: 'sutkn_1', url: 'wss://x/realtime', params: { model_id: 'scribe_v2_realtime', commit_strategy: 'manual' }, at: Date.now() })
const frame = () => new Int16Array(1600).fill(100)
const flush = () => new Promise(r => setTimeout(r, 0))

function make(relay: { token?: () => Promise<SttToken>; batch?: (p: Int16Array) => Promise<string | null> } = {}) {
  const batch = vi.fn(relay.batch ?? (async () => '일괄 결과'))
  const stt = createCloudStt({ relay: { token: relay.token ?? token, batch }, makeSocket: url => new FakeSocket(url) as unknown as WebSocket })
  return { stt, batch }
}

afterEach(() => {
  FakeSocket.last = null
  vi.useRealTimers()
})

describe('ElevenLabs 실시간 받아쓰기', () => {
  it('연결 중에 들어온 말소리는 모았다 열리면 보내고, 말 끝 commit → 확정 글자', async () => {
    const { stt, batch } = make()
    const partials: string[] = []
    stt.onPartial = t => partials.push(t)
    stt.begin()
    stt.push(frame())
    await flush()
    const ws = FakeSocket.last!
    expect(ws.url).toContain('token=sutkn_1')
    expect(ws.url).toContain('commit_strategy=manual')
    stt.push(frame())
    expect(ws.sent).toHaveLength(0)
    ws.open()
    expect(ws.sent).toHaveLength(2)
    ws.reply('partial_transcript', '금요일까지')
    const done = stt.finish(new Int16Array(3200))
    expect(ws.sent.at(-1)!.commit).toBe(true)
    ws.reply('committed_transcript', '금요일까지 가능할까요?')
    expect(await done).toBe('금요일까지 가능할까요?')
    expect(stt.lastPath).toBe('realtime')
    expect(partials).toEqual(['금요일까지'])
    expect(batch).not.toHaveBeenCalled()
  })

  it('잡음으로 버린 덩어리는 commit만 하고 결과는 다음 문장에 섞지 않는다', async () => {
    const { stt } = make()
    stt.begin()
    await flush()
    const ws = FakeSocket.last!
    ws.open()
    stt.discard()
    stt.begin()
    const done = stt.finish(new Int16Array(10))
    ws.reply('committed_transcript', '음')
    ws.reply('committed_transcript', '네 알겠습니다')
    expect(await done).toBe('네 알겠습니다')
  })

  it('우리가 닫은 연결(모드 전환)은 쿨다운을 걸지 않아 다시 들어오면 바로 실시간으로 붙는다', async () => {
    const tokenFn = vi.fn(token)
    const { stt } = make({ token: tokenFn })
    stt.warm()
    await flush()
    const first = FakeSocket.last!
    stt.close() // 열리기 전에 닫아도(open=false) 우리 쪽 닫기
    first.close()
    stt.warm()
    await flush()
    expect(tokenFn).toHaveBeenCalledTimes(2)
    expect(FakeSocket.last).not.toBe(first)
  })

  it('토큰을 두 번(바로 재시도 포함) 못 받으면 그 덩어리는 일괄 받아쓰기로, 1분 동안은 실시간을 다시 시도하지 않는다', async () => {
    const tokenFn = vi.fn(async (): Promise<SttToken> => {
      throw new Error('token HTTP 503')
    })
    const { stt, batch } = make({ token: tokenFn })
    stt.begin()
    stt.push(frame())
    await flush()
    expect(await stt.finish(new Int16Array(3200))).toBe('일괄 결과')
    expect(stt.lastPath).toBe('batch')
    stt.begin()
    await flush()
    expect(tokenFn).toHaveBeenCalledTimes(2)
    expect(batch).toHaveBeenCalledTimes(1)
  })

  it('확정 글자가 2.5초 안에 안 오면 일괄로, 일괄도 실패하면 null(→ Whisper)', async () => {
    vi.useFakeTimers()
    const { stt } = make({ batch: async () => null })
    stt.begin()
    await vi.advanceTimersByTimeAsync(0)
    FakeSocket.last!.open()
    const done = stt.finish(new Int16Array(3200))
    await vi.advanceTimersByTimeAsync(2600)
    expect(await done).toBeNull()
  })

  it('열리기 전에 닫히면(이 기기에서 막힘) 기다리던 commit은 일괄로 넘어간다', async () => {
    const { stt, batch } = make()
    stt.begin()
    await flush()
    const done = stt.finish(new Int16Array(3200))
    FakeSocket.last!.close()
    expect(await done).toBe('일괄 결과')
    expect(batch).toHaveBeenCalledTimes(1)
  })
})

describe('문장과 글자의 짝', () => {
  const marked = (value: number) => new Int16Array(1600).fill(value)
  const firstSamples = (ws: FakeSocket) => ws.sent.map(m => new Int16Array(Uint8Array.from(atob(m.audio_base_64), c => c.charCodeAt(0)).buffer)[0])
  const slowToken = (ms: number) => () => new Promise<SttToken>(resolve => setTimeout(() => void token().then(resolve), ms))

  async function opened(relay: Parameters<typeof make>[0] = {}) {
    vi.useFakeTimers()
    const made = make(relay)
    made.stt.begin()
    await vi.advanceTimersByTimeAsync(0)
    FakeSocket.last!.open()
    return { ...made, ws: FakeSocket.last! }
  }

  it('시간이 지난 뒤 온 확정 글자를 다음 문장에 붙이지 않는다', async () => {
    const { stt, ws } = await opened()
    const first = stt.finish(marked(1))
    await vi.advanceTimersByTimeAsync(2600)
    expect(await first).toBe('일괄 결과')
    stt.begin()
    await vi.advanceTimersByTimeAsync(0)
    const next = FakeSocket.last!
    next.open()
    const second = stt.finish(marked(2))
    ws.reply('committed_transcript', '첫 문장')
    next.reply('committed_transcript', '둘째 문장')
    expect(await second).toBe('둘째 문장')
  })

  it('답이 없는 연결은 새로 열고, 거듭 답이 없으면 1분 동안 일괄로 바로 보낸다', async () => {
    const tokenFn = vi.fn(token)
    const { stt, batch } = await opened({ token: tokenFn })
    for (const tokens of [1, 2]) {
      stt.begin()
      await vi.advanceTimersByTimeAsync(0)
      expect(tokenFn).toHaveBeenCalledTimes(tokens)
      const done = stt.finish(marked(1))
      await vi.advanceTimersByTimeAsync(2600)
      expect(await done).toBe('일괄 결과')
    }
    stt.begin()
    const direct = stt.finish(marked(1))
    await vi.advanceTimersByTimeAsync(0)
    expect(await direct).toBe('일괄 결과')
    expect(batch).toHaveBeenCalledTimes(3)
    expect(tokenFn).toHaveBeenCalledTimes(2)
  })

  it('떨어져 있는 시간 초과는 거듭된 것으로 보지 않는다', async () => {
    const tokenFn = vi.fn(token)
    const { stt } = await opened({ token: tokenFn })
    for (const answered of [false, true, false]) {
      stt.begin()
      await vi.advanceTimersByTimeAsync(0)
      FakeSocket.last!.open()
      const done = stt.finish(marked(1))
      if (answered) FakeSocket.last!.reply('committed_transcript', '네')
      await vi.advanceTimersByTimeAsync(2600)
      await done
    }
    stt.begin()
    await vi.advanceTimersByTimeAsync(0)
    expect(tokenFn).toHaveBeenCalledTimes(3)
  })

  it('토큰을 받는 동안 끝난 문장의 소리를 다음 문장과 함께 보내지 않는다', async () => {
    vi.useFakeTimers()
    const { stt } = make({ token: slowToken(3000) })
    stt.begin()
    stt.push(marked(1))
    const first = stt.finish(marked(1))
    await vi.advanceTimersByTimeAsync(0)
    expect(await first).toBe('일괄 결과')
    stt.begin()
    stt.push(marked(2))
    await vi.advanceTimersByTimeAsync(3000)
    FakeSocket.last!.open()
    expect(firstSamples(FakeSocket.last!)).toEqual([2])
  })

  it('토큰을 받는 동안 끄면 연결을 열지 않고, 다시 켜면 그 토큰으로 연다', async () => {
    vi.useFakeTimers()
    const tokenFn = vi.fn(slowToken(500))
    const { stt } = make({ token: tokenFn })
    stt.begin()
    stt.push(marked(1))
    stt.close()
    await vi.advanceTimersByTimeAsync(1000)
    expect(FakeSocket.last).toBeNull()
    stt.warm()
    await vi.advanceTimersByTimeAsync(0)
    FakeSocket.last!.open()
    expect(FakeSocket.last!.sent).toEqual([])
    expect(tokenFn).toHaveBeenCalledTimes(1)
  })

  it('토큰을 받는 동안 껐다 바로 켜도 연결된다', async () => {
    vi.useFakeTimers()
    const { stt } = make({ token: slowToken(500) })
    stt.warm()
    stt.close()
    stt.warm()
    await vi.advanceTimersByTimeAsync(500)
    expect(FakeSocket.last).not.toBeNull()
  })
})

describe('문장 자르기 훅(스트리밍용)', () => {
  it('말 덩어리 프레임을 앞 0.3초와 함께 바로 넘기고, 짧은 잡음은 버렸다고 알린다', () => {
    const frames: number[] = []
    let discarded = 0
    const seg = createSegmenter(() => {}, () => {}, { endSilenceMs: 300 }, { onFrame: f => frames.push(f.length), onDiscard: () => discarded++ })
    const quiet = new Int16Array(1600)
    const loud = new Int16Array(1600).fill(3000)
    for (let i = 0; i < 5; i++) seg.push(quiet)
    seg.push(loud) // 0.1초짜리 잡음
    for (let i = 0; i < 4; i++) seg.push(quiet)
    expect(discarded).toBe(1)
    expect(frames.length).toBe(1 + 3 + 3) // 앞 0.3초 3프레임 + 잡음 1 + 쉼 3
  })
})
