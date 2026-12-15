import { expect,it } from 'vitest'
import { speakers } from './speakers'
const word=(text:string,speaker_id:string|null)=>({text,speaker_id})
it('separates two voices in one segment and respects first speaker correction',()=>{
  const model=speakers()
  const batch=[word('이제','a'),word(' ',null),word('가자','a'),word('싫어','b')]
  expect(model.group(batch,'',false,true).map(t=>[t.who,t.text])).toEqual([['me','이제 가자'],['other','싫어']])
  expect(model.role('b',true)).toBe('me')
  expect(model.group([word('또','a')],'',false,true)[0].who).toBe('me')
})
it('keeps unresolved and third voices out of child context, and handles merged identities',()=>{
  const model=speakers()
  expect(model.group([word('음',null)],'',false,true)[0].who).toBe('unsure')
  model.group([word('말','draft')],'',false,false)
  const rows=model.group(['a','b','c'].map(id=>word('말',id)),'',false,true)
  expect(rows.map(t=>t.who)).toEqual(['me','other','unsure'])
  model.merge('c','b')
  model.merge('b','a')
  expect(model.role('c',false)).toBe('me')
})
it('does not lose a fragment between two words with the same ID',()=>{
  const model=speakers()
  const rows=model.group([word('나','a'),word('더',null),word('놀래','a')],'',false,true)
  expect(rows).toEqual([{who:'me',text:'나 더 놀래',id:'a'}])
  expect(model.count).toBe(1)
})
