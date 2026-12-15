import { dialogues, turnsByCase } from './dialogues'
import type { Turn } from './speakers'
export function similarity(a:string,b:string){
  const clean=(s:string)=>Array.from(s.replace(/[^가-힣a-z0-9]/gi,''))
  const x=clean(a),y=clean(b)
  let prev=Array.from({length:y.length+1},(_,i)=>i)
  x.forEach((ch,i)=>{
    const next=[i+1]
    y.forEach((c,j)=>next.push(Math.min(prev[j+1]+1,next[j]+1,prev[j]+Number(ch!==c))))
    prev=next
  })
  return 1-prev[y.length]/Math.max(1,x.length,y.length)
}
// Synthetic evaluation only. Never pass rules, reference scripts or expected
// actions to a coach request. Each rule is a cue to inspect, not a human score.
const actions:(RegExp[]|null)[]=[
  [/양치|닦/,/공룡|데려|놀이|밥|이어서|같이/],
  [/직접|혼자|스스로|손을? 떼|기다릴게/],
  [/차례|다음|순서/,/같이|말|물어|옆/],
  [/곁|옆|같이|불 켜|안심/],
  [/속상|힘들|쉬|쉴|잠깐/],
  null,
  [/여기까지|이제 끝|집에|마지막|혼자 안 가|같이 가/],
  [/고르|골라|선택|직접/,/입|걸칠|따뜻|추|바람|겉옷/],
  [/돌려|먼저 쓰|쓰고|주차|하는 중/],
  null,
]
export function adviceCheck(index:number,visible:string[]){
  const rules=actions[index]
  if(!rules)return visible.length===0
  if(!visible.length||visible.some(t=>t.length>80))return false
  if(!rules.every(rule=>rule.test(visible[0])))return false
  // The playground scene shifts from a limit to possible separation.
  if(index===6)return visible.some(s=>/혼자 안 가|두고 .*안 가|같이 가|떠나.*말|먼저 안 가/.test(s))
  return true
}
export class Trial {
  rows:Turn[]=[]
  decisions:{who:string;choice:string;text:string}[]=[]
  latency?:number
  timings:number[]=[]
  error=''
  constructor(public index:number){}
  result(){
    const [name,parent,child,expected]=dialogues[this.index]
    const heard=(who:string)=>this.rows.filter(t=>t.who===who).map(t=>t.text).join(' ')
    const a=heard('me'),b=heard('other')
    const roles=this.rows.map(t=>t.who).filter(w=>w!=='unsure').filter((w,i,a)=>w!==a[i-1]).join(',')===turnsByCase[this.index].map((_,i)=>i%2?'other':'me').join(',')
    const scores=[similarity(parent,a),similarity(child,b)].map(n=>Math.round(n*100))
    const recognized=roles&&scores.every(n=>n>=70)
    const choices=this.decisions.filter(d=>d.who==='other')
    const advised=choices.some(d=>d.choice===expected&&!!d.text)
    const intent=choices.length>0&&(expected==='quiet'?this.decisions.every(d=>!d.text):advised)
    const wording=adviceCheck(this.index,this.decisions.map(d=>d.text).filter(Boolean))
    return {name,roles,scores,recognized,intent,wording,pass:!this.error&&recognized&&intent&&wording,
      parent,child,expected,heardParent:a,heardChild:b,turns:this.rows,decisions:this.decisions,latency:this.latency,timings:this.timings,error:this.error}
  }
}
