// 모드마다 작은 그래프 하나씩, 같은 세로축으로 나란히 놓아 모드끼리 비교한다.
import { MODE_LABEL, PROMPT_PROFILE, type Mode } from '../src/services/nuanceEngine'
import type { StoredConversation } from './conversation'
import { element, svgElement } from './dom'
import { METRICS, STEADY_COUNT, weeklyTrends, type Metric, type MetricName, type Trends, type Week } from './trends'

const HEIGHT = 132
const PLOT = { top: 10, right: 12, bottom: 22, left: 40 }

interface Point {
  at: number
  week: Week
  value: number
}

export function trendsPage(conversations: StoredConversation[], selected: MetricName, select: (metric: MetricName) => void): HTMLElement[] {
  const trends = weeklyTrends(conversations, new Date())
  const metric: Metric = METRICS[selected]
  const series = trends.modes.map(({ mode, weeks }) => ({ mode, points: pointsOf(weeks, metric) }))
  const max = metric.max ?? axisEnd(series.flatMap(({ points }) => points.map(({ value }) => value)), selected)

  const picker = element('div', 'choices')
  picker.setAttribute('role', 'group')
  picker.setAttribute('aria-label', '볼 숫자')
  picker.append(...(Object.keys(METRICS) as MetricName[]).map(name => {
    const button = element('button', '', METRICS[name].label)
    button.setAttribute('aria-pressed', String(name === selected))
    button.addEventListener('click', () => select(name))
    return button
  }))
  const panels = element('div', 'panels')
  panels.append(...series.map(({ mode, points }) => panel(mode, points, trends.weeks, metric, max, selected)))
  const judges = new Set(selected === 'score' ? trends.modes.flatMap(({ weeks }) => weeks.flatMap(week => week?.judges ?? [])) : [])
  return [
    element('h2', '', '모드별 흐름'),
    element('p', 'dim', `${metric.explanation} 한 주의 문장을 모두 모아 계산하고, 데모 대화는 뺍니다.`),
    picker,
    panels,
    element('p', 'dim', `속이 빈 점은 ${STEADY_COUNT}문장보다 적어 한두 문장에 크게 흔들리는 값입니다. 기록이 없는 주는 선을 잇지 않습니다.`),
    ...(judges.size > 1 ? [element('p', 'warn', `심판 모델이 섞여 있어 점수 변화가 앱 때문이 아닐 수 있습니다: ${[...judges].join(', ')}`)] : []),
    table(trends, metric),
  ]
}

function panel(mode: Mode, points: Point[], weeks: Date[], metric: Metric, max: number, selected: MetricName) {
  const box = element('section', 'panel')
  const latest = points.at(-1)
  box.append(element('h3', '', MODE_LABEL[mode]))
  if (!latest) {
    box.append(element('p', 'empty dim', selected === 'score' && !PROMPT_PROFILE[mode] ? '아직 채점 기준이 없어요' : '아직 값이 없어요'))
    return box
  }
  box.append(
    element('p', 'latest', metric.format(latest.value)),
    element('p', 'dim', `${weekLabel(weeks[latest.at])} · ${metric.count(latest.week.summary)}문장`),
    chart(mode, points, weeks, metric, max),
  )
  return box
}

function chart(mode: Mode, points: Point[], weeks: Date[], metric: Metric, max: number) {
  const box = element('div', 'chart')
  const tooltip = element('div', 'tooltip')
  tooltip.hidden = true
  box.append(tooltip)
  box.tabIndex = 0
  box.setAttribute('role', 'group')
  box.setAttribute('aria-label', `${MODE_LABEL[mode]} ${metric.label} 주별 그래프. 좌우 화살표로 주를 옮깁니다`)
  tooltip.setAttribute('role', 'status')
  let focused: Point | null = null

  const draw = () => {
    const width = box.clientWidth
    const x = (at: number) => weeks.length === 1 ? (PLOT.left + width - PLOT.right) / 2 : PLOT.left + at / (weeks.length - 1) * (width - PLOT.left - PLOT.right)
    const y = (value: number) => HEIGHT - PLOT.bottom - value / max * (HEIGHT - PLOT.top - PLOT.bottom)
    const svg = svgElement('svg', { width, height: HEIGHT, 'aria-hidden': 'true' })
    for (const tick of [0, max / 2, max]) {
      svg.append(
        svgElement('line', { class: 'grid', x1: PLOT.left, x2: width - PLOT.right, y1: y(tick), y2: y(tick) }),
        svgElement('text', { x: PLOT.left - 8, y: y(tick) + 4, 'text-anchor': 'end' }, metric.format(tick)),
      )
    }
    svg.append(svgElement('text', { x: x(0), y: HEIGHT - 4, 'text-anchor': weeks.length === 1 ? 'middle' : 'start' }, dayLabel(weeks[0])))
    if (weeks.length > 1) svg.append(svgElement('text', { x: x(weeks.length - 1), y: HEIGHT - 4, 'text-anchor': 'end' }, dayLabel(weeks.at(-1)!)))
    if (focused) svg.append(svgElement('line', { class: 'crosshair', x1: x(focused.at), x2: x(focused.at), y1: PLOT.top, y2: HEIGHT - PLOT.bottom }))
    const path = points.map((point, i) => `${i && points[i - 1].at === point.at - 1 ? 'L' : 'M'}${x(point.at)} ${y(point.value)}`).join('')
    svg.append(svgElement('path', { class: 'line', d: path }))
    svg.append(...points.map(point => svgElement('circle', {
      class: metric.count(point.week.summary) < STEADY_COUNT ? 'dot unsteady' : 'dot', cx: x(point.at), cy: y(point.value), r: point === focused ? 6 : 4,
    })))
    box.querySelector('svg')?.remove()
    box.prepend(svg)
    tooltip.hidden = !focused
    if (!focused) return
    tooltip.replaceChildren(...tooltipLines(focused, weeks, metric))
    tooltip.style.left = `${Math.min(Math.max(x(focused.at), tooltip.offsetWidth / 2), width - tooltip.offsetWidth / 2)}px`
  }
  const focus = (point: Point | null) => {
    if (point === focused) return
    focused = point
    draw()
  }

  box.addEventListener('pointermove', event => {
    const { left, width } = box.getBoundingClientRect()
    const at = (event.clientX - left - PLOT.left) / (width - PLOT.left - PLOT.right) * (weeks.length - 1)
    focus(points.reduce((nearest, point) => Math.abs(point.at - at) < Math.abs(nearest.at - at) ? point : nearest))
  })
  box.addEventListener('pointerleave', () => focus(null))
  box.addEventListener('focus', () => focus(points.at(-1)!))
  box.addEventListener('blur', () => focus(null))
  box.addEventListener('keydown', event => {
    const step = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0
    if (!step || !focused) return
    event.preventDefault()
    focus(points[points.indexOf(focused) + step] ?? focused)
  })
  new ResizeObserver(draw).observe(box)
  return box
}

function tooltipLines({ at, week, value }: Point, weeks: Date[], metric: Metric): HTMLElement[] {
  return [
    element('strong', '', metric.format(value)),
    element('div', '', weekLabel(weeks[at])),
    element('div', '', `${metric.countLabel} ${metric.count(week.summary)}개 · 대화 ${week.conversations}개`),
    element('div', '', `해석: ${week.engines.join(', ')}`),
  ]
}

/** 그래프의 모든 값을 글자로도 볼 수 있게 한다 */
function table({ weeks, modes }: Trends, metric: Metric) {
  const header = element('tr')
  header.append(...['주', ...modes.map(({ mode }) => MODE_LABEL[mode])].map(text => element('th', '', text)))
  const rows = weeks.map((week, at) => {
    const row = element('tr')
    row.append(element('th', '', weekLabel(week)), ...modes.map(({ weeks: cells }) => {
      const cell = cells[at]
      const value = cell && metric.value(cell.summary)
      return element('td', '', cell && value !== null ? `${metric.format(value)} (${metric.count(cell.summary)})` : '-')
    }))
    return row
  }).reverse()
  const grid = element('table')
  grid.append(header, ...rows)
  const scroller = element('div', 'table')
  scroller.append(grid)
  const box = element('details')
  box.append(element('summary', '', `표로 보기 (괄호는 ${metric.countLabel} 수)`), scroller)
  return box
}

function pointsOf(weeks: (Week | null)[], metric: Metric): Point[] {
  return weeks.flatMap((week, at) => {
    const value = week && metric.value(week.summary)
    return week && value !== null ? [{ at, week, value }] : []
  })
}

/** 모든 모드가 함께 쓸 세로축의 끝. 반으로 나눠도 깔끔한 수로 올린다 */
function axisEnd(values: number[], metric: MetricName): number {
  const steps = metric === 'firstAnswer' ? [1000, 2000, 3000, 4000, 6000, 10000, 20000] : [10, 20, 40, 60, 100]
  const highest = Math.max(0, ...values)
  return steps.find(step => step >= highest) ?? highest
}

function weekLabel(monday: Date): string {
  return `${monday.getMonth() + 1}월 ${monday.getDate()}일 주`
}

function dayLabel(date: Date): string {
  return `${date.getMonth() + 1}/${date.getDate()}`
}
