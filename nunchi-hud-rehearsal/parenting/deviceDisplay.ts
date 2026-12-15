import {watchTranscript} from './deviceMic'
import {drawCaptions} from './captionLayout'
import type {Turn} from './speakers'
import {roleCounts} from '../src/asr/glassesRole'
import type {EvenAppBridge} from '@evenrealities/even_hub_sdk'
import type {HudView} from '../src/hud/controller'
import {createGlassesPage as open} from '../src/glasses/render'
import {drawHud} from '../src/glasses/menuCanvas'

export function reportDevice(stage:string){
  void fetch('/parenting/status',{method:'POST',body:stage}).catch(()=>{})
}
export async function createGlassesPage(bridge:EvenAppBridge,first:HudView){
  reportDevice('bridge')
  let page=null
  for(let attempt=0;attempt<3&&!page;attempt++){
    if(attempt)await new Promise(done=>setTimeout(done,800))
    try{page=await open(bridge,first)}catch{reportDevice('startup-error')}
  }
  if(!page){reportDevice('startup-failed');return null}
  const display=page
  reportDevice('page')
  let frame=first,sending=false,base=first
  let rows:Turn[]|null=null
  function render(view:HudView){
    base=view
    const c=view.conversation
    const visible=rows
    frame=c&&visible?.length?{...view,conversation:{...c,turns:visible,drawTranscript(g,green){
      drawCaptions(g,visible,green,false,true)
    }}}:view
    display.render(frame)
  }
  watchTranscript(next=>{rows=next;if(base.conversation)render(base)})
  const canvas=document.createElement('canvas')
  const timer=setInterval(()=>{
    if(sending||document.hidden)return
    drawHud(canvas,frame,true)
    sending=true
    canvas.toBlob(blob=>{
      if(!blob){sending=false;return}
      const rows=frame.conversation?.turns||[]
      const roles=[0,rows.filter(t=>t.who==='me').length,rows.filter(t=>t.who==='other').length,Number(!!frame.conversation)]
      void fetch('/parenting/frame',{method:'POST',headers:{'X-SDK-Roles':[roleCounts.self,roleCounts.other,roleCounts.unknown].join(','),'X-Roles':roles.join(',')},body:blob,
        signal:AbortSignal.timeout(1500)}).catch(()=>{}).finally(()=>{sending=false})
    })
  },300)
  window.addEventListener('pagehide',()=>clearInterval(timer),{once:true})
  return {render}
}
