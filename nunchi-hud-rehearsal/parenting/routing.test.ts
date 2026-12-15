import { afterEach, describe, expect, it, vi } from 'vitest'
import { generate, route, type Scenario } from './coach'

const signal = new AbortController().signal
const choice = (value:string, p=1) => ({choice:value, probabilities:{[value]:p}})
function mock(answers:Record<string,unknown>) {
  vi.stubEnv('NUNCHI_JEV_API_KEY','test')
  vi.stubEnv('NUNCHI_OPENAI_API_KEY','test')
  const fetchMock=vi.fn(async (_url:string,_init:RequestInit)=>Response.json({
    answers,output:[{content:[{type:'output_text',text:'예시'}]}],
  }))
  vi.stubGlobal('fetch',fetchMock)
  return fetchMock
}
const scenario:Scenario={mode:'PARENT',text:'천둥이 무서워',previous:[]}
afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs()})
describe('육아 제안과 기록 분기',()=>{
  it('한 번의 요청으로 지난 대처를 찾아야 할 때만 기록을 참조한다',async()=>{
    const fetchMock=mock({coach:choice('fear'),history:choice('yes')})
    const result=await route({...scenario,text:'지난번 천둥 때처럼 해 줘'},signal)
    expect(result).toMatchObject({history:true,tailor:true,remember:false})
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const body=JSON.parse(String(fetchMock.mock.calls[0][1].body))
    expect(Object.keys(body.questions).sort()).toEqual(['coach','history','remember','respond','strategy','tailor'])
    expect(body.state.speaker).toBe('child')
  })
  it('낮은 확률, 미확인 응답에는 기억과 추가 생성을 생략한다',async()=>{
    mock({coach:choice('fear'),history:choice('yes',0.6),tailor:choice('yes',0.5),remember:choice('unknown')})
    expect(await route(scenario,signal)).toMatchObject({history:false,tailor:false,remember:false})
  })
  it('부모 발화는 기록하더라도 조언하지 않는다',async()=>{
    mock({coach:choice('transition'),history:choice('yes'),remember:choice('yes')})
    expect(await route({...scenario,speaker:'parent',text:'아이는 양치할 때 공룡 노래를 틀면 잘 따라와요'},signal))
      .toMatchObject({choice:'quiet',history:false,tailor:false,remember:true})
  })
  it('조언 없이 아이의 반복 습관을 기억할 수 있다',async()=>{
    mock({coach:choice('quiet'),remember:choice('yes')})
    expect(await route({...scenario,text:'매일 토끼 인형을 안고 자'},signal))
      .toMatchObject({choice:'quiet',remember:true,tailor:false})
  })
  it('새로운 상황은 기록 없이도 맞춤형 문구를 만든다',async()=>{
    mock({coach:choice('custom')})
    expect(await route({...scenario,text:'친구들이 나만 빼고 놀아'},signal)).toMatchObject({history:false,tailor:true})
  })
  it('참조 자료는 제한된 길이의 데이터로만 전달한다',async()=>{
    const fetchMock=mock({})
    await generate(scenario,signal,Array(6).fill('x'.repeat(500)))
    const body=JSON.parse(String(fetchMock.mock.calls[0][1].body))
    expect(body.store).toBe(false)
    expect(JSON.parse(body.input).history).toEqual(Array(4).fill('x'.repeat(180)))
  })
})

describe('말의 주제와 지금 필요한 개입을 구분한다',()=>{
  it('완료 표현 뒤 새 걱정이 이어지면 조언을 유지한다',async()=>{
    mock({coach:choice('fear'),strategy:choice('repair')})
    const result=await route({...scenario,text:'다 했는데 아까 실수한 걸 알면 화내실까?'},signal)
    expect(result.choice).toBe('fear')
  })
  it('물건을 가져간 사람에게 돌려받으라고 하지 않는다',async()=>{
    mock({coach:choice('share'),strategy:choice('restore')})
    const {decide}=await import('./decide')
    const result=await decide({...scenario,text:'내가 친구 것을 가져왔어. 주기 싫어.'},signal,false)
    expect(result.text).toContain('돌려주')
    expect(result.text).not.toContain('돌려받')
  })
  it('차분한 역할 분담에 개입하지 않는다',async()=>{
    mock({coach:choice('autonomy'),strategy:choice('agreed')})
    expect((await route({...scenario,text:'접시는 내가 놓을게.'},signal)).choice).toBe('quiet')
  })
  it('소리의 원인을 이미 설명했으면 곁에서 안심시킨다',async()=>{
    mock({coach:choice('fear'),strategy:choice('ordinary')})
    const {decide}=await import('./decide')
    const result=await decide({...scenario,previous:['부모 환풍기 소리야'],text:'알아도 계속 두근거려.'},signal,false)
    expect(result.text).toMatch(/소리.*옆/)
  })
})

it('does not generate, look up or remember an unconfirmed child utterance',async()=>{
  const f=mock({coach:choice('fear'),remember:choice('yes'),history:choice('yes')})
  const wiki={lookup:vi.fn(),enqueue:vi.fn()}
  const {decide}=await import('./decide')
  const result=await decide(scenario,signal,false,wiki,()=>true,true)
  expect(result.text).toBe('')
  expect(wiki.lookup).not.toHaveBeenCalled()
  expect(wiki.enqueue).not.toHaveBeenCalled()
  expect(f).toHaveBeenCalledOnce()
})

it('시연에서만 약한 관심 요청을 살리고 부모 발화와 맞장구는 제외한다',async()=>{
  mock({coach:choice('quiet',0.92),respond:choice('yes',0.57)})
  const child={...scenario,text:'아빠 나 이거 봐봐'}
  expect((await route(child,signal)).choice).toBe('quiet')
  expect((await route(child,signal,{demo:true})).choice).toBe('custom')
  expect((await route({...child,speaker:'parent'},signal,{demo:true})).choice).toBe('quiet')
  expect((await route({...child,text:'응'},signal,{demo:true})).choice).toBe('quiet')
})
