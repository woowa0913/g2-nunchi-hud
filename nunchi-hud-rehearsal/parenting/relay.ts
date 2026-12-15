// Server-side only. The phone receives neither provider keys nor the team code.
import {readFileSync,existsSync} from 'node:fs'
import {parseEnv} from 'node:util'
import {RELAY_BASE} from '../src/services/relayDecode'

let code=''
export const relay=()=>Boolean(code)
export function configureRelay(){
  if(process.env.NUNCHI_PARENT_LOCAL==='1'){code='';return}
  const files=['../.env.local','../.env'].map(path=>new URL(path,import.meta.url))
  code=(process.env.NUNCHI_ACCESS_CODE||files.map(file=>existsSync(file)?
    parseEnv(readFileSync(file,'utf8')).NUNCHI_ACCESS_CODE:'').find(Boolean)||'').trim()
  if(!code)throw Error('육아 중계 접근 코드가 없습니다. nunchi-hud-rehearsal/.env.local에 NUNCHI_ACCESS_CODE를 설정하세요.')
}

async function post(path:string,body:unknown,signal:AbortSignal,ms:number){
  if(!code)throw Error('relay credentials')
  const response=await fetch(RELAY_BASE+path,{method:'POST',redirect:'error',
    headers:{'content-type':'application/json','x-nunchi-code':code},
    body:JSON.stringify(body),signal:AbortSignal.any([signal,AbortSignal.timeout(ms)])})
  if(!response.ok){
    await response.body?.cancel()
    throw Error('parenting relay HTTP '+response.status)
  }
  return response.json()
}
export function remote(task:'classify'|'advice'|'event'|'fact',data:object,signal:AbortSignal){
  return post('/api/nunchi-parenting',{task,data},signal,task==='classify'?7500:13000)
}
export async function scribeParams(params:URLSearchParams,signal:AbortSignal){
  const response=await post('/api/nunchi-stt-token',{},signal,6500)
  if(typeof response.token!=='string'||!response.token)throw Error('STT token unavailable')
  params.set('token',response.token)
  if(response.params?.enable_logging==='false')params.set('enable_logging','false')
}

export function remoteScene(data:object, signal:AbortSignal){
  return post('/api/nunchi',data,signal,13000)
}

export function devicePost(path:string,body:object,signal:AbortSignal){
  return post(path,body,signal,13000)
}
