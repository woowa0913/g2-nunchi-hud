import { createRequire } from 'node:module'
import { closeSync, constants, lstatSync, mkdirSync, openSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { Scenario } from './coach'
import { searchWiki } from './wiki'


export type EventSummary={topic:string;situation:string;response:string;reaction:string}
export type RecordedEvent=EventSummary & {id:number;at:number}

const columns='id, at, topic, situation, response, reaction'
const recent='SELECT '+columns+' FROM events ORDER BY at DESC, id DESC'
const dedupMs=5*60_000

// The extractor must establish that the actions actually happened. This
// boundary only accepts compact, unquoted summaries, never additional fields.
function field(value:unknown,max:number){
  if(typeof value!=='string'||value.length>max||!value.match(/^[가-힣A-Za-z0-9 ,.?!]+$/u))return
  const text=value.trim().replace(/ +/g,' ')
  if(text.length<2||!/[가-힣]/.test(text)||/[A-Za-z가-힣0-9]\.[A-Za-z가-힣]/.test(text)||
    text.replace(/\D/g,'').length>=7||/[a-zA-Z0-9]{8,}/.test(text)||
    /^(?:없음|불명|미상|모름|미확인|알 수 없음|확인 불가|관찰되지 않음|기록 없음|정보 없음|해당 없음)[. ]*$/.test(text))return
  return text
}

function similar(a:string,b:string){
  const clean=(t:string)=>t.replace(/[ ,.?!]/g,'')
  const first=clean(a),second=clean(b)
  if(first===second)return true
  // Don't discard a different reaction such as "진정되지 않음".
  if(/않|거부|안 |못 |없/.test(a)!==/않|거부|안 |못 |없/.test(b))return false
  const pairs=(t:string)=>new Set(Array.from({length:t.length-1},(_,i)=>t.slice(i,i+2)))
  const x=pairs(first),y=pairs(second)
  const overlap=[...x].filter(p=>y.has(p)).length
  return 2*overlap>=0.8*(x.size+y.size)
}

function privatePath(path:string,directory:boolean){
  const info=lstatSync(path,{throwIfNoEntry:false})
  if(!info)return false
  if((directory?!info.isDirectory():!info.isFile()||info.nlink!==1)||
    (info.mode&0o077)!==0||info.uid!==process.getuid?.())throw Error('Unsafe parenting event path')
  return true
}

// Reuse the same whole-word matches, aliases and explicit follow-up rules
// as the wiki. Only the situation is relevant to selecting a past event.
function key(entry:Pick<EventSummary,'topic'|'situation'>){
  const korean=(v:string)=>v.replace(/[^가-힣]+/g,' ').trim()
  const topic=korean(entry.topic)
  const context=korean(entry.situation).padEnd(5,' ')
  return '생활 | '+topic+' | '+context
}

export function createEventStore(root=join(homedir(),'.nunchi-coach')){
  const dir=join(root,'PARENT')
  const path=join(dir,'events.sqlite')
  let db:import('node:sqlite').DatabaseSync|undefined

  function open(create:boolean){
    for(const folder of [root,dir]){
      if(!privatePath(folder,true)){
        if(!create)return
        mkdirSync(folder,{mode:0o700})
      }
    }
    for(const suffix of ['-journal','-wal','-shm'])privatePath(path+suffix,false)
    if(!privatePath(path,false)){
      if(!create)return
      closeSync(openSync(path,constants.O_CREAT|constants.O_EXCL|constants.O_WRONLY|constants.O_NOFOLLOW,0o600))
    }
    if(db)return db
    // Only the local memory path needs Node 22.13+. No SQLite in the app.
    const {DatabaseSync}=createRequire(import.meta.url)('node:sqlite') as typeof import('node:sqlite')
    const handle=new DatabaseSync(path)
    try{
      handle.exec('PRAGMA trusted_schema=OFF; PRAGMA secure_delete=ON;')
      if(create)handle.exec(`CREATE TABLE IF NOT EXISTS events (
        id INTEGER PRIMARY KEY, at INTEGER NOT NULL, topic TEXT NOT NULL,
        situation TEXT NOT NULL, response TEXT NOT NULL, reaction TEXT NOT NULL
      ) STRICT;
      CREATE INDEX IF NOT EXISTS event_time ON events(at DESC,id DESC)`)
      db=handle
      return db
    }catch(e){handle.close();throw e}
  }

  return {
    add(entry:EventSummary):boolean{
      const topic=field(entry?.topic,24),situation=field(entry?.situation,90)
      const response=field(entry?.response,90),reaction=field(entry?.reaction,90)
      if(!topic||!situation||!response||!reaction)return false
      const handle=open(true)!
      const at=Date.now()
      handle.exec('BEGIN IMMEDIATE')
      try{
        const prior=handle.prepare(recent+' LIMIT 1').get() as RecordedEvent|undefined
        const duplicate=prior&&at-prior.at>=0&&at-prior.at<=dedupMs&&
          similar(situation,prior.situation)&&similar(response,prior.response)&&similar(reaction,prior.reaction)
        if(!duplicate)handle.prepare(
          'INSERT INTO events (at,topic,situation,response,reaction) VALUES (?,?,?,?,?)'
        ).run(at,topic,situation,response,reaction)
        handle.exec('COMMIT')
        return !duplicate
      }catch(e){handle.exec('ROLLBACK');throw e}
    },
    list(limit=40):RecordedEvent[]{
      if(!Number.isSafeInteger(limit)||limit<=0)return []
      return (open(false)?.prepare(recent+' LIMIT ?').all(limit)??[]) as RecordedEvent[]
    },
    lookup(s:Scenario):RecordedEvent[]{
      if(s.mode!=='PARENT'||!s.text.trim())return []
      const handle=open(false)
      if(!handle)return []
      // Rank situations together. A weak older context should not win
      // simply because records were matched individually in reverse order.
      const events=handle.prepare('SELECT id, topic, situation FROM events ORDER BY at DESC, id DESC').all() as
        Pick<RecordedEvent,'id'|'topic'|'situation'>[]
      const candidates=events.map(e=>({id:e.id,line:key(e)}))
      const keys=new Set(searchWiki(candidates.map(e=>e.line),s))
      const ids=candidates.filter(e=>keys.has(e.line)).slice(0,2).map(e=>e.id)
      if(!ids.length)return []
      return handle.prepare('SELECT '+columns+' FROM events WHERE id IN (?,?) ORDER BY at DESC, id DESC')
        .all(ids[0],ids[1]??null) as RecordedEvent[]
    },
    clear(){open(false)?.exec('DELETE FROM events')},
    close(){db?.close();db=undefined},
  }
}
