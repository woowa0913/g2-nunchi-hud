import { focus } from '../focus'
import {readFileSync,writeFileSync,existsSync,mkdirSync} from 'node:fs'
import {setTimeout as wait} from 'node:timers/promises'
import {decide} from '../decide'
import type {Turn} from '../speakers'
const [name='candidate',vad='0.22',depth='6',force='auto']=process.argv.slice(2)
const dir='bench/'+name
mkdirSync(dir,{recursive:true})
const queue=Array.from({length:10},(_,i)=>i+1)
async function worker(){
 while(queue.length){
  const i=queue.shift()!
  const file='bench/data-'+vad+'/'+i+'.json'
  for(let n=0;n<220&&!existsSync(file);n++)await wait(1000)
  if(!existsSync(file))throw Error('missing '+file)
  const {data}=JSON.parse(readFileSync(file,'utf8'))
  const history:string[]=[],out=[]
  for(const [j,event] of data.entries()){
   const rows:Turn[]=event.rows
   const target=focus(rows)
   for(const r of rows.slice(0,target))if(r.who!=='unsure')history.push((r.who==='me'?'부모 ':'아이 ')+r.text)
   const row=rows[target]
   if(row.who==='unsure')continue
   const previous=history.slice(-Number(depth))
   history.push((row.who==='me'?'부모 ':'아이 ')+row.text)
   for(const r of rows.slice(target+1))history.push('부모 '+r.text)
   if(row.who==='me')continue
   const start=performance.now()
   try{
    const r=await decide({mode:'PARENT',speaker:'child',previous,text:row.text},new AbortController().signal,force==='gpt')
    const ms=Math.round(performance.now()-start)
    const next=data.slice(j+1).find((d:any)=>d.rows.at(-1).who!=='unsure')
    const canceled=!!next&&event.at+ms>=next.at
    out.push({at:event.at,previous,mixed:target!==rows.length-1,input:row.text,...r,ms,asr:event.asr,total:event.asr+ms,canceled})
    console.log(i,row.text,r.choice,ms,canceled?'cancel':r.text.replaceAll('\n',' '))
   }catch(e){out.push({error:String(e)});console.log(i,String(e))}
  }
  writeFileSync(dir+'/'+i+'.json',JSON.stringify(out,null,2))
 }
}
await Promise.all([worker(),worker()])
