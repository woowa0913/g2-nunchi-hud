import {expect,it} from 'vitest'
import {earlyCue,sameCue,distress,stillPresent,cueEnd} from './earlyCue'
import {continueChildCheck} from './focus'
const child={who:'other' as const,id:'speaker_1',text:'나 무서워.'}
it('only starts one Jev check after a stable child sentence',()=>{
  const gate=earlyCue()
  expect(gate.observe([child],0)).toBeUndefined()
  expect(gate.observe([child],80)).toBeUndefined()
  expect(gate.observe([child],200)).toEqual(child)
  expect(gate.observe([child],500)).toBeUndefined()
  expect(sameCue(child,{...child,text:'나 무서워!'})).toBe(true)
  expect(sameCue(child,{...child,text:'나 무서워하지 않아.'})).toBe(false)
  gate.reset()
  expect(gate.observe([child],700)).toBeUndefined()
})
it('ignores uncertain voice, parent, role play, corrections and unresolved fragments',()=>{
  for(const text of ['안 무서워.','나 무서워?','나 무서워-','난 괴물 놀이야. 나 무서워!','진짜 무서워하지 않아.'])
    expect(distress({...child,text})).toBe(false)
  expect(distress({...child,who:'me'})).toBe(false)
  expect(distress({...child,id:undefined})).toBe(false)
  const gate=earlyCue()
  gate.observe([child],0)
  gate.observe([{...child,text:'안 무서워.'}],150)
  expect(gate.observe([child],400)).toBeUndefined()
})
it('keeps a stable child sentence as Scribe corrects the boundary of a brief adult reply',()=>{
  const me={who:'me' as const,id:'speaker_0',text:'아, 저거 커튼이야.'}
  const gate=earlyCue()
  expect(gate.observe([child],13620)).toBeUndefined()
  const cue=gate.observe([child],13850)!
  for(const text of ['나 무서워.','나 무서워. 아.','나 무서워. 아,','나 무서워. 아, 저거 컷-']){
    expect(stillPresent(cue,[{...child,text}])).toBe(true)
  }
  expect(stillPresent(cue,[child,me])).toBe(true)
  expect(stillPresent(cue,[child,{...me,text:'응, 여기 있을게.'}])).toBe(false)
  for(const text of ['나 무서워하지 않아.','나 무서워. 아, 아니야.','나 무서워. 아, 괜찮아.','나 안 무서워.','나 무서워. 아, 장난이야.']){
    expect(stillPresent(cue,[{...child,text}])).toBe(false)
  }
  expect(stillPresent(cue,[])).toBe(false)
  expect(stillPresent(cue,[{...child,id:'speaker_2'}])).toBe(false)
})
it('does not replace a child request with a short acknowledgement, but respects a real response',()=>{
  const parent=(text:string)=>({who:'me' as const,text})
  for(const text of ['응?','아.','바람 불어서 그래.','저거 커튼이야.'])
    expect(continueChildCheck(child,parent(text),560)).toBe(true)
  expect(continueChildCheck({...child,text:'내가 할 거야. 손 떼.'},parent('혼자 하려고?'),180)).toBe(true)
  for(const text of ['응. 옆에 있을게.','미안. 같이 가자.','불 켜 줄까?','불 켜 줄까? 같이 해 보자.','새 책 읽어 줄게.'])
    expect(continueChildCheck(child,parent(text),120)).toBe(false)
  expect(continueChildCheck(child,parent('아.'),1810)).toBe(false)
  expect(continueChildCheck(child,{...child,text:'아.'},180)).toBe(false)
})
it('times an early cue from its last confirmed word, including continued speech',()=>{
  const words=[
    {speaker_id:'speaker_0',text:'자',end:.9},
    {speaker_id:'speaker_1',text:'나',end:1},
    {speaker_id:'speaker_1',text:'무서워.',end:1.4},
    {speaker_id:'speaker_1',text:'불 켜줘.',end:2.5},
    {speaker_id:'speaker_0',text:'그래',end:3.2}]
  expect(cueEnd(child,words)).toBe(1.4)
  expect(cueEnd({...child,text:'나는 안 무서워.'},words)).toBeUndefined()
})
