import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {decide} from './decide'
import {createParentMemory} from './parentMemory'
import {requestProvider} from './provider'
import type {Scenario} from './coach'

vi.mock('./provider',()=>({requestProvider:vi.fn(),ServiceError:Error}))
const request=vi.mocked(requestProvider)
const signal=new AbortController().signal
const event:Scenario={
 mode:'PARENT',speaker:'child',text:'손가락을 넣고 이번엔 혼자 신었어.',
 previous:['아이 신발 뒤축이 말려서 안 들어가.','부모 기다릴게. 뒤축을 펴 볼까?']
}
const fact={topic:'신발 뒤축',situation:'아이가 뒤축이 접혀 신기 어렵다고 말함',response:'부모가 기다리겠다고 하고 뒤축 펴기를 제안함',reaction:'아이가 손가락으로 뒤축을 펴서 혼자 신었다고 말함'}
const yes={choice:'yes',probabilities:{yes:1}}
const classification={answers:{event:yes,coach:{choice:'quiet',probabilities:{quiet:1}}}}
const summary={output:[{content:[{type:'output_text',text:JSON.stringify(fact)}]}]}
let root:string
let memory:ReturnType<typeof createParentMemory>
beforeEach(async()=>{
 request.mockReset()
 vi.stubEnv('NUNCHI_JEV_API_KEY','synthetic')
 vi.stubEnv('NUNCHI_OPENAI_API_KEY','synthetic')
 root=await mkdtemp(join(tmpdir(),'nn-events-test-'))
 memory=createParentMemory(root)
})
afterEach(async()=>{
 memory.close()
 vi.unstubAllEnvs()
 await rm(root,{recursive:true,force:true})
})
describe('확정된 육아 대화의 사건 기억',()=>{
 it('조언할 필요가 없어도 한 번의 Jev 요청에서 기록을 판단하고 요약만 저장한다',async()=>{
   request.mockResolvedValueOnce(classification).mockResolvedValueOnce(summary)
   const result=await decide(event,signal,false,memory)
   expect(result).toMatchObject({text:'',eventQueued:true,queued:false})
   expect(request).toHaveBeenCalledTimes(1)
   expect(request.mock.calls[0][3]).toMatchObject({questions:{event:{type:'choice'},coach:{type:'choice'}}})
   await memory.drain()
   expect(request.mock.calls.map(c=>c[0])).toEqual(['jev','openai'])
   expect(request.mock.calls[1][3]).toMatchObject({store:false,input:JSON.stringify([...event.previous,'아이 '+event.text])})
   const state=await memory.list()
   expect(state.events).toEqual([expect.objectContaining(fact)])
   expect(state.facts).toEqual([])
   expect(JSON.stringify(state)).not.toContain(event.text)
   expect(await memory.lookup({...event,text:'신발 뒤축이 접혔어'})).toHaveLength(1)
   await memory.clear()
   expect(await memory.lookup({...event,text:'신발 뒤축이 접혔어'})).toEqual([])
 })
 it('미확인 화자와 부모 발화, 중간 자막, 기억 해제는 사건 판정을 요청하지 않는다',async()=>{
   request.mockResolvedValue(classification)
   for(const s of [{...event,speaker:undefined},{...event,speaker:'parent' as const},{...event,previous:['아이 잘 안돼','미확인 좀 볼까?']}]){
     expect((await decide(s,signal,false,memory)).eventQueued).toBe(false)
   }
   expect((await decide(event,signal,false,memory,()=>false)).eventQueued).toBe(false)
   expect(await decide(event,signal,false,memory,()=>true,true)).toMatchObject({eventQueued:false,search:false})
   for(const call of request.mock.calls){
     expect(call[0]).toBe('jev')
     expect(call[3]).not.toHaveProperty('questions.event')
   }
   expect(await memory.list()).toMatchObject({events:[],waiting:0})
 })
 it('화면에 생성된 제안을 부모가 실제 말한 것처럼 저장하지 않는다',async()=>{
   const advice='“내가 기다릴게.”'
   request.mockResolvedValueOnce({answers:{event:yes,coach:{choice:'custom',probabilities:{custom:1}}}})
     .mockResolvedValueOnce({output:[{content:[{type:'output_text',text:advice}]}]})
   const result=await decide({...event,text:'신발 뒤가 접혀서 못 신겠어',previous:[]},signal,true,memory)
   expect(result).toMatchObject({eventQueued:false,text:advice})
   expect(await memory.list()).toMatchObject({events:[],waiting:0})
 })
 it('저장 대기 중 삭제되면 늦게 끝난 요약이 되살아나지 않는다',async()=>{
   let resolve!:(value:typeof summary)=>void
   const delayed=new Promise<typeof summary>(done=>{resolve=done})
   request.mockResolvedValueOnce(classification).mockReturnValueOnce(delayed)
   expect((await decide(event,signal,false,memory)).eventQueued).toBe(true)
   await vi.waitFor(()=>expect(request).toHaveBeenCalledTimes(2),{timeout:3000})
   await memory.clear()
   expect(request.mock.calls[1][4].aborted).toBe(true)
   resolve(summary)
   await memory.drain()
   expect(await memory.list()).toMatchObject({events:[],waiting:0,failures:0})
 })
 it('분류 도중 기억이 삭제되면 예전 요청의 저장을 차단한다',async()=>{
   let valid=true
   request.mockImplementationOnce(async()=>{valid=false;return classification})
   expect((await decide(event,signal,false,memory,()=>valid)).eventQueued).toBe(false)
   expect(await memory.list()).toMatchObject({events:[],waiting:0})
 })
})
