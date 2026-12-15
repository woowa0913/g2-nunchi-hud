import type { RecapFigure } from '../hud/recap'

export function drawRecap(g: CanvasRenderingContext2D, figures: RecapFigure[], note: string, hint: string, ink: (level: number) => string) {
  const type = (size: number, weight: number) => (g.font = `${weight} ${size}px "Apple SD Gothic Neo", sans-serif`)
  const column = 552 / figures.length
  figures.forEach(({ label, value }, i) => {
    const x = 28 + i * column
    type(figures.length > 3 ? 42 : 48, 700)
    g.fillStyle = ink(245)
    g.fillText(value, x, 120)
    type(19, 500)
    g.fillStyle = ink(165)
    g.fillText(label, x, 154)
  })
  type(18, 500)
  g.fillStyle = ink(190)
  g.fillText(note, 28, 201)
  g.fillStyle = ink(52)
  g.fillRect(10, 222, 556, 1)
  type(18, 500)
  g.fillStyle = ink(135)
  g.fillText(hint, 28, 256)
}
