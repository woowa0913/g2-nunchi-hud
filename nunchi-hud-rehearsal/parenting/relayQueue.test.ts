import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { relayQueue } from './relayQueue'

beforeEach(()=>vi.useFakeTimers({toFake:['performance','setTimeout','clearTimeout']}))
afterEach(()=>{vi.useRealTimers()})

function stalled(){
  const sent:number[]=[]
  const fail=vi.fn()
  const callbacks:Array<(err?:Error)=>void>=[]
  const stream=relayQueue((pcm,cb)=>{sent.push(pcm[0]);callbacks.push(cb)},fail)
  return {stream,fail,sent,release:(e?:Error)=>callbacks.shift()!(e)}
}

it('bounds the write window in ws during a 2.4 second stall and recovers in order',()=>{
  const {stream,fail,sent,release}=stalled()
  for(let i=0;i<24;i++){
    stream.push(Buffer.alloc(3200,i))
    vi.advanceTimersByTime(100)
  }
  expect(sent).toEqual([0,1,2,3])
  for(let i=0;i<24;i++)release()
  stream.push(Buffer.alloc(3200,24))
  release()
  expect(sent).toEqual(Array.from({length:25},(_,i)=>i))
  expect(vi.getTimerCount()).toBe(0)
  expect(fail).not.toHaveBeenCalled()
})

it('stops on the original deadline even without new audio and ignores late completions',()=>{
  const {stream,fail,sent,release}=stalled()
  stream.push(Buffer.alloc(3200))
  vi.advanceTimersByTime(100)
  stream.push(Buffer.alloc(3200,1))
  vi.advanceTimersByTime(3000)
  release()
  vi.advanceTimersByTime(500)
  expect(fail).toHaveBeenCalledWith('slow_connection')
  release()
  stream.push(Buffer.alloc(3200,2))
  expect(sent).toEqual([0,1])
  expect(fail).toHaveBeenCalledTimes(1)
})

it('discards queued audio on pause including late callbacks',()=>{
  const {stream,fail,sent,release}=stalled()
  for(let i=0;i<9;i++)stream.push(Buffer.alloc(3200,i))
  stream.close()
  release(Error('closed'))
  expect(vi.getTimerCount()).toBe(0)
  expect(sent).toEqual([0,1,2,3])
  expect(fail).not.toHaveBeenCalled()
})

it.each([[3200,100],[32000,10],[2,100]])('caps a burst of %i-byte frames at %i', (size,n)=>{
  const {stream,fail,sent}=stalled()
  for(let i=0;i<n;i++)stream.push(Buffer.alloc(size,i))
  expect(fail).not.toHaveBeenCalled()
  stream.push(Buffer.alloc(size))
  expect(fail).toHaveBeenCalledWith('slow_connection')
  expect(sent).toEqual([0,1,2,3])
  expect(vi.getTimerCount()).toBe(0)
})

it('distinguishes a broken write from congestion',()=>{
  const {stream,fail,release}=stalled()
  stream.push(Buffer.alloc(3200))
  release(Error('disconnected'))
  expect(fail).toHaveBeenCalledWith('connection')
  expect(vi.getTimerCount()).toBe(0)
})

it('sustains ten minutes of 100ms frames with slow write callbacks and periodic stalls',()=>{
  const sent:number[]=[]
  const fail=vi.fn()
  const stream=relayQueue((pcm,done)=>{
    const id=pcm.readUInt32LE()
    sent.push(id)
    // Simulate 175ms writes, plus 1.7s delays every 30s. Later completions
    // can arrive first. One outstanding write alone would fall behind.
    setTimeout(done,id%300===0?1700:175)
  },fail)
  for(let i=0;i<6000;i++){
    const pcm=Buffer.alloc(3200)
    pcm.writeUInt32LE(i)
    stream.push(pcm)
    vi.advanceTimersByTime(100)
  }
  vi.advanceTimersByTime(3500)
  expect(sent).toEqual(Array.from({length:6000},(_,i)=>i))
  expect(stream.stats()).toMatchObject({maxWriteMs:1700,completed:6000,pending:0,pendingBytes:0})
  expect(vi.getTimerCount()).toBe(0)
  expect(fail).not.toHaveBeenCalled()
})

it('times out a blocked socket exactly once even with continuing arrivals',()=>{
  const {stream,fail,sent}=stalled()
  for(let i=0;i<600;i++){
    stream.push(Buffer.alloc(3200,i))
    vi.advanceTimersByTime(100)
    if(i===33)expect(fail).not.toHaveBeenCalled()
    if(i===34)expect(fail).toHaveBeenCalledWith('slow_connection')
  }
  expect(sent).toEqual([0,1,2,3])
  expect(fail).toHaveBeenCalledTimes(1)
  expect(stream.stats().pending).toBe(0)
  expect(vi.getTimerCount()).toBe(0)
})

it('bounds latency when sustained network throughput is below the PCM stream rate',()=>{
  let freeAt=0,failedAt=0
  const fail=vi.fn(()=>{failedAt=performance.now()})
  const stream=relayQueue((_pcm,done)=>{
    // A genuinely serialized link that needs 150ms per 100ms frame.
    freeAt=Math.max(freeAt,performance.now())+150
    setTimeout(done,freeAt-performance.now())
  },fail)
  for(let i=0;i<600;i++){
    stream.push(Buffer.alloc(3200))
    vi.advanceTimersByTime(100)
  }
  expect(fail).toHaveBeenCalledTimes(1)
  expect(fail).toHaveBeenCalledWith('slow_connection')
  expect(failedAt).toBeLessThanOrEqual(11000)
  expect(stream.stats().pending).toBe(0)
  expect(vi.getTimerCount()).toBe(0)
})
