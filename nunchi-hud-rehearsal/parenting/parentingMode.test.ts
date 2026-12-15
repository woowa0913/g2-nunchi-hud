import {describe,expect,it,vi} from 'vitest'
import {suggestionOf} from '../src/hud/conversation'
import {entries} from '../src/hud/modes'
import {parentingMessage} from '../src/modes/parenting'
import {parseLlmJson} from '../src/services/nuanceEngine'

const relay=vi.hoisted(()=>({options:{} as Record<string,unknown>}))
vi.mock('../src/services/llmConfig',()=>({get LLM_OPTIONS(){return relay.options}}))

describe('parenting advice',()=>{
  it('leaves the team app silent when there is no configured relay',async()=>{
    relay.options={}
    const target=entries().find(entry=>entry.key==='parenting')!
    expect(target.mode).toBe('PARENT')
    const result=await target.decode!('더 놀고 싶어',target.mode,[])
    expect(result.source).toBe('rule')
    expect(suggestionOf(result)).toBeUndefined()
  })
  it('formats early and final relay replies through the real parenting entry',async()=>{
    const requests:string[]=[]
    const fetchImpl=async (_url:string,init:RequestInit)=>{
      const body=JSON.parse(String(init.body))
      requests.push(body.mode+'-'+body.stage)
      if(body.stage==='full')await new Promise(resolve=>setTimeout(resolve,10))
      return Response.json({result:{signal:'서운함',intent:'더 놀고 싶어요',replies:[
        {text:'더 놀고 싶구나.',likability:15,why:'아쉬움을 알아주세요.'},
        {text:'이제 집에 가자.',likability:2},{text:'다음에 또 오자.',likability:3}
      ]}})
    }
    relay.options={apiFormat:'relay',apiUrl:'/test',relayCode:'test',fetchImpl}
    const target=entries().find(entry=>entry.key==='parenting')!
    const onEarly=vi.fn()
    const result=await target.decode!('더 놀고 싶어',target.mode,[],{hint:null,gapMs:null,onEarly})
    expect(requests.sort()).toEqual(['PARENT-fast','PARENT-full'])
    expect(onEarly).toHaveBeenCalledOnce()
    expect(onEarly.mock.calls[0][0].stage).toBe('fast')
    expect(result.stage).toBe('full')
    for(const r of [onEarly.mock.calls[0][0],result]){
      expect(suggestionOf(r)).toMatchObject({kind:'message',text:'더 놀고 싶구나.'})
    }
  })
  it.each(['fast','full'] as const)('shows one reason with one reply in parenting at the %s stage',stage=>{
    const result=parseLlmJson(JSON.stringify({signal:'서운함',intent:'더 놀고 싶어요',replies:[
      {text:'쉬었다 갈까?',likability:0},{text:'같이 가자.',likability:20,why:stage==='full'?'곁에 있어 주세요.':''},{text:'다음에 또 오자.',likability:-10}
    ]}),'PARENT',2)!
    const parent=parentingMessage({...result,stage})
    expect(suggestionOf(parent)).toEqual({kind:'message',text:'같이 가자.',reason:stage==='full'?'곁에 있어 주세요.':'더 놀고 싶어요'})
    expect(parent.replies).toEqual(['같이 가자.'])
    expect(suggestionOf(result)?.kind).toBe('choices')
  })
})
