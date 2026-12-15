// Retain only the opening of a synthetic trial. A WebSocket retry may need
// these frames to establish the speaker order. Never replay through speakers.
export function fixturePrefix(){
  let frames:Int16Array[]=[]
  let count=0,consumed=false
  return {
    append(pcm:Int16Array){
      count+=pcm.length
      if(count<=16000*6)frames.push(pcm.slice())
      else frames=[]
    },
    take(){
      if(consumed||count>16000*6)return
      consumed=true
      const ready=frames
      frames=[]
      return ready
    }
  }
}
