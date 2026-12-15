import type { Scenario } from './coach'
export function settled(s:Scenario){
 if(s.speaker==='parent')return false
 // An earlier success must not silence a new concern in the same turn.
 if(/근데|그런데|하지만|그래도|걱정|무서|속상|어떡|싫어|왜 |아직/.test(s.text))return false
 if(/만 (잡아|도와|열어|해|들어) ?줘/.test(s.text)&&/내가|혼자/.test(s.text))return true
 if(/같이 .*물어|도와줄까|어떻게 해/.test(s.previous.slice(-3).join(' '))&&/먼저 .*줘|만 .*줘/.test(s.text))return true
 return /^(됐다|다 ?했어?|해냈어?|(?:벌써 )?찾았어|(?:아빠 |엄마 )?손 ?잡고 갈래|그럼 .*?(?:해|닦아) ?줘도 돼)[.!?… ]*$/.test(s.text.trim())
}
export function cue(s:Scenario,choice:string){
 const now=s.text,scene=[...s.previous.slice(-6),now].join(' ')
 if(choice==='quiet'||choice==='custom')return undefined
 if(/가지 ?마|두고 ?가지/.test(now)&&/먼저 (간|갈)|혼자 (간|갈)/.test(scene))
   return '“혼자 안 가고 너랑 같이 갈게.”\n먼저 간다는 말에 아이가 놀랐을 수 있어요.'
 if(choice==='transition'){
   if(/양치|이 닦|칫솔/.test(scene)){
     if(/공룡|인형|장난감|밥.*못 ?줬/.test(scene))
       return '“얘도 같이 양치하러 데려갈까?”\n놀이가 이어지면 자리를 옮기기 쉬워져요.'
     if(/놀/.test(now))return '“토끼처럼 깡충깡충 양치하러 갈까?”\n양치하러 가는 길도 놀이가 될 수 있어요.'
     return '“오늘 양치할 땐 어떤 칫솔 쓸래?”\n양치할 때도 아이가 정할 수 있는 게 있어요.'
   }
   if(/한 번만|한번만|미끄럼|놀이터/.test(scene)&&/타고|탔|미끄럼|그네/.test(scene))
     return '“한 번 더 타고 싶구나. 오늘은 여기까지야.”\n아쉬움을 알아줘도 약속한 끝은 그대로예요.'
 }
 if(choice==='autonomy'){
   if(/옷|원피스|긴팔|반팔/.test(scene)&&/춥|바람|겉옷|긴팔/.test(scene))return '“위에 걸칠 옷은 네가 직접 골라 볼래?”\n따뜻하게 입으면서도 직접 고를 수 있어요.'
   if(/같이|찾아 ?줘/.test(s.previous.at(-1)??'')&&/내가 .*게[.!]?$/.test(now))return ''
   if(/손 떼|내가 할|혼자|하지 마/.test(now))return '“네가 직접 해 보는 동안 기다릴게.”\n지금은 도움보다 직접 해 볼 기회가 필요해요.'
 }
 if(choice==='fear'&&/소리|울려|들려|시끄/.test(scene)&&/쿵|두근|뛰|놀라|무서/.test(now))
   return '“소리가 나는 동안 옆에 있을까?”\n무슨 소리인지 알아도 놀랄 수 있어요.'
 if(choice==='fear'&&/불 끄|불 끈|커튼|어두|깜깜|창문/.test(scene))
   return '“무섭구나. 옆에 있을게. 불 켜 볼까?”\n밝은 곳에선 함께 확인하기 쉬워요.'
 if(choice==='frustration'){
   if(/무너|쌓/.test(scene))return '“애쓴 만큼 속상하지. 잠깐 쉴까?”\n실패 직후라 다시 하긴 벅찰 수 있어요.'
   if(/접혀|안 들어가/.test(now)&&!/(싫|속상|포기)/.test(now))return ''
 }
 if(choice==='share'){
   if(/뺏|빼앗|가져가|가져갔|돌려|쓰는 중|하는 중/.test(scene))return '“아직 쓰던 거니까 같이 돌려받자.”\n먼저 쓰던 아이의 차례가 아직 안 끝났어요.'
   if(/기다|그네|혼자만/.test(scene))return '“다음에 타도 되는지 같이 물어볼까?”\n함께 물으면 차례를 청하기 쉬워요.'.replace('타도',/그네|타고|타는/.test(scene)?'타도':'해도')
 }
 return undefined
}
