import {describe,expect,it,vi} from 'vitest'
import type {FlowDeps} from '../src/hud/appFlow'
import {APP_MODES} from '../src/hud/modes'
import {createAppFlow} from './simulatorFlow'

function setup(search='') {
  const nav={search,replace:vi.fn()}
  const deps:FlowDeps={
    controller:{enter:vi.fn(),tap:vi.fn()},onEnterChat:vi.fn(),
    mic:{listening:false,toggle:vi.fn(),recover:vi.fn(),forget:vi.fn()},
    demo:{start:vi.fn(),stop:vi.fn()},demoAvailable:vi.fn(),waitMicReady:vi.fn(),
    recap:()=>({menu:true,heard:'',top:'',mid:'',bottom:'',best:-1,recap:[]}),showMenu:vi.fn(),notice:vi.fn(),exitConfirm:vi.fn(),
  }
  const flow=createAppFlow(deps,nav)
  flow.start()
  return {flow,deps,nav}
}

describe('육아 시뮬레이터의 메뉴 왕복',()=>{
  it('육아에 바로 복귀하고, 한 번만 진입하고, 무음 파일 설정을 그대로 전달한다',async()=>{
    const {flow,deps,nav}=setup('?loop=1&cases=5,7&silent&returnTo=parenting')
    expect(deps.showMenu).toHaveBeenCalledOnce()
    expect(APP_MODES[flow.menuIndex].key).toBe('parenting')
    await flow.handle('tap')
    await flow.handle('tap')
    expect(nav.replace).toHaveBeenCalledOnce()
    const url=new URL(nav.replace.mock.calls[0][0],'http://localhost')
    expect(url.pathname).toBe('/parenting/')
    expect(url.searchParams.get('cases')).toBe('5,7')
    expect(url.searchParams.has('silent')).toBe(true)
    expect(url.searchParams.has('returnTo')).toBe(false)
    expect(deps.mic.toggle).not.toHaveBeenCalled()
    expect(deps.onEnterChat).not.toHaveBeenCalled()
    expect(deps.controller.enter).not.toHaveBeenCalled()
  })
  it('일반 메뉴에서 위아래 이동 후 육아만 전용 화면을 연다',async()=>{
    const {flow,nav}=setup()
    await flow.handle('up')
    await flow.handle('down')
    await flow.handle('up')
    await flow.handle('tap')
    expect(nav.replace).toHaveBeenCalledWith('/parenting/')
  })
  it('하위 메뉴의 세 번째 항목은 육아로 오인하지 않는다',async()=>{
    const {flow,deps,nav}=setup('?returnTo=parenting')
    await flow.handle('up')
    await flow.handle('tap')
    await flow.handle('up')
    await flow.handle('tap')
    expect(nav.replace).not.toHaveBeenCalled()
    expect(deps.controller.enter).toHaveBeenCalledOnce()
    await flow.handle('double')
    flow.refreshRecap()
    expect(flow.menu().recap).toBeDefined()
    await flow.handle('tap')
    await flow.handle('double')
    expect(flow.menu().menuIcons).toBeDefined()
    await flow.handle('down')
    await flow.handle('tap')
    expect(nav.replace).toHaveBeenCalledWith('/parenting/')
  })
  it('최상위 두 번 탭은 그대로 종료 확인을 연다',async()=>{
    const {flow,deps,nav}=setup('?returnTo=parenting')
    await flow.handle('double')
    expect(deps.exitConfirm).toHaveBeenCalledOnce()
    expect(nav.replace).not.toHaveBeenCalled()
  })
})
