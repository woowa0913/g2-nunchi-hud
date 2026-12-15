import type { HudView, ControllerDeps } from './controller'
import type { Mode } from '../services/nuanceEngine'
import { work } from '../modes/work'
import { love } from '../modes/love'
import { parenting } from '../modes/parenting'

/** 대화를 시작할 때 한 번 묻는 질문(예: 회사 모드의 상대·자리). 값이 null인 항목은 건너뛰기 */
export interface Question {
  key: 'partner' | 'place'
  title: string
  options: readonly { value: string | null; label: string }[]
}

export interface Choice {
  key: string
  label: string
  /** 이 항목이 쓰는 해석 모드. 생략하면 상위 그룹의 모드로 들어간다 */
  mode?: Mode
  decode?: ControllerDeps['decode']
  /** 대화 시작 질문. 데모 모드에서는 묻지 않는다 */
  ask?: readonly Question[]
}

export interface AppMode extends Choice {
  mode: Mode
  children?: readonly Choice[]
}

export const APP_MODES: readonly AppMode[] = [work, love, parenting]

/** 메뉴에서 들어가는 항목 하나. 그룹과 그 하위 선택을 합친 결과다 */
export interface Entry {
  key: string
  label: string
  mode: Mode
  decode?: ControllerDeps['decode']
  /** 모드 이름 옆에 붙는 항목 이름. 자기 모드가 있는 항목은 모드 이름이 곧 항목 이름이라 없다 */
  variant?: string
  ask?: readonly Question[]
}

export function resolveEntry(group: AppMode, choice?: Choice): Entry {
  return {
    key: group.key + (choice ? '/' + choice.key : ''),
    label: choice?.label ?? group.label,
    mode: choice?.mode ?? group.mode,
    decode: choice?.decode ?? group.decode,
    variant: choice && !choice.mode ? choice.label : undefined,
    ask: choice?.ask ?? group.ask,
  }
}

/** 들어갈 수 있는 모든 항목. 하위 메뉴가 있는 그룹은 하위 항목들로 펼친다 */
export function entries(): Entry[] {
  return APP_MODES.flatMap(group =>
    group.children?.length ? group.children.map(choice => resolveEntry(group, choice)) : [resolveEntry(group)])
}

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

/** 시작 질문 화면: 모드 선택과 같은 모양(3줄씩), 제목 줄에 질문과 몇 번째 질문인지 */
export function askView(mode: AppMode['mode'], label: string, q: Question, index: number, step: number, total: number): HudView {
  const start = Math.floor(index / 3) * 3
  const rows = q.options.slice(start, start + 3).map((o, i) => (start + i === index ? '>   ' : '     ') + o.label)
  return {
    parentIcon: mode, menu: true, heard: `${label}  /  ${q.title} (${step + 1}/${total})`,
    top: '', mid: '', bottom: rows.join('\n'), best: index - start,
  }
}
