import {strategy} from './strategy'
import {cue,settled} from './cues'
import {insight} from './insight'
import {route,instant,generate,adviceThreshold,type Scenario} from './coach'
import {eventWindow} from './eventSummary'
import type {MemoryAccess} from './parentMemory'

export async function decide(s:Scenario,signal:AbortSignal,forceGPT:boolean,
  wiki?:MemoryAccess,canUse=()=>true,preview=false,demo=false){
  if(demo&&!wiki&&s.speaker==='parent')return {choice:'quiet',text:'',ms:0,resolved:false,search:false,count:0,eventQueued:false,queued:false,history:false,remember:false,confidence:1,tailor:false,strategy:'ordinary',event:false}
  const allowMemory=!preview&&!!wiki&&canUse()
  const event=allowMemory&&wiki.capture?eventWindow(s):undefined
  const r=await route(s,signal,{demo,event,facts:allowMemory&&!!wiki.enqueue&&!wiki.capture})
  signal.throwIfAborted()
  const quiet=s.speaker==='parent'||r.confidence<adviceThreshold(demo)||r.choice==='quiet'
  const quick=quiet?undefined:insight(s)
  if(demo&&!wiki&&!quiet&&!forceGPT){
    const t=s.text
    const specific=quick||strategy(r.strategy,t)||cue(s,r.choice)
    const line=specific||(
      /유치원|어린이집/.test(t)&&/싫|안 가/.test(t)?'“가기 싫은 이유가 있을까?”\n등원을 재촉하기 전에 어려운 점부터 들어요.':
      /그림|그렸|그린/.test(t)?'“어디부터 그렸는지 알려 줄래?”\n결과를 평가하기보다 그린 과정을 물어봐요.':
      /봐봐|봐 봐|보여 줄/.test(t)?'“응, 보고 있어. 어디를 볼까?”\n같이 보자는 신호에 먼저 시선을 맞춰요.':
      instant(s,r.choice))
    if(line)return {...r,text:line,resolved:false,search:false,count:0,eventQueued:false,queued:false}
  }
  // A partial may give an immediate hint. It cannot create a record, read
  // history, or trigger generation. Reassess on the final transcript.
  if(preview){
    const text=!quiet&&!forceGPT&&r.confidence>=(demo?0.5:0.8)?
      quick??(r.history||r.tailor?'':instant(s,r.choice)):''
    return {...r,text,resolved:false,search:false,queued:false,eventQueued:false,count:0}
  }
  const eventQueued=!!(event&&r.event&&canUse()&&wiki?.capture?.(s))
  const queued=!!(allowMemory&&r.remember&&canUse()&&wiki.enqueue)
  if(queued)wiki?.enqueue?.(s)
  const search=allowMemory&&canUse()&&!quiet&&r.history
  const facts=search?await wiki.lookup(s):[]
  signal.throwIfAborted()
  const saved=canUse()?facts:[]
  const meta={...r,resolved:settled(s),queued,eventQueued,search,count:saved.length}
  if(quiet)return {...meta,text:''}
  if(!saved.length&&!forceGPT&&quick)return {...meta,text:quick}
  const targeted=strategy(r.strategy,[...s.previous.slice(-2),s.text].join(' '))
  const needsContext=s.previous.some(p=>p.startsWith('아이 '))&&s.previous.some(p=>p.startsWith('부모 '))
  const specific=cue(s,r.choice)
  const complex=needsContext&&(specific===undefined||r.choice==='custom'||r.tailor)
  if(!saved.length&&!forceGPT&&targeted&&!complex)return {...meta,text:targeted}
  if(forceGPT||saved.length||complex||(r.tailor&&!r.history)||r.choice==='custom'){
    const g=await generate(s,signal,saved,demo)
    return {...meta,text:g.text,gptMs:g.ms,tokens:g.tokens}
  }
  return {...meta,text:instant(s,r.choice)}
}
