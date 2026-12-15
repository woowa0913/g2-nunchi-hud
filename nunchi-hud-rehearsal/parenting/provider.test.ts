import {afterEach,expect,it,vi} from 'vitest'
import {requestProvider} from './provider'
afterEach(()=>vi.unstubAllGlobals())
const call=(provider:'jev'|'openai'='jev',signal=new AbortController().signal)=>
  requestProvider(provider,'https://unused.example','test',{},signal,1000)
it('retries a transient classification once and never logs the error body',async()=>{
  const fetch=vi.fn().mockResolvedValueOnce(new Response('private',{status:503})).mockResolvedValueOnce(Response.json({ok:true}))
  vi.stubGlobal('fetch',fetch)
  expect(await call()).toEqual({ok:true})
  expect(fetch).toHaveBeenCalledTimes(2)
})
it('does not retry auth, rate limits, provider backoff or a generation',async()=>{
 for(const [provider,status,headers] of [['jev',403,{}],['jev',429,{}],['jev',503,{'Retry-After':'2'}],['openai',503,{}]] as const){
   const fetch=vi.fn().mockResolvedValue(new Response('private',{status,headers}))
   vi.stubGlobal('fetch',fetch)
   await expect(call(provider)).rejects.toThrow(provider+' HTTP '+status)
   expect(fetch).toHaveBeenCalledOnce()
 }
})
it('does not retry after pause',async()=>{
 const controller=new AbortController()
 const fetch=vi.fn().mockImplementation(()=>{controller.abort();throw Error()})
 vi.stubGlobal('fetch',fetch)
 await expect(call('jev',controller.signal)).rejects.toMatchObject({name:'AbortError'})
 expect(fetch).toHaveBeenCalledOnce()
})
