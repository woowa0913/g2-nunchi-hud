import scripts from './scripts.json'
export const turnsByCase=scripts.map(([, , ...lines])=>lines.map(t=>t.replace(/\[[^\]]+\]/g,'').trim()))
export const dialogues=scripts.map(([name,expected],i)=>{
  const spoken=(offset:number)=>turnsByCase[i].filter((_,n)=>n%2===offset).join(' ')
  return [name,spoken(0),spoken(1),expected] as const
})
