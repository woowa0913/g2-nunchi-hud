import {roleCounts} from '../src/asr/glassesRole'
import '../src/bridgePrivacy'
import {appendTurns,recentSpeech} from './dialogueContext'
import {earlyCue,sameCue,cueEnd,stillPresent} from './earlyCue'
import { fixturePrefix } from './recovery'
import { glyphs } from './captionLayout'
import { pacing, readingTime } from './pacing'
import { continueChildCheck, focus } from './focus'
import { AudioInputSource, waitForEvenAppBridge, type EvenAppBridge } from '@evenrealities/even_hub_sdk'
import { browserMic } from './browserMic'
import { runLoop, stopPlayer } from './player'
import type { Trial } from './loop'
import {glassesRoles} from '../src/asr/glassesRole'
import { frames } from './stream'
import { frameRms, pcmBytesToInt16 } from '../src/asr/segmenter'
import { parentingLens, preview } from './screen'
import { captions, readable } from './steady'
import { createDebouncer, toGlassesAction } from '../src/glasses/input'
import type { HudView } from '../src/hud/controller'
import { speakers, type Turn } from './speakers'
import { createSession } from './session'

declare const __PARENT_DEVICE__:boolean
const device=typeof __PARENT_DEVICE__!=='undefined'&&__PARENT_DEVICE__
const el=<T extends HTMLElement>(id:string)=>document.getElementById(id) as T
const source=el<HTMLSelectElement>('source'),quality=el<HTMLSelectElement>('quality'),stats=el('stats')
const toggle=el<HTMLButtonElement>('toggle'),words=el<HTMLInputElement>('words')
declare const __PARENT_MEMORY__:boolean
declare const __PARENT_SIMULATOR__:boolean
let leaving=false
const params=new URLSearchParams(location.search)
const inspect=params.has('inspect')
const loop=()=>source.value==='loop'
const synthetic=()=>loop()||source.value==='sample'
let trial:Trial|undefined,completion=Promise.resolve()
if(params.has('loop'))source.value='loop'
else if(params.get('source')==='text')source.value='text'
source.onchange=()=>{
  turns=[];lines.reset();read=readable();pace=pacing(device);clearTimeout(catchup);answer='';status='탭하여 시작';stats.textContent=''
  paint()
}
const clock=()=>performance.now()
const session=createSession()
let bridge:EvenAppBridge|undefined,lens:Awaited<ReturnType<typeof parentingLens>>=null
let capture:AbortController|undefined
let socket:WebSocket|undefined
const lines=captions(glyphs)
let pace=pacing(device),read=readable(),catchup=0
let restarting:{owner:Trial;rows:Turn[]}|undefined
function screenRows(){
  const view=read(lines.rows(),clock())
  clearTimeout(catchup)
  if(view.wait)catchup=window.setTimeout(paint,Math.ceil(view.wait))
  if(restarting){
    if(restarting.owner===trial&&!view.rows.length)return restarting.rows
    restarting=undefined
  }
  return view.rows
}
function reportDevice(stage:string){
  if(device)void fetch('/parenting/status',{method:'POST',body:stage}).catch(()=>{})
}
const canvas=document.querySelector('canvas')!
const present=preview(canvas)
if(device){
  source.querySelectorAll('option').forEach(o=>{if(o.value!=='mic')o.remove()})
  source.value='mic'
  el('memory').hidden=true
  let sending=false
  setInterval(()=>{
    if(sending||document.hidden)return
    sending=true
    canvas.toBlob(blob=>{
      if(!blob){sending=false;return}
      const counts=[roles.count,turns.filter(t=>t.who==='me').length,turns.filter(t=>t.who==='other').length,Number(mic)]
      void fetch('/parenting/frame',{method:'POST',body:blob,headers:{'X-SDK-Roles':[roleCounts.self,roleCounts.other,roleCounts.unknown].join(','),'X-Roles':counts.join(',')},
        signal:AbortSignal.timeout(1500)}).catch(()=>{}).finally(()=>{sending=false})
    })
  },220)
}
let refresh=0,expire=0,readUntil=0
function scheduleCaption(){
  if(refresh)return
  refresh=window.setTimeout(()=>{refresh=0;paint()},105)
}
const sdkRoles=glassesRoles()
let roles=speakers()
const first=el<HTMLSelectElement>('first')
const childFirst=()=>!synthetic()&&first.value==='child'
function remap(){
  for(const row of turns)if(row.id&&!row.sdk)row.who=roles.role(row.id,childFirst())
  lines.reset()
  for(const row of turns)lines.finalize([row])
  paint()
}
first.onchange=()=>{
  session.turn()
  pace=pacing(device);read=readable()
  answer=''
  pending=undefined
  status=session.running?'듣는 중':entered?'일시정지':'탭하여 시작'
  remap()
}
let pushAudio:((pcm:Int16Array)=>void)|undefined
let entered=false, mic=false, starting=false, epoch=0
let turns:Turn[]=[]
let answer='', status='탭하여 시작'
type Early={row:Turn;context:Turn[];signal:AbortSignal;shown?:number;detail?:string;accepted?:boolean}
let pending:{signal:AbortSignal;end:number;detail:string;text:string;early?:Early}|undefined

function frame():HudView{
  return {top:'',mid:'',bottom:'',best:-1,heard:'',conversation:{
    title:'육아',mode:'PARENT',turns:screenRows(),align:'split',page:0,status,
    suggestion:!entered?{kind:'message',text:loop()?(status==='테스트 완료'?el('summary').textContent||'테스트 완료':'탭하면 대화 테스트를 시작해요.'):'탭하면 육아 모드를 시작해요.'}:
      !session.running?{kind:'message',text:'탭하면 다시 들어요.'}:
      answer?{kind:'message',text:answer}:undefined,
  }}
}
function paint(){
  const v=frame()
  if(inspect&&trial&&loop()){
    const f=v.conversation!
    console.info('PARENT_VIEW',JSON.stringify(f.turns.map(t=>[t.who,t.text])))
  }
  present(v)
  lens?.render(v)
  el('voices').textContent=!session.running||source.value==='text'?'':roles.count?'목소리 '+roles.count+'명 감지':'목소리 구분 중'
  el('lab').hidden=!loop()
  first.hidden=loop()
  document.querySelector('form')!.hidden=loop()
  document.querySelectorAll<HTMLInputElement>('#lab select,#lab input').forEach(control=>control.disabled=session.running)
  source.disabled=entered
  toggle.textContent='탭 · '+(!entered?'시작':session.running?'일시정지':'이어 듣기')
  if(loop())toggle.textContent=session.running?'테스트 중지':'테스트 시작'
  words.disabled=el<HTMLButtonElement>('submit').disabled=!session.running
}
function report(){
  const p=pending
  if(!p||p.signal.aborted)return
  pending=undefined
  if(p.early){
    p.early.shown=clock()
    p.early.detail=p.detail
    return
  }
  measured(p.detail,p.end,clock())
}
function measured(detail:string,end:number,shown:number){
  if(shown<end)return
  const latency=Math.round(shown-end)
  stats.textContent=detail+' · '+(lens?'렌즈 전송 완료 ':'웹 표시 ')+latency+'ms'
  if(trial){trial.latency??=latency;trial.timings.push(latency)}
  console.info('PARENT_LATENCY',stats.textContent)
}
async function requestAdvice(text:string,who:'me'|'other',signal:AbortSignal,early?:Early){
  const preview=!!early
  const previous=recentSpeech(early?.context??turns)
  const res=await fetch('/parenting/coach',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({text,previous,speaker:who==='me'?'parent':'child',preview,
      remember:!preview&&el<HTMLInputElement>('remember').checked,sample:synthetic()||source.value==='text',quality:quality.value==='gpt'}),signal})
  const data=await res.json()
  if(!res.ok)throw Error(data.error||'연결 실패')
  return data
}
async function reply(text:string,signal:AbortSignal,end:number,who:'me'|'other',audio=false,id?:string,early?:Early){
  if(signal.aborted)return
  pending=undefined
  const before=clock()
  const response=requestAdvice(text,who,signal,early)
  if(!early){
    turns=appendTurns(turns,{who,text,id})
    if(!audio)lines.finalize([{who,text}])
    status='듣는 중'
    paint()
  }
  try{
    const data=await response
    if(signal.aborted)return
    if(early&&!data.text)return
    if(answer&&data.text&&data.text!==answer&&readUntil>clock()){
      const remaining=readUntil-clock()
      if(remaining>(device?450:2400))return
      await new Promise(r=>setTimeout(r,Math.ceil(remaining)))
      if(signal.aborted)return
    }
    const view=pace(clock(),data.text,data.resolved)
    if(early){
      if(view.action!=='show')return
      early.accepted=true
    }
    trial?.decisions.push({who,choice:data.choice,text:view.action==='show'?data.text:''})
    const changed=view.action==='show'&&data.text!==answer
    if(changed)readUntil=clock()+(device?1300:readingTime(data.text))
    if(view.action!=='hold'){
      if(view.action==='show')answer=data.text
      clearTimeout(expire)
      expire=window.setTimeout(()=>{answer='';pending=undefined;paint()},view.duration)
    }
    status=source.value==='sample'?'예시 완료':'듣는 중'
    const memory=(data.search?' · 기억 '+data.count+'건 참조':'')+(data.eventQueued?' · 사건 요약 중':'')
    const detail=(early?'Scribe 중간 인식 · ':audio?'Scribe 확정 추정 '+Math.round(before-end)+'ms · ':'')+'Jev '+data.ms+'ms'+(data.gptMs?' · GPT '+data.gptMs+'ms':'')+memory
    stats.textContent=detail+(data.text?'':' · 조언 생략')
    pending=changed?{signal,end,detail,text:answer,early}:undefined
    paint()
    if(inspect&&trial&&changed)console.info('PARENT_HINT',trial.index+1,JSON.stringify(data.text))
    if(!lens&&changed)requestAnimationFrame(()=>{if(!signal.aborted)report()})
  }catch(err){
    if(signal.aborted||early)return
    if(trial)trial.error='AI 연결 오류 · '+(err as Error).message
    status='AI 연결 오류';stats.textContent=(err as Error).message;paint()
  }
}
function listen(mine:number,retry=true,firstFrame=0){
  return new Promise<void>((resolve,reject)=>{
    const ws=new WebSocket('ws://'+location.host+'/parenting/scribe')
    socket=ws
    roles=speakers()
    turns=turns.map(({who,text})=>({who,text}))
    const gate=earlyCue()
    let early:Early|undefined
    let childCheck:{row:Turn;at:number}|undefined
    const ends=new Map<number,{end:number;revision:number}>()
    const prefix=trial&&loop()&&retry?fixturePrefix():undefined
    let startAudio=firstFrame,end=clock(),ready=false,last=-1,revision=0
    const current=()=>mine===epoch&&socket===ws
    const fail=(reason:string)=>{
      if(!current())return
      if(!ready){reject(Error(reason));return}
      if(trial){
        console.warn('PARENT_ASR_END',trial.index+1,reason)
        trial.error=reason
        disconnect()
        return
      }
      pause()
      status='전사 연결 끊김'
      stats.textContent=reason+' · 탭하여 다시 연결'
      paint()
    }
    ws.onclose=e=>{
      if(!current())return
      const interrupted=e.code===1006||['connection','disconnected','slow_connection'].includes(e.reason)
      // No audio has been sent yet. Allow a single cold-start retry for files
      // only. Don't retry auth failures, limits or explicit stops.
      if(!ready&&retry&&trial&&loop()&&(interrupted||e.reason==='timeout')){
        console.info('PARENT_RECONNECT',trial.index+1,'opening')
        status='다시 연결 중'
        paint()
        void listen(mine,false).then(resolve,reject)
        return
      }
      if(ready&&interrupted&&trial&&prefix&&loop()){
        const queue=prefix.take()
        if(queue){
          const owner=trial
          session.turn()
          socket=undefined
          status='다시 연결 중'
          stats.textContent='파일 입력을 유지하고 전사만 다시 연결해요.'
          paint()
          pushAudio=pcm=>queue.push(pcm.slice())
          console.info('PARENT_RECONNECT',owner.index+1)
          void listen(mine,false,startAudio).then(()=>{
            if(mine!==epoch||trial!==owner||!pushAudio)return
            owner.rows=[];owner.decisions=[];owner.latency=undefined;owner.timings=[]
            pace=pacing(device);answer='';clearTimeout(expire);pending=undefined
            restarting={owner,rows:screenRows()}
            turns=[];lines.reset();read=readable()
            // Drain in order, leaving time for the relay to send its buffers.
            // New file chunks join the same queue until the backlog is empty.
            const send=pushAudio
            pushAudio=pcm=>queue.push(pcm.slice())
            const drain=()=>{
              if(mine!==epoch||trial!==owner||!pushAudio)return
              for(const f of queue.splice(0,4))send(f)
              if(queue.length)setTimeout(drain,50)
              else if(mine===epoch&&trial===owner&&pushAudio)pushAudio=send
            }
            drain()
            status='듣는 중'
            paint()
          }).catch(error=>{
            if(mine!==epoch||trial!==owner)return
            owner.error=error.message
            disconnect()
          })
          return
        }
      }
      if(ready&&retry&&!synthetic()&&interrupted){
        pushAudio=undefined
        socket=undefined
        lines.stop()
        session.turn()
        pending=undefined
        clearTimeout(expire);answer='';pace=pacing(device)
        status='다시 연결 중'
        stats.textContent='전사 연결이 끊겼어요. 재연결 중인 음성은 전송되지 않아요.'
        paint()
        void listen(mine,false).then(()=>{
          if(mine!==epoch)return
          status='듣는 중'
          stats.textContent='ElevenLabs Scribe v3 Live · 다시 연결됨'
          paint()
        }).catch(error=>{
          if(mine!==epoch)return
          pause()
          status='전사 연결 끊김'
          stats.textContent=error.message+' · 탭하여 다시 연결'
          paint()
        })
        return
      }
      fail('ElevenLabs · '+(e.reason||e.code))
    }
    ws.onmessage=e=>{
      if(!current())return
      const {type,text,words,segment_index:index,from_speaker_id,to_speaker_id}=JSON.parse(e.data)
      if(inspect&&trial&&loop()&&type.endsWith('transcript')){
        console.info('PARENT_ASR',JSON.stringify([type[0],index,text,words?.filter((w:{speaker_id?:string})=>w.speaker_id).at(-1)?.speaker_id]))
      }
      if(type==='ready'){
        ready=true
        sdkRoles.reset()
        pushAudio=frames(pcm=>{
          if(!current()||ws.readyState!==WebSocket.OPEN)return
          if(ws.bufferedAmount>(trial?512000:64000)){fail('전송 지연');return}
          if(!startAudio)startAudio=clock()-100
          prefix?.append(pcm)
          if(frameRms(pcm)>50)end=clock()
          ws.send(pcm)
        })
        resolve()
      }else if(type==='speakers_merged'){
        roles.merge(from_speaker_id,to_speaker_id)
        remap()
      }else if(type==='partial_transcript'&&text){
        revision++
        const draftParts=roles.group(words,text,childFirst(),false,sdkRoles)
        lines.draft(text,draftParts)
        if(device&&draftParts.at(-1)?.who==='me'){session.turn();pending=undefined}
        if(early&&!early.accepted&&!stillPresent(early.row,draftParts)){
          session.turn();early=undefined
        }
        if(!device&&(!answer||clock()+2400>=readUntil)&&quality.value==='fast'&&roles.count>=2&&!early){
          const cue=gate.observe(draftParts,clock())
          if(cue?.id&&cue.who==='other'){
            const signal=session.turn()
            if(signal){
              early={row:cue,signal,context:appendTurns(turns,...draftParts.slice(0,-1))}
              completion=reply(cue.text,signal,0,'other',true,cue.id,early)
            }
          }
        }
        status='듣는 중'
        scheduleCaption()
      }else if(type==='committed_transcript'&&text){
        ends.set(index,{end,revision})
        const committedRevision=revision
        setTimeout(()=>{
          if(!current()||!ends.delete(index)||index<=last)return
          if(committedRevision===revision)lines.stop()
          turns=appendTurns(turns,{text,who:'unsure'})
          status='듣는 중'
          last=index
          paint()
        },2000)
      }else if(type==='diarized_transcript'&&text&&Number.isInteger(index)&&index>last){
        const commit=ends.get(index)
        const time=commit?.end??end
        ends.delete(index)
        last=index
        const rows=roles.group(words,text,childFirst(),true,sdkRoles)
        // A null word between two fragments from the same speaker is not a speaker change.
        // Keep both voices on screen even if one final segment contains the whole exchange.
        trial?.rows.push(...rows)
        lines.finalize(rows,!!commit&&commit.revision!==revision)
        const provisional=early
        early=undefined
        gate.reset()
        if(device&&(rows.at(-1)?.who!=='other'||(commit&&commit.revision!==revision))){
          session.turn()
          pending=undefined
          turns=appendTurns(turns,...rows)
          status='듣는 중'
          paint()
          return
        }
        const target=focus(rows)
        const row=rows[target]
        if(childCheck&&rows.length===1&&continueChildCheck(childCheck.row,row,clock()-childCheck.at)){
          turns=appendTurns(turns,row)
          paint()
          return
        }
        childCheck=row.who==='other'?{row,at:clock()}:undefined
        turns=appendTurns(turns,...rows.slice(0,target))
        if(row.who==='unsure'){
          if(provisional)session.turn()
          turns=appendTurns(turns,row)
          status='듣는 중'
          paint()
          return
        }
        const wordEnd=words?.findLast((w:{speaker_id?:string,end?:number})=>w.speaker_id===row.id&&w.end)?.end
        const stamp=startAudio+wordEnd*1000
        const validStamp=startAudio&&stamp>startAudio&&stamp<=clock()
        // Time the first matching phrase even if the same child went on
        // speaking. Still let Jev assess new information in the longer final.
        const activeCue=provisional?.accepted&&!provisional.signal.aborted?provisional:undefined
        const earlyEnd=activeCue&&cueEnd(activeCue.row,words)
        if(activeCue&&earlyEnd&&startAudio){
          const at=startAudio+earlyEnd*1000
          if(activeCue.shown!==undefined)measured(activeCue.detail??'',at,activeCue.shown)
          else if(pending?.early===activeCue){
            pending.early=undefined
            pending.end=at
          }
        }
        // A confirmed answer after an actual parent response can qualify as an
        // event. A partial never does, even if the displayed words match.
        const recordable=!synthetic()&&remember.checked&&row.who==='other'&&turns.at(-1)?.who==='me'&&turns.at(-2)?.who==='other'
        if(activeCue&&sameCue(activeCue.row,row)&&!recordable){
          turns=appendTurns(turns,row)
          paint()
        }else{
          const signal=session.turn()
          if(signal)completion=reply(row.text,signal,validStamp?stamp:time,row.who,true,row.id)
        }
        turns=appendTurns(turns,...rows.slice(target+1))
      }
    }
  })
}
function disconnect(){
  capture?.abort()
  capture=undefined
  const ws=socket
  socket=undefined
  pushAudio=undefined
  lines.stop()
  ws?.close()
}

let audioQueue=Promise.resolve()
function audio(on:boolean){
  audioQueue=audioQueue.catch(()=>{}).then(async()=>{
    if(!bridge||(on&&!lens))throw Error('G2 연결이 필요해요')
    if(!await bridge.audioControl(on,AudioInputSource.Glasses))throw Error('마이크 권한을 확인하세요')
    mic=on
  })
  return audioQueue
}
function pause(exit=false){
  epoch++
  stopPlayer()
  trial=undefined
  session.pause()
  disconnect()
  pending=undefined
  starting=false
  if(mic||source.value==='mic')void audio(false).catch(()=>{stats.textContent='마이크 종료 확인 필요'})

  clearTimeout(expire);answer='';pace=pacing(device)
  if(exit){lines.reset();read=readable();pace=pacing(device);clearTimeout(catchup);turns=[];entered=false}
  status=exit?'탭하여 시작':'일시정지'
  stats.textContent=exit?'대화 종료':'일시정지 · 새 전사와 AI 요청 중단'
  paint()
}
function leave(){
  if(leaving)return
  pause(true)
  if(typeof __PARENT_SIMULATOR__==='undefined'||!__PARENT_SIMULATOR__)return
  leaving=true
  const query=new URLSearchParams(location.search)
  query.set('returnTo','parenting')
  void audioQueue.catch(()=>{}).then(()=>location.replace('/?'+query))
}
async function start(){
  if(leaving)return
  if(session.running){
    if(loop())el('meter').textContent='테스트 중지'
    pause(loop());return
  }
  const mine=++epoch
  entered=true
  session.start()
  const sample=source.value==='sample'
  status='준비 중';stats.textContent='';paint()
  if(source.value==='text'){status='입력 대기';paint();return}
  try{
    if(loop()){
      const active=()=>mine===epoch
      await runLoop(active,async t=>{
        session.turn()
        trial=t
        readUntil=0
        completion=Promise.resolve()
        clearTimeout(expire)
        turns=[];lines.reset();read=readable();pace=pacing(device);clearTimeout(catchup);answer='';pending=undefined
        status='연결 중';stats.textContent='Scribe 연결 중';paint()
        await listen(mine,true)
        if(active()){status='테스트 중';stats.textContent='음성 파일 전사 중';paint()}
      },pcm=>{
        if(trial?.error&&!socket)throw Error(trial.error)
        pushAudio?.(pcm)
      },async()=>{
        await completion
        if(active())await new Promise(r=>setTimeout(r,Math.max(180,readUntil-clock())))
      },disconnect,()=>{
        pause(true)
        el('meter').textContent='음성 재생 연결이 끊겨 멈췄어요.'
      })
      if(active()){
        trial=undefined;stopPlayer();session.pause();entered=false;status='테스트 완료'
        if(inspect)console.info('PARENT_DONE',el('summary').textContent)
        answer='';clearTimeout(expire)
        stats.textContent=el('summary').textContent
        paint()
      }
      return
    }
    starting=true
    stats.textContent='ElevenLabs Scribe v3 Live 연결 중'
    if(source.value==='browser'){
      capture=new AbortController()
      status='마이크 준비 중'
      paint()
      await browserMic(pcm=>pushAudio?.(pcm),capture.signal,()=>{
        if(mine===epoch){pause();stats.textContent='마이크가 분리됐어요'}
      })
      if(mine!==epoch)return
    }
    reportDevice('starting-scribe')
    await listen(mine)
    reportDevice('scribe-ready')
    if(mine!==epoch)return
    if(source.value==='mic')await audio(true)
    if(mine!==epoch)return
    starting=false
    stats.textContent='ElevenLabs Scribe v3 Live · 한국어'
    status=sample?'합성 음성':'듣는 중'
    paint()
    if(!sample)return
    const res=await fetch('./neural/1.wav')
    if(!res.ok||res.headers.get('content-type')?.includes('text/html'))throw Error('합성 음성 파일을 확인하세요')
    const data=new Int16Array(await res.arrayBuffer(),44)
    if(mine!==epoch)return
    const startAt=clock()
    for(let i=0;i<data.length+24000;i+=1600){
      await new Promise(r=>setTimeout(r,Math.max(0,startAt+(i+1600)/16-clock())))
      if(mine!==epoch)return
      pushAudio?.(i<data.length?data.subarray(i,i+1600):new Int16Array(1600))
    }
    // Let the last VAD commit arrive, then release the paid connection.
    await new Promise(r=>setTimeout(r,1800))
    if(mine!==epoch)return
    disconnect()
    if(!turns.length){status='인식 실패';stats.textContent='예시 음성을 인식하지 못했어요'}
    paint()
  }catch(e){
    if(mine!==epoch)return
    const message=(e as Error).message
    const kind=!lens?'no-display':message.includes('ElevenLabs')?'scribe-error':'mic-error'
    reportDevice(kind)
    pause(loop());status=kind==='no-display'?'안경 연결 확인':kind==='scribe-error'?'전사 연결 실패':'마이크 확인';stats.textContent=message;paint()
  }
}
async function memoryOp(operation:'list'|'clear'){
  const list=el('facts')
  try{
    const response=await fetch('/parenting/coach',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({operation})})
    if(!response.ok)throw Error()
    const {facts,events,waiting,failures}=await response.json()
    const history=el('events')
    history.replaceChildren()
    el('memory-status').textContent=(waiting?'사건 요약 중 · 새로고침하면 결과가 보여요.':events.length?'최근 사건 '+events.length+'건':'아직 저장된 사건이 없어요.')+(failures?' · 요약 연결 실패 '+failures+'건':'')
    for(const event of events){
      const item=document.createElement('li')
      const subject=document.createElement('strong')
      subject.textContent=new Date(event.at).toLocaleDateString('ko-KR')+' · '+event.topic
      item.append(subject)
      for(const line of ['상황　'+event.situation,'실제 대응　'+event.response,'아이 반응　'+event.reaction]){
        const row=document.createElement('div')
        row.textContent=line
        item.append(row)
      }
      history.append(item)
    }
    list.replaceChildren()
    for(const fact of facts){
      const row=document.createElement('li')
      row.textContent=fact
      list.appendChild(row)
    }
  }catch{list.textContent='기억 처리에 실패했어요.'}
}
const remember=el<HTMLInputElement>('remember')
const stored=device?'off':localStorage.getItem('parenting.events')
remember.checked=stored===null?typeof __PARENT_MEMORY__!=='undefined'&&__PARENT_MEMORY__:stored==='on'
remember.onchange=()=>{
  localStorage.setItem('parenting.events',remember.checked?'on':'off')
  // New consent starts with a new sequence of confirmed turns.
  turns=[]
  session.turn()
  pending=undefined
}
el('memory').addEventListener('toggle',()=>{
  if(el<HTMLDetailsElement>('memory').open)void memoryOp('list')
})
el('refresh').onclick=()=>void memoryOp('list')
el('clear').onclick=()=>{if(confirm('이 Mac의 육아 기억을 모두 삭제할까요?'))void memoryOp('clear')}
toggle.onclick=()=>void start()
el('back').onclick=leave
document.querySelector('form')!.onsubmit=e=>{
  e.preventDefault()
  if(loop()||!words.value.trim())return
  const signal=session.turn()
  if(signal)void reply(words.value.trim(),signal,clock(),el<HTMLSelectElement>('who').value==='me'?'me':'other')
}
window.addEventListener('pagehide',()=>{if(!leaving)pause(true)})
paint()
void waitForEvenAppBridge().then(async b=>{
  bridge=b
  reportDevice('parent-bridge')
  for(let i=0;i<3&&!lens;i++){
    if(i)await new Promise(done=>setTimeout(done,800))
    lens=await parentingLens(b,frame(),text=>{
    if(pending?.text===text)report()
    }).catch(()=>null)
  }
  reportDevice(lens?'parent-page':'parent-page-failed')
  if(!lens){status='안경 연결 확인';stats.textContent='Even 앱에서 G2 연결을 확인하세요'}
  if(!entered&&lens&&!loop()&&source.value!=='text')source.value='mic'
  const fresh=createDebouncer()
  b.onEvenHubEvent(event=>{
    if(event.audioEvent){
      const pcm=event.audioEvent.audioPcm
      if(pcm?.length&&mic&&session.running&&!starting&&source.value==='mic'&&pushAudio){
        const samples=pcmBytesToInt16(pcm)
        sdkRoles.push(samples.length,event.audioEvent.speakerRole,frameRms(samples))
        pushAudio(samples)
      }
      return
    }
    const action=toGlassesAction(event)
    if(!fresh(action))return
    if(action==='next'||action==='mic')void start()
    if(action==='exit-confirm')leave()
    if(action==='exit')pause(true)
  })
  paint()
})
