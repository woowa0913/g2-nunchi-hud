import {createServer,type ServerResponse} from 'node:http'
import {readFileSync} from 'node:fs'
import {build} from 'esbuild'
import {attachScribe} from '../parenting/scribe'
import {configureRelay,relay,remoteScene} from '../parenting/relay'
import {requestProvider} from '../parenting/provider'
import {compact} from './audio'
import {token,route,generate} from '../parenting/coach'
import {readInput,buildFastPrompt} from '../../server/lib/nunchi.js'

const port=Number(process.env.DEMO_PORT)||5198
const host='127.0.0.1:'+port
let live=true
try{configureRelay()}catch{live=false}
const file=(name:string)=>readFileSync(new URL(name,import.meta.url))
const bundle=await build({entryPoints:['showcase/stage.js'],bundle:true,format:'esm',write:false,define:{'import.meta.env':'{}'}})
const assets=new Map<string,[string,Buffer|string]>()
assets.set('/', ['text/html;charset=utf-8',file('stage.html')])
assets.set('/stage.js',['application/javascript',bundle.outputFiles[0].text])
const scenes=[1,2,3,4,5,6].map(i=>{
  const recording=file('neural/'+i+'.json')
  const {name,mode,ctx,turns}=JSON.parse(recording.toString())
  assets.set('/replay/'+i,['application/json',recording])
  assets.set('/audio/'+i,['audio/wav',file(i>4?'../parenting/neural/'+(i-4)+'.wav':'neural/'+i+'.wav')])
  // Only speaker boundaries are supplied alongside the synthetic audio in live mode.
  return {i,name,mode,ctx,roles:turns.map(({start,who}:any)=>({start,who}))}
})
assets.set('/info',['application/json',JSON.stringify({live,scenes})])
async function advise(body:any,signal:AbortSignal){
  const input=readInput(body)
  if(input.mode==='PARENT'){
    const scenario={mode:'PARENT' as const,speaker:'child' as const,text:input.transcript,previous:input.history.map((r:any)=>r.text)}
    const decision=await route(scenario,signal,{facts:false})
    if(decision.choice==='quiet')return {skip:true}
    const {text}=await generate(scenario,signal)
    if(!text)return {skip:true}
    const [line,reason]=text.split('\n')
    return {kind:'message',reason,text:line}
  }
  if(relay()){
    const response=await remoteScene(body,signal)
    if(!response.ok||!response.result)throw Error('relay')
    return response.result
  }
  const data=await requestProvider('openai','https://api.openai.com/v1/responses',token('openai')!,{
    model:'gpt-6.1-terra',store:false,reasoning:{effort:'none'},max_output_tokens:1000,
    input:buildFastPrompt(input)+'\nReturn a JSON object.',text:{format:{type:'json_object'}}
  },signal,13000)
  return JSON.parse(data.output.flatMap((x:any)=>x.content||[]).find((x:any)=>x.type==='output_text').text)
}
const viewers=new Set<ServerResponse>()
let frame=''
const server=createServer(async(req,res)=>{
  const url=req.url!.split('?')[0]
  res.setHeader('Cache-Control','no-store')
  res.setHeader('Cross-Origin-Resource-Policy','same-origin')
  res.setHeader('X-Frame-Options','DENY')
  const fail=(code:number)=>res.writeHead(code).end()
  if(req.headers.host!==host)return fail(403)
  if(req.method==='GET'){
    if(url==='/stream'){
      res.writeHead(200,{'Content-Type':'text/event-stream'})
      res.write(frame||': ready\n\n')
      viewers.add(res)
      res.on('close',()=>viewers.delete(res))
      return
    }
    const asset=assets.get(url)
    if(!asset)return fail(404)
    res.writeHead(200,{'Content-Type':asset[0]}).end(asset[1])
    return
  }
  if(req.method!=='POST'||req.headers.origin!=='http://'+host)return fail(403)
  try{
    let raw=''
    req.setEncoding('utf8')
    for await(const chunk of req){raw+=chunk;if(raw.length>16000)return fail(413)}
    const body=JSON.parse(raw)
    if(url==='/frame'){
      frame='data: '+JSON.stringify(body)+'\n\n'
      for(const viewer of viewers)viewer.write(frame)
      return res.end()
    }
    if(url!=='/advice'||!live)return fail(404)
    const controller=new AbortController()
    res.on('close',()=>controller.abort())
    const result=await advise(body,controller.signal)
    res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(result))
  }catch{if(!res.destroyed)fail(502)}
})
if(live)attachScribe(server,host,undefined,compact)
server.listen(port,'127.0.0.1',()=>console.log('http://'+host,live?'LIVE + REPLAY':'REPLAY only'))
