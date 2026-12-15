// A second independent choice in the same Jev call. Describes the conversational
// need, which can differ from the topic (e.g. frustration vs asking for a turn).
export const strategies={
 repair:['A child worries about caregiver anger or rejection after a mistake or accident.', '“실수해도 괜찮아, 같이 정리하자.”\n혼날까 걱정되면 수습도 어려울 수 있어요.'],
 listen:['Explicitly asks to talk, be listened to or share feelings instead of receiving solutions. Never select for refusing physical help or wanting to do a task independently.', '“네 얘기를 끝까지 들어 볼게.”\n해결책보다 속상한 마음을 나누고 싶어 해요.'],
 honor:['The caregiver had already promised the child a turn or agreed on a rule and has moved the goalposts. The child objects to the unfair change.', '“기다리게 해서 미안해. 이제 네 차례야.”\n기다리던 아이에겐 약속이 기준이에요.'],
 privacy:['A caregiver disclosed the child’s personal story, image or mistake to others without consent. Repair trust with the child.', '“너한테 먼저 묻지 않아서 미안해.”\n자기 얘기를 누구와 나눌지는 아이 몫이에요.'],
 shame:['Child asks the parent not to look at their work or wants to hide it after ridicule. Exclude breaches of confidence and harassment.', '“네가 보여 주고 싶을 때까지 안 볼게.”\n놀림에 속상해 지금은 숨기고 싶을 수 있어요.'],
 exclusion:['Worried about being left out by peers, not ordinary turn taking.', '“누구에게 같이 도움을 청해 볼까?”\n또 혼자 남을까 걱정하고 있어요.'],
 speak:['Child lost a place or turn specifically because speaking up is hard.', '“다음 차례를 같이 물어볼까?”\n말문이 막힐 땐 첫마디를 거들면 쉬워져요.'],
 finish:['An unfinished practical step is blocking a transition, not wanting another round of play.', '“남은 일 하나만 마치고 끝내자.”\n끝낼 지점이 보이면 멈추기가 쉬워요.'],
 sound:['The child still feels distressed, startled or heart pounding because of a noise, including after learning its cause.', '“소리가 나는 동안 옆에 있을까?”\n무슨 소리인지 알아도 놀랄 수 있어요.'],
 agreed:['Parent and child are already collaborating. Child specifies agreed help or accepts a solution without protest.', ''],
 restore:['This child took or is withholding another person’s possession. Only when the child is the taker.', '“먼저 돌려주고 빌려도 되는지 물어볼까?”\n먼저 쓰던 아이의 차례가 아직 안 끝났어요.'],
 harassment:['Ongoing teasing, unwanted names or bullying despite asking peers to stop.', '“계속 놀리는 건 내가 같이 얘기해 줄게.”\n놀림이 계속돼 어른의 도움이 필요해요.'],
 protect:['Child fears a specific physical discomfort during a routine, calls for a concrete adjustment.', '“어떻게 하면 덜 불편할지 같이 정할까?”\n같은 불편이 또 생길까 걱정할 수 있어요.'],
 ordinary:['Other, unclear, ordinary conflict or request, or no special strategy.','']
}
export function strategy(key:string,s:string){
 if(!Object.hasOwn(strategies,key))return ''
 if(key==='protect'&&/눈/.test(s)&&/비누|샴푸|머리|물|씻/.test(s))return '“눈에 안 들어가게 수건으로 가려 볼까?”\n눈이 따가울까 봐 망설일 수 있어요.'
 if(key==='finish'&&/거품|비누/.test(s))return '“거품만 헹구고 끝내자.”\n거품이 남아 아직 끝나지 않은 일이 있어요.'
 return strategies[key as keyof typeof strategies][1]
}
