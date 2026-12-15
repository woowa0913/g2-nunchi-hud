// Synthetic test with real calls. Never read or change the family's wiki.
import { mkdtemp,rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createWiki } from './wiki'
import { decide } from './decide'
import { strict as assert } from 'node:assert'

const tmp=await mkdtemp(join(tmpdir(),'parenting-check-'))
try{
  const wiki=createWiki(tmp)
  const ask=(text:string,speaker:'parent'|'child'='child')=>decide({mode:'PARENT',previous:[],speaker,text},new AbortController().signal,false,wiki)
  const remembered=await ask('아이는 양치할 때 공룡 노래를 틀면 잘 따라와요','parent')
  console.log('observe',remembered)
  assert(remembered.queued&&!remembered.text)
  for(let i=0;i<60&&!(await wiki.list()).length;i++)await new Promise(r=>setTimeout(r,250))
  console.log(await wiki.list())
  assert((await wiki.list()).length)
  const plain=await ask('아빠가 하지 마. 지퍼는 내가 혼자 잠글 거야.')
  console.log('immediate',plain)
  assert(!plain.search&&plain.text)
  const personalized=await ask('양치하기 싫어. 지난번에 양치할 때 잘 됐던 그 방법으로 해 줘.')
  console.log('personalized',personalized)
  assert(personalized.count&&/노래|공룡/.test(personalized.text))
  await wiki.clear()
  assert(!(await wiki.list()).length)
}finally{await rm(tmp,{force:true,recursive:true})}
