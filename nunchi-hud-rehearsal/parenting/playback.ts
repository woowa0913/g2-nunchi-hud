import clockUrl from './playback-clock.js?url'

export const rate=16000
const frame=1600

// Feed each original PCM frame exactly once. Oversleeping must never add gaps.
export function frameCursor(pcm:Int16Array,feed:(frame:Int16Array)=>void){
  let offset=0
  return (seconds:number)=>{
    const due=Math.min(pcm.length,Math.round(seconds*rate))
    while(offset<due&&Math.min(offset+frame,pcm.length)<=due){
      feed(pcm.subarray(offset,offset+frame))
      offset+=frame
    }
  }
}

export class ClipPlayer{
  private source?:AudioBufferSourceNode
  private cancel?:()=>void
  private clock=false
  private closed=false
  constructor(private ctx:AudioContext,private audible=true){}
  async ready(){
    await this.ctx.resume()
    if(this.ctx.audioWorklet){
      try{
        await this.ctx.audioWorklet.addModule(clockUrl)
        this.clock=true
      }catch{ /* Older simulators can still pump using currentTime. */ }
    }
  }
  play(pcm:Int16Array,feed:(frame:Int16Array)=>void){
    if(this.closed||this.source)throw Error('재생 상태를 확인하세요.')
    const ctx=this.ctx
    const out=ctx.createGain()
    out.gain.value=this.audible?1:0
    out.connect(ctx.destination)
    const buffer=ctx.createBuffer(1,pcm.length,rate)
    buffer.copyToChannel(Float32Array.from(pcm,x=>x/32768),0)
    const cursor=frameCursor(pcm,feed)
    const src=ctx.createBufferSource()
    src.buffer=buffer
    this.source=src
    return new Promise<void>((resolve,reject)=>{
      let node:AudioWorkletNode|undefined
      let timeout:number|undefined,watch:number|undefined
      let lastTick=performance.now(),lastPosition=0
      const end=(err?:unknown)=>{
        if(this.source!==src)return
        this.source=undefined
        this.cancel=undefined
        clearInterval(watch)
        clearInterval(timeout)
        src.onended=null
        if(node){node.port.onmessage=null;node.port.close();node.disconnect()}
        src.disconnect()
        out.disconnect()
        if(err){
          try{src.stop()}catch{ /* Never started */ }
          reject(err)
        }else resolve()
      }
      this.cancel=()=>end(Error('재생 중지'))
      const start=ctx.currentTime
      const advance=(t:number)=>{
        if(this.source!==src)return
        if(t>lastPosition){lastPosition=t;lastTick=performance.now()}
        try{cursor(t)}catch(error){end(error)}
      }
      try{
        src.onended=()=>{advance(buffer.duration);end()}
        if(this.clock){
          node=new AudioWorkletNode(ctx,'parenting-playback-clock',{outputChannelCount:[1]})
          node.port.onmessage=e=>advance(Number(e.data)-start)
          node.onprocessorerror=()=>end(Error('오디오 처리 오류'))
          src.connect(node).connect(out)
        }else{
          src.connect(out)
          timeout=window.setInterval(()=>advance(ctx.currentTime-start),65)
        }
        watch=window.setInterval(()=>{
          if(performance.now()-lastTick>5000)end(Error('음성 재생이 멈췄어요.'))
        },1000)
        src.start()
      }catch(error){end(error)}
    })
  }
  stop(){
    if(this.closed)return
    this.closed=true
    this.cancel?.()
    if(this.ctx.state!=='closed')void this.ctx.close()
  }
}
