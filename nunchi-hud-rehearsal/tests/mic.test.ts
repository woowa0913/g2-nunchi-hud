import { describe, expect, it } from 'vitest'
import { decodeByRule } from '../src/services/nuanceEngine'
import { chooseMicRoute, defaultPrefer, fallbackRoute, micFailureText } from '../src/asr/route'
import { RATE, cleanTranscript, createSegmenter, frameRms, normalizeGain, pcmBytesToInt16 } from '../src/asr/segmenter'

const env = (glasses: boolean, simSpeechShim: boolean, webSpeech: boolean, prefer: 'glasses' | 'phone' | 'mac' = 'glasses', bridge = glasses) =>
  ({ glasses, bridge, simSpeechShim, webSpeech, prefer })

describe('마이크 경로 고르기', () => {
  it('Even 앱 실기기(브리지 O, 대용 X): 웹 음성이 있어도 SDK G2 안경 마이크', () => {
    expect(chooseMicRoute(env(true, false, true))).toBe('g2')
    expect(chooseMicRoute(env(true, false, false))).toBe('g2')
  })
  it('Even 앱에서 폰 마이크를 고르면 웹 음성 대신 SDK 폰 마이크', () => {
    expect(chooseMicRoute(env(true, false, true, 'phone'))).toBe('phone')
    // 안경 화면을 못 만들어도 폰 마이크는 된다(시작 페이지 조건 없음)
    expect(chooseMicRoute(env(false, false, true, 'glasses', true))).toBe('phone')
  })
  it('G2 Simulator 로컬 모드(브리지 O, 대용 O): 기본은 맥 마이크(웹 음성), 안경·폰을 고르면 SDK 경로', () => {
    expect(defaultPrefer(true)).toBe('mac')
    expect(defaultPrefer(false)).toBe('glasses')
    expect(chooseMicRoute(env(true, true, true, 'mac'))).toBe('web')
    expect(chooseMicRoute(env(true, true, true, 'glasses'))).toBe('g2')
    expect(chooseMicRoute(env(true, true, true, 'phone'))).toBe('phone')
  })
  it("대용이 없는데 'mac'이면(있을 수 없는 조합) 안경 마이크로 간다", () => {
    expect(chooseMicRoute(env(true, false, true, 'mac'))).toBe('g2')
  })
  it('일반 브라우저(로컬·Chrome): 웹 음성, 없으면 none', () => {
    expect(chooseMicRoute(env(false, false, true))).toBe('web')
    expect(chooseMicRoute(env(false, false, false))).toBe('none')
  })
  it('마이크를 못 열면 다른 SDK 출처로 한 번 넘어간다. Even 앱 안에서는 웹 음성으로 가지 않는다', () => {
    expect(fallbackRoute('g2', env(true, false, true))).toBe('phone')
    expect(fallbackRoute('phone', env(true, false, true))).toBe('g2')
    expect(fallbackRoute('phone', env(false, false, true, 'phone', true))).toBe('none')
    expect(fallbackRoute('web', env(true, false, true))).toBe('g2')
    expect(fallbackRoute('web', env(true, true, true))).toBe('none')
    expect(fallbackRoute('web', env(false, false, true))).toBe('none')
  })
  it('둘 다 실패하면 경로별 이유를 모두 보여 준다', () => {
    const text = micFailureText([
      ['g2', 'G2 안경 마이크를 열지 못했어요'],
      ['phone', '폰 마이크를 열지 못했어요'],
    ])
    expect(text).toContain('G2 안경 마이크: G2 안경 마이크를 열지 못했어요')
    expect(text).toContain('폰 마이크: 폰 마이크를 열지 못했어요')
    expect(micFailureText([])).toContain('입력창')
  })
})

function tone(ms: number, amp: number): Int16Array {
  const n = (RATE * ms) / 1000
  const out = new Int16Array(n)
  for (let i = 0; i < n; i++) out[i] = Math.round(amp * Math.sin((2 * Math.PI * 220 * i) / RATE))
  return out
}
function concat(...parts: Int16Array[]): Int16Array {
  const out = new Int16Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

describe('G2 마이크 말 덩어리 자르기', () => {
  it('s16le 바이트를 그대로 Int16으로 읽는다', () => {
    expect(Array.from(pcmBytesToInt16(new Uint8Array([0x01, 0x00, 0xff, 0xff, 0x09])))).toEqual([1, -1])
    expect(frameRms(new Int16Array([3, -3, 3, -3]))).toBe(3)
  })

  it('말 → 0.8초 침묵이면 한 덩어리를 낸다. 잘게 들어와도 같다', () => {
    const segs: Int16Array[] = []
    let starts = 0
    const s = createSegmenter(p => segs.push(p), () => starts++)
    const audio = concat(tone(500, 0), tone(1500, 4000), tone(1000, 0), tone(1200, 4000), tone(1000, 0))
    for (let i = 0; i < audio.length; i += 640) s.push(audio.slice(i, i + 640)) // G2 PCM 조각 크기 흉내
    expect(segs).toHaveLength(2)
    expect(starts).toBe(2)
    // 앞 0.3초(preroll) + 말 1.5초 + 끊는 침묵 0.8초
    expect(segs[0].length).toBe(RATE * (0.3 + 1.5 + 0.8))
  })

  it('덩어리마다 정규화 전 말소리 음량·최대값과 앞 덩어리와의 쉼을 낸다(화자 구분용)', () => {
    const stats: Array<{ voicedRms: number; peak: number; gapMs: number | null }> = []
    const s = createSegmenter((_p, st) => stats.push(st))
    s.push(concat(tone(500, 0), tone(1500, 4000), tone(2000, 0), tone(1200, 400), tone(1000, 0)))
    expect(stats).toHaveLength(2)
    expect(Math.round(stats[0].voicedRms)).toBe(2828) // 사인파 RMS = 진폭/√2
    expect(stats[0].peak).toBe(4000)
    expect(stats[0].gapMs).toBeNull()
    expect(Math.round(stats[1].voicedRms)).toBe(283)
    // 첫 덩어리 말 끝 뒤 조용한 2초(끊는 0.8초 포함)
    expect(stats[1].gapMs).toBe(2000)
  })

  it('조용하거나 아주 짧은 잡음은 버린다', () => {
    const segs: Int16Array[] = []
    const s = createSegmenter(p => segs.push(p))
    s.push(concat(tone(2000, 40), tone(200, 5000), tone(1500, 0)))
    expect(segs).toHaveLength(0)
  })

  it('계속 말하면 최대 길이에서 끊고, 멈출 때 남은 말을 내보낸다', () => {
    const segs: Int16Array[] = []
    const s = createSegmenter(p => segs.push(p), undefined, { maxSegmentMs: 3000 })
    s.push(tone(4000, 4000))
    expect(segs).toHaveLength(1)
    s.flush()
    expect(segs).toHaveLength(2)
  })

  it('시뮬레이터 정도의 작은 말소리(RMS 약 100)도 말로 잡는다', () => {
    const segs: Int16Array[] = []
    const s = createSegmenter(p => segs.push(p))
    s.push(concat(tone(1000, 0), tone(1500, 150), tone(1000, 0)))
    expect(segs).toHaveLength(1)
  })

  it('계속되는 잡음은 몇 초 뒤부터 말로 보지 않는다', () => {
    const segs: Int16Array[] = []
    let starts = 0
    const s = createSegmenter(p => segs.push(p), () => starts++)
    s.push(tone(30000, 200)) // 30초 내내 같은 잡음
    const before = starts
    s.push(tone(10000, 200))
    expect(starts).toBe(before) // 바닥이 올라가 더는 새 말로 시작하지 않음
  })

  it('작은 소리는 키우고 큰 소리는 그대로 둔다', () => {
    expect(Array.from(normalizeGain(new Int16Array([100, -200])))).toEqual([2000, -4000]) // 최대 20배
    expect(Array.from(normalizeGain(new Int16Array([20000, -10000])))).toEqual([20000, -10000])
  })
})

describe('받아쓰기 결과 다듬기', () => {
  it('Whisper가 지어내는 관용구·효과음 표기는 버린다', () => {
    expect(cleanTranscript('시청해 주셔서 감사합니다.')).toBe('')
    expect(cleanTranscript(' [음악] ')).toBe('')
    expect(cleanTranscript('...')).toBe('')
  })
  it('보통 말은 공백만 정리한다', () => {
    expect(cleanTranscript('  아, 네…  한번 생각해 볼게요. (웃음)')).toBe('아, 네… 한번 생각해 볼게요.')
  })
})

describe('Whisper 받아쓰기 모양 그대로 룰이 읽는다 (시뮬레이터 G2 마이크 실측 문장)', () => {
  it('띄어쓰기 "한 번"·물음표가 붙어도 같은 신호', () => {
    expect(decodeByRule('언제 밥 한 번 먹어요?', 'WORK').signal).toBe('인사치레')
    expect(decodeByRule('아, 네, 한 번 생각해 볼게요.', 'WORK').signal).toBe('완곡한 거절')
    expect(decodeByRule('와, 참 잘한다, 대단하시네요.', 'WORK').signal).toBe('반어법 감지')
  })
})
