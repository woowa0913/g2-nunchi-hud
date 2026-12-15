import { expect,it } from 'vitest'
import { frames } from './stream'
it('G2와 브라우저의 서로 다른 길이 입력을 100ms씩 순서대로 묶고 무음도 보낸다',()=>{
  const out:Int16Array[]=[]
  const push=frames(p=>out.push(p))
  const raw=Int16Array.from({length:4800},(_,i)=>i<3200?i:0)
  for(let i=0;i<raw.length;i+=128)push(raw.slice(i,i+128))
  expect(out.map(p=>p.length)).toEqual([1600,1600,1600])
  expect(out.flatMap(p=>Array.from(p))).toEqual(Array.from(raw))
})
