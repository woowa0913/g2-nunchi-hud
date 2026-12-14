// 안경 쪽 렌더링. 576×288: 상대 말(맨 위) → 신호·감정 → 숨은 의도 → 직접 말할 답변 3줄.
// 안경은 글자 크기·굵기가 한 가지라 강조는 밝기(textColor 0~4, SDK 0.0.14+)로 한다.
// 답변은 한 줄씩 따로 컨테이너를 둬서 호감도가 가장 높은 줄만 밝게 할 수 있게 한다.
// 맨 아래 한 줄(diag)은 마이크 진단: 실기기에서 받아쓰기가 어느 단계에서 멈췄는지 안경만 보고 알 수 있게 한다.
import {
  CreateStartUpPageContainer,
  MenuContainerProperty,
  MenuItemProperty,
  TextContainerProperty,
  TextContainerUpgrade,
  type EvenAppBridge,
} from '@evenrealities/even_hub_sdk'
import type { HudView } from '../hud/controller'
import { MENU_ITEMS } from './input'

const BRIGHT = 4
const DIM = 2
const ZONES = [
  { key: 'heard', id: 4, name: 'heard', y: 0, height: 40 },
  { key: 'top', id: 1, name: 'top', y: 44, height: 60 },
  { key: 'mid', id: 2, name: 'mid', y: 106, height: 38 },
  { key: 'reply1', id: 3, name: 'reply1', y: 146, height: 34 },
  { key: 'reply2', id: 5, name: 'reply2', y: 180, height: 34 },
  { key: 'reply3', id: 6, name: 'reply3', y: 214, height: 34 },
  { key: 'diag', id: 7, name: 'diag', y: 252, height: 36 },
] as const
type ZoneKey = (typeof ZONES)[number]['key']
interface Cell {
  content: string
  brightness: number
}

// 빈 문자열 대신 공백 한 칸을 보낸다 (빈 내용은 이전 글자가 남을 수 있다).
const glassText = (text: string) => text || ' '

function toCells(view: HudView): Record<Exclude<ZoneKey, 'diag'>, Cell> {
  const lines = view.bottom.split('\n')
  const reply = (i: number): Cell => ({
    content: glassText(lines[i] ?? ''),
    brightness: i === view.best ? BRIGHT : DIM,
  })
  return {
    heard: { content: glassText(view.heard), brightness: BRIGHT },
    top: { content: glassText(view.top), brightness: DIM },
    mid: { content: glassText(view.mid), brightness: DIM },
    reply1: reply(0),
    reply2: reply(1),
    reply3: reply(2),
  }
}

const same = (a: Cell | undefined, b: Cell | undefined) =>
  a !== undefined && b !== undefined && a.content === b.content && a.brightness === b.brightness

/** 첫 화면을 만든다. 실패하면(안경·시뮬레이터 없음) null */
export async function createGlassesPage(b: EvenAppBridge, first: HudView, firstDiag = ' ') {
  const cells: Record<ZoneKey, Cell> = { ...toCells(first), diag: { content: glassText(firstDiag), brightness: DIM } }
  const containers = ZONES.map(
    zone =>
      new TextContainerProperty({
        xPosition: 0,
        yPosition: zone.y,
        width: 576,
        height: zone.height,
        borderWidth: 0,
        borderColor: 5,
        paddingLength: 3,
        containerID: zone.id,
        containerName: zone.name,
        content: cells[zone.key].content,
        textColor: cells[zone.key].brightness,
        // 이벤트를 받는 컨테이너는 하나만 둔다.
        isEventCapture: zone.key === 'top' ? 1 : 0,
      }),
  )
  const created = await b.createStartUpPageContainer(
    new CreateStartUpPageContainer({
      containerTotalNum: containers.length,
      textObject: containers,
      // 탭 후 길게 누르면 OS 메뉴에 이 항목이 들어간다(닫기는 시스템 항목이 맡는다).
      menuObject: new MenuContainerProperty({
        menuItems: MENU_ITEMS.map(m => new MenuItemProperty({ itemName: m.itemName, itemID: m.itemID })),
      }),
    }),
  )
  if (created !== 0) {
    console.warn('createStartUpPageContainer returned', created, '— 브라우저 미리보기로 동작')
    return null
  }

  const shown: Partial<Record<ZoneKey, Cell>> = { ...cells }
  let pending: Partial<Record<ZoneKey, Cell>> = {}
  let flushing = false

  // BLE 큐가 느리므로 바뀐 영역만, 한 번에 하나씩 보낸다.
  // 말하는 도중처럼 갱신이 몰리면 중간 값은 건너뛰고 영역별 최신 값만 보낸다.
  async function flush() {
    flushing = true
    try {
      for (;;) {
        const zone = ZONES.find(z => pending[z.key] !== undefined && !same(pending[z.key], shown[z.key]))
        if (!zone) break
        const cell = pending[zone.key]!
        shown[zone.key] = cell
        await b.textContainerUpgrade(
          new TextContainerUpgrade({
            containerID: zone.id,
            containerName: zone.name,
            content: cell.content,
            textColor: cell.brightness,
          }),
        )
      }
    } catch (err) {
      console.error('glasses render failed:', err)
    } finally {
      flushing = false
    }
  }

  return {
    render(view: HudView) {
      pending = { ...pending, ...toCells(view) }
      if (!flushing) void flush()
    },
    /** 맨 아래 진단 줄. 바뀐 경우에만 보낸다 */
    renderDiag(text: string) {
      pending = { ...pending, diag: { content: glassText(text), brightness: DIM } }
      if (!flushing) void flush()
    },
  }
}
