// 안경 쪽 렌더링. 576×288: 상대 말(맨 위) → 신호·감정 → 숨은 의도 → 직접 말할 답변 3줄.
// 안경은 글자 크기·굵기가 한 가지라 강조는 밝기(textColor 0~4, SDK 0.0.14+)로 한다.
// 답변은 한 줄씩 따로 컨테이너를 둬서 호감도가 가장 높은 줄만 밝게 할 수 있게 한다.
// 맨 아래 한 줄(diag)은 마이크 진단: 실기기에서 받아쓰기가 어느 단계에서 멈췄는지 안경만 보고 알 수 있게 한다.
import {
  CreateStartUpPageContainer,
  ImageContainerProperty, ImageRawDataUpdate, RebuildPageContainer,
  MenuContainerProperty,
  MenuItemProperty,
  TextContainerProperty,
  TextContainerUpgrade,
  type EvenAppBridge,
} from '@evenrealities/even_hub_sdk'
import type { HudView } from '../hud/controller'
import { drawMenu } from './menuCanvas'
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
  let diag = firstDiag
  let menu = !!first.menu
  let frame = first
  const cellsFor = (v: HudView) => ({ ...toCells(v), diag: { content: glassText(diag), brightness: DIM } })
  let shown = cellsFor(first)
  const options = new MenuContainerProperty({
    menuItems: MENU_ITEMS.map(m => new MenuItemProperty({ itemName: m.itemName, itemID: m.itemID })),
  })
  const tiles = Array.from({ length: 4 }, (_, i) => new ImageContainerProperty({
    containerID: 10 + i, containerName: 'tile' + i, width: 288, height: 144,
    xPosition: i % 2 * 288, yPosition: i < 2 ? 0 : 144,
  }))
  const page = (v: HudView) => {
    if (v.menu) return {
      containerTotalNum: 5, imageObject: tiles, menuObject: options,
      textObject: [new TextContainerProperty({
        containerID: 1, containerName: 'touch', xPosition: 0, yPosition: 0, width: 576, height: 288,
        content: ' ', isEventCapture: 1,
      })],
    }
    const cells = cellsFor(v)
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
    return { containerTotalNum: containers.length, textObject: containers, menuObject: options }
  }
  const created = await b.createStartUpPageContainer(new CreateStartUpPageContainer(page(first)))
  if (created !== 0) return null

  const canvas = document.createElement('canvas')
  const tile = document.createElement('canvas')
  tile.width = 288
  tile.height = 144
  const sent: string[] = []
  let busy = false

  // 한 번에 한 번만 전송. 입력이 몰리면 최신 화면만 남긴다.
  async function paint() {
    if (busy) return
    busy = true
    try {
      for (;;) {
        const v = frame
        if (menu !== !!v.menu) {
          const cells = cellsFor(v)
          if (!await b.rebuildPageContainer(new RebuildPageContainer(page(v)))) throw Error('page rebuild failed')
          shown = cells
          sent.length = 0
          menu = !!v.menu
          continue
        }
        if (menu) {
          drawMenu(canvas, v)
          for (const [i, t] of tiles.entries()) {
            if (frame !== v) break
            tile.getContext('2d')!.drawImage(canvas, -(i % 2) * 288, i < 2 ? 0 : -144)
            const png = tile.toDataURL().split(',')[1]
            if (sent[i] === png) continue
            const result: unknown = await b.updateImageRawData(new ImageRawDataUpdate({
              containerID: t.containerID, containerName: t.containerName,
              imageData: Array.from(atob(png), c => c.charCodeAt(0)),
            }))
            if (result !== 'success' && result !== 0 && result !== true) throw Error('menu tile failed')
            sent[i] = png
          }
          if (frame === v) break
        } else {
          const cells = cellsFor(v)
          const zone = ZONES.find(z => !same(cells[z.key], shown[z.key]))
          if (!zone) break
          const cell = cells[zone.key]
          await b.textContainerUpgrade(new TextContainerUpgrade({
            containerID: zone.id, containerName: zone.name, content: cell.content, textColor: cell.brightness,
          }))
          shown[zone.key] = cell
        }
      }
    } catch (err) {
      console.error('glasses render failed:', err)
    } finally {
      busy = false
    }
  }
  await paint()
  return {
    render(view: HudView) {
      frame = view
      void paint()
    },
    renderDiag(text: string) {
      diag = text
      if (!frame.menu) void paint()
    },
  }
}
