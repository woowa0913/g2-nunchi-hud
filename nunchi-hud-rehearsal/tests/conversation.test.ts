import { wrapAdvice } from '../src/glasses/conversationCanvas'
import { describe, expect, it } from 'vitest'
import { createConversationPresenter, conversation, pages, suggestionOf } from '../src/hud/conversation'
import { createController } from '../src/hud/controller'
import { decodeByRule } from '../src/services/nuanceEngine'

describe('눈치코치 공통 대화', () => {
  const base = decodeByRule('안녕', 'PARENT')
  it('응답 대기, 한 문장, 여러 후보, 페이지 수', () => {
    expect(suggestionOf(base)).toBeUndefined()
    expect(suggestionOf({...base, replies:['먼저 마음을 알아주세요.']})).toMatchObject({kind:'message'})
    for (const n of [2,3,4,7]) {
      const suggestion = suggestionOf({...base, replies:Array(n).fill('문장')})
      expect(suggestion?.kind).toBe('choices')
      expect(pages(suggestion)).toBe(Math.ceil(n/3))
    }
  })
  it('같은 대화의 최근 발화와 미확정 전사를 구분한다', () => {
    const state = createController({render:()=>{},decode:async()=>base}).state
    state.mode = 'PARENT'
    state.history = [{who:'me',text:'양치하자'},{who:'other',text:'더 놀래'}]
    state.live = '(듣는 중…)'
    expect(conversation(state,'듣는 중', 0, '').turns).toEqual(state.history)
    state.live = '뭉치랑'
    expect(conversation(state,'듣는 중', 0, '').turns.map(t=>t.who)).toEqual(['other','unsure'])
    expect(state.history).toHaveLength(2)
  })

  it('모드별 결과를 같은 화면에 연결하고 메뉴로 나가면 갱신을 중단한다', () => {
    const frames: number[] = []
    const chat = createConversationPresenter(view => frames.push(view.conversation!.page))
    const c = createController({ render: chat.update, decode: async () => base })
    const view = { top:'', mid:'', bottom:'', best:-1, heard:'' }
    const result = { ...base, replies: ['1','2','3','4'] }
    chat.update(view, {...c.state, result})
    chat.scroll(1)
    chat.scroll(1)
    chat.setStatus('듣는 중')
    chat.update(view, {...c.state, result:base})
    chat.reset()
    chat.setStatus('마이크 꺼짐')
    expect(frames).toEqual([0,1,1,0])
  })

  it('눈치 점수를 상단 표시에 넣고, 회사의 표시는 그 뒤에 잇는다', () => {
    const badges: Array<string | undefined> = []
    const chat = createConversationPresenter(view => badges.push(view.conversation!.badge))
    const view = { top:'', mid:'', bottom:'', best:-1, heard:'' }
    const { state } = createController({ render: () => {}, decode: async () => base })
    chat.update(view, state)
    chat.setScore('눈치 –')
    chat.setScore('눈치 82')
    chat.setScore('눈치 82')
    chat.update(view, { ...state, badge: '상사 · 회의' })
    chat.setScore('')
    expect(badges).toEqual([undefined, '눈치 –', '눈치 82', '눈치 82 · 상사 · 회의', '상사 · 회의'])
  })

  it('개별 이유가 있는 후보를 읽으면 표시한 문장으로 내 말을 판별한다', async () => {
    const c = createController({ render: () => {}, decode: async () => ({
      ...base, suggestion: {kind:'choices', items:['같이 해 볼까?', '더 놀고 싶었구나.'], reasons:['제안','공감'], preferred:1},
    }) })
    c.enter('PARENT', false)
    await c.submit('아직 안 잘래.')
    await c.submit('더 놀고 싶었구나.')
    expect(c.state.heardWho).toBe('me')
    expect(c.state.selected).toBe(1)
    expect(conversation(c.state, '듣는 중', 0, '').suggestion).toMatchObject({ reasons:['제안','공감'] })
  })
})

it('긴 조언은 어절과 명시한 줄바꿈을 지키고 긴 단어도 폭 안에 맞춘다', () => {
  expect(wrapAdvice('뭉치랑 더 놀고 싶어\n양치하러가자', s => s.length, 5))
    .toEqual(['뭉치랑 더', '놀고 싶어', '양치하러가', '자'])
})
