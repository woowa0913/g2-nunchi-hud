class ParentingPCM extends AudioWorkletProcessor {
  process(inputs){
    const samples=inputs[0]?.[0]
    if(samples){
      const pcm=Int16Array.from(samples,v=>Math.max(-32768,Math.min(32767,v*32768)))
      this.port.postMessage(pcm,[pcm.buffer])
    }
    return true
  }
}
registerProcessor('parenting-pcm',ParentingPCM)
