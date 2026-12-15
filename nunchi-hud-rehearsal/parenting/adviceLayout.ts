import {wrapAdvice} from '../src/glasses/conversationCanvas'
import {glyphs} from './captionLayout'

// Quotation marks separate the parent's words from the coaching reason.
// Status messages have no quotation marks and stay in their own block.
export function adviceParts(text:string){
  const raw=text.trim()
  const quoted=raw.match(/[“"]([^”"]+)[”"]/)
  if(!quoted)return {why:'',say:raw}
  const outside=raw.replace(quoted[0],'').replace(/\s+/g,' ').trim()
  return {why:outside,say:'“'+quoted[1].trim()+'”'}
}
function fit(text:string,limit:number){
  const rows=wrapAdvice(text,glyphs,534)
  if(rows.length>limit){
    rows.length=limit
    const quoted=rows[0].startsWith('“')
    const tail=quoted?'…”':'…'
    let last=rows[limit-1]
    while(glyphs(last+tail)>534)last=last.slice(0,-1)
    rows[limit-1]=last+tail
  }
  return rows.join('\n')||' '
}
export function adviceText(text:string){
  const parts=adviceParts(text)
  return {why:fit(parts.why,2),say:fit(parts.say,2)}
}

// Align the last line of the reason immediately above the first line to say.
// Reserving the extra line above the reason keeps the quote still as it wraps.
export function adviceBlocks(text:string){
  const {why,say}=adviceText(text)
  return {why:why.trim()&&!why.includes('\n')?' \n'+why:why,say}
}

export function orderedAdvice(text:string){
  const {why,say}=adviceParts(text)
  return [why,say].filter(Boolean).join('\n')
}
