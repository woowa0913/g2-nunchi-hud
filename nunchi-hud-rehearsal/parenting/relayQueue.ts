// ws.send callbacks confirm local writes, not recognition. A four-frame
// window lets writes overlap briefly without handing ws the entire backlog.
// Keep audio ordered and bound both age and bytes even when callbacks stop.
const MAX_AGE_MS=3500
const MAX_FRAMES=100
const MAX_BYTES=MAX_FRAMES*3200 // 16kHz signed mono PCM, 100ms frames
const WINDOW=4
type Write=(pcm:Buffer,done:(error?:Error)=>void)=>void
type Failure='connection'|'slow_connection'
type Frame={pcm:Buffer;arrival:number;done:boolean}

export function relayQueue(write:Write,fail:(reason:Failure)=>void){
  const queue:Frame[]=[]
  let bytes=0,closed=false,submitted=0,pumping=false
  let deadline:ReturnType<typeof setTimeout>|undefined
  let sent=0,completed=0,peakFrames=0,maxWriteMs=0
  function stats(){
    return {sent,completed,peakFrames,maxWriteMs,pending:queue.length,pendingBytes:bytes,
      oldestMs:queue.length?Math.round(performance.now()-queue[0].arrival):0}
  }
  function close(){
    closed=true
    clearTimeout(deadline)
    queue.length=0
    submitted=bytes=0
  }
  function stop(reason:Failure){
    if(closed)return
    // Keep counters readable to the failure handler before discarding PCM.
    try{fail(reason)}finally{close()}
  }
  function watch(){
    clearTimeout(deadline)
    if(!queue.length||closed)return
    const left=MAX_AGE_MS-(performance.now()-queue[0].arrival)
    if(left<=0)return stop('slow_connection')
    deadline=setTimeout(()=>stop('slow_connection'),Math.ceil(left))
  }
  function pump(){
    if(pumping||closed)return
    pumping=true
    try{
      while(!closed&&submitted<WINDOW&&submitted<queue.length){
        const frame=queue[submitted++]
        const start=performance.now()
        if(start-queue[0].arrival>=MAX_AGE_MS)return stop('slow_connection')
        sent++
        write(frame.pcm,error=>{
          if(closed||frame.done)return
          if(error)return stop('connection')
          const now=performance.now()
          maxWriteMs=Math.max(maxWriteMs,Math.round(now-start))
          if(now-queue[0].arrival>=MAX_AGE_MS)return stop('slow_connection')
          frame.done=true
          completed++
          if(frame!==queue[0])return
          while(queue[0]?.done){
            bytes-=queue.shift()!.pcm.length
            submitted--
          }
          watch()
          pump()
        })
      }
    }catch{stop('connection')}
    finally{pumping=false}
  }
  return {
    close,stats,
    push(pcm:Buffer){
      if(closed)return
      if(queue.length>=MAX_FRAMES||bytes+pcm.length>MAX_BYTES)return stop('slow_connection')
      bytes+=pcm.length
      queue.push({pcm,arrival:performance.now(),done:false})
      peakFrames=Math.max(peakFrames,queue.length)
      if(queue.length===1)watch()
      pump()
    },
  }
}
