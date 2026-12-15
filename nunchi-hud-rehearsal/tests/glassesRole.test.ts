import {expect,it} from 'vitest'
import {glassesRoles} from '../src/asr/glassesRole'
import {speakers} from '../parenting/speakers'

it('keeps wearer right even when the other person starts and one speaker ID spans both voices',()=>{
  const tags=glassesRoles()
  tags.push(16000,'other',1100)
  tags.push(16000,'self',80)
  tags.push(32000,'unknown',0)
  const rows=speakers().group([
    {speaker_id:'a',text:'안녕',start:0,end:1},
    {speaker_id:'a',text:'반가워',start:1,end:2}
  ],'안녕 반가워',false,true,tags)
  expect(rows.map(t=>t.who)).toEqual(['other','me'])
})
it('does not make up a wearer from silence, missing or mixed tags',()=>{
  const r=glassesRoles()
  r.push(1600,'self',0)
  r.push(1600,'unknown',300)
  expect(r.recent()).toBeUndefined()
  r.push(1600,'self',200)
  r.push(1600,'other',200)
  expect(r.recent()).toBeUndefined()
  r.push(8000,'self',200)
  expect(r.recent()).toBe('me')
  r.reset()
  expect(r.recent()).toBeUndefined()
})

import {createController} from '../src/hud/controller'
import {conversation} from '../src/hud/conversation'
import {decodeByRule} from '../src/services/nuanceEngine'

it.each(['WORK','LOVE'] as const)('keeps %s captions on SDK sides even when volume and model disagree',async mode=>{
  let calls=0
  const c=createController({render:()=>{},decode:async()=>{
    calls++
    return {...decodeByRule('그래',mode),source:'llm',speaker:'me'}
  }})
  c.state.mode=mode
  c.hear('제가','me')
  expect(conversation(c.state,'',0,'').turns.at(-1)?.who).toBe('me')
  await c.submit('제가 할게요',{glassesRole:'me',dbfs:-51,peakDbfs:-44,gapMs:null})
  await c.submit('언제 돼요?',{glassesRole:'other',dbfs:-10,peakDbfs:-5,gapMs:130})
  expect(calls).toBe(1)
  expect(c.state.history.map(t=>t.who)).toEqual(['me','other'])
})

it('keeps choices when the wearer starts speaking before the old reply arrives',async()=>{
  let finish!:()=>void
  const wait=new Promise<void>(resolve=>{finish=resolve})
  let calls=0
  const c=createController({render:()=>{},decode:async(t,mode)=>{
    if(++calls>1)await wait
    return decodeByRule(t,mode)
  }})
  const meta={dbfs:-28,peakDbfs:-18,gapMs:null,glassesRole:'other' as const}
  await c.submit('내일 볼까?',meta)
  const first=c.state.result
  const delayed=c.submit('언제 올래?',meta)
  c.hear('내가','me')
  finish()
  await delayed
  await c.submit('내가 갈게',{...meta,glassesRole:'me'})
  await c.submit('미확정',{...meta,glassesRole:undefined,transcriptOnly:true})
  expect(c.state.result).toBe(first)
  expect(calls).toBe(2)
})
