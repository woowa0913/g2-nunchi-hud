import { describe, expect, it } from 'vitest'
import { isAudioPayload } from '../src/bridgePrivacy'

describe('SDK 이벤트 로그 차단', () => {
  it('브리지 이벤트 로그·오디오 이벤트 객체·audioPcm 문자열은 막는다', () => {
    expect(isAudioPayload(['[EvenAppBridge] EvenHub event', { audioEvent: { audioPcm: [1, 2, 3] } }])).toBe(true)
    expect(isAudioPayload([{ audioEvent: {} }])).toBe(true)
    expect(isAudioPayload(['evt', '{"audioPcm":[12,34]}'])).toBe(true)
  })
  it('앱 자체 진단 로그는 그대로 둔다', () => {
    expect(isAudioPayload(['[mic] 첫 소리: 출처=glasses 640B RMS 120'])).toBe(false)
    expect(isAudioPayload(['NUNCHI_STARTUP {"bridge":true}'])).toBe(false)
  })
})
