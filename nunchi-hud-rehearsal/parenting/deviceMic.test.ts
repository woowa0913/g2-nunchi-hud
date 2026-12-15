import {it,expect,vi} from 'vitest'
import {deviceStream,watchTranscript} from './deviceMic'
it('QR stream preserves both roles in a single segment, ignores stale events on exit',()=>{
  let ws:any
  class Socket {
    static OPEN=1
    readyState=1
    constructor(){ws=this}
    send=vi.fn()
    close=vi.fn()
  }
  vi.stubGlobal('WebSocket',Socket)
  vi.stubGlobal('location',{host:'test'})
  const onFinal=vi.fn(), paint=vi.fn()
  watchTranscript(paint)
  const stream=deviceStream({onFinal,onInterim:vi.fn(),onError:vi.fn(),onFatal:vi.fn(),onState:vi.fn()})
  try{
    stream.start()
    const emit=(type:string)=>ws.onmessage({data:JSON.stringify({type,segment_index:0,text:'알겠어 고마워',words:[
      {speaker_id:'a',text:'알겠어',start:0,end:0.5},{speaker_id:'a',text:'고마워',start:0.5,end:1}
    ]})})
    emit('ready')
    for(const role of ['other','self'])stream.push(new Int16Array(8000).fill(500),role)
    expect(ws.send).toHaveBeenCalledTimes(10)
    emit('partial_transcript')
    emit('diarized_transcript')
    expect(paint.mock.calls.at(-1)?.[0].map((r:any)=>r.who)).toEqual(['other','me'])
    expect(onFinal.mock.calls.map(([text,m])=>[text,m.glassesRole])).toEqual([['알겠어','other'],['고마워','me']])
    stream.stop()
    emit('partial_transcript')
    expect(paint).toHaveBeenLastCalledWith(null)
  }finally{stream.stop();vi.unstubAllGlobals()}
})
