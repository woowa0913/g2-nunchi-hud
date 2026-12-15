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

import {createController,type ControllerDeps} from '../src/hud/controller'
import type {SpeakerDecision} from '../src/hud/speaker'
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

const tagged=(glassesRole:'me'|'other')=>({dbfs:-30,peakDbfs:-20,gapMs:null,glassesRole})
function talk(decode:ControllerDeps['decode']) {
  const decisions:SpeakerDecision[]=[]
  const c=createController({render:()=>{},decode,onSpeaker:d=>decisions.push(d)})
  c.enter('WORK',false)
  return {c,last:()=>decisions.at(-1)}
}

it('marks the reply the wearer reads aloud, also when the caption is transcript only',async()=>{
  for(const over of [{},{transcriptOnly:true}]) {
    const {c,last}=talk(async(t,mode)=>decodeByRule(t,mode))
    await c.submit('한번 생각해 볼게요',tagged('other'))
    const reply=c.state.result!.replies[1]
    c.hear(reply.slice(0,3),'me')
    await c.submit(reply,{...tagged('me'),...over})
    expect(last()).toEqual({speaker:'me',by:'reply',replyIndex:1})
    expect(c.state.selected).toBe(1)
    await c.submit('저는 전혀 다른 얘기를 해요',{...tagged('me'),...over})
    expect(last()).toEqual({speaker:'me',by:'glasses'})
  }
})

it('marks a quick reply read after the refined answer replaced it, until a new conversation starts',async()=>{
  const replies=(...items:string[])=>({...decodeByRule('한번 생각해 볼게요','WORK'),replies:items,suggestion:undefined})
  const quick=replies('지금 바로 확인할게요','언제까지 필요하세요','먼저 초안 드릴게요')
  const {c,last}=talk(async(_t,_m,_c,extra)=>{
    extra!.onEarly!(quick)
    return replies('어떤 점이 걸리세요','자료를 보완하겠습니다','다음 주에 다시 볼까요')
  })
  await c.submit('한번 생각해 볼게요',tagged('other'))
  c.hear('언제까지','me')
  await c.submit('언제까지 필요하세요',tagged('me'))
  expect(last()).toEqual({speaker:'me',by:'reply',replyIndex:1,quick:true})
  expect(c.state.result).toBe(quick)
  await c.submit('한번 생각해 볼게요',tagged('other'))
  c.newConversation()
  await c.submit('언제까지 필요하세요',tagged('me'))
  expect(last()).toEqual({speaker:'me',by:'glasses'})
})

it('does not mark a reply the other person repeats or an untagged caption matches',async()=>{
  const {c,last}=talk(async(t,mode)=>decodeByRule(t,mode))
  await c.submit('한번 생각해 볼게요',tagged('other'))
  await c.submit(c.state.result!.replies[0],tagged('other'))
  expect(last()).toEqual({speaker:'other',by:'glasses'})
  expect(c.state.selected).toBe(-1)
  await c.submit(c.state.result!.replies[0],{...tagged('me'),glassesRole:undefined,transcriptOnly:true})
  expect(c.state).toMatchObject({heardWho:'unsure',selected:-1})
})
