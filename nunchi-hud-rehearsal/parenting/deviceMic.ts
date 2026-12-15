// QR build only. Keep the team's microphone lifecycle and recommendation controller.
import {createSdkMic as open,type MicHandlers} from '../src/asr/sdkMic'
import {glassesRoles} from '../src/asr/glassesRole'
import {frameRms} from '../src/asr/segmenter'
import {captions,readable} from './steady'
import {glyphs} from './captionLayout'
import {speakers,type Turn} from './speakers'
import {frames} from './stream'

let paint:(rows:Turn[]|null)=>void=()=>{}
export function watchTranscript(fn:typeof paint){paint=fn}

export function deviceStream(h:MicHandlers){
  let socket:WebSocket|undefined, send:((pcm:Int16Array,role?:string)=>void)|undefined
  let retry:ReturnType<typeof setTimeout>|undefined, redraw:ReturnType<typeof setTimeout>|undefined
  const lines=captions(glyphs), tags=glassesRoles()
  let read=readable()
  function update(){
    clearTimeout(redraw)
    const view=read(lines.rows(),performance.now())
    paint(view.rows)
    if(view.wait)redraw=setTimeout(update,Math.ceil(view.wait))
  }
  function stop(){
    clearTimeout(retry)
    clearTimeout(redraw)
    const old=socket
    socket=undefined
    send=undefined
    old?.close()
    lines.reset()
    read=readable()
    paint(null)
  }
  function connect(attempt=0){
    const ws=new WebSocket('ws://'+location.host+'/parenting/scribe')
    socket=ws
    const roles=speakers()
    let last=-1, revision=0, peak=0, power=0, n=0
    const commits=new Map<number,number>()
    ws.onclose=()=>{
      if(socket!==ws)return
      send=undefined
      if(attempt>=2){h.onFatal('실시간 전사 연결을 확인해 주세요');return}
      retry=setTimeout(()=>connect(attempt+1),500)
    }
    ws.onmessage=e=>{
      if(socket!==ws)return
      const {type,text,words,segment_index:index,from_speaker_id,to_speaker_id}=JSON.parse(e.data)
      if(type==='ready'){
        tags.reset()
        const pack=frames(pcm=>{
          if(ws.readyState!==WebSocket.OPEN)return
          if(ws.bufferedAmount>64000){ws.close();return}
          ws.send(pcm)
        })
        send=(pcm,role?:string)=>{
          const rms=frameRms(pcm)
          tags.push(pcm.length,role,rms)
          if(rms>=50){peak=Math.max(peak,rms);power+=rms*rms;n++}
          pack(pcm)
        }
      }else if(type==='speakers_merged'){
        roles.merge(from_speaker_id,to_speaker_id)
      }else if(type==='partial_transcript'&&text){
        revision++
        const parts=roles.group(words,text,false,false,tags)
        lines.draft(text,parts)
        update()
        const who=parts.at(-1)?.who
        h.onInterim(text,who==='unsure'?undefined:who)
      }else if(type==='committed_transcript'&&text){
        commits.set(index,revision)
        setTimeout(()=>{
          if(socket===ws&&commits.delete(index)&&index>last){
            last=index
            lines.stop()
            update()
            h.onFinal(text,{transcriptOnly:true,dbfs:-96,peakDbfs:-96,gapMs:null})
          }
        },2000)
      }else if(type==='diarized_transcript'&&text&&Number.isInteger(index)&&index>last){
        last=index
        const rev=commits.get(index)
        commits.delete(index)
        const rows=roles.group(words,text,false,true,tags)
        lines.finalize(rows,rev!==undefined&&rev!==revision)
        update()
        const db=(r:number)=>20*Math.log10(Math.max(1,r)/32768)
        const levels={dbfs:db(Math.sqrt(power/Math.max(n,1))),peakDbfs:db(peak),gapMs:null}
        peak=power=n=0
        for(const row of rows)h.onFinal(row.text,{
          ...levels,glassesRole:row.who==='unsure'?undefined:row.who,
          transcriptOnly:row!==rows.at(-1)||row.who!=='other'||(rev!==undefined&&rev!==revision)
        })
      }
    }
  }
  return {start(){stop();connect()},stop,push(pcm:Int16Array,role?:string){send?.(pcm,role)}}
}

export const createSdkMic:typeof open=(bridge,source,whisper,handlers,diag)=>
  open(bridge,source,whisper,handlers,diag,undefined,deviceStream(handlers))
