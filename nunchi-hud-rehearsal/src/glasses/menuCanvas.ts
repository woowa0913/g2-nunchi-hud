import { drawIcon } from './icons'
import { drawConversation } from './conversationCanvas'
import { drawRecap } from './recapCanvas'
import type { HudView } from '../hud/controller'

// WebView와 G2는 같은 좌표를 사용한다. SDK로 보내는 PNG는 회색조다.
export function drawHud(canvas: HTMLCanvasElement, view: HudView, green = false) {
  canvas.width = 576
  canvas.height = 288
  const g = canvas.getContext('2d')!
  const ink = (n: number) => green ? `rgb(0,${n},0)` : `rgb(${n},${n},${n})`
  g.fillStyle = 'black'
  g.fillRect(0, 0, 576, 288)
  g.lineJoin = g.lineCap = 'round'
  g.lineWidth = 2
  g.strokeStyle = g.fillStyle = ink(174)
  drawIcon(g, view.conversation?.mode ?? view.parentIcon ?? 'brand', 14, 8, 33, ink(220))
  g.fillStyle = ink(215)
  g.font = '600 21px "Apple SD Gothic Neo", sans-serif'
  if (view.menu) g.fillText(view.heard, 58, 33)
  g.fillStyle = ink(65)
  g.fillRect(8, 49, 560, 2)
  if (view.conversation) return drawConversation(g, view.conversation, ink, green)
  if (view.recap) return drawRecap(g, view.recap, view.recapNote ?? '', view.bottom, ink)
  view.bottom.split('\n').forEach((line, i) => {
    const y = 91 + i * 72
    const selected = i === view.best
    if (selected) {
      g.strokeStyle = ink(245)
      g.lineWidth = 3
      g.beginPath()
      g.moveTo(19, y - 6)
      g.lineTo(25, y)
      g.lineTo(19, y + 6)
      g.stroke()
    }
    const icon = view.menuIcons?.[i]
    if (icon) drawIcon(g, icon, 48, y - 15, 30, ink(selected ? 238 : 130))
    g.fillStyle = ink(selected ? 245 : 127)
    g.font = (selected ? '700' : '500') + ' 23px "Apple SD Gothic Neo", sans-serif'
    g.fillText(line.replace(/^>?\s*/, ''), icon ? 94 : 54, y + 8, icon ? 465 : 500)
  })
}
