import {orderedAdvice} from './adviceLayout'
import {challenge} from './bench/challenge'
import {dialogues,turnsByCase} from './dialogues'
const goals=['놓친 차례를 말로 요청할 수 있게 돕기','스스로 양보했으니 기다리기','아빠의 화를 걱정하는 마음부터 풀고 함께 수습하기','괴물 역할 놀이에 끼어들지 않기','도움의 범위를 이미 정했으니 기다리기','소외된 마음을 듣고 함께 방법 찾기','거품을 마저 헹구고 끝낼 기준 정하기','소리 때문에 긴장한 아이 곁에 있기','스스로 해낸 순간에 끼어들지 않기','다시 그리게 재촉하지 않고 창피한 마음 살피기']
const $=(id:string)=>document.getElementById(id)!
const root=document.querySelector('main')!
const add=(p:HTMLElement,tag:string,text='')=>{const e=document.createElement(tag);e.textContent=text;p.append(e);return e}
let mode=0,last=''
const buttons=document.querySelectorAll<HTMLButtonElement>('nav button')
buttons.forEach((b,i)=>b.onclick=()=>{mode=i;last='';root.replaceChildren();buttons.forEach(x=>x.classList.toggle('on',x===b));void refresh()})
async function get(file:string){const r=await fetch('./bench/'+file+'.json',{cache:'no-store',headers:{Accept:'application/json'}});return r.json()}
async function refresh(){
 const tab=mode
 const [base,second,current]=tab?[[],[],await Promise.all(dialogues.map((_,i)=>get('final/'+(i+1))))]:await Promise.all([get('first-probe'),get('second-probe'),get('probe')])
 if(tab!==mode||JSON.stringify(current)===last)return
 last=JSON.stringify(current)
 $('status').textContent=tab?'녹음 재전사 결과 · 저장된 실험':'최신 결과 '+current.length+'/10　·　자동 통과 '+current.filter((r:any)=>r.ok).length+'건'
 $('hint').textContent=tab?'장면을 열고 테스트 시작을 누르면 음성과 함께 볼 수 있어요.':'텍스트 입력부터 답변까지 잰 시간이에요. 키워드로 채점하므로 직접 읽고 판단해 주세요. 2초마다 결과 확인 중'
 challenge.forEach(([name,lines],i)=>{
  const r=current[i]
  let card=root.children[i] as HTMLDetailsElement
  if(!card){
   card=add(root,'details') as HTMLDetailsElement
   card.open=tab?i===0:i===4
   const top=add(card,'summary')
   add(top,'div',String(i+1).padStart(2,'0')+'　'+(tab?dialogues[i][0]:name));add(top,'span')
   if(tab){const link=add(card,'a','이 장면 열기') as HTMLAnchorElement;link.href='./?loop=1&cases='+(i+1)}
   const thread=add(card,'section')
   const turns=tab?turnsByCase[i].map((v,n)=>(n%2?'아이 ':'부모 ')+v):lines
   for(const line of turns)add(thread,'i',line.slice(3)).className=line.startsWith('부모')?'me':''
   if(!tab)add(card,'aside','평가 기준　'+goals[i])
   add(card,'div').className='answer'
   const input=add(card,'textarea') as HTMLTextAreaElement
   input.placeholder='내 메모 · 이 브라우저에만 저장'
   const key='review-'+tab+'-'+i
   input.value=localStorage.getItem(key)||''
   input.oninput=()=>localStorage.setItem(key,input.value)
  }
  const box=card.querySelector('.answer') as HTMLElement
  box.replaceChildren()
  const label=card.querySelector('span')!
  if(!r){label.textContent='대기 중';return}
  if(tab){
   label.textContent='전사 기록 보기'
   for(const x of r){add(box,'aside',x.input+' · '+(x.mixed?'화자 혼합':x.total+'ms 추정'));if(x.text&&!x.canceled)add(box,'article',orderedAdvice(x.text));else add(box,'small',x.canceled?'다음 발화로 취소':'조언 생략')}
  }else{
   label.textContent=(r.error?'오류':r.ok?'통과':'재검토')+'　'+(r.ms??'–')+'ms'
   label.style.color=r.ok?'#16644a':'#ab4f24'
   add(box,'article',r.error?'연결 오류':orderedAdvice(r.text||'')||'조언 없이 듣기')
   const old=base[i]
   add(box,'aside','첫 실험　'+(old.text||'조언 없이 듣기')+' · '+old.ms+'ms')
   if(second[i].text!==r.text)add(box,'aside','두 번째 실험　'+(second[i].text||'조언 없이 듣기'))
  }
 })
}
void refresh()
setInterval(()=>{if(!mode)void refresh().catch(()=>{last=''})},2000)
