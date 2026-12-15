import type {Turn} from './speakers'

export const captionFont='500 19px "Apple SD Gothic Neo", sans-serif'
export const childX=33
// Native G2 advances a space by 5 px and a newline by 27 px.
const inset=' '.repeat(38)
export const parentX=childX+inset.length*5
const tracks=4
const lineStep=27
export const captionTop=59
// Bottom-align the ongoing conversation. Only a speaker change consumes
// an extra line. Both the native text block and the bubble use these slots.
export function captionSlots(rows:Turn[],count=tracks){
  const slots:Array<Turn|undefined>=Array(count).fill(undefined)
  let track=count-1
  for(let i=rows.length-1;i>=0&&track>=0;i--){
    slots[track]=rows[i]
    track-=rows[i-1]&&rows[i-1].who!==rows[i].who?2:1
  }
  return slots
}
export function lensText(rows:Turn[]){
  if(!rows.length)return ' '
  return captionSlots(rows).map(r=>r?(r.who==='me'?inset:'')+r.text:' ').join('\n')
}
export const maxWidth=(who:Turn['who'])=>who==='me'?562-parentX:550-childX
export type Measure=(text:string)=>number
// Conservative glyph advances measured on the G2 simulator at 576 × 288.
// Leave clearance for punctuation and the right edge of the bubble.
export function glyphs(text:string){
  let pixels=0
  for(const c of text){
    pixels+=c===' '?5:/[.,!]/.test(c)?6:/[?0-9]/.test(c)?11:/[a-z]/.test(c)?14:18
  }
  return pixels
}
// A short silence can split a Korean ending or a punctuation mark into its own final.
export function joinSpeech(left:string,right:string){
  const suffix=/^(?:세요|셔요|네요|나요|군요|을래|을까|까요|어요|아요|예요|이에요|습니다|니다|잖아|다고|는데|거든|줘요|요)(?:[.,?!…\s]|$)/
  if(suffix.test(right)&&!/[.?!…]$/.test(left))return left.replace(/[,，–-]$/,'')+right
  const attach=/^[.,!?…~]/.test(right)||/[-–]$/.test(left)
  return left.replace(/[-–]$/,'')+(attach?'':' ')+right
}

export function groupSpeech(input:Turn[]){
  const groups:Turn[]=[]
  for(const row of input){
    const text=row.text.replace(/\s+/g,' ').trim()
    if(!text)continue
    const prev=groups.at(-1)
    if(prev&&prev.who===row.who&&row.who!=='unsure'){
      prev.text=joinSpeech(prev.text,text)
    }else groups.push({...row,text})
  }
  return groups.slice(-2)
}

// Break only when a line is full. Decide the boundary using the prefix that
// already fits, never the length of a word still being transcribed. This
// keeps a word like 같이 on the same side of the break as the next word grows.
export function captionRows(input:Turn[],width:Measure){
  const rows:Turn[]=[]
  for(const turn of groupSpeech(input)){
    const limit=maxWidth(turn.who)
    let rest=turn.text
    while(width(rest)>limit){
      const chars=Array.from(rest)
      let lo=1,hi=chars.length
      while(lo<hi){
        const mid=Math.ceil((lo+hi)/2)
        if(width(chars.slice(0,mid).join(''))<=limit)lo=mid
        else hi=mid-1
      }
      if(lo>=chars.length)break
      const prefix=chars.slice(0,lo)
      // Fill the line up to the last complete word. Keep short modifiers
      // with the following verb when possible and never isolate punctuation.
      let cut=chars[lo]===' '?lo:prefix.lastIndexOf(' ')
      if(cut<lo*0.60)cut=lo
      const head=prefix.slice(0,cut).join('')
      const modifier=head.match(/ (같이|너무|다시|좀|먼저|정말)$/)
      if(modifier&&typeof modifier.index==='number'&&modifier.index>=lo*0.72)cut=modifier.index
      if(/^[.,!?…]/.test(chars[cut]))cut=Math.max(1,cut-1)
      rows.push({...turn,text:chars.slice(0,cut).join('').trimEnd()})
      rest=chars.slice(cut).join('').trimStart()
    }
    if(rest)rows.push({...turn,text:rest})
  }
  return captionSlots(rows).filter((r):r is Turn=>!!r)
}

export function drawCaptions(g:CanvasRenderingContext2D,rows:Turn[],green:boolean,outlineOnly=false,compact=false){
  const ink=(n:number)=>green?'rgb(0,'+n+',0)':'rgb('+n+','+n+','+n+')'
  g.save()
  g.font=captionFont
  g.textAlign='left'
  g.textBaseline='alphabetic'
  const slots=captionSlots(rows,compact?3:tracks)
  const children=slots.filter((r):r is Turn=>r?.who==='other')
  const y=(i:number)=>compact?71+i*24:captionTop+14+i*lineStep
  if(children.length){
    const top=y(slots.indexOf(children[0]))-17
    const bottom=top+34+(children.length-1)*(compact?24:lineStep)
    const right=childX+12+Math.min(maxWidth('other'),Math.ceil(Math.max(...children.map(t=>outlineOnly?glyphs(t.text):g.measureText(t.text).width))))
    g.strokeStyle=ink(110)
    g.lineWidth=1.5
    g.beginPath()
    g.moveTo(31,top)
    g.arcTo(right,top,right,bottom,10)
    g.arcTo(right,bottom,21,bottom,10)
    g.lineTo(31,bottom)
    g.quadraticCurveTo(24,bottom,22,bottom-6)
    g.lineTo(13,bottom-3)
    g.quadraticCurveTo(21,bottom-10,21,bottom-16)
    g.arcTo(21,top,right,top,10)
    g.closePath()
    g.stroke()
  }
  if(!outlineOnly)slots.forEach((row,i)=>{
    if(!row)return
    const {who,text}=row
    g.fillStyle=ink(slots.at(-1)?.who===who?220:150)
    g.fillText(text,who==='me'?parentX:childX,y(i)+7,maxWidth(who))
  })
  g.restore()
}
