// 안경(R1 링·G2 터치패드) 입력을 앱 동작으로 바꾼다.
// 실기기에서 두 번 탭은 Even 시스템이 '뒤로'로 먼저 가져가므로 앱 기능을 두지 않는다.
// 규칙: 텍스트 컨테이너의 누르기는 sysEvent/textEvent 0, 스와이프는 1=위·2=아래. protobuf는 0을 생략한다.
import { OsEventTypeList, type EvenHubEvent } from '@evenrealities/even_hub_sdk'

export type GlassesAction = 'next' | 'mode' | 'reset' | 'exit' | 'none'

function typeOf(envelope?: { eventType?: OsEventTypeList }): OsEventTypeList | null {
  if (!envelope) return null
  return envelope.eventType ?? OsEventTypeList.CLICK_EVENT
}

export function toGlassesAction(event: EvenHubEvent): GlassesAction {
  const t = typeOf(event.textEvent) ?? typeOf(event.sysEvent)
  switch (t) {
    case OsEventTypeList.CLICK_EVENT:
      return 'next'
    case OsEventTypeList.SCROLL_TOP_EVENT:
      return 'mode'
    case OsEventTypeList.SCROLL_BOTTOM_EVENT:
      return 'reset'
    case OsEventTypeList.SYSTEM_EXIT_EVENT:
    case OsEventTypeList.ABNORMAL_EXIT_EVENT:
      return 'exit'
    default:
      return 'none' // 두 번 탭·길게 누르기·IMU 등은 시스템 몫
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
