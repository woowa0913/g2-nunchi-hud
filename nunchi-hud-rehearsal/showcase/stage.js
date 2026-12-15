import {drawHud} from '../src/glasses/menuCanvas'
import {createGlassesPage} from '../src/glasses/render'
import {parseLlmJson} from '../src/services/nuanceEngine'
import {suggestionOf} from '../src/hud/conversation'
import {waitForEvenAppBridge} from '@evenrealities/even_hub_sdk'
const $=q=>document.querySelector(q), lens=$('canvas'),audio=$('audio')
const remote=location.search.includes('lens')
const names=['상사 · 회의','상사 · 보고','연애 · 약속','연애 · 위로','육아 · 양치','육아 · 신발']
function view(s,time){
 const rows=s.turns.filter(t=>t.start<=time)
 const turns=rows.slice(-2).map(t=>({who:t.who,text:t.words.filter(w=>w[0]<=time).map(w=>w[1]).join(' ')}))
 const cue=s.turns.filter(t=>(t.result||t.cue)&&time>=t.end+.18).at(-1)
 const suggestion=cue?.cue??(cue?suggestionOf(parseLlmJson(JSON.stringify(cue.result),s.mode,0)):undefined)
 return {top:'',mid:'',bottom:'',best:-1,heard:'',conversation:{mode:s.mode,title:names[s.i-1],turns,align:'split',suggestion,page:0,status:'다시보기'}}
}
const {scenes,live}=await (await fetch('/info')).json()
const replay=new URLSearchParams(location.search).has('replay')
if(replay)$('#mode').textContent='다시보기'
else if(!live)$('#mode').textContent='실시간 접근 코드 필요'
let page,screen,last,job
function paint(obj){
  const body=JSON.stringify(obj)
  if(last===body)return
  last=body
  screen=obj
  drawHud(lens,obj,true)
  page?.render(obj)
  if(!remote)fetch('/frame',{method:'POST',body}).catch(()=>{})
}
function show(s,status,turns=[],suggestion){
  paint({top:'',mid:'',bottom:'',best:-1,heard:'',conversation:{
    mode:s.mode,title:names[s.i-1],status,turns:turns.slice(-2),align:'split',suggestion,page:0
  }})
}
function reset(label){
  job?.abort()
  audio.pause()
  job=undefined
  $('small').textContent=label||(live||replay?'합성 대화　/　상대는 왼쪽 · 나는 오른쪽':'NUNCHI_ACCESS_CODE 설정 필요')
  show(scenes[0],label||'장면 선택',[],{kind:'message',text:'아래에서 대화를 선택하세요'})
}
async function run(s){
  reset()
  job=new AbortController()
  const {signal}=job
  if(!live&&!replay)return reset('접근 코드 필요')
  const fail=message=>{if(!signal.aborted)reset(message)}
  document.querySelectorAll('section button').forEach((b,i)=>b.classList.toggle('active',i===s.i-1))
  show(s,'연결 중')
  const get=async path=>{
    const res=await fetch(path,{signal})
    if(!res.ok)throw Error()
    return res
  }
  let timer,ws,url,request
  const clean=()=>{clearInterval(timer);ws?.close();if(url)URL.revokeObjectURL(url)}
  signal.addEventListener('abort',()=>{clean();request?.abort()})
  try{
    const bytes=await (await get('/audio/'+s.i)).arrayBuffer()
    if(signal.aborted)return
    url=URL.createObjectURL(new Blob([bytes],{type:'audio/wav'}))
    audio.src=url
    if(replay){
      const saved=await (await get('/replay/'+s.i)).json()
      if(signal.aborted)return
      audio.onended=()=>{paint(view(saved,audio.duration));clean()}
      timer=setInterval(()=>paint(view(saved,audio.currentTime)),80)
      await audio.play()
      return
    }
    let cursor=44, suggestion, status='실시간', draft=[], lastIndex=-1
    const history=[]
    const render=()=>{
      const visible=[]
      for(const row of [...history,...draft]){
        if(visible.at(-1)?.who===row.who)visible.at(-1).text+=' '+row.text
        else visible.push({...row})
      }
      show(s,status,visible,suggestion)
    }
    async function coach(row){
      request?.abort()
      request=new AbortController()
      const pending=request.signal
      status='분석 중'
      render()
      try{
        const body={mode:s.mode,ctx:s.ctx,stage:'fast',hint:'other',transcript:row.text,history:history.slice(-7,-1)}
        const response=await fetch('/advice',{method:'POST',body:JSON.stringify(body),signal:pending})
        if(!response.ok)throw Error()
        const payload=await response.json()
        const result=s.mode==='PARENT'?payload:parseLlmJson(JSON.stringify(payload),s.mode,0)
        if(pending.aborted)return
        if(!result)throw Error()
        if(!result.skip)suggestion=s.mode==='PARENT'?result:suggestionOf(result)
        status='실시간'
      }catch{if(pending.aborted)return;status='조언 연결 실패'}
      render()
    }
    let offset=0,confirmed=0,retries=0,lastUpdate=0
    const send=()=>{
      if(ws.readyState!==WebSocket.OPEN)return
      if(!audio.ended && performance.now()-lastUpdate>8500){
        ws.close(4000,'stalled')
        return
      }
      const end=Math.min(bytes.byteLength,44+Math.floor(audio.currentTime*16000)*2)
      for(let count=0;cursor+8000<=end&&count<2;count++){ws.send(bytes.slice(cursor,cursor+8000));cursor+=8000}
    }
    audio.onended=()=>{
      send()
      clearInterval(timer)
      setTimeout(()=>{if(!signal.aborted){clean();if(!history.length)fail('전사 결과 없음')}},3200)
    }
    function connect(){
      if(signal.aborted)return
      ws=new WebSocket('ws://'+location.host+'/parenting/scribe')
      ws.onclose=event=>{
        clearInterval(timer)
        if(signal.aborted||audio.ended)return
        audio.pause()
        if(++retries>2||/quota|auth|key|http_40/.test(event.reason)){
          fail('전사 연결 실패 · '+(event.reason||event.code))
          return
        }
        offset=Math.min(confirmed,audio.currentTime)
        lastIndex=-1
        cursor=44+Math.floor(offset*16000)*2
        draft=[]
        status='전사 재연결 중'
        render()
        setTimeout(connect,400*retries)
      }
      ws.onmessage=({data})=>{
      lastUpdate=performance.now()
      if(signal.aborted)return
      const {type,text,words,segment_index:index}=JSON.parse(data)
      if(type==='ready'){
        status='실시간'
        render()
        timer=setInterval(send,50)
        audio.play().catch(()=>fail('장면을 다시 눌러 주세요'))
        return
      }
      if(!text||type==='committed_transcript'||index<=lastIndex)return
      // Use only the synthetic recording's role boundaries. Words come from live STT.
      const rows=[]
      for(const w of words?.length?words:[{text}]){
        const time=Number.isFinite(w.end)?offset+w.end:Math.max(0,audio.currentTime-.45)
        const who=(s.roles.findLast(r=>r.start<=time)||s.roles[0]).who
        if(rows.at(-1)?.who===who)rows.at(-1).text+=w.text
        else rows.push({who,text:w.text})
      }
      draft=rows.filter(r=>r.text.trim())
      if(type==='diarized_transcript'){
        lastIndex=index
        if(Number.isFinite(words?.at(-1)?.end))confirmed=offset+words.at(-1).end
        const finalRows=draft
        draft=[]
        for(const row of finalRows){
          if(history.at(-1)?.who===row.who)history.at(-1).text+=' '+row.text
          else history.push(row)
          if(row.who==='other')void coach(history.at(-1))
        }
        draft=[]
      }
      render()
      }
    }
    connect()
  }catch{fail('재생 실패')}
}
if(remote){
  document.body.className='lens'
  show(scenes[0],'대기 중')
  const stream=new EventSource('/stream')
  stream.onmessage=e=>paint(JSON.parse(e.data))
  page=await createGlassesPage(await waitForEvenAppBridge(),screen)
  page?.render(screen)
}else{
  const sound=$('#sound')
  const updateSound=()=>{sound.textContent=audio.muted?'소리 켜기':'소리 끄기'}
  audio.muted=new URLSearchParams(location.search).has('mute')
  sound.onclick=()=>{audio.muted=!audio.muted;updateSound()}
  updateSound()
  scenes.forEach((s,i)=>{
    const b=document.createElement('button')
    b.innerHTML='<span>0'+(i+1)+'　'+names[i]+'</span>'+s.name
    b.onclick=()=>run(s)
    $('section').append(b)
  })

  $('#stop').onclick=()=>reset('정지')
  document.onkeydown=e=>{if(!e.repeat&&/^[1-6]$/.test(e.key))run(scenes[+e.key-1])}
  window.addEventListener('pagehide',()=>job?.abort())
  reset()
}
