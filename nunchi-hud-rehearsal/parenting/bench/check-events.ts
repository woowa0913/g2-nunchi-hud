// Explicit, metered integration check only. Never load the user's default store.
import {mkdtemp,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createParentMemory} from '../parentMemory'
import {decide} from '../decide'

const root=await mkdtemp(join(tmpdir(),'nn-synthetic-events-'))
const memory=createParentMemory(root)
const run=(previous:string[],text:string)=>decide({mode:'PARENT',speaker:'child',previous,text},AbortSignal.timeout(20000),false,memory)
try {
  const everyday=await run(['아이 저기 오리 있다','부모 몇 마리야'],'연못에 두 마리 있어.')
  await memory.drain()
  const before=await memory.list()
  console.log('ordinary', {queued:everyday.eventQueued,stored:before.events.length})
  const decision=await run(['아이 운동화 뒤축이 자꾸 접혀서 못 신겠어. 혼자 해 볼래.','부모 그럼 아빠는 여기서 기다릴게. 손가락으로 뒤축을 펴 볼래?'],'됐다! 손가락을 뒤에 넣었더니 이번에는 혼자 신었어.')
  console.log('decision',{choice:decision.choice,queued:decision.eventQueued})
  await memory.drain()
  const saved=await memory.list()
  console.log('saved',saved.events.map(({topic,situation,response,reaction})=>({topic,situation,response,reaction})))
  const follow=await run([], '운동화 뒤축이 또 접혀서 못 신겠어. 지난번에는 어떻게 했었지?')
  console.log('follow',{search:follow.search,count:follow.count,text:follow.text})
  if(everyday.eventQueued||before.events.length||!decision.eventQueued||saved.events.length!==1||
    saved.failures||!follow.search||follow.count!==1||!follow.text.includes('손가락'))process.exitCode=1
} catch {
  console.error('Synthetic event check failed')
  process.exitCode=1
} finally {
  try{memory.close()}finally{await rm(root,{recursive:true,force:true})}
}
