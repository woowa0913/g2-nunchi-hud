import { PAGE_SIZE, pages, type Conversation } from '../hud/conversation'
import { drawChat } from './chatCanvas'

export function drawConversation(g: CanvasRenderingContext2D, data: Conversation, ink: (level: number) => string, green = false) {
  function type(size: number, weight = 500) {
    g.font = weight + ' ' + size + 'px "Apple SD Gothic Neo", sans-serif'
  }
  function fit(raw: string, width: number, end = false) {
    const text = raw.replace(/\s+/g, ' ').trim()
    if (g.measureText(text).width <= width) return text
    const chars = [...text]
    let lo = 0, hi = chars.length
    const part = (n: number) => end ? '…' + chars.slice(chars.length - n).join('') : chars.slice(0, n).join('') + '…'
    while (lo + 1 < hi) {
      const n = (lo + hi) >> 1
      if (g.measureText(part(n)).width <= width) lo = n
      else hi = n
    }
    return part(lo)
  }
  function mark(x: number, y: number, r: number, solid: boolean) {
    g.beginPath()
    g.arc(x, y, r, 0, Math.PI * 2)
    if (solid) g.fill()
    else g.stroke()
  }
  type(21, 650)
  g.fillStyle = ink(216)
  const title = fit(data.title, data.badge ? 190 : 353)
  g.fillText(title, 58, 33)
  const titleEnd = 58 + g.measureText(title).width
  type(16)
  g.fillStyle = ink(143)
  const sx = 556 - g.measureText(data.status).width
  g.fillText(data.status, sx, 31)
  mark(sx - 12, 25, 3, true)
  if (data.badge) drawBadge(data.badge, titleEnd + 18, sx - 26)

  // 제목과 상태 사이 빈 곳의 가운데에 작게(대화·추천 줄을 가리지 않는다)
  function drawBadge(text: string, left: number, right: number) {
    type(15, 600)
    const label = fit(text, Math.max(0, right - left - 16))
    if (!label || right - left < 40) return
    const w = g.measureText(label).width
    const x = Math.max(left + 8, Math.min((576 - w) / 2, right - 8 - w))
    g.strokeStyle = ink(96)
    g.lineWidth = 1
    // roundRect는 오래된 WebView에 없어 arcTo로 그린다
    const l = x - 8, r = x + w + 8
    g.beginPath()
    g.moveTo(l + 12, 14)
    g.arcTo(r, 14, r, 38, 12)
    g.arcTo(r, 38, l, 38, 12)
    g.arcTo(l, 38, l, 14, 12)
    g.arcTo(l, 14, r, 14, 12)
    g.closePath()
    g.stroke()
    g.fillStyle = ink(196)
    g.fillText(label, x, 31)
  }

  if (data.drawTranscript) data.drawTranscript(g, green)
  else if (data.layout === 'chat') drawChat(g, data.turns, ink, wrapAdvice)
  else data.turns.forEach(({ who, text }, i) => {
    const y = (data.turns.length === 1 ? 95 : 75) + i * 40
    type(20)
    const line = fit(text, who === 'me' ? 540 : 516, true)
    const width = g.measureText(line).width
    let x = 18
    if (who === 'other') {
      x = 33
      const right = Math.ceil(x + width) + 12
      g.strokeStyle = ink(110)
      g.lineWidth = 1.5
      g.beginPath()
      g.moveTo(31, y - 16)
      g.lineTo(right - 10, y - 16)
      g.arcTo(right, y - 16, right, y - 6, 10)
      g.lineTo(right, y + 6)
      g.arcTo(right, y + 16, right - 10, y + 16, 10)
      g.lineTo(31, y + 16)
      g.quadraticCurveTo(24, y + 16, 22, y + 10)
      g.lineTo(13, y + 13)
      g.quadraticCurveTo(21, y + 6, 21, y)
      g.lineTo(21, y - 6)
      g.arcTo(21, y - 16, 31, y - 16, 10)
      g.closePath()
      g.stroke()
    } else if (who === 'unsure') {
      g.fillStyle = ink(125)
      g.fillText('···', 16, y + 7)
      x = 43
    } else if (data.align !== 'left') {
      x = 558 - width
    }
    g.fillStyle = ink(i === data.turns.length - 1 ? 220 : 150)
    g.fillText(line, x, y + 7)
  })

  const s = data.suggestion
  if (!s) return
  g.fillStyle = ink(52)
  // 회사 대화 기록 화면은 대화 줄을 하나 더 두려고 추천 영역을 조금 내리고 줄 간격을 좁힌다
  const chat = data.layout === 'chat'
  const head = chat ? 10 : 0
  g.fillRect(10, 139 + (chat ? 11 : 0), 556, 1)
  type(17, 500)
  g.fillStyle = ink(150)
  const summary = s.kind === 'choices' && s.reasons?.some(r => r.trim()) ? '' : s.reason
  if (summary) g.fillText(fit(summary, pages(s) > 1 ? 474 : 538), 18, 166 + head)
  if (s.kind === 'message') {
    type(23, 650)
    const long = s.text.includes('\n') || g.measureText(s.text).width > 534
    if (long) type(20, 500)
    const rows = wrapAdvice(s.text, t => g.measureText(t).width, 534)
    const limit = s.reason ? 3 : 4
    const visible = rows.slice(0, limit)
    if (rows.length > limit) visible[limit - 1] = fit(visible[limit - 1] + '…', 534)
    const center = (s.reason ? 234 : 221) + (chat ? 8 : 0)
    const gap = 32
    g.fillStyle = ink(long ? 215 : 248)
    visible.forEach((row, i) => {
      g.fillText(row, 20, center + (i - (visible.length - 1) / 2) * gap)
    })
    return
  }
  if (pages(s) > 1) g.fillText((data.page + 1) + ' / ' + pages(s), 505, 166 + head)
  const start = data.page * PAGE_SIZE
  const items = s.items.slice(start, start + PAGE_SIZE)
  items.forEach((item, i) => {
    const n = start + i
    const picked = data.selected === n
    const active = (data.selected ?? -1) >= 0 ? picked : s.preferred === n
    const gap = chat ? (summary ? 33 : 37) : summary ? 36 : 43
    const y = (summary ? 235 : 221) + (chat ? (summary ? 8 : 5) : 0) + (i - (items.length - 1) / 2) * gap
    type(17, 600)
    g.fillStyle = ink(active ? 235 : 130)
    g.fillText(picked ? '✓' : String(n + 1), 19, y)
    type(20, active ? 700 : 500)
    g.fillStyle = ink(active ? 245 : 170)
    const recommended = active && !picked
    const reason = s.reasons?.[n]?.trim()
    const available = 506 - (recommended ? 66 : 0) - (!summary && i === 0 && pages(s) > 1 ? 62 : 0)
    const label = fit(item, available)
    g.fillText(label, 53, y)
    let end = 53 + g.measureText(label).width
    type(16, 500)
    const room = available - (end - 53) - 12
    if (reason && room >= 65) {
      const note = '(' + fit(reason, room - g.measureText('()').width) + ')'
      g.fillStyle = ink(active ? 176 : 130)
      g.fillText(note, end + 12, y - 1)
      end += 12 + g.measureText(note).width
    }
    if (recommended) {
      const x = end + 15
      g.strokeStyle = g.fillStyle = ink(182)
      g.lineWidth = 2
      g.beginPath()
      g.moveTo(x + 5, y - 12)
      g.lineTo(x, y - 7)
      g.lineTo(x + 5, y - 2)
      g.stroke()
      type(16, 600)
      g.fillText('추천', x + 12, y - 1)
    }
  })
}

// Preserve deliberate line breaks, otherwise prefer whole words over split Korean syllables.
export function wrapAdvice(text: string, width: (value: string) => number, max: number): string[] {
  const lines: string[] = []
  for (const paragraph of text.trim().split(/\n+/)) {
    let current = ''
    for (const word of paragraph.trim().split(/\s+/)) {
      const next = current ? current + ' ' + word : word
      if (width(next) <= max) {
        current = next
        continue
      }
      if (current) lines.push(current)
      current = ''
      for (const ch of word) {
        if (current && width(current + ch) > max) {
          lines.push(current)
          current = ''
        }
        current += ch
      }
    }
    if (current) lines.push(current)
  }
  return lines
}
