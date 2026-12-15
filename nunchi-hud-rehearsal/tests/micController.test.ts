// 출처 전환 경쟁: 맥 마이크(웹 음성)의 늦은 end가 막 연 안경 마이크 경로를 지우면 안경 소리가 버려진다.
import { describe, expect, it, vi } from 'vitest'

const web = vi.hoisted(() => ({ onState: null as null | ((on: boolean) => void) }))
const g2Receive = vi.hoisted(() => vi.fn())
const forget = vi.hoisted(() => ({ web: vi.fn(), sdk: vi.fn() }))

vi.mock('../src/asr/browserSpeech', () => ({
  createBrowserSpeech: (h: { onState: (on: boolean) => void }) => {
    web.onState = h.onState
    return { supported: true, start: () => h.onState(true), stop: () => {}, forget: forget.web } // end는 테스트가 나중에 보낸다
  },
}))
vi.mock('../src/asr/localWhisper', () => ({ createLocalWhisper: () => ({ dispose() {} }) }))
vi.mock('../src/asr/sdkMic', () => ({
  createSdkMic: () => ({ start: async () => null, stop: async () => {}, recover: async () => {}, receive: g2Receive, forget: forget.sdk, dispose() {} }),
}))

import { createMicController } from '../src/asr/micController'

const diag = { value: { open: 'off', source: null }, begin() {}, opened() {}, stopped() {}, error() {}, asr() {} }

describe('micController 출처 전환', () => {
  it('맥 마이크 → 안경 마이크로 바꾼 뒤 늦게 온 웹 음성 end가 안경 경로를 지우지 않는다', async () => {
    ;(globalThis as Record<string, unknown>).__g2simSpeech = true
    const view = { setMic: vi.fn() }
    const mic = createMicController({ hear() {}, submit() {} }, view, diag as never)
    mic.attachBridge({ audioControl: async () => true } as never, true)
    expect(mic.prefer).toBe('mac')
    await mic.toggle()
    expect(mic.listening).toBe(true)
    await mic.setPrefer('glasses')
    view.setMic.mockClear()
    web.onState!(false) // 웹 음성의 비동기 end가 안경 마이크가 열린 뒤에 도착
    expect(view.setMic).not.toHaveBeenCalled()
    expect(mic.listening).toBe(true)
    mic.receive({ audioEvent: { audioPcm: new Uint8Array(2) } } as never)
    expect(g2Receive).toHaveBeenCalledTimes(1)
    delete (globalThis as Record<string, unknown>).__g2simSpeech
  })

  it('브라우저 음성을 끄면 늦게 온 end에 꺼짐으로 표시한다', async () => {
    const view = { setMic: vi.fn() }
    const stopped = vi.fn()
    const mic = createMicController({ hear() {}, submit() {} }, view, { ...diag, stopped } as never)
    await mic.toggle()
    expect(view.setMic.mock.lastCall![0]).toBe(true)
    await mic.toggle()
    web.onState!(false)
    expect(view.setMic.mock.lastCall).toEqual([false, ''])
    expect(stopped).toHaveBeenCalledTimes(1)
  })

  it('대화가 바뀌면 모든 경로의 하던 말을 버린다', () => {
    const mic = createMicController({ hear() {}, submit() {} }, { setMic() {} }, diag as never)
    mic.attachBridge({ audioControl: async () => true } as never, true)
    mic.forget()
    expect(forget.web).toHaveBeenCalledTimes(1)
    expect(forget.sdk).toHaveBeenCalledTimes(2)
  })
})
