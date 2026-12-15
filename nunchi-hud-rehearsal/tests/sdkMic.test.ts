import { AudioInputSource, type EvenHubEvent } from '@evenrealities/even_hub_sdk'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDiagStore } from '../src/asr/diag'
import type { LocalWhisper } from '../src/asr/localWhisper'
import { createSdkMic } from '../src/asr/sdkMic'

const whisper: LocalWhisper = {
  warmUp: () => Promise.resolve(),
  transcribe: () => Promise.resolve(''),
  busy: 0,
  firstFailure: null,
  failures: 0,
  dispose: () => {},
}
const handlers = { onInterim: () => {}, onFinal: () => {}, onState: () => {}, onError: () => {}, onFatal: () => {} }
const audio = (bytes = 640) => ({ audioEvent: { audioPcm: new Uint8Array(bytes) } }) as unknown as EvenHubEvent

afterEach(() => vi.useRealTimers())

describe('SDK 마이크 복귀(백그라운드·시스템 메뉴 뒤)', () => {
  it('소리가 2초 넘게 끊겼으면 같은 출처로 다시 연다', async () => {
    vi.useFakeTimers()
    const calls: Array<[boolean, AudioInputSource | undefined]> = []
    const bridge = { audioControl: async (on: boolean, src?: AudioInputSource) => (calls.push([on, src]), true) }
    const mic = createSdkMic(bridge, AudioInputSource.Glasses, whisper, handlers, createDiagStore())
    expect(await mic.start()).toBeNull()
    mic.receive(audio())
    vi.advanceTimersByTime(3000)
    await mic.recover()
    expect(calls.filter(([on]) => on)).toEqual([
      [true, AudioInputSource.Glasses],
      [true, AudioInputSource.Glasses],
    ])
  })
  it('소리가 계속 오고 있으면 다시 열지 않고, 꺼져 있으면 아무것도 안 한다', async () => {
    vi.useFakeTimers()
    let opens = 0
    const bridge = { audioControl: async (on: boolean) => (on && opens++, true) }
    const mic = createSdkMic(bridge, AudioInputSource.Phone, whisper, handlers, createDiagStore())
    await mic.recover()
    expect(opens).toBe(0)
    await mic.start()
    mic.receive(audio())
    vi.advanceTimersByTime(500)
    await mic.recover()
    expect(opens).toBe(1)
  })
})

describe('가벼운 배포판(폰 안 Whisper 없음)', () => {
  it('클라우드 받아쓰기가 둘 다 실패하면 조용히 지우지 않고 다시 말해 달라고 안내한다', async () => {
    const { createLocalWhisper } = await import('../src/asr/noWhisper')
    const { STT_DOWN_HINT } = await import('../src/asr/sdkMic')
    const shown: string[] = []
    const cloud = { warm() {}, begin() {}, push() {}, discard() {}, close() {}, onPartial: () => {}, lastPath: null, finish: async () => null }
    const bridge = { audioControl: async () => true }
    const mic = createSdkMic(bridge, AudioInputSource.Glasses, createLocalWhisper(), { ...handlers, onInterim: t => shown.push(t) }, createDiagStore(), cloud)
    await mic.start()
    const loud = new Int16Array(1600).map((_, i) => (i % 2 ? 9000 : -9000))
    for (let i = 0; i < 12; i++) mic.receive({ audioEvent: { audioPcm: new Uint8Array(loud.buffer.slice(0)) } } as unknown as EvenHubEvent)
    for (let i = 0; i < 15; i++) mic.receive(audio(3200))
    await new Promise(r => setTimeout(r, 0))
    expect(shown.at(-1)).toBe(STT_DOWN_HINT)
  })
})
