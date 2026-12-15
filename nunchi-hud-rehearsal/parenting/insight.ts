import type { Scenario } from './coach'

// Pair clues from different turns, preserving who said what. These short
// interventions only use what has already been said, never a script or ID.
export function insight(s:Scenario):string|undefined {
  if(s.speaker!=='child')return
  const now=s.text
  const prior=s.previous.slice(-5)
  const parent=prior.filter(line=>line.startsWith('부모 ')).slice(-2).join(' ')
  const child=prior.filter(line=>line.startsWith('아이 ')).join(' ')
  const scene=[parent,child,now].join(' ')
  if(/가지 *마|혼자 *두지 *마/.test(now)&&/먼저 *(가|간|갈)|혼자 *(가|간|갈)|두고 *(가|간|갈)/.test(parent))
    return '“먼저 간다고 해서 미안해. 같이 가자.”\n'+(/놀|타고|한 *번/.test(child)?'더 놀고 싶다던 아이가 지금은 가지 말라고 붙잡고 있어요.':'먼저 간다는 말이 정말 혼자 남는다는 뜻으로 들릴 수 있어요.')
  if(/소리|바람|커튼|그림자|창문|나무/.test(parent)&&/불 *끄지|옆에|가지 *마|따라와/.test(now))
    return '“응, 여기 있을게. 같이 확인해 볼까?”\n무엇인지 설명한 뒤에도 아이가 곁에 있어 달라고 해요.'
  if(/무서워|겁나/.test(now)&&/움직|흔들|길쭉/.test(scene))
    return '“내 손 잡고 같이 볼까, 여기 있을까?”\n움직이는 게 뭔지 몰라 놀랐어요. 가까이 갈지는 아이가 정하게 해요.'
  if(/안 되|못 ?해|안돼|못하|못 하/.test(now)&&/맨날|항상|왜 나|난 왜|나는 왜/.test(now)&&/무너|실패|틀렸|틀려|떨어|안 되/.test(scene))
    return '“이번에 안 된 거지, 네가 못하는 건 아니야.”\n한 번의 실패를 자기 능력 전체로 넓혀 말하고 있어요.'
  if(/무너|쓰러/.test(now)&&/높|더 쌓|더 올리|길어/.test(child)){
    if(/기린/.test(child)&&/목/.test(child))
      return '“기린 목까지 쌓으려 애썼는데 속상하지.”\n얼마나 높이 쌓고 싶었는지 짚어 주면 노력을 알아본 게 전해져요.'
    return '“높이 쌓으려고 애썼는데 속상하겠다.”\n다시 하자는 말보다 아이가 공들인 높이를 먼저 짚어 주세요.'
  }
  if(/신발|신어|신을|운동화|구두/.test(scene)&&/접혀|접혔|뒤축/.test(child)&&/손 *떼|내가 할|혼자 신/.test(now))
    return '“손 뗄게. 네가 신는 동안 기다릴게.”\n뒤축이 접힌다고 했지, 신겨 달라고 하진 않았어요.'
  if(/밥|먹이/.test(now)&&/배고|배가 고/.test(child)&&/양치|닦자/.test(parent)&&/공룡|인형/.test(scene)){
    const toy=/공룡/.test(scene)?'공룡':'인형'
    return '“'+toy+'한테 한 입 먹이고 양치하러 갈까?”\n아까 배고프다던 '+toy+'에게 밥을 줘야 놀이가 일단락돼요.'
  }
  if(/말하려|말을 못|말하기|못 물어/.test(now)&&/그네/.test(scene)&&/기다|차례|혼자만/.test(child))
    return '“그네가 멈추면 같이 차례를 물어볼까?”\n기다리긴 했어요. 말 걸 타이밍을 잡기 어려운 거예요.'
}
