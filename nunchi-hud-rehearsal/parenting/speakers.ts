import type {glassesRoles} from '../src/asr/glassesRole'
import type { ContextTurn } from '../src/services/nuanceEngine'
export type Turn=ContextTurn & {id?:string;sdk?:boolean}
type Word={text:string;start?:number;end?:number;speaker_id?:string|null}
export function speakers(){
  const aliases=new Map<string,string>()
  let ids:string[]=[]
  function resolve(id:string):string{
    while(aliases.has(id))id=aliases.get(id)!
    return id
  }
  function role(id:string,childFirst:boolean):Turn['who']{
    const i=ids.indexOf(resolve(id))
    if(i<0||i>1)return 'unsure'
    return (i===0)===childFirst?'other':'me'
  }
  return {
    role,
    get count(){return ids.length},
    merge(from:string,to:string){
      const a=resolve(from),b=resolve(to)
      if(a===b)return
      aliases.set(a,b)
      ids=[...new Set(ids.map(resolve))]
    },
    group(words:Word[],text:string,childFirst:boolean,final:boolean, tags?:ReturnType<typeof glassesRoles>):Turn[]{
      const rows:Turn[]=[]
      let spaces=''
      for(const word of words||[]){
        if(!word.text.trim()){spaces+=word.text;continue}
        const id=word.speaker_id?resolve(word.speaker_id):undefined
        if(id&&final&&!ids.includes(id))ids.push(id)
        const last=rows.at(-1)
        const who=word.start!=null&&word.end!=null?tags?.at(word.start,word.end):undefined
        if(last&&last.id===id&&!(who&&last.sdk&&last.who!==who)){
          last.text+=spaces+word.text
          if(who){last.who=who;last.sdk=true}
        }else if(who)rows.push({text:word.text,who,id,sdk:true})
        else rows.push({text:word.text,who:id?role(id,childFirst):'unsure',id})
        spaces=''
      }
      if(!rows.length)return [{who:final?'unsure':tags?.recent()??'unsure',text}]
      for(let i=1;i+1<rows.length;){
        if(!rows[i].sdk&&!rows[i+1].sdk&&!rows[i].id&&rows[i-1].id&&rows[i-1].id===rows[i+1].id){
          rows[i-1].text+=' '+rows[i].text+' '+rows[i+1].text
          rows.splice(i,2)
        }else i++
      }
      if(!final){
        const draft=[...new Set([...ids,...rows.map(r=>r.id).filter(Boolean)])]
        for(const row of rows)if(!row.sdk&&row.id&&draft.indexOf(row.id)<2)
          row.who=(draft.indexOf(row.id)===0)===childFirst?'other':'me'
      }
      return rows
    }
  }
}
