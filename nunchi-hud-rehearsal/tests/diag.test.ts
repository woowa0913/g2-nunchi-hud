import { describe, expect, it } from 'vitest'
import { createDiagStore, fitHead, hudDiagLine, phoneDiagText } from '../src/asr/diag'

const width = (s: string) => [...s].reduce((n, ch) => n + ((ch.codePointAt(0) ?? 0) > 0x2e7f ? 2 : 1), 0)

describe('마이크 진단', () => {
  it('마이크 열기 → 소리 → 덩어리 → 모델 → 받아쓰기 단계가 그대로 쌓인다', () => {
    let t = 0
    const d = createDiagStore(() => t)
    d.begin('glasses')
    expect(d.value.open).toBe('opening')
    d.opened(true)
    d.modelLoading()
    d.audio(3200, 140.4)
    d.audio(3200, 90)
    d.segment()
    t = 4200
    d.modelReady()
    d.asr(1800, true)
    d.asr(900, false)
    const v = d.value
    expect([v.open, v.chunks, v.bytes, v.lastRms, v.peakRms, v.segments]).toEqual(['on', 2, 6400, 90, 140, 1])
    expect([v.model, v.modelMs, v.asrOk, v.asrEmpty]).toEqual(['ready', 4200, 1, 1])
    expect(hudDiagLine(v)).toBe('안경O 소리6K/90 말1 모델O4.2s 글1/1')
    expect(phoneDiagText(v)).toContain('✓ 4. 음성 모델: ready (4.2s)')
  })

  it('모델 로딩 중이면 경과 시간이 보여 멈춤과 느림을 구분한다', () => {
    let t = 0
    const d = createDiagStore(() => t)
    d.begin('phone')
    d.opened(true)
    d.modelLoading()
    expect(hudDiagLine(d.value, 12_000)).toContain('모델12s..')
    expect(hudDiagLine(d.value, 12_000)).toMatch(/^폰O/)
  })

  it('실패는 원인 문장을 보여 주고, 안경 한 줄 폭(44칸)을 넘지 않는다', () => {
    const d = createDiagStore(() => 0)
    d.begin('glasses')
    d.opened(false)
    d.error('G2 안경 마이크를 열지 못했어요 (안경 연결·앱 마이크 권한 확인)')
    const line = hudDiagLine(d.value)
    expect(line.startsWith('X G2 안경 마이크')).toBe(true)
    expect(width(line)).toBeLessThanOrEqual(44)
    expect(phoneDiagText(d.value)).toContain('✗ 1. 마이크 열기 (안경): fail')
  })

  it('다시 시작하면 숫자는 비우고 이미 읽은 모델 상태는 이어 간다', () => {
    let t = 0
    const d = createDiagStore(() => t)
    d.begin('glasses')
    d.modelLoading()
    t = 3000
    d.modelReady()
    d.audio(100, 10)
    d.begin('glasses')
    expect([d.value.chunks, d.value.model, d.value.modelMs]).toEqual([0, 'ready', 3000])
  })

  it('꺼져 있을 때는 켜는 방법을 안내하고, 폭을 넘지 않는다', () => {
    const line = hudDiagLine(createDiagStore().value)
    expect(line).toContain('길게')
    expect(width(line)).toBeLessThanOrEqual(44)
    expect(fitHead('가나다라', 5)).toBe('가나..')
  })
})

describe('모델 실패와 마이크 상태 구분', () => {
  it('모델이 실패해도 마이크 열림·소리 칸과 audioControl 값·첫 소리 집계가 남는다', () => {
    let t = 0
    const d = createDiagStore(() => t)
    d.begin('glasses')
    d.opened(true, true)
    t = 300
    d.audio(640, 120.6, 'glasses')
    d.audio(640, 80)
    d.modelFailed('음성 모델을 불러오지 못했어요: 음성 모델 대신 웹페이지(HTML)가 왔어요')
    d.stopped('model')
    const v = d.value
    expect(v.error).toBeNull()
    expect(v.firstPcm).toEqual({ source: 'glasses', bytes: 640, rms: 121, afterMs: 300 })
    const line = hudDiagLine(v)
    expect(line).toMatch(/^안경- 소리1K\/80 모델X 음성 모델 대신/)
    expect(width(line)).toBeLessThanOrEqual(44)
    const text = phoneDiagText(v)
    expect(text).toContain('audioControl=true · 모델 실패로 닫음')
    expect(text).toContain('첫 소리: 출처 glasses · 640B · RMS 121')
    expect(text).toContain('모델 오류: 음성 모델을 불러오지 못했어요')
    expect(text).not.toContain('마이크 오류')
  })

  it('audioControl 응답 없음은 false와 따로 보인다', () => {
    const d = createDiagStore(() => 0)
    d.begin('phone')
    d.opened(false, 'timeout')
    expect(phoneDiagText(d.value)).toContain('audioControl=응답 없음(6초)')
  })

  it('맥 마이크(G2 Simulator)·웹 음성은 소리·모델 단계 없이 받아쓴 문장 수만 보인다', () => {
    const d = createDiagStore(() => 0)
    d.begin('mac')
    d.opened(true)
    d.asr(0, true)
    expect(hudDiagLine(d.value)).toBe('맥O 받아쓰기 문장1')
    const text = phoneDiagText(d.value)
    expect(text).toContain('맥 마이크 · G2 Simulator 받아쓰기')
    expect(text).toContain('받아쓴 문장: 1번')
    expect(text).not.toContain('audioControl')
    expect(text).not.toContain('음성 모델')
  })
})
