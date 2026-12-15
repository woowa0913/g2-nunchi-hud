import {expect,it} from 'vitest'
import {adviceParts,adviceText,orderedAdvice,adviceBlocks} from './adviceLayout'
import {glyphs} from './captionLayout'
it('puts the reason first for either source order and avoids a redundant label',()=>{
 const why='놀이가 이어지면 멈추기가 쉬워져요.'
 const say='“양치하러 같이 데려갈까?”'
 for(const raw of [say+'\n'+why,why+'\n'+say,say+' '+why]){
   expect(adviceParts(raw)).toEqual({why,say})
   expect(orderedAdvice(raw)).toBe(why+'\n'+say)
 }
 expect(adviceText('탭하면 다시 들어요.')).toEqual({why:' ',say:'탭하면 다시 들어요.'})
 expect(adviceText('')).toEqual({why:' ',say:' '})
})
it('keeps long reasons and quotes in separate two-line areas',()=>{
 const {why,say}=adviceText('“'+('오래 얘기해도 좋아. '.repeat(10))+'”\n'+'아이의 상황을 살펴봐요. '.repeat(10))
 for(const block of [why,say]){
   expect(block.split('\n')).toHaveLength(2)
   expect(block.split('\n').every(line=>glyphs(line)<=534)).toBe(true)
 }
 expect(say.endsWith('…”')).toBe(true)
})
it('keeps a one-line reason adjacent to the quote and keeps two lines of each if needed',()=>{
 const short=adviceBlocks('“같이 할까?”\n혼자 하기 어려워 보여요.')
 expect(short.why).toBe(' \n혼자 하기 어려워 보여요.')
 expect(short.say).toBe('“같이 할까?”')
 const long=adviceBlocks('“'+('우리 같이 해 볼까? '.repeat(4))+'”\n'+'다음 기회를 같이 정해요. '.repeat(4))
 for(const text of [long.why,long.say])expect(text.split('\n').map(v=>!!v.trim())).toEqual([true,true])
 expect(adviceBlocks('탭해서 다시 시작')).toEqual({why:' ',say:'탭해서 다시 시작'})
})
