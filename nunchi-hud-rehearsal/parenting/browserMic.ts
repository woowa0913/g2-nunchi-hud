import processorUrl from './pcm-worklet.js?url'

// Only request access after an explicit start with the browser microphone selected.
export async function browserMic(push:(pcm:Int16Array)=>void, signal:AbortSignal, lost:()=>void){
  const context=new AudioContext({sampleRate:16000})
  let stream:MediaStream|undefined
  function release(){
    stream?.getTracks().forEach(t=>t.stop())
    if(context.state!=='closed')void context.close()
  }
  signal.addEventListener('abort',release,{once:true})
  try{
    await context.resume()
    signal.throwIfAborted()
    stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1}})
    signal.throwIfAborted()
    stream.getAudioTracks()[0].onended=()=>{if(!signal.aborted)lost()}
    await context.audioWorklet.addModule(processorUrl)
    signal.throwIfAborted()
    const node=new AudioWorkletNode(context,'parenting-pcm')
    node.port.onmessage=e=>{if(!signal.aborted)push(e.data)}
    context.createMediaStreamSource(stream).connect(node)
    node.connect(context.destination) // processor sends samples by port and leaves speaker output silent
  }catch(e){release();throw e}
}
