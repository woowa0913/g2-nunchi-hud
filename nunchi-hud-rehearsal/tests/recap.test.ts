import { describe, expect, it } from 'vitest'
import { createController } from '../src/hud/controller'
import { createRecap } from '../src/hud/recap'
import type { Speaker, SpeakerDecision } from '../src/hud/speaker'
import { decodeByRule, type NuanceResult } from '../src/services/nuanceEngine'

const other: SpeakerDecision = { speaker: 'other', by: 'level' }
const me: SpeakerDecision = { speaker: 'me', by: 'level' }
const reply: SpeakerDecision = { speaker: 'me', by: 'reply', replyIndex: 0 }

function setup() {
  let clock = 5000
  const recap = createRecap(() => clock)
  recap.begin({ mode: 'WORK', variant: '일잘러', demo: false })
  return {
    recap,
    pass: (ms: number) => { clock += ms },
    hear(decision: SpeakerDecision, answerMs = 1000) {
      recap.heard('other')
      clock += answerMs
      recap.decided(decision, 0)
      if (decision.speaker === 'other') recap.answered(0)
    },
    values: () => recap.finish().recap!.map(({ value }) => value),
    note: () => recap.finish().recapNote,
  }
}

describe('대화 요약', () => {
  it('상대 말, 말한 추천, 답이 뜨기까지의 중앙값을 낸다', () => {
    const { hear, values } = setup()
    hear(other, 900)
    hear(reply)
    hear(other, 1200)
    hear(me)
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
    expect(values()[1]).toBe('1')
  })

  it('답이 뜨지 않은 상대 말도 세고, 답 시간은 뜬 답으로만 낸다', () => {
    const { recap, pass, values } = setup()
    recap.heard('other')
    pass(1000)
    recap.heard('other')
    recap.decided(other, 1)
    pass(1000)
    recap.decided(other, 0)
    recap.answered(0)
    expect(values()).toEqual(['2', '0', '1.0초'])
  })

  it('내가 말하는 동안 뜬 답은 상대 말이 끝난 때부터 잰다', () => {
    const { recap, pass, values } = setup()
    recap.heard('other')
    pass(1000)
    recap.heard('me')
    pass(1000)
    recap.decided(other, 1)
    recap.answered(1)
    expect(values()).toEqual(['1', '0', '2.0초'])
  })

  it('해석이 끝나기 전에 마친 말은 짐작한 화자로 세고, 마친 뒤에 온 판정은 세지 않는다', () => {
    const { recap, pass, values } = setup()
    for (const expected of ['other', 'other', 'me'] as Speaker[]) recap.heard(expected)
    expect(values()).toEqual(['2', '0', '–'])
    pass(60_000)
    recap.decided(me, 1)
    recap.answered(0)
    expect(values()).toEqual(['2', '0', '–'])
    expect(recap.finish().heard).toContain('1분 미만')
  })

  it('상대 말이 없으면 까닭을 적는다', () => {
    const { recap, hear, note } = setup()
    expect(note()).toBe('들은 말이 없어요')
    recap.begin({ mode: 'WORK', demo: false })
    hear(me)
    hear({ speaker: 'unsure', by: 'level' })
    expect(note()).toBe('들은 2문장이 내 말이거나 애매해서 상대 말이 없어요')
  })

  it('모드와 걸린 시간을 제목에 적고, 새 대화는 처음부터 센다', () => {
    const { recap, pass, hear, values } = setup()
    hear(other)
    pass(12 * 60_000)
    expect(recap.finish().heard).toBe('회사 · 일잘러 · 12분')
    recap.begin({ mode: 'BLIND_DATE', demo: true })
    expect(recap.finish().heard).toBe('소개팅 · 데모 · 1분 미만')
    expect(values()).toEqual(['0', '0', '–'])
  })

  it('실제 컨트롤러에서 탭 예시는 세지 않고, 답이 밀린 상대 말까지 센다', async () => {
    const recap = createRecap()
    const finish: Array<(result: NuanceResult) => void> = []
    const controller = createController({
      render: () => {},
      decode: (text, mode, _context, extra) => extra ? new Promise(resolve => finish.push(() => resolve(decodeByRule(text, mode)))) : Promise.resolve(decodeByRule(text, mode)),
      onSpeaker: recap.decided,
      onAnswer: recap.answered,
    })
    const submit = (text: string) => {
      recap.heard('other')
      return controller.submit(text)
    }
    recap.begin({ mode: 'WORK', demo: false })
    controller.enter('WORK', false)
    await controller.tap()
    const talk = ['한번 생각해 볼게요', '다음에 봅시다', '한번 생각해 볼게요'].map(submit)
    for (const i of [2, 1, 0]) finish[i](decodeByRule('', 'WORK'))
    await Promise.all(talk)
    await submit(controller.state.result!.replies[0])
    expect(recap.finish().recap!.map(({ value }) => value).slice(0, 2)).toEqual(['3', '1'])
  })
})
