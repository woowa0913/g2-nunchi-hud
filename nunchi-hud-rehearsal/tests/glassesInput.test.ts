import { OsEventTypeList, type EvenHubEvent } from '@evenrealities/even_hub_sdk'
import { describe, expect, it } from 'vitest'
import { createDebouncer, toGlassesAction } from '../src/glasses/input'

const ev = (e: Record<string, unknown>) => e as unknown as EvenHubEvent

describe('안경 입력 → 앱 동작', () => {
  it('탭(0값 생략 포함) = 예시 문장, 위로 = 모드, 아래로 = 새 대화', () => {
    expect(toGlassesAction(ev({ sysEvent: {} }))).toBe('next')
    expect(toGlassesAction(ev({ textEvent: { eventType: OsEventTypeList.CLICK_EVENT } }))).toBe('next')
    expect(toGlassesAction(ev({ textEvent: { eventType: OsEventTypeList.SCROLL_TOP_EVENT } }))).toBe('mode')
    expect(toGlassesAction(ev({ textEvent: { eventType: OsEventTypeList.SCROLL_BOTTOM_EVENT } }))).toBe('reset')
    expect(toGlassesAction(ev({ sysEvent: { eventType: OsEventTypeList.SCROLL_BOTTOM_EVENT } }))).toBe('reset')
  })
  it('두 번 탭은 시스템 몫(뒤로)이라 앱은 아무것도 하지 않는다', () => {
    expect(toGlassesAction(ev({ sysEvent: { eventType: OsEventTypeList.DOUBLE_CLICK_EVENT } }))).toBe('none')
    expect(toGlassesAction(ev({ textEvent: { eventType: OsEventTypeList.DOUBLE_CLICK_EVENT } }))).toBe('none')
  })
  it('종료 이벤트와 오디오 전용 이벤트', () => {
    expect(toGlassesAction(ev({ sysEvent: { eventType: OsEventTypeList.SYSTEM_EXIT_EVENT } }))).toBe('exit')
    expect(toGlassesAction(ev({ audioEvent: { audioPcm: new Uint8Array(2) } }))).toBe('none')
  })
  it('같은 입력이 250ms 안에 또 오면 한 번으로 친다', () => {
    let t = 0
    const fresh = createDebouncer(250, () => t)
    expect(fresh('mode')).toBe(true)
    t = 100
    expect(fresh('mode')).toBe(false)
    t = 500
    expect(fresh('mode')).toBe(true)
    expect(fresh('next')).toBe(true)
  })
})
