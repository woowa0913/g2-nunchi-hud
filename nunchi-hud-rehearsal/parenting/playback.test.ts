import {it,expect,vi,afterEach} from 'vitest'
import {ClipPlayer,frameCursor} from './playback'
import {fixturePrefix} from './recovery'

afterEach(()=>vi.unstubAllGlobals())

it('emits exact PCM once, including the final partial frame after a delayed timer',()=>{
  const raw=Int16Array.from({length:4971},(_,i)=>i)
  const sent:number[]=[]
  const pump=frameCursor(raw,pcm=>sent.push(...pcm))
  for(const t of [0,.03,.1,.1,.11,.30,.21,.45,.55])pump(t)
  expect(sent).toEqual([...raw])
})

it('disconnects and stops errored playback before another source starts',async()=>{
  vi.stubGlobal('window',globalThis)
  const output={connect:vi.fn(),disconnect:vi.fn(),gain:{value:1}}
  const sources:any[]=[]
  const ctx={
    currentTime:0,createBuffer:()=>({copyToChannel:()=>{},duration:1}),
    createGain:()=>output,
    createBufferSource:()=>{
      const node={connect:vi.fn(),disconnect:vi.fn(),stop:vi.fn(),start:vi.fn()}
      sources.push(node)
      return node
    }, close:vi.fn()
  } as any
  const player=new ClipPlayer(ctx)
  const pcm=new Int16Array(16000)
  const a=player.play(pcm,()=>{throw Error('network')})
  expect(()=>player.play(pcm,()=>{})).toThrow()
  const stale=sources[0].onended
  ctx.currentTime=0.15
  await expect(a).rejects.toThrow('network')
  expect(sources[0].disconnect).toHaveBeenCalledOnce()
  expect(sources[0].stop).toHaveBeenCalledOnce()
  const b=player.play(pcm,()=>{})
  stale()
  expect(sources[1].stop).not.toHaveBeenCalled()
  player.stop()
  await expect(b).rejects.toThrow('재생 중지')
  expect(sources[1].stop).toHaveBeenCalledOnce()
  expect(ctx.close).toHaveBeenCalledOnce()
})
it('retries only once and never reuses a long conversation as an opening',()=>{
  const prefix=fixturePrefix()
  prefix.append(new Int16Array([1,2]))
  expect(prefix.take()?.map(v=>Array.from(v))).toEqual([[1,2]])
  expect(prefix.take()).toBeUndefined()
  const late=fixturePrefix()
  for(let i=0;i<61;i++)late.append(new Int16Array(1600))
  expect(late.take()).toBeUndefined()
})
