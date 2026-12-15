import { describe, expect, it } from 'vitest'
import { createController } from '../src/hud/controller'
import { createRecap, MIN_HEARD } from '../src/hud/recap'
import type { SpeakerDecision } from '../src/hud/speaker'
import { decodeByRule } from '../src/services/nuanceEngine'

const other: SpeakerDecision = { speaker: 'other', by: 'level' }
const reply: SpeakerDecision = { speaker: 'me', by: 'reply', replyIndex: 0 }

function setup() {
  let clock = 5000
  const recap = createRecap(() => clock)
  recap.begin({ mode: 'WORK', variant: '일잘러' })
  return {
    recap,
    pass: (ms: number) => { clock += ms },
    hear(decision: SpeakerDecision, answerMs = 1000) {
      recap.heard()
      clock += answerMs
      recap.decided(decision)
    },
    values: () => recap.finish()!.recap!.map(({ value }) => value),
  }
}

describe('대화 요약', () => {
  it('상대 말, 말한 추천, 답이 뜨기까지의 중앙값을 낸다', () => {
    const { hear, values } = setup()
    hear(other, 900)
    hear(reply)
    hear(other, 1200)
    hear({ speaker: 'me', by: 'level' })
    hear({ speaker: 'unsure', by: 'conflict' })
    hear(other, 8000)
    expect(values()).toEqual(['3', '1', '1.2초'])
  })

  it('같은 추천을 거듭 말해도 한 번으로 센다', () => {
    const { hear, values } = setup()
    hear(other)
    hear(reply)
    hear(reply)
    hear(other)
    hear(other)
    expect(values()[1]).toBe('1')
  })

  it('답이 뜨기 전에 다음 말이 오면 마지막 말부터 잰다', () => {
    const { recap, pass, hear, values } = setup()
    for (let i = 0; i < MIN_HEARD; i++) {
      recap.heard()
      pass(5000)
      hear(other, 700)
    }
    expect(values()).toEqual([String(MIN_HEARD), '0', '0.7초'])
  })

  it('내가 말하는 동안 온 답은 상대 말이 끝난 때부터 잰다', () => {
    const { recap, pass, values } = setup()
    for (let i = 0; i < MIN_HEARD; i++) {
      recap.heard()
      pass(1000)
      recap.heard()
      pass(1000)
      recap.decided(other, 1)
    }
    expect(values()[2]).toBe('2.0초')
  })

  it('짧은 대화는 띄우지 않고, 새 대화는 처음부터 센다', () => {
    const { recap, hear } = setup()
    for (let i = 1; i < MIN_HEARD; i++) hear(other)
    expect(recap.finish()).toBeNull()
    recap.begin({ mode: 'WORK' })
    hear(other)
    expect(recap.finish()).toBeNull()
  })

  it('모드와 걸린 시간을 제목에 적는다', () => {
    const { recap, pass, hear } = setup()
    for (let i = 0; i < MIN_HEARD; i++) hear(other)
    pass(12 * 60_000)
    expect(recap.finish()!.heard).toBe('회사 · 일잘러 · 12분')
    recap.begin({ mode: 'BLIND_DATE' })
    for (let i = 0; i < MIN_HEARD; i++) hear(other)
    expect(recap.finish()!.heard).toBe('소개팅 · 1분 미만')
  })

  it('실제 컨트롤러에서 탭 예시는 세지 않고 들은 말만 센다', async () => {
    const recap = createRecap()
    const controller = createController({ render: () => {}, decode: async (text, mode) => decodeByRule(text, mode), onSpeaker: recap.decided })
    const submit = (text: string) => {
      recap.heard()
      return controller.submit(text)
    }
    recap.begin({ mode: 'WORK' })
    controller.enter('WORK', false)
    for (let i = 0; i < MIN_HEARD; i++) await controller.tap()
    await submit('한번 생각해 볼게요')
    await submit(controller.state.result!.replies[0])
    await submit('한번 생각해 볼게요')
    await submit('한번 생각해 볼게요')
    expect(recap.finish()!.recap!.map(({ value }) => value).slice(0, 2)).toEqual(['3', '1'])
  })
})
