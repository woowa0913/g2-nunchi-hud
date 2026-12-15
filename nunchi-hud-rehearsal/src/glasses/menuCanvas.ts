import type { HudView } from '../hud/controller'

// WebView와 G2는 같은 좌표를 사용한다. SDK로 보내는 PNG는 회색조다.
export function drawMenu(canvas: HTMLCanvasElement, view: HudView, green = false) {
  canvas.width = 576
  canvas.height = 288
  const g = canvas.getContext('2d')!
  const ink = (n: number) => green ? `rgb(0,${n},0)` : `rgb(${n},${n},${n})`
  g.fillStyle = 'black'
  g.fillRect(0, 0, 576, 288)
  g.lineJoin = g.lineCap = 'round'
  g.lineWidth = 2
  g.strokeStyle = g.fillStyle = ink(174)
  // 눈 모양의 심벌
  g.beginPath()
  g.moveTo(14, 25)
  g.bezierCurveTo(24, 10, 36, 10, 46, 25)
  g.bezierCurveTo(36, 40, 24, 40, 14, 25)
  g.stroke()
  g.beginPath()
  g.arc(30, 25, 5, 0, Math.PI * 2)
  g.fill()
  g.font = '600 21px "Apple SD Gothic Neo", sans-serif'
  g.fillText(view.heard, 58, 33)
  g.fillStyle = ink(65)
  g.fillRect(8, 49, 560, 2)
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
    g.fillStyle = ink(selected ? 245 : 127)
    g.font = (selected ? '700' : '500') + ' 23px "Apple SD Gothic Neo", sans-serif'
    g.fillText(line.replace(/^>?\s*/, ''), 54, y + 8, 500)
  })
}
