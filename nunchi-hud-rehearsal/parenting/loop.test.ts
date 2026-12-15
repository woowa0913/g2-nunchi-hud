import { expect,it } from 'vitest'
import { readFileSync } from 'node:fs'
import { Trial,similarity,adviceCheck } from './loop'
import { dialogues, turnsByCase } from './dialogues'
it('checks WAV fixtures match the 16kHz 16-bit mono stream',()=>{
  expect(dialogues).toHaveLength(10)
  dialogues.forEach((_,i)=>{
    expect(turnsByCase[i]).toHaveLength(8)
    const wav=readFileSync(new URL('./neural/'+(i+1)+'.wav',import.meta.url))
    expect(wav.toString('ascii',0,4)).toBe('RIFF')
    expect(wav.readUInt16LE(20)).toBe(1)
    expect(wav.readUInt16LE(22)).toBe(1)
    expect(wav.readUInt32LE(24)).toBe(16000)
    expect(wav.readUInt16LE(34)).toBe(16)
    expect(wav.readUInt32LE(40)).toBe(wav.length-44)
  })
})
it('accepts punctuation and segmentation changes but fails swapped speakers and missing decisions',()=>{
  const t=new Trial(0)
  const choice=dialogues[0][3]
  const [parent,child,...rest]=turnsByCase[0]
  t.rows=[{who:'me',text:parent},{who:'other',text:child.slice(0,4)},{who:'other',text:child.slice(4)}]
  rest.forEach((text,i)=>t.rows.push({who:i%2?'other':'me',text}))
  expect(similarity('어 디야','어디야?')).toBe(1)
  expect(t.result().pass).toBe(false)
  t.decisions=[{who:'other',choice,text:'양치할 때 공룡도 데려가자.'}]
  expect(t.result().pass).toBe(true)
  t.rows.reverse()
  expect(t.result().pass).toBe(false)
})
it('silence is scored only if the child was actually processed',()=>{
  const t=new Trial(5)
  t.rows=turnsByCase[5].map((text,i)=>({who:i%2?'other':'me',text}))
  expect(t.result().pass).toBe(false)
  t.decisions=[{who:'other',choice:'quiet',text:''}]
  expect(t.result().pass).toBe(true)
  t.decisions.push({who:'other',choice:'fear',text:'test'})
  expect(t.result().pass).toBe(false)
})

it('flags a wrong coaching action even with a correct category and checks a later shift',()=>{
 expect(adviceCheck(1,['말하고 싶었던 거구나. 더 들어볼게.'])).toBe(false)
 expect(adviceCheck(1,['직접 해 볼래? 아빠가 기다릴게.'])).toBe(true)
 expect(adviceCheck(6,['더 타고 싶지. 오늘은 여기까지야.'])).toBe(false)
 expect(adviceCheck(6,['더 타고 싶지. 오늘은 여기까지야.','혼자 안 가. 같이 가자.'])).toBe(true)
})
