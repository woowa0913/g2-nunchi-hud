// 화면 흐름: 모드 선택(루트) → 대화 → 요약 → 모드 선택. 안경·폰 입력을 화면에 맞는 동작으로 바꾼다.
// - 모드 선택: 위/아래 = 고르기, 탭 = 들어가기, 두 번 탭 = 앱 종료 확인(shutDownPageContainer(1), Even Hub 규정)
// - 대화: 들어오면 마이크 자동 켜짐, 탭 = 예시(데모 모드는 데모 대화), 길게 = 마이크 끄기/켜기,
//   두 번 탭 = 대화 끝내기(마이크·데모 멈춤), 밀기 = 아무 동작 없음(링이 스쳐 모드가 바뀌던 문제)
// - 요약: 대화를 끝낼 때마다 띄운다. 탭이나 두 번 탭 = 모드 선택으로
// - 복귀(시스템 메뉴·백그라운드에서 돌아옴): 대화 중이면 마이크를 되살리고, 꺼져 있었으면 다시 켠다
// - 시작 질문(회사: 상대·자리): 들어가면 마이크를 켠 채 질문을 띄운다. 위/아래 = 고르기, 탭 = 답(건너뛰기 포함),
//   두 번 탭 = 모드 선택으로. 답하지 않고 대화가 시작되면(말이 들어오면) 남은 질문은 건너뛰고 AI가 판단한다(skipAsk)
import type { Controller, HudView } from './controller'
import { DEMO_SCRIPTS } from './demo'
import { APP_MODES, askView, menuView, moveMenu, resolveEntry, type AppMode, type Entry } from './modes'

export type FlowInput = 'tap' | 'up' | 'down' | 'double' | 'mic' | 'resume'

export interface FlowDeps {
  controller: Pick<Controller, 'enter' | 'tap' | 'choose' | 'start'>
  /** 대화 화면에 들어갈 때마다, 화면을 그리기 전에 부른다 */
  onEnterChat?: () => void
  /** forget = 하던 말과 아직 받아쓰는 말을 버린다 */
  mic: { readonly listening: boolean; toggle(): Promise<void>; recover(): Promise<void>; forget(): void }
  demo: { start(mode: AppMode['mode']): Promise<void>; stop(): void }
  scroll?: (delta: number) => void
  /** 방금 끝낸 대화의 요약. 떠 있는 동안 다시 그릴 때마다 부른다 */
  recap: () => HudView
  /** 모드 선택이나 요약 화면을 안경·폰에 그린다 */
  showMenu: (view: HudView) => void
  /** 데모 음성(맥 G2 Simulator)을 쓸 수 있는가 */
  demoEnabled?: () => boolean
  demoAvailable: () => Promise<boolean>
  /** 데모 시작 전 마이크·모델 준비를 기다린다 */
  waitMicReady: () => Promise<void>
  /** 대화 줄에 안내를 잠깐 보인다 */
  notice: (text: string) => void
  exitConfirm: () => void
  log?: (line: string) => void
}

export function createAppFlow(deps: FlowDeps) {
  let screen: 'menu' | 'ask' | 'chat' | 'recap' = 'menu'
  let askStep = 0
  let askIndex = 0
  let index = 0
  let root = 0
  let parent: AppMode | undefined
  let current: Entry & { demo: boolean } = { ...resolveEntry(APP_MODES[0]), demo: false }
  const question = () => current.ask?.[askStep]
  /** 대화 화면이 아닐 때 떠 있을 화면(요약, 시작 질문, 모드 선택) */
  const menu = () => {
    if (screen === 'recap') return deps.recap()
    const q = question()
    return screen === 'ask' && q ? askView(current.mode, current.label, q, askIndex, askStep, current.ask!.length) : menuView(index, parent)
  }
  const show = () => deps.showMenu(menu())
  function upLevel() {
    parent = undefined
    index = root
    show()
  }
  let generation = 0

  const log = (s: string) => deps.log?.(s)

  async function micOn() {
    if (!deps.mic.listening) await deps.mic.toggle()
  }
  async function micOff() {
    if (deps.mic.listening) await deps.mic.toggle()
  }

  async function startDemo(mine: number) {
    const available = await deps.demoAvailable()
    if (mine !== generation) return
    if (!available) {
      deps.notice('맥 G2 Simulator 연결 필요 (데모 음성)')
      return
    }
    await deps.waitMicReady()
    if (mine !== generation || screen !== 'chat') return
    void deps.demo.start(current.mode)
  }

  async function enter() {
    const group = APP_MODES[root]
    if (!parent && group.children?.length) {
      parent = group
      index = 0
      show()
      return
    }
    const entry = resolveEntry(group, parent?.children?.[index])
    const demo = DEMO_SCRIPTS[entry.mode].length > 0 && !!deps.demoEnabled?.()
    current = { ...entry, key: entry.key + (demo ? '-demo' : ''), demo }
    screen = 'chat'
    const mine = ++generation
    const asking = !demo && Boolean(entry.ask?.length)
    screen = asking ? 'ask' : 'chat'
    askStep = askIndex = 0
    log(`NUNCHI_SCREEN ${screen} ${current.key}`)
    deps.onEnterChat?.()
    deps.controller.enter(entry.mode, demo, entry.variant)
    if (asking) show()
    await micOn()
    if (mine === generation && current.demo) await startDemo(mine)
  }

  /** 시작 질문을 끝내고 대화 화면을 그린다 */
  function finishAsk() {
    if (screen !== 'ask') return
    screen = 'chat'
    log(`NUNCHI_SCREEN chat ${current.key}`)
    deps.controller.start()
  }

  function answer() {
    const q = question()
    if (!q) return finishAsk()
    deps.controller.choose(q.key, q.options[askIndex]?.value ?? null)
    log(`NUNCHI_ASK ${q.key} ${q.options[askIndex]?.value ?? 'skip'}`)
    askStep++
    askIndex = 0
    if (question()) show()
    else finishAsk()
  }

  async function leaveChat() {
    ++generation
    deps.demo.stop()
    screen = screen === 'chat' ? 'recap' : 'menu' // 시작 질문에서 돌아가면 시작한 대화가 없다
    log(`NUNCHI_SCREEN ${screen}`)
    show()
    deps.mic.forget()
    await micOff()
  }

  function closeRecap() {
    screen = 'menu'
    log('NUNCHI_SCREEN menu')
    show()
  }

  return {
    get screen() {
      return screen
    },
    menu,
    get mode() {
      return current
    },
    get menuIndex() {
      return index
    },
    start() {
      show()
      log('NUNCHI_SCREEN menu')
    },
    /** 요약에 보인 값이 바뀌었다 */
    refreshRecap() {
      if (screen === 'recap') show()
    },
    /** 질문에 답하지 않고 대화가 시작됐다: 남은 질문은 건너뛴다(AI가 대화로 판단) */
    skipAsk() {
      if (screen === 'ask') log('NUNCHI_ASK skipped-by-speech')
      finishAsk()
    },
    async handle(input: FlowInput) {
      if (screen === 'ask') {
        const n = question()?.options.length ?? 1
        if (input === 'up' || input === 'down') {
          askIndex = moveMenu(askIndex, input === 'up' ? -1 : 1, n)
          show()
        } else if (input === 'tap') answer()
        else if (input === 'double') await leaveChat()
        else if (input === 'mic') await deps.mic.toggle()
        else if (input === 'resume') {
          await deps.mic.recover()
          await micOn()
        }
        return
      }
      if (screen === 'menu') {
        if (input === 'up' || input === 'down') {
          index = moveMenu(index, input === 'up' ? -1 : 1, parent?.children?.length)
          if (!parent) root = index
          show()
        } else if (input === 'tap') await enter()
        else if (input === 'double') parent ? upLevel() : deps.exitConfirm()
        return
      }
      if (screen === 'recap') {
        if (input === 'tap' || input === 'double') closeRecap()
        return
      }
      if (input === 'double') return leaveChat()
      if (input === 'mic') return deps.mic.toggle()
      if (input === 'resume') {
        await deps.mic.recover()
        return micOn()
      }
      if (input === 'tap') {
        if (current.demo) {
          deps.demo.stop()
          return startDemo(++generation)
        }
        return deps.controller.tap()
      }
      if (input === 'up' || input === 'down') deps.scroll?.(input === 'up' ? -1 : 1)
    },
  }
}

export type AppFlow = ReturnType<typeof createAppFlow>
