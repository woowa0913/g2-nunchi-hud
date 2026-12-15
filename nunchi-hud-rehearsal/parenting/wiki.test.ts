import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createWiki, searchWiki } from './wiki'
import type { Scenario } from './coach'

vi.mock('./coach',()=>({token:()=> 'test'}))
const example:Scenario={mode:'PARENT',speaker:'parent',text:'양치할 때 노래를 부르면 잘 하더라',previous:[]}
const fact='도움 | 양치 | 노래와 함께 이를 잘 닦음'
const response=(text:string)=>Response.json({output:[{content:[{type:'output_text',text}]}]})
let root:string
beforeEach(async()=>{root=await mkdtemp(join(tmpdir(),'parenting-wiki-'))})
afterEach(async()=>{vi.unstubAllGlobals();await rm(root,{recursive:true,force:true})})

it('stores compact facts privately, replaces the same topic and excludes unrelated facts',async()=>{
  const request=vi.fn().mockResolvedValueOnce(response(fact))
  vi.stubGlobal('fetch',request)
  const wiki=createWiki(root)
  wiki.enqueue(example)
  await vi.waitFor(async()=>expect(await wiki.lookup(example)).toEqual([fact]))
  expect(JSON.parse(request.mock.calls[0][1].body).store).toBe(false)
  expect(JSON.parse(JSON.parse(request.mock.calls[0][1].body).input).speaker).toBe('parent')
  expect(await wiki.list()).toEqual([fact])
  const revised='도움 | 양치 | 콧노래를 부르며 이를 닦음'
  request.mockResolvedValueOnce(response(revised))
  wiki.enqueue({...example,text:'양치할 때는 콧노래가 좋아'})
  await vi.waitFor(async()=>expect(await wiki.lookup(example)).toEqual([revised]))
  const file=join(root,'PARENT','wiki.md')
  expect((await stat(file)).mode&0o777).toBe(0o600)
  expect(await readFile(file,'utf8')).not.toContain(example.text)
  expect(await wiki.lookup({...example,text:'그네 더 탈래'})).toEqual([])
  await wiki.clear()
  expect(await wiki.lookup(example)).toEqual([])
})
it('clear cancels the in-flight response and skips queued extracts',async()=>{
  let release!:(r:Response)=>void
  const request=vi.fn().mockImplementation(()=>new Promise<Response>(resolve=>{release=resolve}))
  vi.stubGlobal('fetch',request)
  const wiki=createWiki(root)
  wiki.enqueue(example)
  wiki.enqueue(example)
  await vi.waitFor(()=>expect(request).toHaveBeenCalledTimes(1))
  const deleting=wiki.clear()
  expect(request.mock.calls[0][1].signal.aborted).toBe(true)
  release(response(fact))
  await deleting
  expect(request).toHaveBeenCalledTimes(1)
  expect(await wiki.lookup(example)).toEqual([])
})

const swing='선호 | 그네 | 천천히 타는 걸 좋아함'
const shoes='성장 | 신발 | 혼자서 운동화를 신기 시작함'
const tune='선호 | 공룡 노래 | 양치할 때 공룡 노래를 좋아함'
const routine='생활 | 양치 | 잠들기 전에 이를 닦음'
const memories=[swing,shoes,routine,tune,fact,fact,'도움 | 손 씻기 | 비누 노래를 부르면 손을 잘 씻음']
const find=(text:string,previous:string[]=[])=>searchWiki(memories,{...example,text,previous})

it.each(['양치기 소년 이야기 들려줘','같이 노래 부르자','나그네 이야기 해 줘','엄마랑 혼자서 잘 할래','오늘은 외출할 때 뭐 신어?','이빨 아파'])('rejects weak lexical cues %s',text=>{
  expect(find(text)).toEqual([])
})

it.each(['양치하기가 싫어','이 닦기 싫어','이를 닦으라고?','양치질은 싫단 말이야'])('recognizes the same routine %s',text=>{
  const hits=find(text)
  expect(hits[0]).toBe(fact)
  expect(hits).toContain(tune)
  expect(hits).toHaveLength(3)
})
it('prefers the latest subject and does not reuse a different conversation',()=>{
  expect(find('그네는 어떻게 할까?', ['부모 양치하자'])).toEqual([swing])
  expect(find('지난번처럼 해 줘', ['부모 양치하자'])).toContain(fact)
  expect(find('저번처럼 블록을 쌓자', ['부모 양치하자'])).toEqual([])
  expect(find('그때처럼 해 줘', ['부모 양치하자','아이 블록 더 할래'])).toEqual([])
  expect(find('싫어', ['부모 양치하자'])).toEqual([])
})

it('retains a directly named toy preference without matching every toy with that name fragment',()=>{
  const toy='선호 | 인형 | 잘 때 인형을 옆에 두고 싶어함'
  const teddy='선호 | 곰돌이 인형 | 유치원에 곰돌이를 데려가는 것을 좋아함'
  expect(searchWiki([toy,teddy],{...example,text:'인형이랑 같이 자고 싶어'})).toEqual([toy])
  expect(searchWiki([toy,teddy],{...example,text:'곰돌이는 어디 있어?'})).toEqual([teddy])
})

it('requires an activity plus a shared concern before considering earlier turns',()=>{
  const meeting='도움 | 교실 적응 | 낯선 반에서 만들기를 할 때 옆 자리 친구와 재료를 나누며 익숙해짐'
  const unrelated='도움 | 함께 만들기 | 공작 도구를 번갈아 쓰는 순서를 정함'
  const previous=['부모 오늘 공작 수업은 여기야','아이 여긴 모르는 친구뿐이야','부모 먼저 인사할까']
  const query=(text:string,history=previous)=>searchWiki([meeting,unrelated],{...example,text,previous:history})
  expect(query('잠깐 앉아 있어도 괜찮을까?')).toEqual([meeting])
  expect(query('잠깐 앉아 있어도 괜찮을까?',previous.slice(1))).toEqual([])
  expect(query('싫어')).toEqual([])
  expect(query('미끄럼틀을 타면 안 돼?')).toEqual([])
})
it('does not assume a rejected method or a sibling preference still applies',()=>{
  const sibling='선호 | 동생의 양치 | 동생은 아기 상어 노래를 좋아함'
  expect(searchWiki([sibling],{...example,text:'양치하자'})).toEqual([])
  expect(find('양치는 할 거야',['아이 그 방법은 싫어'])).toEqual([])
  expect(find('양치할 때 그거 말고 다른 걸로 해줘')).toEqual([])
  expect(find('양치할 때 지난번처럼 노래 불러 줘')).toContain(fact)
})
it('does not guess between equally plausible older contexts',()=>{
  const notes=['도움 | 적응 | 등원할 때 혼자 문을 열어 보도록 기다림',
    '생활 | 인사 | 유치원 앞에서는 스스로 인사를 건넴']
  expect(searchWiki(notes,{...example,text:'내가 직접 해도 괜찮아?',previous:['부모 이제 등원하자']})).toEqual([])
})
