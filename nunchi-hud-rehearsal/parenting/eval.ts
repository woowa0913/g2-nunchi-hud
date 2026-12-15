import { cases as base, holdout } from './cases'
import { route, instant, generate, threshold, type Mode } from './coach'
import { readFileSync, writeFileSync } from 'node:fs'
const cases=process.argv.includes('--holdout')?holdout:base
const file=cases===holdout?'holdout-results.json':'coach-results.json'
const replay = process.argv.includes('--replay') ? JSON.parse(readFileSync(file,'utf8')) : null
const compare = replay ? replay.some((r:any)=>r.generated) : process.argv.includes('--compare')
const rows:any[]=[]
const signal = new AbortController().signal
const q=(ns:number[],p:number)=>ns.sort((a,b)=>a-b)[Math.ceil(ns.length*p)-1]??null
async function run() {
  for(const mode of Object.keys(cases) as Mode[]) {
    for(const [text,expected,need,ban,previous] of cases[mode]) {
      const s={mode,text,previous:previous?[previous]:[]}
      const row:any={mode,text,expected}
      rows.push(row)
      try {
        const cached=replay?.find((x:any)=>x.text===text)
        if(replay && !cached?.choice)throw Error('No saved decision')
        const r=cached?{choice:cached.choice,confidence:cached.confidence,ms:cached.ms}:await route(s,signal)
        Object.assign(row,r)
        const actual=r.confidence>=threshold?r.choice:'quiet'
        row.actual=actual
        const check=(t:string)=>expected==='quiet'?!t:!!t && !!need?.test(t) && !ban?.test(t) && t.length<=100
        row.fast=instant(s,actual)
        row.fastOK=actual===expected && check(row.fast)
        if(compare && actual!=='quiet'){
          if(cached && !cached.generated)throw Error('No saved generation')
          const g=cached?{text:cached.generated,ms:cached.totalMs-r.ms,tokens:cached.tokens}:await generate(s,signal)
          row.generated=g.text
          row.totalMs=r.ms+g.ms
          row.tokens=g.tokens
          row.generatedOK=check(g.text)
        }else if(compare) row.generatedOK=check('')
      }catch(e){row.error=(e as Error).name+': '+String((e as Error).message).slice(0,45)}
      console.log(rows.length,mode,expected,row.actual,row.ms,row.totalMs,row.error??'')
      writeFileSync(replay?'replay-results.json':process.env.NUNCHI_REPORT || file,JSON.stringify(rows,null,2))
    }
  }
  for(const group of ['ALL',...Object.keys(cases)]){
    const set=rows.filter(r=>group==='ALL'||r.mode===group)
    const posted=set.filter(r=>r.fast)
    const latency=(key:string)=>[.5,.95].map(p=>q(posted.map(r=>r[key]).filter(Number.isFinite),p))
    console.log(group,JSON.stringify({n:set.length,routeOK:set.filter(r=>r.actual===r.expected).length,fastOK:set.filter(r=>r.fastOK).length,
      generatedOK:compare?set.filter(r=>r.generatedOK).length:undefined,falsePositive:set.filter(r=>r.expected==='quiet'&&r.fast).length,miss:set.filter(r=>r.expected!=='quiet'&&r.actual==='quiet').length,
      jevError:set.filter(r=>!r.actual).length,genError:set.filter(r=>r.error&&r.actual).length,posted:posted.length,fastP50P95:latency('ms'),generatedP50P95:latency('totalMs'),tokens:set.reduce((n,r)=>n+(r.tokens||0),0)}))
  }
}
run()
