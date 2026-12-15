import {orderedAdvice} from './adviceLayout'
import {ClipPlayer,frameCursor,rate} from './playback'
import {claimSound} from './soundLock'
import { Trial } from './loop'
import { dialogues,turnsByCase } from './dialogues'
const byId=(id:string)=>document.getElementById(id)!
const pick=byId('pick') as HTMLSelectElement
const sound=byId('sound') as HTMLInputElement
const repeats=byId('repeats') as HTMLSelectElement
const log=byId('log')
const meter=byId('meter')
const summary=byId('summary')
dialogues.forEach(([name],i)=>pick.add(new Option((i+1)+'. '+name,''+i)))
const params=new URLSearchParams(location.search)
const selected=(params.get('cases')||'').split(',').map(x=>Number(x)-1)
  .filter(i=>Number.isInteger(i)&&!!dialogues[i]).slice(0,dialogues.length)
if(selected.length===1)pick.value=String(selected[0])
if(selected.length>1){
  pick.add(new Option('선택한 대화 '+selected.map(i=>i+1).join(', '),'group'))
  pick.value='group'
}
const silent=params.has('silent')
if(silent){sound.checked=false;sound.closest('label')!.hidden=true}
const wait=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms))
let current:{lock:AbortController;player:ClipPlayer}|undefined
let results:ReturnType<Trial['result']>[]=[]
export function stopPlayer(){
  const run=current
  current=undefined
  run?.player.stop()
  run?.lock.abort()
}
export function record(t:Trial){
  const r=t.result()
  results.push(r)
  const entry=document.createElement('details')
  const line=document.createElement('summary')
  line.textContent=[r.pass?'✓':'×',r.name,r.roles?'화자 순서 ✓':'화자 확인',r.scores.join(' / ')+'%',r.intent?'판단 ✓':'판단 확인',r.wording?'문구 단서 ✓':'문구 확인',r.timings.map(ms=>ms+'ms').join(' · ')].join('  ')
  const detail=document.createElement('p')
  detail.textContent=[r.error,'대본  '+turnsByCase[t.index].join(' → '),'전사  '+r.turns.map(t=>t.who+' '+t.text).join(' → '),'기대  '+r.expected,'실제  '+r.decisions.map(d=>d.choice+' '+orderedAdvice(d.text)).join(' / ')].filter(Boolean).join('\n')
  entry.append(line,detail)
  log.prepend(entry)
  summary.textContent='통과 '+results.filter(x=>x.pass).length+'/'+results.length+' · 화자 순서 '+results.filter(x=>x.roles).length+' · 문구 '+results.filter(x=>x.wording).length
  byId('download').hidden=false
}
byId('download').onclick=()=>{
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([JSON.stringify(results,null,2)],{type:'application/json'}))
  a.download='parenting-loop.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}
export async function runLoop(active:()=>boolean,open:(trial:Trial)=>Promise<void>,feed:(p:Int16Array)=>void,finish:(t:Trial)=>Promise<void>,close:()=>void,lost:()=>void){
  log.replaceChildren();results=[];summary.textContent='';byId('download').hidden=true
  const plan=Array.from({length:Number(repeats.value)},()=>pick.value==='group'?selected:pick.value==='all'?dialogues.map((_,i)=>i):[Number(pick.value)]).flat()
  if(current)throw Error('이미 재생 중이에요.')
  // Silent file input must not create an audio context, even during screen inspection.
  const output=!silent&&sound.checked?new ClipPlayer(new AudioContext()):undefined
  if(output){
    const lock=new AbortController()
    current={lock,player:output}
    await Promise.all([output.ready(),sound.checked&&claimSound(lock.signal,()=>{if(active())lost()})])
  }
  for(const [step,index] of plan.entries()){
    if(!active())return
    const trial=new Trial(index)
    meter.textContent=(step+1)+' / '+plan.length+'　'+dialogues[index][0]
    try{
      const response=await fetch('./neural/'+(index+1)+'.wav')
      const raw=await response.arrayBuffer()
      if(!response.ok||new DataView(raw).getUint32(0)!==0x52494646)throw Error('WAV 파일 확인 필요')
      const pcm=new Int16Array(raw,44)
      if(!active())return
      await open(trial)
      if(!active())return
      console.info('PARENT_CLIP',index+1,'start',pcm.length/rate)
      if(output)await output.play(pcm,feed)
      else{
        const cursor=frameCursor(pcm,feed)
        const start=performance.now()
        for(let i=0;i<pcm.length;i+=1600){
          const due=Math.min(i+1600,pcm.length)/rate
          const delay=start+due*1000-performance.now()
          if(delay>0)await wait(delay)
          if(!active())return
          cursor(due)
        }
      }
      if(!active())return
      console.info('PARENT_CLIP',index+1,'ended')
      // The final audio frame may be short. Pad and drain the ASR stream
      // only after the playback node has actually finished.
      feed(new Int16Array(19200))
      await wait(450)
      if(!active())return
      close()
      await finish(trial)
    }catch(e){if(!active())return;close();trial.error=(e as Error).message;console.warn('PARENT_CLIP',index+1,'failed',trial.error)}
    if(!active())return
    record(trial)
    if(params.has('inspect'))console.info('PARENT_RESULT',JSON.stringify({index:index+1,...trial.result()}))
    await wait(700)
  }
  if(active())meter.textContent='테스트 완료 · '+results.length+'건'
}
