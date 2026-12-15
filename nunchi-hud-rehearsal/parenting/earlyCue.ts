import type {Turn} from './speakers'
import {focus} from './focus'

// Only a complete expression of distress, repeated in two speaker-labelled
// hypotheses, can ask Jev before a full turn ends. It still decides whether
// help would be useful. A partial can never update memory or start generation.
function clean(s:string){return s.trim().replace(/[.!…]+$/,'')}
export function sameCue(a:Turn,b:Turn){
  return a.who==='other'&&b.who==='other'&&!!a.id&&a.id===b.id&&clean(a.text)===clean(b.text)
}
// The next speaker's initial "아," can temporarily be attached to the
// child's completed sentence before Scribe assigns the speaker boundary.
// Keep a pending check across that fragment, never across a correction.
export function stillPresent(cue:Turn,rows:Turn[]){
  const part=rows[focus(rows)]
  if(!part||part.who!=='other'||part.id!==cue.id||!cue.id)return false
  if(sameCue(cue,part))return true
  const prefix=clean(cue.text)
  if(!part.text.startsWith(prefix))return false
  const extra=part.text.slice(prefix.length)
  if(/가지 ?마$/.test(prefix)&&/^[.!…]+\s+(?:나 |한 ?번|같이 |기다려)/.test(extra)&&
    !/괜찮|아니|장난|농담|가도 돼/.test(extra))return true
  return /^[.!…]+\s+(아|어|음|응|앗)([,.…!\s-]|$)/.test(extra)&&extra.length<=13&&
    !/아니|아냐|안 |않|괜찮|농담|장난|놀이|없어|안무서/.test(extra)
}
export function distress(row:Turn){
  const text=row.text.trim()
  return row.who==='other'&&!!row.id&&/[.!…]$/.test(text)&&text.length<=72&&
    !/(?:안\s*무서|안\s*속상|안\s*슬|겁\s*안|안\s*두려|괜찮|놀이|흉내|인\s*척|장난|역할|농담|대사|읽어|[“"「])/.test(text)&&
    /(?:무서워|두려워|겁나|너무 속상해|너무 슬퍼|나 혼자 두지 마|가지 마|못 하겠어|또 무너졌어)(?:요)?[.!…]+$/.test(text)
}
export function earlyCue(){
  let candidate:Turn|undefined, since=0,attempted=false
  return {
    observe(rows:Turn[],now:number){
      if(attempted)return
      const row=rows.at(-1)
      const intro=rows.length===2&&rows[0].who==='me'&&!!rows[0].id&&rows[0].id!==row?.id
      if(!row||!distress(row)||(rows.length>1&&!intro)){
        candidate=undefined
        return
      }
      if(!candidate||!sameCue(candidate,row)){
        candidate={...row};since=now
        return
      }
      if(now-since<140)return
      attempted=true
      return candidate
    },
    reset(){candidate=undefined;attempted=false},
  }
}

// A committed segment can contain several sentences and even a second voice.
// Use the confirmed word that completed the cue. Never time from a later word.
type WordTime={speaker_id?:string;text:string;end?:number}
export function cueEnd(cue:Turn,words:WordTime[]|undefined){
  const normalize=(v:string)=>v.replace(/[\s.,!?…]/g,'')
  const wanted=normalize(cue.text)
  let prefix=''
  for(const word of words??[]){
    if(word.speaker_id!==cue.id)continue
    prefix+=normalize(word.text)
    if(prefix===wanted&&word.end)return word.end
    if(!wanted.startsWith(prefix))return
  }
}
