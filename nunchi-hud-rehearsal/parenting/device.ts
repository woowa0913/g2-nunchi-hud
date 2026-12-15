import {deviceRelay,deviceRoutes} from './deviceRelay'
// Explicit LAN rehearsal only. Never serve the source tree, private memory or Vite dev tools.
import {createServer} from 'node:http'
import {isIPv4} from 'node:net'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {execFile} from 'node:child_process'
import {build} from 'vite'
import {attachScribe} from './scribe'
import {configureRelay,relay} from './relay'
import {decide} from './decide'
import {token} from './coach'

const [mac,phone]=process.argv.slice(2)
if(!isIPv4(mac)||!isIPv4(phone)||mac==='0.0.0.0'||phone==='0.0.0.0')
  throw Error('Usage: npm run parenting:device -- <computer IPv4> <phone IPv4>')
const host=mac+':5175',monitor='127.0.0.1:5227'
configureRelay()
if(!relay())for(const service of ['elevenlabs','jev','openai'])token(service)
process.env.NUNCHI_LITE='1'
const result=await build({
  envFile:false,define:{__PARENT_SIMULATOR__:true,__PARENT_DEVICE__:true,__PARENT_MEMORY__:false,__RELAY_CODE__:JSON.stringify('device-local')},
  plugins:[{name:'parenting-device',enforce:'pre',transform(code,id){
    if(id.endsWith('/services/relayDecode.ts'))return code.replace("export const RELAY_BASE = 'https://g2-nunchi-coach.vercel.app'",'export const RELAY_BASE = location.origin')
  },resolveId(source,importer){
    if(source==='./sdkMic'&&importer===resolve('src/asr/micController.ts'))return resolve('parenting/deviceMic.ts')
    if(source==='./glasses/render'&&importer===resolve('src/main.ts'))return resolve('parenting/deviceDisplay.ts')
    if(source==='./hud/appFlow'&&importer===resolve('src/main.ts'))return resolve('parenting/simulatorFlow.ts')
  }}],
  build:{write:false,rollupOptions:{input:{app:resolve('index.html'),parent:resolve('parenting/index.html')}}}
})
const files=new Map<string,string|Uint8Array>()
for(const bundle of Array.isArray(result)?result:[result]){
  if(!('output' in bundle))throw Error('Expected static build')
  for(const f of bundle.output)files.set('/'+f.fileName,f.type==='chunk'?f.code:f.source)
}
files.set('/app.json',readFileSync('app.json'))
const page=readFileSync('parenting/monitor.html')
let latest:{png:Buffer,roles:string,sdk:string}|undefined
let expiry:ReturnType<typeof setTimeout>|undefined
createServer((req,res)=>{
  res.setHeader('Cache-Control','no-store')
  res.setHeader('Cross-Origin-Resource-Policy','same-origin')
  if(req.headers.host!==monitor)return res.writeHead(403).end()
  if(req.url==='/frame'){
    if(!latest)return res.writeHead(204).end()
    return res.writeHead(200,{'Content-Type':'image/png','X-Roles':latest.roles,'X-SDK-Roles':latest.sdk}).end(latest.png)
  }
  res.writeHead(200,{'Content-Type':'text/html;charset=utf-8'}).end(page)
}).listen(5227,'127.0.0.1')

const server=createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store')
  const fail=(code:number)=>res.writeHead(code).end()
  if(req.socket.remoteAddress!==phone||req.headers.host!==host)return fail(403)
  const path=req.url?.split('?')[0]??''
  if(req.method==='GET'||req.method==='HEAD'){
    const entry=path==='/parenting/'&&!new URL(req.url!,'http://'+host).searchParams.has('active')
    if(entry||path==='/'||path==='/parenting/')console.info('device',entry?'menu':path)
    const file=entry?'/index.html':path==='/parenting/app.json'?'/app.json':path.endsWith('/')?path+'index.html':path
    const body=files.get(file)
    if(!body)return fail(404)
    return res.writeHead(200,{'Content-Type':file.endsWith('.js')?'application/javascript':
      file.endsWith('.json')?'application/json':'text/html;charset=utf-8'}).end(body)
  }
  if(req.method!=='POST'||req.headers.origin!=='http://'+host)return fail(403)
  if(path==='/parenting/status'){
    let stage=''
    for await(const chunk of req){stage+=chunk;if(stage.length>40)return fail(413)}
    if(/^[a-z-]+$/.test(stage))console.info('device',stage)
    return fail(204)
  }
  const frame=path==='/parenting/frame'
  if(!frame&&!deviceRoutes.has(path)&&path!=='/parenting/coach')return fail(404)
  const stop=new AbortController()
  res.on('close',()=>stop.abort())
  try{
    const chunks:Buffer[]=[]
    let size=0
    for await(const chunk of req){
      size+=chunk.length
      if(size>(frame?250000:path==='/api/nunchi-stt'?650000:14000))return fail(413)
      chunks.push(chunk)
    }
    const body=Buffer.concat(chunks)
    if(deviceRoutes.has(path)){
      if(req.headers['x-nunchi-code']!=='device-local')return fail(403)
      const [status,value]=await deviceRelay(path,JSON.parse(body.toString()||'{}'),stop.signal)
      console.info('device',path,status)
      if(!res.destroyed)res.writeHead(status,{'Content-Type':'application/json'}).end(JSON.stringify(value))
      return
    }
    if(frame){
      const roles=req.headers['x-roles']
      if(typeof roles!=='string'||!/^\d+,\d+,\d+,[01]$/.test(roles)||req.headers['content-type']!=='image/png')return fail(400)
      const counts=req.headers['x-sdk-roles']
      const sdk=typeof counts==='string'&&/^\d+,\d+,\d+$/.test(counts)?counts:''
      latest={png:body,roles,sdk}
      clearTimeout(expiry)
      expiry=setTimeout(()=>{latest=undefined},3500)
      return fail(204)
    }
    const {text,previous,speaker,quality,preview}=JSON.parse(body.toString())
    if(typeof text!=='string'||!text.trim()||!Array.isArray(previous)||!previous.every(x=>typeof x==='string')||
      !['parent','child'].includes(speaker))return fail(400)
    const answer=await decide({mode:'PARENT',speaker,text:text.slice(0,250),previous:previous.slice(-6).map(x=>x.slice(0,160))},
      stop.signal,quality===true,undefined,()=>false,preview===true,true)
    if(!res.destroyed)res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(answer))
  }catch{if(!res.destroyed)fail(500)}
})
attachScribe(server,host,phone)
server.listen(5175,mac,()=>{
  const url='http://'+host+'/parenting/'
  console.log(url,'Monitor http://'+monitor)
  if(process.env.NO_QR!=='1')execFile('evenhub',['qr','--url',url,'--external','--scale','16'],err=>{
    if(err)console.warn('QR failed. Run evenhub qr --url '+url)
  })
})
