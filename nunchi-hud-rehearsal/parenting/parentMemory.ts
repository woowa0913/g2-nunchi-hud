import {createWiki} from './wiki'
import {createEventStore,type RecordedEvent} from './eventStore'
import {eventWindow,summarizeEvent} from './eventSummary'
import type {Scenario} from './coach'

export type MemoryAccess={
 lookup(s:Scenario):Promise<string[]>
 enqueue?(s:Scenario):void
 capture?(s:Scenario):boolean
}
export function eventFact(e:RecordedEvent){
 return ['이전 사건',e.topic,e.situation,e.response,e.reaction].join(' | ')
}
export function createParentMemory(root?:string){
 const wiki=createWiki(root),events=createEventStore(root)
 let generation=new AbortController()
 let queue=Promise.resolve(),waiting=0,failures=0
 const inFlight=new Set<string>()
 function capture(s:Scenario){
   if(generation.signal.aborted||waiting>=6)return false
   const window=eventWindow(s)
   if(!window)return false
   // If a child completes the response in several chunks, keep the newest
   // confirmed reaction for this exchange during the consolidation window.
   const key=window.slice(0,2).join('\n')
   const last=queueItems.get(key)
   const snapshot:Scenario={mode:'PARENT',speaker:'child',previous:window.slice(0,2),text:window[2].slice(3)}
   if(last){last.s=snapshot;return true}
   if(inFlight.has(key))return false
   const item={s:snapshot}
   const {signal}=generation
   queueItems.set(key,item)
   waiting++
   queue=queue.then(async()=>{
     if(signal.aborted)return
     await new Promise(r=>setTimeout(r,650))
     if(signal.aborted)return
     queueItems.delete(key)
     inFlight.add(key)
     const summary=await summarizeEvent(item.s,signal)
     if(summary&&!signal.aborted)events.add(summary)
   }).catch(()=>{
     if(!signal.aborted){failures++;console.warn('PARENT_EVENT_FAILED')}
   }).finally(()=>{
     if(!signal.aborted){inFlight.delete(key);queueItems.delete(key);waiting--}
   })
   return true
 }
 const queueItems=new Map<string,{s:Scenario}>()
 function cancel(){
   generation.abort()
   queueItems.clear();inFlight.clear()
   waiting=0;failures=0
 }
 return {
   capture,
   async lookup(s:Scenario){
     const {signal}=generation
     const facts=await wiki.lookup(s)
     if(signal.aborted)return []
     const past=events.lookup(s).map(eventFact)
     return [...past,...facts].slice(0,3)
   },
   async list(){
     const {signal}=generation
     const facts=await wiki.list()
     return signal.aborted?{facts:[],events:[],waiting:0,failures:0}:{facts,events:events.list(),waiting,failures}
   },
   async drain(){await queue},
   async clear(){
     cancel();generation=new AbortController()
     const clearing=wiki.clear()
     events.clear()
     await clearing
   },
   close(){cancel();events.close()}
 }
}
