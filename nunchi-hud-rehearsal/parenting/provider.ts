import {setTimeout as delay} from 'node:timers/promises'

type Provider='jev'|'openai'
type Status='connection'|'timeout'|'credentials'|'response'|'invalid'|number

// Codes only. No upstream body, secrets or family conversation in diagnostics.
export class ServiceError extends Error {
  constructor(public provider:Provider, public status:Status){
    super(status==='invalid'&&provider==='jev'?'invalid Jev response':provider+' '+(typeof status==='number'?'HTTP '+status:status))
  }
}
export async function requestProvider(service:Provider,url:string,key:string,body:unknown,signal:AbortSignal,timeout:number){
  const budget=AbortSignal.any([signal,AbortSignal.timeout(timeout)])
  const payload=JSON.stringify(body)
  for(let attempt=1;attempt<=2;attempt++){
    budget.throwIfAborted()
    let status:Status='connection'
    try{
      const response=await fetch(url,{method:'POST',headers:{authorization:'Bearer '+key,'content-type':'application/json'},
        signal:budget,redirect:'error',body:payload})
      if(response.ok){
        status='response'
        return await response.json()
      }
      status=response.status
      await response.body?.cancel()
      if(response.headers.has('Retry-After'))throw new ServiceError(service,status)
    }catch(e){
      signal.throwIfAborted()
      if(budget.aborted)throw new ServiceError(service,'timeout')
      if(e instanceof ServiceError)throw e
    }
    // Retrying a generation can bill twice. Only retry a transient classification failure.
    if(service!=='jev'||attempt===2||!['connection',502,503,504].includes(status))
      throw new ServiceError(service,status)
    console.warn('PARENT_RETRY',service,status)
    try{await delay(110,undefined,{signal:budget})}
    catch{signal.throwIfAborted();throw new ServiceError(service,'timeout')}
  }
  throw new ServiceError(service,'connection')
}
