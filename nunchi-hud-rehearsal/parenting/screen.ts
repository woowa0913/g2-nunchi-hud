import { drawCaptions, glyphs, lensText, childX, captionSlots, captionTop } from './captionLayout'
import {
  CreateStartUpPageContainer, StartUpPageCreateResult, RebuildPageContainer,
  ImageContainerProperty, ImageRawDataUpdate, MenuContainerProperty, MenuItemProperty,
  TextContainerProperty, TextContainerUpgrade, type EvenAppBridge,
} from '@evenrealities/even_hub_sdk'
import { MENU_ITEMS } from '../src/glasses/input'
import { adviceBlocks } from './adviceLayout'
import { drawHud } from '../src/glasses/menuCanvas'
import type { HudView } from '../src/hud/controller'

const divider=176, reasonTop=177, quoteTop=233

// Compose offscreen. The visible canvas is never resized or cleared during speech.
function compose(canvas:HTMLCanvasElement,v:HudView,green:boolean){
  const c=v.conversation!
  drawHud(canvas,{...v,conversation:{...c,turns:[],suggestion:undefined}},green)
  const g=canvas.getContext('2d')!
  drawCaptions(g,c.turns,green,!green)
  if(c.suggestion?.kind!=='message')return
  g.fillStyle=green?'rgb(0,75,0)':'rgb(75,75,75)'
  g.fillRect(10,divider,556,1)
  if(!green)return
  const {why,say}=adviceBlocks(c.suggestion.text)
  const draw=(text:string,y:number,font:string,light:number)=>{
    g.font=font+' "Apple SD Gothic Neo", sans-serif'
    g.fillStyle='rgb(0,'+light+',0)'
    text.split('\n').forEach((line,i)=>g.fillText(line,20,y+27*i,536))
  }
  draw(why,reasonTop+21,'500 18px',157)
  draw(say,quoteTop+21,'600 21px',240)
}

export function preview(canvas:HTMLCanvasElement){
  const buffer=document.createElement('canvas')
  const context=canvas.getContext('2d',{alpha:false})!
  let last:string[]=[]
  return (v:HudView)=>{
    const c=v.conversation!
    const keys=[c.title+c.status,JSON.stringify(c.turns),JSON.stringify(c.suggestion)]
    if(keys.every((k,i)=>k===last[i]))return
    compose(buffer,v,true)
    const y=[0,52,divider,288]
    keys.forEach((k,i)=>{
      if(last[i]===k)return
      const h=y[i+1]-y[i]
      context.drawImage(buffer,0,y[i],576,h,0,y[i],576,h)
    })
    last=keys
  }
}

// Captions and advice are independent text blocks. Each is replaced in one
// operation, with images used only for the header, divider and bubble outline.
export async function parentingLens(bridge:EvenAppBridge,first:HudView,displayed:(text:string)=>void){
  const textObject=[
    new TextContainerProperty({containerID:1,containerName:'conversation',xPosition:childX,yPosition:captionTop,
      width:535,height:114,content:' ',textColor:3,isEventCapture:1,zOrderIndex:5}),
    new TextContainerProperty({containerID:2,containerName:'reason',xPosition:20,yPosition:reasonTop,
      width:538,height:54,content:' ',textColor:2,zOrderIndex:6}),
    new TextContainerProperty({containerID:3,containerName:'coach',xPosition:20,yPosition:quoteTop,
      width:538,height:55,content:' ',textColor:4,zOrderIndex:7}),
  ]
  const imageObject=[0,1,2,3].map(i=>new ImageContainerProperty({
    containerID:10+i,containerName:'outline'+i,xPosition:(i%2)*288,yPosition:i<2?0:52,
    width:288,height:i<2?52:divider+2-52,zOrderIndex:1+i,
  }))
  const menuObject=new MenuContainerProperty({
    menuItems:MENU_ITEMS.map(({itemName,itemID})=>new MenuItemProperty({itemName,itemID})),
  })
  const page={containerTotalNum:textObject.length+imageObject.length,textObject,imageObject,menuObject}
  const created=await bridge.createStartUpPageContainer(new CreateStartUpPageContainer(page))
  if(created!==StartUpPageCreateResult.success){
    if(created!==StartUpPageCreateResult.invalid)return null
    if(!await bridge.rebuildPageContainer(new RebuildPageContainer(page)))return null
  }
  const canvas=document.createElement('canvas')
  const tile=document.createElement('canvas')
  tile.width=288
  const sent:string[]=[], labels=[' ',' ',' ']
  let next:HudView|undefined=first,busy=false
  let previousWidth=0,header='',outline=''
  async function label(index:number,content:string){
    if(labels[index]===content)return
    const {containerID,containerName}=textObject[index]
    const ok=await bridge.textContainerUpgrade(new TextContainerUpgrade({
      containerID,containerName,contentOffset:0,contentLength:0,content,
    }))
    if(!ok)throw Error('G2 text failed')
    labels[index]=content
  }
  async function flush(){
    if(busy)return
    busy=true
    try{
      while(next){
        const v:HudView=next
        next=undefined
        const c=v.conversation!
        const message=c.suggestion?.kind==='message'?c.suggestion.text:''
        const {why,say}=adviceBlocks(message)
        await label(1,why)
        await label(2,say)
        if(message)displayed(message)
        const width=Math.max(0,...c.turns.filter(r=>r.who==='other').map(r=>glyphs(r.text)))
        const growing=width>previousWidth
        // Extend the outline before filling it. When shrinking, remove old
        // letters before moving the border across their previous position.
        if(!growing)await label(0,lensText(c.turns))
        const headerKey=c.title+' '+c.status
        const outlineKey=JSON.stringify([!!message,width,captionSlots(c.turns).map(t=>t?.who==='other')])
        if(header===headerKey&&outline===outlineKey){
          if(growing)await label(0,lensText(c.turns))
          continue
        }
        compose(canvas,v,false)
        // The G2 receives each half separately. Extend the left half to the
        // seam before adding a right cap. Remove the cap first on shrink.
        for(const i of growing?[0,1,2,3]:[0,1,3,2]){
          if(i<2?header===headerKey:outline===outlineKey)continue
          const {containerID,containerName,height,xPosition,yPosition}=imageObject[i]
          tile.height=height!
          tile.getContext('2d')!.drawImage(canvas,-xPosition!,-yPosition!)
          const png=tile.toDataURL().split(',')[1]
          if(sent[i]===png)continue
          const result:unknown=await bridge.updateImageRawData(new ImageRawDataUpdate({
            containerID,containerName,imageData:Array.from(atob(png),c=>c.charCodeAt(0))
          }))
          if(result!==true&&result!=='success'&&result!==0)throw Error('G2 tile failed')
          sent[i]=png
        }
        if(growing)await label(0,lensText(c.turns))
        header=headerKey;outline=outlineKey;previousWidth=width
      }
    }catch(error){console.warn('육아 화면 전송 실패',String(error))}
    finally{busy=false;if(next)void flush()}
  }
  await flush()
  return {render(v:HudView){next=v;void flush()}}
}
