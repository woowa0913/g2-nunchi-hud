import {expect,it} from 'vitest'
import {captions} from './steady'

it('locks interim position across speaker revisions and keeps both committed voices',()=>{
  const c=captions()
  const child={who:'other' as const,text:'내가 할래'}
  const me={who:'me' as const,text:'그래'}
  c.finalize([child])
  c.draft('그래',[me])
  c.draft('그래 혼자',[child])
  c.draft('그',[child])
  expect(c.rows()).toEqual([child,{...me,text:'그래 혼자'}])
  c.finalize([me])
  expect(c.rows()).toEqual([child,me])
  c.draft('응',[{who:'unsure',text:'응'}])
  expect(c.rows()).toEqual([child,me])
  c.reset()
  expect(c.rows()).toEqual([])
})
it('advances long text in chunks and keeps the start stable between updates',()=>{
  const c=captions()
  const row={who:'me' as const,text:'가'.repeat(23)}
  c.draft(row.text,[row])
  const first=c.rows()[0].text
  expect(c.rows()).toHaveLength(2)
  expect(c.rows().map(r=>r.text).join('')).toBe(row.text)
  expect(c.rows()[1].text.length).toBeGreaterThanOrEqual(3)
  c.draft(row.text+'나다',[row])
  expect(c.rows()[0].text).toBe(first)
  expect(c.rows().map(r=>r.text).join('')).toBe(row.text+'나다')
})
it('shows both speakers before finalization when one streaming segment contains a dialogue',()=>{
  const c=captions()
  const a={who:'me' as const,text:'같이 갈까?'}
  const b={who:'other' as const,text:'더 놀래'}
  c.draft(a.text,[a])
  c.draft(a.text+' '+b.text,[a,b])
  expect(c.rows()).toEqual([a,b])
  c.finalize([a,b])
  expect(c.rows()).toEqual([a,b])
})
it('keeps chronological order, including when the child speaks last or twice in a row',()=>{
  const c=captions()
  const a={who:'me' as const,text:'같이 갈까?'}
  const b={who:'other' as const,text:'더 놀래'}
  const d={who:'other' as const,text:'한 번만'}
  c.finalize([a])
  c.draft(b.text,[b])
  expect(c.rows()).toEqual([a,b])
  c.finalize([b])
  expect(c.rows()).toEqual([a,b])
  c.draft(d.text,[d])
  expect(c.rows()).toEqual([a,{...b,text:'더 놀래 한 번만'}])
  c.finalize([d])
  expect(c.rows()).toEqual([a,{...b,text:'더 놀래 한 번만'}])
  c.draft(b.text+' '+a.text,[b,a])
  expect(c.rows()).toEqual([{...b,text:'더 놀래 한 번만 더 놀래'},a])
  c.finalize([b,a])
  expect(c.rows()).toEqual([{...b,text:'더 놀래 한 번만 더 놀래'},a])
})
import {readable} from './steady'
import {pacing} from './pacing'
import {focus} from './focus'
it('does not evict the top line during rapid short replies and catches up without new events',()=>{
 const show=readable()
 const a={who:'me' as const,text:'기다릴게'}
 const b={who:'other' as const,text:'진짜?'}
 const c={...a,text:'응'}
 expect(show([a,b],100).rows).toEqual([a,b])
 expect(show([b,c],500)).toEqual({rows:[a,b],wait:1200})
 expect(show([b,c],1700).rows).toEqual([b,c])
})
it('protects reading time even on resolution and permits a later repeat',()=>{
 const show=pacing()
 expect(show(0,'조언').action).toBe('show')
 expect(show(1000,'다음').action).toBe('hold')
 expect(show(1500,'',true).duration).toBe(2900)
 expect(show(4500,'조언').action).toBe('show')
 expect(show(9000,'다음').action).toBe('show')
})
it('keeps the child cue through a brief response but respects reassurance',()=>{
 const child={who:'other' as const,text:'나 무서워'}
 expect(focus([child,{who:'me',text:'저건 커튼이야'}])).toBe(0)
 expect(focus([child,{who:'me',text:'여기 있을게'}])).toBe(1)
})
import {captionRows,drawCaptions,parentX} from './captionLayout'
it('does not split a short Korean suffix or a line that fits the measured width',()=>{
 const c=captions(s=>s.replace(/ /g,'').length*18)
 c.finalize([{who:'other',text:'아빠 아기 공룡도 얼른 같이 데리고 가서 안아 주'}])
 c.draft('세요.',[{who:'other',text:'세요.'}])
 expect(c.rows()).toEqual([{who:'other',text:'아빠 아기 공룡도 얼른 같이 데리고 가서 안아 주세요.'}])
})
it('anchors parents and draws a single outline for two child lines',()=>{
 const calls:number[]=[],strokes:number[]=[]
 const fake=new Proxy({fillText:(_s:string,x:number)=>calls.push(x),stroke:()=>strokes.push(1),measureText:(s:string)=>({width:s.length*19})} as any,{get:(o,k)=>o[k]||(()=>{})})
 for(const text of ['그래','그래. 우리 이제 가자'])drawCaptions(fake,[{who:'me',text}],true)
 expect(calls).toEqual([parentX,parentX])
 drawCaptions(fake,[{who:'other',text:'진짜'},{who:'other',text:'그런 거야?'}],false)
 expect(strokes).toHaveLength(1)
})
it('keeps the break when a new final syllable arrives',()=>{
 const width=(s:string)=>s.replace(/ /g,'').length*18+(s.match(/ /g)?.length??0)*5
 const frames=['해봐.','해볼까?','해볼까요?'].map(w=>captionRows([{who:'me',text:'속상했겠다. 잠깐 쉬었다가 밑에만 같이 '+w}],width))
 expect(new Set(frames.map(r=>r[0].text)).size).toBe(1)
 expect(frames.every(r=>r.at(-1)?.text.includes('같이'))).toBe(true)
})
import {glyphs,lensText,joinSpeech,maxWidth} from './captionLayout'
it('keeps the parent start fixed while correcting a short ending in place',()=>{
 const turn={who:'me' as const,text:'그 위에 빨간 거 하나만 더 올리면 되겠다.'}
 expect(glyphs(turn.text)).toBeLessThanOrEqual(maxWidth(turn.who))
 expect(captionRows([turn],glyphs)).toEqual([turn])
 const starts=['그','그 위에',turn.text].map(text=>lensText([{...turn,text}]).split('\n').at(-1)!.indexOf('그'))
 expect(new Set(starts).size).toBe(1)
 expect(starts[0]).toBeGreaterThan(0)
 expect(joinSpeech('받아주,','세요.')).toBe('받아주세요.')
})
it('counts time spent at the bottom rather than holding a correction behind a previous line',()=>{
 const show=readable()
 const a={who:'other' as const,text:'기린이 목이 길어서 이만큼 더 쌓아야 돼.'}
 const b={who:'me' as const,text:'그 위에 빨간 거'}
 const c={...b,text:'하나만 더 올리면 되겠다.'}
 show([a],0)
 show([a,b],2500)
 expect(show([b,c],3200)).toEqual({rows:[b,c],wait:0})
})
it('adds one 27px spacer only at the change of speaker on the lens',()=>{
 const child={who:'other' as const,text:'나 무서워.'}
 const me={who:'me' as const,text:'옆에 있을게.'}
 const more={...me,text:'불 켜 볼까?'}
 const lines=(rows:Array<typeof child|typeof me>)=>lensText(rows).split('\n').map(t=>t.trim())
 expect(lines([child,me])).toEqual(['','나 무서워.','','옆에 있을게.'])
 expect(lines([me])).toEqual(['','','','옆에 있을게.'])
 expect(lines([child,me,more])).toEqual(['나 무서워.','','옆에 있을게.','불 켜 볼까?'])
 expect(lines([me,more,child])).toEqual(['옆에 있을게.','불 켜 볼까?','','나 무서워.'])
 expect(lines([me,child,{...child,text:'불 꺼졌어.'}])).toEqual(['옆에 있을게.','','나 무서워.','불 꺼졌어.'])
})
it('retains the last child message through a two-line answer without resetting its reading clock',()=>{
 const previous={who:'other' as const,text:'또 무너졌어.'}
 const response={who:'me' as const,text:'세 번이나 했는데 무너져서 속상했겠다. 잠깐 쉬었다가 밑에만 같이 해볼까?'}
 const rows=captionRows([previous,response],glyphs)
 expect(rows.map(r=>r.who)).toEqual(['other','me','me'])
 const show=readable()
 show([previous],0)
 show(rows,650)
 const next=rows.slice(1)
 expect(show(next,900)).toEqual({rows,wait:700})
 expect(show(next,1650)).toEqual({rows:next,wait:0})
 expect(show(next.slice(1),2300).wait).toBeGreaterThan(0)
 expect(show(next.slice(1),3250).wait).toBe(0)
})
it('does not scroll away a line for a provisional breath, but shows one-syllable finals',()=>{
 const c=captions(glyphs)
 const a={who:'other' as const,text:'조금 더 놀래.'}
 const b={who:'me' as const,text:'하.'}
 c.finalize([a])
 c.draft(b.text,[b])
 expect(c.rows()).toEqual([a])
 c.finalize([{...b,text:'응.'}])
 expect(c.rows().at(-1)?.text).toBe('응.')
})
it('uses the rightmost complete word on a long line',()=>{
 const r=captionRows([{who:'me',text:'세 번이나 했는데 무너져서 속상했겠다. 잠깐 쉬었다가 해볼까?'}],glyphs)
 expect(r.length).toBe(2)
 expect(glyphs(r[0].text)).toBeGreaterThan(maxWidth('me')*.9)
 expect(r.every(t=>glyphs(t.text)<=maxWidth(t.who))).toBe(true)
})
