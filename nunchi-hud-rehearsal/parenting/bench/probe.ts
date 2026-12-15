import {challenge} from './challenge'
import {decide} from '../decide'
import {writeFileSync} from 'node:fs'
const out=[]
const file='bench/'+(process.argv[2]||'probe')+'.json'
for(const [name,lines,need,ban] of challenge){
 const start=performance.now()
 try{
 const r=await decide({mode:'PARENT',speaker:'child',text:lines.at(-1)!.slice(3),previous:lines.slice(0,-1)},new AbortController().signal,false)
 const ms=Math.round(performance.now()-start)
 const ok=need.length?need.every(p=>p.test(r.text))&&!ban.test(r.text)&&r.text.length<=80:!r.text
 out.push({name,ms,ok,choice:r.choice,text:r.text})
 console.log(name,ok,ms,r.choice,r.text)
 }catch(e){out.push({name,ok:false,error:String(e)})}
 writeFileSync(file,JSON.stringify(out,null,2))
}
console.log(out.filter(r=>r.ok).length,'/10')
writeFileSync('bench/'+(process.argv[2]||'probe')+'.json',JSON.stringify(out,null,2))
