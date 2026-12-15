import type { ContextTurn } from '../src/services/nuanceEngine'
export type Turn=ContextTurn & {id?:string}
type Word={text:string;speaker_id?:string|null}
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
    group(words:Word[],text:string,childFirst:boolean,final:boolean):Turn[]{
      const rows:Turn[]=[]
      let spaces=''
      for(const word of words||[]){
        if(!word.text.trim()){spaces+=word.text;continue}
        const id=word.speaker_id?resolve(word.speaker_id):undefined
        if(id&&final&&!ids.includes(id))ids.push(id)
        const last=rows.at(-1)
        if(last&&last.id===id)last.text+=spaces+word.text
        else rows.push({text:word.text,who:id?role(id,childFirst):'unsure',id})
        spaces=''
      }
      if(!rows.length)return [{who:'unsure',text}]
      for(let i=1;i+1<rows.length;){
        if(!rows[i].id&&rows[i-1].id&&rows[i-1].id===rows[i+1].id){
          rows[i-1].text+=' '+rows[i].text+' '+rows[i+1].text
          rows.splice(i,2)
        }else i++
      }
      if(!final){
        const draft=[...new Set([...ids,...rows.map(r=>r.id).filter(Boolean)])]
        for(const row of rows)if(row.id&&draft.indexOf(row.id)<2)
          row.who=(draft.indexOf(row.id)===0)===childFirst?'other':'me'
      }
      return rows
    }
  }
}
