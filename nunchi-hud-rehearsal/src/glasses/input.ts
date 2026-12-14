// 안경(R1 링·G2 터치패드) 입력을 앱 동작으로 바꾼다.
// 규칙: 텍스트 컨테이너의 누르기·두 번 누르기·길게 누르기는 sysEvent, 스와이프는 textEvent 1=위·2=아래.
// 0값(CLICK)은 생략될 수 있으므로 sysEvent/textEvent가 있을 때만 CLICK으로 본다.
// 두 번 누르기 = 시스템 종료 확인(shutDownPageContainer(1)). 이 앱은 첫 페이지 하나뿐이라 언제나 루트 페이지다.
// 앱 메뉴(탭 후 길게)는 menuItemClickEvent로 온다. 컨테이너와 무관하다.
import { OsEventTypeList, type EvenHubEvent } from '@evenrealities/even_hub_sdk'

export type GlassesAction = 'next' | 'mode' | 'reset' | 'mic' | 'exit-confirm' | 'exit' | 'resume' | 'none'

/** 안경 앱 메뉴 항목. 라벨은 32바이트(UTF-8) 이하 */
export const MENU_ITEMS = [{ itemID: 1, itemName: '마이크 켜기/끄기', action: 'mic' }] as const

function typeOf(envelope?: { eventType?: OsEventTypeList }): OsEventTypeList | null {
  if (!envelope) return null
  return envelope.eventType ?? OsEventTypeList.CLICK_EVENT
}

export function toGlassesAction(event: EvenHubEvent): GlassesAction {
  const menuId = event.menuItemClickEvent?.itemID
  if (menuId !== undefined) return MENU_ITEMS.find(m => m.itemID === menuId)?.action ?? 'none'
  const t = typeOf(event.textEvent) ?? typeOf(event.sysEvent)
  switch (t) {
    case OsEventTypeList.CLICK_EVENT:
      return 'next'
    case OsEventTypeList.SCROLL_TOP_EVENT:
      return 'mode'
    case OsEventTypeList.SCROLL_BOTTOM_EVENT:
      return 'reset'
    case OsEventTypeList.DOUBLE_CLICK_EVENT:
      return 'exit-confirm'
    case OsEventTypeList.LONG_PRESS_EVENT:
      return 'mic' // 메뉴와 같은 동작의 지름길. 실기기에서 OS가 가져가도 메뉴로 할 수 있다
    case OsEventTypeList.FOREGROUND_ENTER_EVENT:
      return 'resume' // 시스템 메뉴·다른 화면에서 돌아옴 → 듣던 마이크를 되살린다(동작은 바꾸지 않음)
    case OsEventTypeList.SYSTEM_EXIT_EVENT:
    case OsEventTypeList.ABNORMAL_EXIT_EVENT:
      return 'exit'
    default:
      return 'none' // 길게 누름 해제·포그라운드 이탈(메뉴 열기)·IMU 등
  }
}

/** 같은 입력이 아주 짧은 간격으로 두 번 오면(하드웨어 중복) 하나로 친다. */
export function createDebouncer(windowMs = 250, now: () => number = () => Date.now()) {
  let last: GlassesAction = 'none'
  let at = -Infinity
  return (action: GlassesAction): boolean => {
    const t = now()
    const dup = action === last && t - at < windowMs
    last = action
    at = t
    return !dup
  }
}
