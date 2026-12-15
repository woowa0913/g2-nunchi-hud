// A second independent choice in the same Jev call. Describes the conversational
// need, which can differ from the topic (e.g. frustration vs asking for a turn).
import {strategies} from '../../server/lib/parentPrompts'
export {strategies}
export function strategy(key:string,s:string){
 if(!Object.hasOwn(strategies,key))return ''
 if(key==='protect'&&/눈/.test(s)&&/비누|샴푸|머리|물|씻/.test(s))return '“눈에 안 들어가게 수건으로 가려 볼까?”\n눈이 따가울까 봐 망설일 수 있어요.'
 if(key==='finish'&&/거품|비누/.test(s))return '“거품만 헹구고 끝내자.”\n거품이 남아 아직 끝나지 않은 일이 있어요.'
 return strategies[key as keyof typeof strategies][1]
}
