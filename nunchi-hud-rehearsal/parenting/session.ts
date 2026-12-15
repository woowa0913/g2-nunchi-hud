// A new utterance, pause or exit invalidates all callbacks from the previous turn.
export function createSession(){
  let running = false
  let current = new AbortController()
  current.abort()
  return {
    get running(){return running},
    start(){running=true},
    pause(){running=false; current.abort()},
    turn(){
      if(!running)return
      current.abort()
      current=new AbortController()
      return current.signal
    },
  }
}
