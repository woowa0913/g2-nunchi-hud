// One path from the source to the speakers. Clock messages follow rendered
// audio even when WebKit throttles the simulator WebView's JavaScript timers.
class PlaybackClock extends AudioWorkletProcessor {
  constructor(){
    super()
    this.next=0
  }
  process(inputs,outputs){
    const input=inputs[0]?.[0]
    if(input){
      outputs[0][0].set(input)
      if(currentTime>=this.next){
        this.port.postMessage(currentTime)
        this.next=currentTime+0.05
      }
    }
    return true
  }
}
registerProcessor('parenting-playback-clock',PlaybackClock)
