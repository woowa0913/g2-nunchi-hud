import {
  CreateStartUpPageContainer, StartUpPageCreateResult,
  ImageContainerProperty, ImageRawDataUpdate, RebuildPageContainer,
  MenuContainerProperty,
  MenuItemProperty,
  TextContainerProperty,
  type EvenAppBridge,
} from '@evenrealities/even_hub_sdk'
import type { HudView } from '../hud/controller'
import { drawHud } from './menuCanvas'
import { MENU_ITEMS } from './input'

// 메뉴와 대화 모두 같은 576×288 캔버스를 사용한다. 변경된 타일만 갱신한다.
export async function createGlassesPage(b: EvenAppBridge, first: HudView) {
  let frame = first
  const options = new MenuContainerProperty({
    menuItems: MENU_ITEMS.map(m => new MenuItemProperty({ itemName: m.itemName, itemID: m.itemID })),
  })
  const tiles = Array.from({ length: 4 }, (_, i) => new ImageContainerProperty({
    containerID: 10 + i, containerName: 'tile' + i, width: 288, height: 144,
    xPosition: i % 2 * 288, yPosition: i < 2 ? 0 : 144,
  }))
  const page = {
    containerTotalNum: 5, imageObject: tiles, menuObject: options,
    textObject: [new TextContainerProperty({
      containerID: 1, containerName: 'touch', xPosition: 0, yPosition: 0, width: 576, height: 288,
      content: ' ', isEventCapture: 1,
    })],
  }
  const created = await b.createStartUpPageContainer(new CreateStartUpPageContainer(page))
  if (created !== StartUpPageCreateResult.success) {
    if (created !== StartUpPageCreateResult.invalid) return null
    // Vite가 WebView만 새로고침하면 시뮬레이터에 이전 페이지가 남아 있다.
    console.warn('G2 startup returned', created, '— rebuilding existing page')
    if (!await b.rebuildPageContainer(new RebuildPageContainer(page))) return null
  }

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
        drawHud(canvas, v)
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
  }
}
