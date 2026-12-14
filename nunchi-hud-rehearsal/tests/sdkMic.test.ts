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
