import { WebSocket, WebSocketServer } from 'ws'
import type { Server } from 'node:http'
import {relay as viaRelay,scribeParams} from './relay'
import { token } from './coach'
import { relayQueue } from './relayQueue'

export function attachScribe(server:Server, address:string,phone?:string,encodeUlaw?:(pcm:Buffer)=>Buffer) {
  const relay=new WebSocketServer({noServer:true,maxPayload:32000})
  let playing:WebSocket|undefined
  server.on('upgrade',(req,socket,head)=>{
    if(req.url!=='/parenting/scribe'&&req.url!=='/parenting/playback')return
    if((phone&&(req.socket.remoteAddress!==phone||req.url!=='/parenting/scribe'))||
      req.headers.host!==address||req.headers.origin!=='http://'+address){
      socket.destroy()
      return
    }
    if(req.url==='/parenting/playback'){
      relay.handleUpgrade(req,socket,head,ws=>{
        ws.on('error',()=>ws.terminate())
        if(playing&&playing.readyState!==WebSocket.CLOSED){ws.close(4009,'busy');return}
        playing=ws
        ws.on('close',()=>{if(playing===ws)playing=undefined})
        ws.send('ready')
      })
    }else relay.handleUpgrade(req,socket,head,client=>connect(client,encodeUlaw))
  })
}

async function connect(client:WebSocket,encodeUlaw?:(pcm:Buffer)=>Buffer){
  const controller=new AbortController()
  client.on('error',()=>controller.abort())
  client.once('close',()=>controller.abort())
  const params=new URLSearchParams({model_id:'scribe_v3_live',language_code:'ko',diarize:'true',
    audio_format:encodeUlaw?'ulaw_8000':'pcm_16000',commit_strategy:'vad',vad_silence_threshold_secs:'0.22'})
  // Only timing and queue depth. Never log headers, close payloads, PCM or text.
  const started=performance.now()
  const elapsed=()=>Math.round(performance.now()-started)
  let openedMs:number|undefined,readyMs:number|undefined,lastResponseMs:number|undefined
  let stopped=false
  let upstream:WebSocket
  try{
    if(viaRelay())await scribeParams(params,controller.signal)
    if(controller.signal.aborted||client.readyState!==WebSocket.OPEN)return
    upstream=new WebSocket('wss://api.elevenlabs.io/v1/speech-to-text/realtime?'+params,{
      headers:viaRelay()?{}:{'xi-api-key':token('elevenlabs')!},handshakeTimeout:8000})
  }catch{client.close(4010,'key');return}
  const audio=relayQueue((pcm,done)=>{
    if(client.readyState!==WebSocket.OPEN)return stop('closed')
    if(upstream.readyState!==WebSocket.OPEN)return stop('disconnected')
    upstream.send(JSON.stringify({message_type:'input_audio_chunk',audio_base_64:(encodeUlaw?encodeUlaw(pcm):pcm).toString('base64'),sample_rate:encodeUlaw?8000:16000}),done)
  },stop)
  let ready=false
  const timeout=setTimeout(()=>stop('timeout'),12000)
  const idle=setInterval(()=>{
    if(!ready)return
    if(Date.now()-lastAudio>15000)stop('no_audio')
  },5000)
  let lastAudio=Date.now()
  function stop(reason:string){
    if(stopped)return
    stopped=true
    const snapshot=audio.stats()
    if(reason!=='closed'||snapshot.maxWriteMs>500){
      const elapsedMs=elapsed()
      console.warn('PARENT_RELAY',JSON.stringify({
        reason,elapsedMs,openedMs,readyMs,
        responseGapMs:lastResponseMs===undefined?undefined:elapsedMs-lastResponseMs,
        wsState:upstream.readyState,buffered:upstream.bufferedAmount,...snapshot,
      }))
    }
    audio.close()
    clearTimeout(timeout)
    clearInterval(idle)
    if(client.readyState===WebSocket.OPEN)client.close(4010,reason)
    if(upstream.readyState<2)upstream.terminate()
  }
  client.on('close',()=>stop('closed'))
  client.on('error',()=>stop('client'))
  upstream.on('open',()=>{openedMs=elapsed()})
  upstream.on('error',()=>stop('connection'))
  upstream.on('close',()=>stop('disconnected'))
  upstream.on('unexpected-response',(_,res)=>{res.destroy();stop('http_'+res.statusCode)})
  upstream.on('message',raw=>{
    if(client.readyState!==WebSocket.OPEN)return
    try{
      lastResponseMs=elapsed()
      const {message_type:type,text,words,segment_index,from_speaker_id,to_speaker_id}=JSON.parse(raw.toString())
      if(type==='session_started'){
        clearTimeout(timeout)
        readyMs=elapsed()
        ready=true
        lastAudio=Date.now()
        client.send(JSON.stringify({type:'ready'}))
      }else if(type==='speakers_merged'){
        client.send(JSON.stringify({type,from_speaker_id,to_speaker_id}))
      }else if(type==='partial_transcript'||type==='committed_transcript'||type==='diarized_transcript'){
        if(typeof text==='string'&&text.trim())client.send(JSON.stringify({type,text:text.trim(),segment_index,words:words?.map((w:any)=>({text:w.text,speaker_id:w.speaker_id,start:w.start,end:w.end}))}))
      }else if(/error|quota|limit|denied|failed/.test(type))stop(String(type).replace(/[^a-z_]/gi,'').slice(0,60))
    }catch{stop('invalid_response')}
  })
  client.on('message',(pcm,binary)=>{
    if(!ready||!binary||!Buffer.isBuffer(pcm)||pcm.length%2||!pcm.length)return stop('invalid_audio')
    lastAudio=Date.now()
    audio.push(pcm)
  })
}
