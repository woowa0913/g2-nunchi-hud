// 화면 흐름(모드 선택 ↔ 대화), 마이크 자동 켜짐, 데모 대화 진행
import { describe, expect, it } from 'vitest'
import { createAppFlow, type FlowDeps } from '../src/hud/appFlow'
import { createController, modeTag, type HudView } from '../src/hud/controller'
import { createDemo, DEMO_SCRIPTS } from '../src/hud/demo'
import { APP_MODES, menuView, moveMenu } from '../src/hud/modes'
import { decodeByRule } from '../src/services/nuanceEngine'

const RECAP: HudView = { menu: true, heard: '시험 요약', top: '', mid: '', bottom: '', best: -1, recap: [] }

function setup(opts: { demoOk?: boolean; demo?: boolean; recap?: () => HudView } = {}) {
  const log: string[] = []
  const menus: HudView[] = []
  const mic = {
    listening: false,
    toggles: 0,
    recovers: 0,
    async toggle() {
      this.listening = !this.listening
      this.toggles++
    },
    async recover() {
      this.recovers++
    },
    forgets: 0,
    forget() {
      this.forgets++
    },
  }
  const demo = { starts: [] as string[], stops: 0, async start(m: string) { this.starts.push(m) }, stop() { this.stops++ } }
  const controller = createController({ render: () => {}, decode: async (t, m) => decodeByRule(t, m) })
  let exits = 0
  let entered = 0
  const notices: string[] = []
  const deps: FlowDeps = {
    controller,
    onEnterChat: () => entered++,
    mic,
    demo: demo as FlowDeps['demo'],
    recap: opts.recap ?? (() => RECAP),
    showMenu: v => menus.push(v),
    demoEnabled: () => !!opts.demo,
    demoAvailable: async () => opts.demoOk ?? true,
    waitMicReady: async () => {},
    notice: t => notices.push(t),
    exitConfirm: () => exits++,
    log: l => log.push(l),
  }
  const flow = createAppFlow(deps)
  return { flow, mic, demo, controller, menus, notices, log, exits: () => exits, entered: () => entered }
}

describe('모드 선택 화면', () => {
  it('3개 모드, 위/아래로 돌며 고른 줄이 밝다', () => {
    expect(APP_MODES.map(m => m.label)).toEqual(['회사', '연애', '육아'])
    expect(moveMenu(0, -1)).toBe(2)
    expect(moveMenu(2, 1)).toBe(0)
    for (let i = 0; i < 3; i++) {
      const v = menuView(i)
      const lines = v.bottom.split('\n')
      expect(lines).toHaveLength(3)
      expect(lines[v.best].startsWith('>')).toBe(true)
      expect(lines[v.best]).toContain(APP_MODES[i].label)
    }
  })

  it('루트에서 두 번 탭 = 종료 확인, 밀기 = 고르기, 탭 = 들어가며 마이크 자동 켜짐', async () => {
    const { flow, mic, controller, exits } = setup()
    flow.start()
    await flow.handle('double')
    expect(exits()).toBe(1)
    await flow.handle('down')
    expect(flow.menuIndex).toBe(1)
    await flow.handle('tap')
    expect(flow.menu().heard).toContain('연애')
    await flow.handle('tap')
    expect(flow.screen).toBe('chat')
    expect(flow.mode.key).toBe('love/dating')
    expect(controller.state.mode).toBe('LOVE')
    expect(mic.listening).toBe(true)
  })
})

describe('대화 화면', () => {
  it('연애는 하위 메뉴를 거쳐 들어갈 때만 onEnterChat을 부르고, 하위 메뉴 이름을 화면에 남긴다', async () => {
    const { flow, controller, entered } = setup()
    flow.start()
    await flow.handle('down')
    await flow.handle('tap')
    expect(entered()).toBe(0)
    await flow.handle('tap')
    expect(entered()).toBe(1)
    expect(modeTag(controller.state)).toBe('[연애 · 썸·연인]')
  })

  it('육아는 바로 진입하고 두 번 탭하면 같은 줄로 돌아온다', async () => {
    const { flow, controller, mic } = setup()
    await flow.handle('up')
    await flow.handle('tap')
    expect(flow.screen).toBe('chat')
    expect(controller.state.mode).toBe('PARENT')
    expect(mic.listening).toBe(true)
    await flow.handle('tap')
    await flow.handle('double')
    await flow.handle('tap')
    expect(flow.menu().best).toBe(2)
    expect(mic.listening).toBe(false)
  })

  it('밀기로 모드가 바뀌지 않고, 두 번 탭은 요약을 거쳐 모드 선택으로(마이크 끔), 다시 들어가면 마이크 켬', async () => {
    const { flow, mic, controller, exits } = setup()
    flow.start()
    await flow.handle('down')
    await flow.handle('tap')
    expect(flow.menu().heard).toContain('연애')
    expect(mic.listening).toBe(false)
    await flow.handle('down')
    await flow.handle('tap')
    expect(flow.mode.key).toBe('love/blind-date')
    await flow.handle('up')
    await flow.handle('down')
    expect(controller.state.mode).toBe('BLIND_DATE')
    expect(flow.screen).toBe('chat')
    await flow.handle('double')
    await flow.handle('double')
    expect(exits()).toBe(0)
    expect(flow.screen).toBe('menu')
    expect(mic.listening).toBe(false)
    expect(flow.menu().best).toBe(1)
    await flow.handle('double')
    expect(flow.menu().best).toBe(1)
    expect(exits()).toBe(0)
    await flow.handle('tap')
    await flow.handle('tap')
    expect(mic.listening).toBe(true)
  })

  it('회사: 하위 메뉴 없이 들어가 상대·자리를 묻고(마이크는 켠 채), 고른 값을 코치에 넘긴다', async () => {
    const { flow, mic, controller, log, menus } = setup()
    flow.start()
    await flow.handle('tap')
    expect(flow.screen).toBe('ask')
    expect(flow.mode.key).toBe('work')
    expect(mic.listening).toBe(true)
    expect(modeTag(controller.state)).toBe('[회사]')
    expect(menus.at(-1)!.heard).toContain('상대는? (1/2)')
    expect(menus.at(-1)!.bottom).toContain('상사')
    await flow.handle('tap') // 상사
    expect(menus.at(-1)!.heard).toContain('어떤 자리? (2/2)')
    await flow.handle('down')
    await flow.handle('down')
    await flow.handle('tap') // 보고
    expect(flow.screen).toBe('chat')
    expect(controller.coach?.partner).toBe('boss')
    expect(controller.coach?.partnerBy).toBe('user')
    expect(controller.coach?.place).toBe('report')
    expect(log).toContain('NUNCHI_SCREEN ask work')
    expect(log).toContain('NUNCHI_SCREEN chat work')
    expect(controller.state.badge).toBe('상사 · 보고 · 유형 0/3')
  })

  it('회사: 건너뛰기를 고르거나, 답하지 않고 말이 들어오면 남은 질문을 건너뛴다(AI가 판단)', async () => {
    const a = setup()
    await a.flow.handle('tap')
    await a.flow.handle('up') // 맨 아래 건너뛰기
    await a.flow.handle('tap')
    expect(a.controller.coach?.partner).toBeNull()
    expect(a.flow.screen).toBe('ask')
    a.flow.skipAsk()
    expect(a.flow.screen).toBe('chat')
    expect(a.controller.coach?.place).toBeNull()
    expect(a.log).toContain('NUNCHI_ASK skipped-by-speech')

    const b = setup()
    await b.flow.handle('tap')
    await b.flow.handle('double')
    expect(b.flow.screen).toBe('menu')
    expect(b.mic.listening).toBe(false)
  })

  it('길게 = 마이크 끄기/켜기, 복귀하면 되살리고 꺼져 있었으면 다시 켬', async () => {
    const { flow, mic } = setup()
    flow.start()
    await flow.handle('tap')
    await flow.handle('tap')
    await flow.handle('mic')
    expect(mic.listening).toBe(false)
    await flow.handle('resume')
    expect(mic.recovers).toBe(1)
    expect(mic.listening).toBe(true)
  })

  it('데모 모드: 들어가면 데모 시작, 탭 = 다시 시작, 맥 연결 없으면 안내', async () => {
    const a = setup({ demo: true })
    a.flow.start()
    await a.flow.handle('tap')
    expect(a.flow.screen).toBe('chat') // 데모에서는 묻지 않는다
    expect(a.flow.mode.key).toBe('work-demo')
    expect(a.demo.starts).toEqual(['WORK'])
    await a.flow.handle('tap')
    expect(a.demo.starts).toEqual(['WORK', 'WORK'])
    await a.flow.handle('double')
    expect(a.demo.stops).toBeGreaterThan(0)

    const b = setup({ demoOk: false, demo: true })
    b.flow.start()
    await b.flow.handle('down')
    await b.flow.handle('tap')
    await b.flow.handle('tap')
    expect(b.flow.mode.key).toBe('love/dating-demo')
    expect(b.demo.starts).toEqual([])
    expect(b.notices[0]).toContain('맥 G2 Simulator 연결 필요')
  })

  it('대화를 떠날 때만 받아쓰는 중인 말을 버린다. 마이크만 끄면 버리지 않는다', async () => {
    const { flow, mic } = setup()
    flow.start()
    await flow.handle('tap')
    await flow.handle('tap')
    await flow.handle('mic')
    expect(mic.forgets).toBe(0)
    await flow.handle('double')
    expect(mic.forgets).toBe(1)
  })

  it('데모 대본이 없는 모드는 데모를 켜도 일반 대화로 들어간다', async () => {
    const { flow, demo } = setup({ demo: true })
    flow.start()
    await flow.handle('up')
    await flow.handle('tap')
    expect(flow.mode.key).toBe('parenting')
    expect(flow.mode.demo).toBe(false)
    expect(demo.starts).toEqual([])
  })

  it('연애 아래 소개팅은 자기 모드로 들어가고, 탭 예시를 소개팅 룰로 해석한다', async () => {
    const { flow, controller, mic } = setup({ demo: true })
    flow.start()
    await flow.handle('down')
    await flow.handle('tap')
    await flow.handle('down')
    expect(flow.menu().bottom.split('\n')[flow.menu().best]).toContain('소개팅')
    await flow.handle('tap')
    expect(flow.mode.key).toBe('love/blind-date')
    expect(controller.state.mode).toBe('BLIND_DATE')
    expect(modeTag(controller.state)).toBe('[소개팅]')
    expect(mic.listening).toBe(true)
    // 상위 연애에는 데모 대본이 있어도 소개팅에는 없어 일반 대화다
    expect(flow.mode.demo).toBe(false)
    await flow.handle('tap')
    expect(controller.state.result?.ruleId).toBe('blind-date-polite-praise')
  })

  it('연애 아래 오래된 연인은 자기 모드로 들어가고, 탭 예시를 그 룰로 해석한다', async () => {
    const { flow, controller, mic } = setup()
    flow.start()
    await flow.handle('down')
    await flow.handle('tap')
    await flow.handle('down')
    await flow.handle('down')
    expect(flow.menu().bottom.split('\n')[flow.menu().best]).toContain('오래된 연인')
    await flow.handle('tap')
    expect(flow.mode.key).toBe('love/couple')
    expect(controller.state.mode).toBe('COUPLE')
    expect(modeTag(controller.state)).toBe('[연인]')
    expect(mic.listening).toBe(true)
    await flow.handle('tap')
    expect(controller.state.result?.ruleId).toBe('couple-not-ok')
  })
})

describe('요약 화면', () => {
  it('대화를 끝내면 마이크를 끄고 요약을 띄우며, 탭이나 두 번 탭으로 고르던 줄에 돌아온다', async () => {
    for (const close of ['tap', 'double'] as const) {
      const { flow, mic, menus, log, exits } = setup()
      flow.start()
      await flow.handle('down') // 연애 → 소개팅(회사는 하위 메뉴 없이 시작 질문으로 들어간다)
      await flow.handle('tap')
      await flow.handle('down')
      await flow.handle('tap')
      await flow.handle('double')
      expect(flow.screen).toBe('recap')
      expect(menus.at(-1)).toBe(RECAP)
      expect(flow.menu()).toBe(RECAP)
      expect(mic.listening).toBe(false)
      for (const ignored of ['up', 'down', 'mic', 'resume'] as const) await flow.handle(ignored)
      expect(flow.screen).toBe('recap')
      expect(mic.listening).toBe(false)
      expect(mic.recovers).toBe(0)
      await flow.handle(close)
      expect(flow.screen).toBe('menu')
      expect(menus.at(-1)!.best).toBe(1)
      expect(log.slice(-2)).toEqual(['NUNCHI_SCREEN recap', 'NUNCHI_SCREEN menu'])
      expect(exits()).toBe(0)
    }
  })

  it('시작 질문에서 돌아가면 시작한 대화가 없으므로 바로 모드 선택으로 간다', async () => {
    const { flow } = setup()
    flow.start()
    await flow.handle('tap')
    expect(flow.screen).toBe('ask')
    await flow.handle('double')
    expect(flow.screen).toBe('menu')
  })

  it('요약이 떠 있는 동안에만 바뀐 값으로 다시 그린다', async () => {
    let value = '–'
    const { flow, menus } = setup({ demo: true, recap: () => ({ ...RECAP, recap: [{ label: '눈치 점수', value }] }) })
    flow.start()
    await flow.handle('tap')
    flow.refreshRecap()
    expect(menus).toHaveLength(1)
    await flow.handle('double')
    value = '82'
    flow.refreshRecap()
    expect(menus.at(-1)!.recap![0].value).toBe('82')
    await flow.handle('tap')
    const drawn = menus.length
    flow.refreshRecap()
    expect(menus).toHaveLength(drawn)
  })
})

describe('데모 대화 진행', () => {
  it('상대 대사 → 받아쓰기·해석 → 내 역은 화면의 가장 좋은 추천을 읽는다(추천 일치로 내 말 판정)', async () => {
    const said: Array<[string, string]> = []
    const controller = createController({ render: () => {}, decode: async (t, m) => decodeByRule(t, m), speakerPolicy: () => 'replyOnly' })
    controller.enter('WORK', true)
    const demo = createDemo({
      // 맥 스피커 → 안경 마이크 → 받아쓰기를 흉내: 말한 문장을 그대로 컨트롤러에 넣는다
      say: async (role, text) => {
        said.push([role, text])
        await controller.submit(text, { dbfs: -30, peakDbfs: -18, gapMs: 1000 })
        return true
      },
      state: () => controller.state,
      note: () => {},
      sleep: async () => {},
      waitMs: 1000,
    })
    await demo.start('WORK')
    const script = DEMO_SCRIPTS.WORK[0]
    expect(said.filter(([r]) => r === 'other').map(([, t]) => t)).toEqual(script.map(l => l.other))
    // 첫 상대 대사(검토해 볼게요) → 완곡한 거절 추천 중 가장 좋은 답을 읽음
    expect(said[1]).toEqual(['me', '천천히 생각해 보세요'])
    expect(controller.state.history.filter(h => h.who === 'me').length).toBe(script.length)
    expect(controller.state.history.filter(h => h.who === 'other').length).toBe(script.length)
  })
})
