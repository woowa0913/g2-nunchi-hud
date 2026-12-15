import type {Turn} from './speakers'
// Keep the chronological transcript intact. A brief adult reaction in the
// same ASR segment must not swallow a child's still-unanswered request.
export function focus(rows:Turn[]){
 const last=rows.length-1,a=rows[last],b=rows[last-1]
 if(a?.who==='me'&&b?.who==='other'&&a.text.length<=20&&
    /무서|겁나|속상|싫어|손 떼|빼앗|뺏|울고|못 하|안 되|가지 마/.test(b.text)&&
    !/있을게|미안|같이|기다릴게|해 ?보자|그랬구나|알겠어|줄까|줄게|해볼까|옆에|괜찮아[?]/.test(a.text))return last-1
 return last
}

// The same two voices can arrive in separate finals just milliseconds apart.
// A short reaction should remain on screen without aborting the child request.
export function continueChildCheck(previous:Turn|undefined,row:Turn,elapsed:number){
 if(!previous||previous.who!=='other'||row.who!=='me'||elapsed<0||elapsed>1800)return false
 if(/^(?:응|음|아|어|앗|왜|어디|그래|그랬어)[.?!…, ]*$/.test(row.text))return true
 return focus([previous,row])===0&&
   /(?:[?]|그래|거야|이야|인데|려고|잖아|지)[.!… ]*$/.test(row.text)
}
