import type {Turn} from './speakers'
import {joinSpeech} from './captionLayout'

// One spoken turn often arrives as several separate Scribe finals. Keep six
// exchanges, not just the last few breath-sized fragments. No model output.
export function appendTurns(previous:Turn[],...incoming:Turn[]){
 const next=previous.slice()
 for(const item of incoming){
  const text=item.text.trim().replace(/\s+/g,' ')
  if(!text)continue
  const last=next.at(-1)
  if(last&&last.who===item.who&&item.who!=='unsure'&&last.id===item.id)
    next[next.length-1]={...last,text:joinSpeech(last.text,text).slice(-320)}
  else next.push({...item,text})
 }
 return next.slice(-6)
}
export function recentSpeech(rows:Turn[]){
 // An unidentified voice breaks the chain of evidence for an event.
 const boundary=rows.map(r=>r.who).lastIndexOf('unsure')
 return rows.slice(boundary+1).slice(-6).map(t=>(t.who==='me'?'부모 ':'아이 ')+t.text.slice(-156))
}
