import type { ContextTurn } from '../services/nuanceEngine'

// 회사 모드 대화 기록: 육아 전용 화면(parenting/captionLayout.ts)처럼 아래 정렬로 최근 발화를 쌓는다.
// 상대는 왼쪽, 나는 오른쪽 말풍선. 테두리는 실기기에서 보이도록 진하게(ink 180, 2px).
export const CHAT_TOP = 49
export const CHAT_BOTTOM = 146
const LINE = 21
const PAD_TOP = 4
const PAD_BOTTOM = 4
const SAME_GAP = 2
const TURN_GAP = 5
const MAX_LINES = 2
const TEXT_MAX = 440

export interface ChatRow { who: ContextTurn['who']; lines: string[]; top: number; latest: boolean }

type Wrap = (text: string) => string[]

/** 아래에서 위로 들어가는 만큼만 배치한다. 넘치는 가장 위 발화는 뒷줄만 남긴다. */
export function layoutChat(input: ContextTurn[], wrap: Wrap): ChatRow[] {
  const turns = groupTurns(input)
  const rows: ChatRow[] = []
  let bottom = CHAT_BOTTOM
  for (let i = turns.length - 1; i >= 0; i--) {
    const { who, text } = turns[i]
    let lines = wrap(text.replace(/\s+/g, ' ').trim())
    if (!lines.length) continue
    if (lines.length > MAX_LINES) lines = ['…' + lines[lines.length - MAX_LINES], ...lines.slice(-MAX_LINES + 1)]
    const room = Math.floor((bottom - CHAT_TOP - PAD_TOP - PAD_BOTTOM) / LINE)
    if (room < 1) break
    if (lines.length > room) lines = ['…' + lines[lines.length - room], ...lines.slice(lines.length - room + 1)]
    const top = bottom - PAD_BOTTOM - PAD_TOP - lines.length * LINE
    rows.unshift({ who, lines, top, latest: i === turns.length - 1 })
    const prev = turns[i - 1]
    bottom = top - (prev && prev.who !== who ? TURN_GAP : SAME_GAP)
  }
  return rows
}

/** 같은 사람이 이어 말한 것은 한 말풍선으로 묶는다(육아 전용 화면의 groupSpeech와 같은 규칙). */
export function groupTurns(input: ContextTurn[]): ContextTurn[] {
  const out: ContextTurn[] = []
  for (const t of input) {
    const text = t.text.replace(/\s+/g, ' ').trim()
    if (!text) continue
    const prev = out[out.length - 1]
    if (prev && prev.who === t.who && t.who !== 'unsure') prev.text += ' ' + text
    else out.push({ who: t.who, text })
  }
  return out
}

export function drawChat(
  g: CanvasRenderingContext2D, turns: ContextTurn[], ink: (level: number) => string,
  wrap: (text: string, width: (t: string) => number, max: number) => string[],
) {
  g.font = '500 18px "Apple SD Gothic Neo", sans-serif'
  const width = (t: string) => g.measureText(t).width
  const rows = layoutChat(turns, text => wrap(text, width, TEXT_MAX))
  for (const row of rows) {
    const w = Math.ceil(Math.max(...row.lines.map(width)))
    const height = PAD_TOP + PAD_BOTTOM + row.lines.length * LINE
    let x = 26
    if (row.who === 'unsure') {
      g.fillStyle = ink(125)
      g.fillText('···', 14, row.top + PAD_TOP + 16)
      x = 40
    } else {
      const left = row.who === 'me' ? 562 - w - 24 : 12
      x = left + 12
      bubble(g, left, row.top, w + 24, height, row.who === 'me', ink)
    }
    g.fillStyle = ink(row.latest ? 235 : 170)
    row.lines.forEach((line, i) => g.fillText(line, x, row.top + PAD_TOP + 16 + i * LINE))
  }
}

// roundRect는 오래된 WebView에 없어 arcTo로 그린다. 꼬리는 말한 사람 쪽 아래 모서리.
function bubble(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, right: boolean, ink: (n: number) => string) {
  const r = 9, b = y + h, e = x + w
  g.strokeStyle = ink(180)
  g.lineWidth = 2
  g.beginPath()
  g.moveTo(x + r, y)
  g.arcTo(e, y, e, b, r)
  if (right) {
    g.lineTo(e, b - 3)
    g.lineTo(e + 6, b + 1)
    g.lineTo(e - r, b)
  } else g.arcTo(e, b, x, b, r)
  if (!right) {
    g.lineTo(x + r, b)
    g.lineTo(x - 6, b + 1)
    g.lineTo(x, b - 3)
  } else g.arcTo(x, b, x, y, r)
  g.arcTo(x, y, e, y, r)
  g.closePath()
  g.stroke()
}
