// Send every frame, including silence. Only ElevenLabs decides where to commit.
// RMS is used solely to estimate the last voiced frame for timing.
export function frames(send:(pcm:Int16Array)=>void){
  let frame=new Int16Array(1600),offset=0
  return (pcm:Int16Array)=>{
    for(let i=0;i<pcm.length;){
      const count=Math.min(frame.length-offset,pcm.length-i)
      frame.set(pcm.subarray(i,i+count),offset)
      offset+=count
      i+=count
      if(offset===frame.length){
        send(frame)
        frame=new Int16Array(1600)
        offset=0
      }
    }
  }
}
