import { OsEventTypeList, type EvenHubEvent } from '@evenrealities/even_hub_sdk'
import { describe, expect, it } from 'vitest'
import { MENU_ITEMS, createDebouncer, toGlassesAction } from '../src/glasses/input'

const ev = (e: Record<string, unknown>) => e as unknown as EvenHubEvent

describe('안경 입력 → 앱 동작', () => {
  it('탭(0값 생략 포함) = 예시 문장, 위로 = 모드, 아래로 = 새 대화', () => {
    expect(toGlassesAction(ev({ sysEvent: {} }))).toBe('next')
    expect(toGlassesAction(ev({ textEvent: { eventType: OsEventTypeList.CLICK_EVENT } }))).toBe('next')
    expect(toGlassesAction(ev({ textEvent: { eventType: OsEventTypeList.SCROLL_TOP_EVENT } }))).toBe('mode')
    expect(toGlassesAction(ev({ textEvent: { eventType: OsEventTypeList.SCROLL_BOTTOM_EVENT } }))).toBe('reset')
    expect(toGlassesAction(ev({ sysEvent: { eventType: OsEventTypeList.SCROLL_BOTTOM_EVENT } }))).toBe('reset')
  })
  it('두 번 탭 = 시스템 종료 확인(루트 페이지 shutDownPageContainer(1))', () => {
    expect(toGlassesAction(ev({ sysEvent: { eventType: OsEventTypeList.DOUBLE_CLICK_EVENT } }))).toBe('exit-confirm')
    expect(toGlassesAction(ev({ textEvent: { eventType: OsEventTypeList.DOUBLE_CLICK_EVENT } }))).toBe('exit-confirm')
  })
  it('길게 누르기·앱 메뉴 항목 = 마이크 켜기/끄기. 해제·메뉴 열기는 무시, 메뉴에서 돌아오면 resume', () => {
    expect(toGlassesAction(ev({ sysEvent: { eventType: OsEventTypeList.LONG_PRESS_EVENT } }))).toBe('mic')
    expect(toGlassesAction(ev({ sysEvent: { eventType: OsEventTypeList.LONG_PRESS_RELEASE_EVENT } }))).toBe('none')
    expect(toGlassesAction(ev({ menuItemClickEvent: { itemID: 1 } }))).toBe('mic')
    expect(toGlassesAction(ev({ menuItemClickEvent: { itemID: 99 } }))).toBe('none')
    expect(toGlassesAction(ev({ sysEvent: { eventType: OsEventTypeList.FOREGROUND_ENTER_EVENT } }))).toBe('resume')
    expect(toGlassesAction(ev({ sysEvent: { eventType: OsEventTypeList.FOREGROUND_EXIT_EVENT } }))).toBe('none')
  })
  it('메뉴 라벨은 32바이트 이하, ID는 0이 아니고 겹치지 않는다', () => {
    for (const m of MENU_ITEMS) {
      expect(new TextEncoder().encode(m.itemName).length).toBeLessThanOrEqual(32)
      expect(m.itemID).toBeGreaterThan(0)
    }
    expect(new Set(MENU_ITEMS.map(m => m.itemID)).size).toBe(MENU_ITEMS.length)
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
