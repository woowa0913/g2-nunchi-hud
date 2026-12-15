import type { HudView, ControllerDeps } from './controller'
import type { Mode } from '../services/nuanceEngine'
import { work } from '../modes/work'
import { love } from '../modes/love'
import { parenting } from '../modes/parenting'

export interface Choice {
  key: string
  label: string
  /** 이 항목이 쓰는 해석 모드. 생략하면 상위 그룹의 모드로 들어간다 */
  mode?: Mode
  decode?: ControllerDeps['decode']
}

export interface AppMode extends Choice {
  mode: Mode
  children?: readonly Choice[]
}

export const APP_MODES: readonly AppMode[] = [work, love, parenting]

export function moveMenu(index: number, delta: number, n = APP_MODES.length): number {
  return ((index + delta) % n + n) % n
}

export function menuView(index: number, parent?: AppMode): HudView {
  const items = parent?.children ?? APP_MODES
  const start = Math.floor(index / 3) * 3
  const rows = items.slice(start, start + 3).map((item, i) =>
    (start + i === index ? '>   ' : '     ') + item.label)
  return {
    menuIcons: parent ? undefined : APP_MODES.slice(start, start + 3).map(m => m.mode),
    parentIcon: parent?.mode,
    menu: true, heard: parent ? '눈치코치   /   ' + parent.label : '눈치코치',
    top: '', mid: '', bottom: rows.join('\n'), best: index - start,
  }
}
