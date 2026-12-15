import {readFileSync} from 'node:fs'
import {pacing} from '../pacing'
import {dialogues} from '../dialogues'
// Screen for relevant action, not merely a correct topic. No scripts reach the coach.
const checks=[/양치.*데려|공룡.*양치/,/직접|혼자/,/차례|다음엔/,/옆|불 켜/,/쉬|쉴|속상/,null,/여기까지|혼자 안 가/,/고르|골라|걸칠/,/돌려|먼저 쓰/,null]
for(const name of process.argv.slice(2)){
 const times:number[]=[]
 let pass=0,quiet=0,cut=0,generated=0,lost=0
 for(const [i,[title,,,expected]] of dialogues.entries()){
  const results=JSON.parse(readFileSync('bench/'+name+'/'+(i+1)+'.json','utf8'))
  if(!results.length||results.some((r:any)=>r.error))throw Error(title+' missing results')
  const pace=pacing()
  let first:any,prior='',since=0
  for(const r of results){
   if(r.gptMs){generated++;if(r.canceled)lost++}
   if(r.canceled)continue
   const now=r.at+r.ms
   if(!['before','fast','gpt'].includes(name)&&pace(now,r.text,r.resolved).action!=='show')continue
   if(!r.text||prior===r.text)continue
   if(prior&&now-since<Math.max(4400,Math.min(8000,prior.length*120)))cut++
   prior=r.text;since=now
   first??=r
  }
  const good=checks[i]?first?.choice===expected&&checks[i]?.test(first.text)&&first.text.length<=80:!first
  if(good){
   pass++
   if(!first)quiet++
   else if(!first.mixed)times.push(first.total)
  }
  console.log(title,good?'✓':'×',first?.mixed?'mixed':first?.total??'-')
 }
 times.sort((a,b)=>a-b)
 console.log({name,pass,quiet,cut,generated,lost,times,within:times.filter(t=>t<=1500).length})
}
