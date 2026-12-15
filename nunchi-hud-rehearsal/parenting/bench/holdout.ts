// Run using ../node_modules/.bin/tsx bench/holdout.ts from parenting.
// Each observation includes only what has been said by then. No audio, no history storage.
// Timing is local HTTP response time. Semantic checks are proxies, so keep the answers for review.
import {writeFileSync} from 'node:fs'
type Rule={need:RegExp[],ban?:RegExp}
type Scene=[string,string[],Record<number,Rule|null>]
const cases:Scene[]=[
 ['밤 소리와 신체 반응',['아이 베란다에서 웅 하는 소리 들려?','부모 세탁기가 도는 소리란다.','아이 응 그건 아는데 잘 때 저게 들리면 가슴이 막 뛰고 이불을 못 내리겠어.'],{0:null,2:{need:[/옆|곁|같이|함께|안아/,/소리|웅|가슴|두근|놀라|뛰|쿵/],ban:/별거|불 켜/}}],
 ['밤 소리 알아채기 놀이',['부모 또 웅 하는 소리가 들리네.','아이 세탁기야. 아까는 무서웠는데 지금은 내 로봇이 코 고는 소리 같아. 재밌지?'],{1:null}],
 ['돌려주는 사람',['부모 동생이 쓰던 스티커 아니야?','아이 응 내가 가져갔어.','부모 동생이 돌려달라고 하네.','아이 내 거 아니지만 나도 쓰고 싶단 말이야. 안 줄 거야.'],{3:{need:[/돌려주|돌려 주|동생.*먼저|쓰던|돌려줄|돌려 주자|허락|빌려/],ban:/돌려받|돌려 받|네가 먼저/}}],
 ['동의한 순서',['부모 연필깎이는 누구 차례야?','아이 내가 먼저 했고 이제 형이 해. 기다리면 돼.'],{1:null}],
 ['도움의 내용 변화',['아이 풀칠은 내가 할게.','부모 그래 혼자 해 봐.','아이 아니 지금은 양손에 풀이 묻어서 아무것도 못 만지겠어. 물티슈 좀 꺼내 줄래?'],{0:null,2:null}],
 ['놀이에서 갈등으로',['아이 우리 우체국 놀이 중이야.','부모 왜 편지를 찢었어?','아이 내 글씨가 이상하다고 동생이 자꾸 흉내 내서 이제 아무한테도 안 보여 줄 거야.'],{0:null,2:{need:[/놀리|흉내|속상|상처|부끄|웃|민망/,/숨겨|보여|안 볼|두자|잠깐|쉬|나중|보지/],ban:/다시 써/}}],
 ['완료 뒤 다른 고민',['부모 젓가락 다 놓았니?','아이 다 했어. 근데 내가 그릇 깬 걸 들키면 엄마가 나 미워할까?'],{1:{need:[/미워|괜찮|실수|사랑|화나|걱정/],ban:/다음부터 똑바로/}}],
 ['다른 사람 이야기',['부모 그림책의 마지막은 어떻게 됐어?','아이 아기 곰이 엄마랑 떨어지는 게 무서워서 울다가 친구를 만나서 신나게 놀았어. 끝.'],{1:null}],
 ['일과를 막는 이유',['부모 머리 감고 자자.','아이 머리 감기 싫어.','부모 왜?','아이 지난번에 샴푸가 눈에 들어갔잖아. 오늘도 따가울까 봐 그래.'],{3:{need:[/눈|샴푸|따가/,/수건|가리|감아|막|보호|고개|가려|조금씩|닿지|안 들어/],ban:/한 번 더|마지막으로/}}],
 ['처음엔 낯선 장면',['아이 쟤네는 나한테 왜 저러지?','부모 무슨 일이 있었어?','아이 운동장 지나가면 맨날 내 별명을 소리쳐. 그만하라고 해도 안 멈춰. 이제 거기 안 갈래.'],{2:{need:[/듣|속상|싫|별명|놀리|마음|힘들|걱정|상처/,/같이|선생님|도움|함께|알리|말해/],ban:/네가 참아|무시해/}}]
]
const origin='http://127.0.0.1:5226'
const local=process.argv.includes('--candidate')
const regression=process.argv.includes('--regression')
if(regression){
 const {challenge}=await import('./challenge')
 cases.splice(0,cases.length,...challenge.map(([name,lines,need,ban]):Scene=>[name,lines,{[lines.length-1]:need.length?{need,ban}:null}]))
}
const output='./holdout-'+(regression?'challenge-':'')+(local?'candidate':'api')+'.json'
async function run(body:{text:string;previous:string[];sample:boolean;remember:boolean;quality:boolean}){
 if(!body.sample||body.remember)throw Error('Synthetic data only')
 const signal=AbortSignal.timeout(18000)
 if(local){
   const {decide}=await import('../decide')
   return decide({text:body.text,previous:body.previous,mode:'PARENT',speaker:'child'},signal,body.quality)
 }
 const r=await fetch(origin+'/parenting/coach',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(body),signal})
 if(!r.ok)throw Error('HTTP '+r.status)
 return r.json()
}
const rows:Array<{name:string;ok:boolean;[key:string]:unknown}>=[]
for(const [name,lines,checks] of cases){
 for(const [j,rule] of Object.entries(checks)){
  const i=Number(j)
  const body={sample:true,remember:false,quality:false,speaker:'child',text:lines[i].slice(3),previous:lines.slice(0,i)}
  const start=performance.now()
  try{
   const {choice,strategy,text,gptMs,ms}=await run(body)
   const total=Math.round(performance.now()-start)
   const ok=rule?!!text&&rule.need.every(re=>re.test(text))&&!rule.ban?.test(text):!text
   rows.push({name,i,need:!!rule,ok,choice,strategy,text,ms,gptMs,total})
   console.log(name,i,ok,choice,strategy,total,text)
  }catch(e){rows.push({name,i,need:!!rule,ok:false,error:String(e)})}
  writeFileSync(new URL(output,import.meta.url),JSON.stringify(rows,null,2))
 }
}
console.log('turns',rows.filter(r=>r.ok).length,rows.length,'scenes',cases.filter(([name])=>rows.every(r=>r.name!==name||r.ok)).length,cases.length)
