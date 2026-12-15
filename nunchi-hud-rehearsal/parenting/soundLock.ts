// Safari, the simulator and Chrome do not share browser storage. Hold one
// loopback socket for the entire audible run, including gaps between clips.
export function claimSound(signal:AbortSignal,lost:()=>void){
  signal.throwIfAborted()
  const ws=new WebSocket('ws://'+location.host+'/parenting/playback')
  return new Promise<void>((resolve,reject)=>{
    let owned=false
    const timeout=setTimeout(()=>{ws.close();reject(Error('재생 연결 시간 초과'))},5000)
    function drop(){
      clearTimeout(timeout)
      ws.close()
      reject(Error('재생 중지'))
    }
    signal.addEventListener('abort',drop,{once:true})
    ws.onmessage=e=>{
      if(e.data!=='ready'||signal.aborted)return
      clearTimeout(timeout)
      owned=true
      resolve()
    }
    ws.onclose=e=>{
      signal.removeEventListener('abort',drop)
      clearTimeout(timeout)
      if(owned&&!signal.aborted)lost()
      else reject(Error(e.code===4009?'다른 창에서 재생 중이에요. 먼저 그 창에서 멈춰 주세요.':'재생 연결이 끊겼어요.'))
    }
  })
}
