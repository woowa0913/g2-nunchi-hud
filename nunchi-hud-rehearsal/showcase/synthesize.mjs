// 다시보기 장면 1~4: scripts.json(상대 말·추천 1·2·3·고른 번호)으로 대화 음성과 neural/N.json(자막 시간표·추천)을 만든다.
// 내 대사는 고른 추천 답을 그대로 읽는다. 음성이 바뀌면 실시간 시연도 같은 WAV를 쓴다.
// 실행: node showcase/synthesize.mjs [장면 번호...]  (키: NUNCHI_ELEVENLABS_API_KEY 또는 이 Mac 키체인 tidy-glass.elevenlabs / ELEVENLABS_API_KEY)
import {execFileSync} from 'node:child_process'
import {readFileSync,writeFileSync,existsSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'
process.chdir(fileURLToPath(new URL('.',import.meta.url)))
const scenes=JSON.parse(readFileSync('scripts.json','utf8'))
const voice={other:'cjVigY5qzO86Huf0OWal',me:'EXAVITQu4vr4xnSDxMaL'}
const DELAY=0.18 // ffmpeg adelay와 같다
const RATE=16000
// 상대 말 뒤에는 추천 1·2·3을 읽고 고를 시간, 내 답 뒤에는 짧은 숨
const PAUSE={other:2.4,me:0.6}
const selected=process.argv.slice(2).map(Number)
let key
function keychain(service){
  try{return execFileSync('/usr/bin/security',['find-generic-password','-s',service,'-w'],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim()}catch{return ''}
}
function apiKey(){
  key??=process.env.NUNCHI_ELEVENLABS_API_KEY||keychain('tidy-glass.elevenlabs')||keychain('ELEVENLABS_API_KEY')
  if(!key)throw Error('ElevenLabs 키가 없습니다: NUNCHI_ELEVENLABS_API_KEY 또는 키체인 tidy-glass.elevenlabs / ELEVENLABS_API_KEY')
  return key
}
const clean=text=>text.replace(/\[[^\]]*\]\s*/g,'').trim()

for(const [index,scene] of scenes.entries()){
  const id=index+1
  if(selected.length&&!selected.includes(id))continue
  const lines=scene.turns.flatMap(t=>{
    const reply=t.replies[t.pick]
    if(!reply)throw Error(`장면 ${id}: 고른 번호 ${t.pick}가 없습니다`)
    return [{who:'other',text:t.say},{who:'me',text:reply.text}]
  })
  const body=JSON.stringify({model_id:'eleven_v4',language_code:'ko',inputs:lines.map(l=>({voice_id:voice[l.who],text:l.text}))})
  const hash=createHash('sha256').update(body).digest('hex')
  const file='neural/'+id
  let timing
  if(existsSync(file+'.wav')&&existsSync(file+'.sha')&&readFileSync(file+'.sha','utf8')===hash&&existsSync(file+'.timing.json')){
    timing=JSON.parse(readFileSync(file+'.timing.json','utf8'))
  }else{
    const response=await fetch('https://api.elevenlabs.io/v1/text-to-dialogue/with-timestamps',{method:'POST',redirect:'error',headers:{'xi-api-key':apiKey(),'Content-Type':'application/json'},body,signal:AbortSignal.timeout(120000)})
    if(!response.ok){
      const err=await response.json().catch(()=>({}))
      throw Error('ElevenLabs '+response.status+' '+String(err.detail?.status??err.detail?.message??'').slice(0,80))
    }
    const data=await response.json()
    if(!data.audio_base64||!data.alignment||!Array.isArray(data.voice_segments))throw Error('ElevenLabs 응답에 음성·시간표가 없습니다: '+Object.keys(data).join(','))
    // 대사 사이에 틈을 넣는다: 상대 말이 끝나면 추천 1·2·3을 읽고 고를 시간, 내 답 뒤에는 짧은 숨.
    const pcm=execFileSync('ffmpeg',['-loglevel','error','-i','pipe:0','-ar','16000','-ac','1','-f','s16le','pipe:1'],{input:Buffer.from(data.audio_base64,'base64'),maxBuffer:64<<20})
    const {audio,lines:spans}=spaced(pcm,data.alignment,data.voice_segments,lines)
    execFileSync('ffmpeg',['-loglevel','error','-y','-f','s16le','-ar','16000','-ac','1','-i','pipe:0','-af','adelay=180:all=1,apad=pad_dur=1.4','-map_metadata','-1','-fflags','+bitexact','-flags:a','+bitexact','-c:a','pcm_s16le',file+'.wav'],{input:audio})
    const wav=readFileSync(file+'.wav')
    if(wav.toString('ascii',36,40)!=='data'||wav.length<32000*12)throw Error('Check WAV '+id)
    timing={lines:spans}
    writeFileSync(file+'.timing.json',JSON.stringify(timing))
    writeFileSync(file+'.sha',hash)
    console.log(id,scene.name,Math.round(wav.length/32000)+'s',response.headers.get('character-cost'))
  }
  writeFileSync(file+'.json',JSON.stringify(record(id,scene,lines,timing)))
}

// 소리가 실제로 나는 구간(20ms 창의 최대 진폭 기준)만 남기고, 대사마다 PAUSE만큼 무음을 붙인다.
// 낱말 시간은 잘라 붙인 새 음성 기준으로 옮긴다.
function spaced(pcm,alignment,segments,lines){
  const samples=new Int16Array(pcm.buffer,pcm.byteOffset,pcm.length>>1)
  const loud=(from,to)=>{let m=0;for(let i=from;i<to;i++)m=Math.max(m,Math.abs(samples[i]));return m>700}
  const parts=[],spans=[]
  let at=0
  lines.forEach((line,i)=>{
    const seg=segments.find(s=>s.dialogue_input_index===i)
    if(!seg)throw Error(`${i}번째 대사의 음성 구간이 없습니다`)
    const a=Math.round(seg.start_time_seconds*RATE),b=Math.min(samples.length,Math.round(seg.end_time_seconds*RATE))
    const frame=RATE/50
    let first=a,last=b
    while(first+frame<b&&!loud(first,first+frame))first+=frame
    while(last-frame>first&&!loud(last-frame,last))last-=frame
    first=Math.max(a,first-RATE*0.04);last=Math.min(b,last+RATE*0.12)
    parts.push(samples.subarray(first,last),new Int16Array(Math.round(PAUSE[line.who]*RATE)))
    const shift=at-first/RATE
    const words=wordsOf(alignment,seg.character_start_index,seg.character_end_index)
      .map(([t,w])=>[+(Math.max(at,t+shift)+DELAY).toFixed(2),w])
    spans.push({words,start:+(at+DELAY).toFixed(2),end:+(at+(last-first)/RATE+DELAY).toFixed(2)})
    at+=(last-first)/RATE+PAUSE[line.who]
  })
  const out=new Int16Array(parts.reduce((n,p)=>n+p.length,0))
  let o=0;for(const p of parts){out.set(p,o);o+=p.length}
  return {audio:Buffer.from(out.buffer),lines:spans}
}

// 대사의 글자 시간표를 띄어쓰기 단위 [시작 초, 낱말]로 묶는다. 감정 태그([sighs] 등)는 자막에서 뺀다.
function wordsOf(alignment,from,to){
  const {characters:chars,character_start_times_seconds:starts}=alignment
  const words=[];let text='',start=0
  const flush=()=>{if(text&&!/^\[.*\]$/.test(text))words.push([start,text]);text=''}
  for(let i=from;i<to;i++){
    if(/\s/.test(chars[i])){flush();continue}
    if(!text)start=starts[i]
    text+=chars[i]
  }
  flush()
  return words
}

function record(id,scene,lines,timing){
  if(timing.lines?.length!==lines.length)throw Error(`장면 ${id}: 대사 ${lines.length}개, 시간표 ${timing.lines?.length}개`)
  const turns=lines.map((line,i)=>{
    const {words,start,end}=timing.lines[i]
    if(!words.length)throw Error(`장면 ${id}: ${i}번째 대사의 낱말 시간이 없습니다`)
    const turn={who:line.who,text:clean(line.text),words,start,end}
    const src=scene.turns[i>>1]
    if(line.who==='other'){
      const {want,signal,intent,memo,emotions,replies}=src
      turn.result={speaker_why:'G2 화자 구분상 상대',speaker:'other',want,signal,intent,replies,emotions,...(memo?{memo}:{})}
    }else turn.pick=src.pick
    return turn
  })
  return {i:id,name:scene.name,mode:scene.mode,...(scene.ctx?{ctx:scene.ctx}:{}),turns}
}
