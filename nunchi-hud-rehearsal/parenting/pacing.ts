export const readingTime=(text:string)=>Math.min(8000,Math.max(4400,text.length*120))
// A repeated answer can stay on screen. Only a change needs a reading window.
export function pacing(fast=false){
 let lockedUntil=0,until=0,last=''
 return (now:number,text:string,resolved=false)=>{
   if(resolved&&now<until){
     until=Math.max(lockedUntil,now)
     return {action:'settle',duration:until-now}
   }
   if(!text||now<lockedUntil&&text!==last)return {action:'hold',duration:0}
   if(now>=until||text!==last)lockedUntil=now+(fast?1300:readingTime(text))
   last=text
   until=Math.max(lockedUntil+2500,now+10000)
   return {action:'show',duration:until-now}
 }
}
