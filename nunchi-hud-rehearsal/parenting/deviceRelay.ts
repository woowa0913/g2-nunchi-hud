import {jevBody,toResult,POOLS} from '../../server/lib/jevFast.js'
import {token} from './coach'
import {requestProvider} from './provider'
import {devicePost,relay} from './relay'
import {config} from '../../server/lib/config.js'
import {memoryStore} from '../../server/lib/store.js'
import {sttTokenRoute,sttBatchRoute} from '../../server/lib/stt.js'
import {readInput,buildPrompt,buildFastPrompt} from '../../server/lib/nunchi.js'

const store=memoryStore()
export const deviceRoutes=new Set(['/api/nunchi-stt-token','/api/nunchi-stt','/api/nunchi','/api/nunchi-warm'])
export async function deviceRelay(path:string,body:any,signal:AbortSignal){
  if(!deviceRoutes.has(path))throw Error('route')
  if(path==='/api/nunchi-warm')return [200,{ok:true}]
  if(relay())return [200,await devicePost(path,body,signal)]
  if(path!=='/api/nunchi'){
    config.nunchiStt.apiKey=token('elevenlabs')
    if(path==='/api/nunchi-stt')return sttBatchRoute(store,body)
    const [status,result]=await sttTokenRoute(store)
    if(status===200)result.params.model_id='scribe_v3_live'
    return [status,result]
  }
  const input=readInput(body)
  if(input.stage==='fast'&&POOLS[input.mode]){
    try{
      const data=await requestProvider('jev','https://api.typesafe.ai/v1/systemone',token('jev')!,jevBody(input),signal,1350)
      const result=toResult(input,data.answers)
      if(result)return [200,{ok:true,result,stage:'fast'}]
    }catch{signal.throwIfAborted()}
  }
  const prompt=input.stage==='fast'?buildFastPrompt(input):buildPrompt(input)
  const data=await requestProvider('openai','https://api.openai.com/v1/responses',token('openai')!,{
    model:'gpt-6.1-terra',store:false,reasoning:{effort:'none'},max_output_tokens:1000,
    input:prompt+'\nReturn a JSON object.',text:{format:{type:'json_object'}}
  },signal,13000)
  const result=JSON.parse(data.output.flatMap((x:any)=>x.content||[]).find((x:any)=>x.type==='output_text').text)
  return [200,{ok:true,result,stage:input.stage}]
}
