import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createLocalWhisper } from '../src/asr/localWhisper'

// 워커 대역: init을 받으면 정해 둔 대로 ready/error를 보내거나 아무 답도 안 한다.
type Reply = 'ready' | 'error' | 'silent'
class FakeWorker extends EventTarget {
  static made: FakeWorker[] = []
  terminated = false
  onmessage: ((e: MessageEvent) => void) | null = null
  onerror: ((e: ErrorEvent) => void) | null = null
  constructor(private reply: Reply, private message = 'Failed to initialize whisper context') {
    super()
    FakeWorker.made.push(this)
  }
  postMessage(msg: { type: string; id?: number }) {
    queueMicrotask(() => {
      if (msg.type === 'init' && this.reply !== 'silent') {
        const data = this.reply === 'ready' ? { type: 'ready' } : { type: 'error', message: this.message }
        this.emit(data)
      } else if (msg.type === 'run') this.emit({ type: 'text', id: msg.id, text: '안녕하세요' })
    })
  }
  private emit(data: unknown) {
    const e = new MessageEvent('message', { data })
    this.onmessage?.(e)
    this.dispatchEvent(e)
  }
  terminate() {
    this.terminated = true
  }
}

const maker = (...replies: Array<[Reply, string?]>) => () => {
  const [r, m] = replies.shift() ?? ['ready']
  return new FakeWorker(r, m) as unknown as Worker
}

describe('받아쓰기 워커 수명', () => {
  beforeEach(() => {
    FakeWorker.made = []
    vi.stubGlobal('location', { href: 'http://127.0.0.1:5173/' })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'info').mockImplementation(() => {})
  })
  afterEach(() => vi.restoreAllMocks())

  it('초기화 실패한 워커는 끝내고, 다시 시도하면 새 워커를 만든다. 최초 원인은 남긴다', async () => {
    const w = createLocalWhisper(maker(['error', '음성 모델 대신 웹페이지(HTML)가 왔어요'], ['error', 'configureWasm must be called before…']))
    await expect(w.warmUp()).rejects.toThrow(/HTML/)
    expect(FakeWorker.made[0].terminated).toBe(true)
    await expect(w.warmUp()).rejects.toThrow(/configureWasm/)
    expect(FakeWorker.made).toHaveLength(2)
    expect(FakeWorker.made[1].terminated).toBe(true)
    expect(w.firstFailure).toContain('HTML')
    expect(w.failures).toBe(2)
  })

  it('시간 초과도 워커를 끝내고 대기 중인 덩어리는 빈 결과로 정리한다', async () => {
    vi.useFakeTimers()
    try {
      const w = createLocalWhisper(maker(['silent']), 1000)
      const warm = w.warmUp()
      const text = w.transcribe(new Int16Array(160))
      const failed = expect(warm).rejects.toThrow(/너무 오래/)
      await vi.advanceTimersByTimeAsync(1001)
      await failed
      expect(await text).toBe('')
      expect(FakeWorker.made[0].terminated).toBe(true)
      expect(w.firstFailure).toMatch(/너무 오래/)
    } finally {
      vi.useRealTimers()
    }
  })

  it('정상 워커는 다시 만들지 않고 계속 쓴다', async () => {
    const w = createLocalWhisper(maker(['ready']))
    await w.warmUp()
    await w.warmUp()
    expect(await w.transcribe(new Int16Array(160))).toBe('안녕하세요')
    expect(await w.transcribe(new Int16Array(160))).toBe('안녕하세요')
    expect(FakeWorker.made).toHaveLength(1)
    expect(FakeWorker.made[0].terminated).toBe(false)
    expect(w.firstFailure).toBeNull()
  })
})
