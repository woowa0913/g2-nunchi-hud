import type {Turn} from './speakers'

import {captionRows,groupSpeech,type Measure} from './captionLayout'

export function captions(width:Measure=text=>text.length*18){
 let history:Turn[]=[],draft:Turn[]=[]
 function stop(){draft=[]}
 return {
   rows(){return captionRows([...history,...draft],width)},
   draft(text:string,parts:Turn[]){
     const known=parts.filter(t=>t.who!=='unsure')
     if(new Set(known.map(t=>t.who)).size>1){
       draft=known.slice(-2)
       return
     }
     if(draft.length>1||(!draft.length&&!known.length))return
     const next=text.trim().replace(/[-–]$/,'')
     const live=draft[0]
     // A lone provisional syllable can be a breath or a false start.
     // The final still goes through even for a one-syllable reply.
     if(!live&&next.replace(/[.,!?… ]/g,'').length===1)return
     if(!next||live&&next.length<live.text.replace(/[.,?!…]+$/,'').length)return
     draft=[{...(live??known[0]),text:next}]
   },
   finalize(rows:Turn[],keepDraft=false){
     history=groupSpeech([...history,...rows.filter(t=>t.who!=='unsure')]).map(row=>({...row,text:row.text.slice(-512)}))
     if(!keepDraft)stop()
   },
   reset(){history=[];stop()},
   stop,
 }
}

// Keep the top line readable through a burst of short ASR events.
// Coalesce revisions, don't queue an ever-growing backlog.
function continuation(a:Turn|undefined,b:Turn|undefined){
 if(!a||!b||a.who!==b.who)return false
 const x=a.text.replace(/[.,?!…]+$/,''),y=b.text.replace(/[.,?!…]+$/,'')
 // Punctuation and a revised word ending are part of the same utterance.
 return x===y||!!x&&!!y&&(x.startsWith(y)||y.startsWith(x)||
   (Math.min(x.length,y.length)>=6&&x.slice(0,-2)===y.slice(0,-2)))
}
export function readable(){
 let visible:Turn[]=[],since:number[]=[]
 return (rows:Turn[],now:number)=>{
   const top=visible[0],next=rows[0]
   const retained=continuation(top,next)
   if(!retained&&visible.length>=2&&rows.length){
     const wait=since[0]+Math.max(1600,Math.min(2600,top.text.length*110))-now
     if(wait>0)return {rows:visible,wait}
   }
   // A row has already been visible at the bottom before it scrolls up.
   // Starting its whole reading window again would freeze the new speaker.
   let cursor=0
   const start=rows.map(r=>{
     const index=visible.findIndex((old,i)=>i>=cursor&&continuation(old,r))
     if(index<0)return now
     cursor=index+1
     return since[index]
   })
   visible=rows
   since=start
   return {rows,wait:0}
 }
}
