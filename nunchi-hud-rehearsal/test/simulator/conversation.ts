import { waitForEvenAppBridge } from '@evenrealities/even_hub_sdk'
import { createGlassesPage } from '../../src/glasses/render'
import { drawHud } from '../../src/glasses/menuCanvas'
import { toGlassesAction } from '../../src/glasses/input'
import type { Conversation } from '../../src/hud/conversation'
import type { HudView } from '../../src/hud/controller'

const turns: Conversation['turns'] = [
  { who: 'me', text: '이제 양치하고 잘 시간이야.' },
  { who: 'other', text: '싫어! 뭉치랑 더 놀고 싶어.' },
]
const common: Conversation = {mode:'PARENT',title:'육아',status:'듣는 중',page:0,turns}
const reason = '“더 놀고 싶어”라는 말에 먼저 답해 주세요.'
const choices: Conversation = { ...common, suggestion: {kind:'choices',preferred:0,reasons:[
  '싫다고 할 땐 공감부터',
  '양치를 놀이로 연결',
  '노래를 양치 시작 신호로',
  '칫솔 고르기도 놀이로',
  '욕실까지 놀이를 이어감',
],items:[
  '뭉치랑 더 놀고 싶었구나.',
  '뭉치 이빨부터 닦아 줄까?',
  '뭉치가 양치 노래를 불러 줄까?',
  '뭉치한테 칫솔을 골라 달라고 할까?',
  '뭉치랑 손잡고 욕실에 갈까?',
]}}
const scenes: Conversation[] = [
  {...common,turns:[]},
  {...common,suggestion:{kind:'message',reason,text:'뭉치랑 더 놀고 싶었구나.'}},
  choices,{...choices,page:1},
  {...choices,align:'left'},
  {...choices,turns:[
    {who:'me',text:'지금 양치하고 나면 뭉치랑 그림책 한 권 더 읽을까?'},
    {who:'other',text:'아직 뭉치 집을 다 못 지었으니까 조금만 더 놀래.'},
  ]},
  {...common,suggestion:{kind:'message',text:[
    '뭉치랑 놀던 시간이 끝나는 게 아쉬운가 봐요.',
    '“뭉치랑 더 놀고 싶었구나” 하고 잠깐 기다려 주세요.',
    '아이가 고개를 끄덕이면 “뭉치도 양치하러 갈까?”',
    '하고 놀이를 욕실까지 이어 보세요.',
  ].join('\n')}},
]
let i=scenes.length - 1
let lens: Awaited<ReturnType<typeof createGlassesPage>> = null
function show(index: number) {
  i=index
  const v: HudView={heard:'',top:'',mid:'',bottom:'',best:-1,conversation:scenes[i]}
  drawHud(document.querySelector('canvas')!,v,true)
  lens?.render(v)
  return v
}
document.querySelectorAll('button').forEach((btn,n)=>btn.onclick=()=>show(n))
show(i)
const bridge=await waitForEvenAppBridge()
lens=await createGlassesPage(bridge,show(i))
bridge.onEvenHubEvent(e=>{
  const action=toGlassesAction(e)
  if(action==='next') show((i+1)%scenes.length)
  if(action==='reset'&&i===2)show(3)
  if(action==='mode'&&i===3)show(2)
  if(action==='exit-confirm')void bridge.shutDownPageContainer(1)
})
