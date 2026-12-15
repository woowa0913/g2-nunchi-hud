// Isolated synthetic-only capture. Never attaches to the microphone or family wiki.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'
import { WebSocket } from 'ws'
import { token } from '../coach'
import { speakers } from '../speakers'
import { createHash } from 'node:crypto'
const vad=process.env.NN_VAD||'0.22'
const dir='./bench/data-'+vad
mkdirSync(dir,{recursive:true})
const queue=process.argv.length>2?process.argv.slice(2).map(Number):Array.from({length:10},(_,i)=>i+1)
async function capture(index:number){
 const file=dir+'/'+index+'.json'
 const buf=readFileSync('neural/'+index+'.wav').subarray(44)
 const sha=createHash('sha256').update(buf).digest('hex')
 if(existsSync(file)&&JSON.parse(readFileSync(file,'utf8')).sha===sha)return
 const labels=speakers()
 const ws=new WebSocket('wss://api.elevenlabs.io/v1/speech-to-text/realtime?model_id=scribe_v3_live&audio_format=pcm_16000&language_code=ko&diarize=true&commit_strategy=vad&vad_silence_threshold_secs='+vad,{headers:{'xi-api-key':token('elevenlabs')!},handshakeTimeout:10000})
 let start=0,done=false
 const data:any[]=[]
 const ended=new Promise<void>((resolve,reject)=>{
 ws.on('error',reject)
 ws.on('close',()=>done?resolve():reject(Error('connection lost')))
 ws.on('message',raw=>{
   const e=JSON.parse(raw.toString())
   if(e.message_type==='session_started')start=performance.now()
   if(e.message_type==='speakers_merged')labels.merge(e.from_speaker_id,e.to_speaker_id)
   if(e.message_type==='diarized_transcript'){
     const rows=labels.group(e.words,e.text,false,true)
     const end=Math.max(...e.words.map((w:any)=>w.end||0))*1000
     const at=Math.round(performance.now()-start)
     data.push({rows,at,end,asr:end?Math.round(at-end):null})
   }
 })
 })
 try{
  const deadline=performance.now()+14000
  while(!start&&performance.now()<deadline)await Promise.race([wait(50),ended])
  if(!start)throw Error('timeout')
  for(let i=0;i<buf.length+19200;i+=3200){
   await Promise.race([wait(Math.max(0,start+(i+3200)/32-performance.now())),ended])
   const pcm=i>=buf.length?Buffer.alloc(3200):buf.subarray(i,i+3200)
   ws.send(JSON.stringify({message_type:'input_audio_chunk',sample_rate:16000,audio_base_64:pcm.toString('base64')}))
  }
  await Promise.race([ended,wait(700)])
  if(!data.length)throw Error('no turns')
  done=true
  writeFileSync(file,JSON.stringify({sha,index,vad,data},null,2))
  console.log(index,'ok',data.length)
 }finally{done=true;ws.terminate()}
}
async function worker(){
 while(queue.length){
   const i=queue.shift()!
   for(let a=0;a<3;a++){
     try{await capture(i);break}catch(e){console.log(i,(e as Error).message.slice(0,45));await wait(1200)}
   }
 }
}
await Promise.all([worker(),worker()])
