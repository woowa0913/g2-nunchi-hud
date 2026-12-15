import {afterEach,expect,it,vi} from 'vitest'
import {configureRelay,remote,scribeParams} from './relay'
import {route,generate} from './coach'

afterEach(()=>{
  vi.stubEnv('NUNCHI_PARENT_LOCAL','1')
  configureRelay()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})
function setup(){
  vi.stubEnv('NUNCHI_PARENT_LOCAL','0')
  vi.stubEnv('NUNCHI_ACCESS_CODE','test-only')
  configureRelay()
  const request=vi.fn()
  vi.stubGlobal('fetch',request)
  return request
}
const signal=new AbortController().signal
it('keeps Scribe v3 speaker settings and uses only a one-time ticket',async()=>{
  const request=setup().mockResolvedValue(Response.json({token:'once',params:{model_id:'other',commit_strategy:'manual',enable_logging:'false'}}))
  const p=new URLSearchParams('model_id=scribe_v3_live&diarize=true&commit_strategy=vad')
  await scribeParams(p,signal)
  expect(Object.fromEntries(p)).toEqual({model_id:'scribe_v3_live',diarize:'true',commit_strategy:'vad',token:'once',enable_logging:'false'})
  expect(request.mock.calls[0][0]).toMatch(/\/api\/nunchi-stt-token$/)
})
it('sends only structured requests to the team relay',async()=>{
  const request=setup().mockResolvedValueOnce(Response.json({answers:{coach:{choice:'quiet',probabilities:{quiet:1}}}}))
    .mockResolvedValueOnce(Response.json({output:[{content:[{type:'output_text',text:'SKIP'}]}]}))
  const s={mode:'PARENT' as const,text:'안녕',speaker:'child' as const,previous:[]}
  await route(s,signal)
  await generate(s,signal)
  expect(request.mock.calls.map(c=>JSON.parse(c[1].body).task)).toEqual(['classify','advice'])
  for(const [url,opts] of request.mock.calls){
    expect(url).toBe('https://g2-nunchi-coach.vercel.app/api/nunchi-parenting')
    expect(opts.headers['x-nunchi-code']).toBe('test-only')
    expect(opts.body).not.toMatch(/instructions|test-only|model/)
  }
})
it('never retries a failed relay request with a personal key',async()=>{
  const request=setup().mockResolvedValue(new Response('private',{status:401}))
  await expect(remote('fact',{},signal)).rejects.toThrow('parenting relay HTTP 401')
  expect(request).toHaveBeenCalledOnce()
})
