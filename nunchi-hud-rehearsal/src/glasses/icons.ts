import type { Mode } from '../services/nuanceEngine'

// Draw in a 32-unit square. Keep the small cutouts black on both displays.
export function drawIcon(g: CanvasRenderingContext2D, icon: Mode | 'brand', x: number, y: number, size: number, color: string) {
  g.save()
  g.translate(x, y)
  g.scale(size / 32, size / 32)
  g.fillStyle = g.strokeStyle = color
  g.lineWidth = 2.4
  g.lineCap = g.lineJoin = 'round'
  const outline = (d: string) => g.stroke(new Path2D(d))
  const fill = (d: string) => g.fill(new Path2D(d))
  if (icon === 'brand') {
    fill('M10 4H18Q29 4 29 15V17Q29 26 19 26H13L5 31L6 24Q1 22 1 16V14Q1 4 10 4Z')
    g.strokeStyle = g.fillStyle = '#000'
    outline('M8 16Q14 23 21 16')
    fill('M24 -3Q24 6 13 7Q23 8 24 19Q26 8 35 7Q26 6 24 -3Z')
    g.fillStyle = color
    fill('M24 0Q25 6 31 7Q25 8 24 14Q23 8 17 7Q23 6 24 0Z')
  } else if (icon === 'WORK') {
    outline('M11 8V6Q11 3 14 3H18Q21 3 21 6V8M6 8H26Q29 8 29 11V24Q29 27 26 27H6Q3 27 3 24V11Q3 8 6 8Z')
    outline('M3 14Q16 21 29 14M16 16V20')
  } else if (icon === 'LOVE' || icon === 'BLIND_DATE' || icon === 'COUPLE') {
    outline('M16 28C13 25 3 18 3 11C3 3 12 2 16 8C20 2 29 3 29 11C29 18 19 25 16 28Z')
    outline('M8 12Q8 9 11 9')
  } else if (icon === 'PARENT') {
    outline('M6 13C-2 9 5 -1 11 6L12 8Q16 7 20 8L21 6C27 -1 34 9 26 13C32 24 24 29 16 29C8 29 0 24 6 13Z')
    for (const cx of [11,21]) {
      g.beginPath()
      g.arc(cx, 16, 1.6, 0, Math.PI * 2)
      g.fill()
    }
    fill('M13 20Q16 18 19 20Q16 26 13 20Z')
  } else {
    icon satisfies never
  }
  g.restore()
}
