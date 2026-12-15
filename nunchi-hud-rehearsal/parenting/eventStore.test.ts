import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createEventStore, type EventSummary } from './eventStore'

vi.mock('./coach',()=>({token:()=>{throw Error('Unexpected key access')}}))
let tmp:string,root:string,dir:string,path:string
let store:ReturnType<typeof createEventStore>

const brushing:EventSummary={
  topic:'양치',situation:'놀이를 더 하려고 양치를 거절함',
  response:'부모가 공룡 노래를 불러 줌',reaction:'아이가 스스로 칫솔을 들고 이를 닦음',
}
beforeEach(()=>{
  tmp=mkdtempSync(join(tmpdir(),'nunchi-event-test-'))
  root=join(tmp,'private')
  dir=join(root,'PARENT')
  path=join(dir,'events.sqlite')
  store=createEventStore(root)
})
afterEach(()=>{
  store.close()
  vi.restoreAllMocks()
  rmSync(tmp,{recursive:true,force:true})
})

it('creates only on first accepted event and persists summaries in private storage',()=>{
  expect(store.list()).toEqual([])
  expect(store.lookup({mode:'PARENT',text:'양치',previous:[]})).toEqual([])
  store.clear()
  expect(existsSync(root)).toBe(false)
  const extended={...brushing,raw:'대화원문금지',scenarioId:'fixture-1234'}
  expect(store.add(extended)).toBe(true)
  for(const folder of [root,dir])expect(statSync(folder).mode&0o777).toBe(0o700)
  expect(statSync(path).mode&0o777).toBe(0o600)
  store.close()
  expect(readFileSync(path).includes('fixture-1234')).toBe(false)
  expect(readFileSync(path).includes('대화원문금지')).toBe(false)
  store=createEventStore(root)
  expect(store.list()).toEqual([{...brushing,id:1,at:expect.any(Number)}])
  const wiki=join(dir,'wiki.md')
  writeFileSync(wiki,'별도 기록')
  store.clear()
  expect(store.list()).toEqual([])
  expect(readFileSync(wiki,'utf8')).toBe('별도 기록')
})

it('rejects incomplete, excessive and identifying text before any storage',()=>{
  for(const text of ['','가','알 수 없음','미확인','아'.repeat(91),'아이가 “싫어”라고 말함',
    '아이가 "싫어"라고 말함','두 줄\n금지','줄 끝\n','메일 test@example.org',
    '연락 010-1234-5678','연락 010 1234 5678','연락 01012345678','https://example.org 주소',
    '사이트 example.com','이름\u0000금지']){
    expect(store.add({...brushing,reaction:text}),text).toBe(false)
  }
  expect(store.add({...brushing,topic:'가'.repeat(25)})).toBe(false)
  expect(store.add({...brushing,response:'없음'})).toBe(false)
  expect(store.add({...brushing,situation:'  '})).toBe(false)
  expect(existsSync(root)).toBe(false)
})

it('suppresses repeated summaries for five minutes without merging a different outcome',()=>{
  const clock=vi.spyOn(Date,'now').mockReturnValue(10000)
  expect(store.add(brushing)).toBe(true)
  expect(store.add({...brushing,topic:'양치 습관',response:'부모가 공룡 노래를 불러줌.',
    reaction:'아이가 스스로 칫솔을 들고 이를 닦았다'})).toBe(false)
  clock.mockReturnValue(320000)
  expect(store.add(brushing)).toBe(true)
  expect(store.add({...brushing,reaction:'아이가 스스로 칫솔을 들고 이를 닦지 않음'})).toBe(true)
  expect(store.list().map(e=>e.id)).toEqual([3,2,1])
  expect(store.list(1)).toHaveLength(1)
  expect(store.list(-1)).toEqual([])
})

it('uses topic matches, aliases and explicit references and returns at most two recent events',()=>{
  for(const song of ['공룡','사과','수박'])store.add({...brushing,response:song+' 노래를 같이 부름'})
  store.add({topic:'그네',situation:'그네를 더 타려고 함',response:'아빠가 양치 노래를 부름',reaction:'집으로 돌아감'})
  const find=(text:string,previous:string[]=[])=>store.lookup({mode:'PARENT',text,previous}).map(e=>e.id)
  expect(find('이 닦기 싫어')).toEqual([3,2])
  expect(find('저번처럼 해줘',['부모 양치하자'])).toEqual([3,2])
  expect(find('양치기 소년 이야기')).toEqual([])
  expect(find('그네는?',['부모 양치하자'])).toEqual([4])
})

it.each(['root','folder','file','journal'])('rejects a symlink at %s without touching its target',kind=>{
  const target=join(tmp,'outside')
  mkdirSync(target,{mode:0o700})
  if(kind!=='root')mkdirSync(root,{mode:0o700})
  if(kind==='file'||kind==='journal')mkdirSync(dir,{mode:0o700})
  const link={root,folder:dir,file:path,journal:path+'-journal'}[kind]!
  symlinkSync(target,link)
  expect(()=>store.add(brushing)).toThrow('Unsafe')
  expect(()=>store.list()).toThrow('Unsafe')
  expect(()=>store.clear()).toThrow('Unsafe')
  expect(existsSync(join(target,'events.sqlite'))).toBe(false)
})

it('looks up an earlier situation only when context connects it to the current concern',()=>{
  const previous=['부모 이제 어린이집 도착했네','아이 엄마 옆에 있을래']
  store.add({topic:'작별',situation:'등원할 때 엄마와 헤어지는 게 무서웠음',response:'같이 문까지 걸어감',reaction:'손을 흔들고 교실에 들어감'})
  store.add({topic:'양치',situation:'혼자서 하기 무서워함',response:'대신 양치를 해 줌',reaction:'거절함'})
  expect(store.lookup({mode:'PARENT',previous:['부모 이제 등원하자',...previous],text:'나 아직도 무서워'}).map(e=>e.id)).toEqual([1])
  expect(store.lookup({mode:'PARENT',previous:[],text:'나 아직도 무서워'})).toEqual([])
})
