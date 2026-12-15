import {configureRelay} from "./relay"
import {ServiceError} from './provider'
import { attachScribe } from './scribe'
import { createServer } from 'vite'
import { fileURLToPath } from 'node:url'
import { decide } from './decide'
import { createParentMemory } from './parentMemory'
configureRelay()
const wiki=createParentMemory()
let generation=0

const host='127.0.0.1',port=5226
const server=await createServer({
  root:fileURLToPath(new URL('../',import.meta.url)),configFile:false,envFile:false,cacheDir:'parenting/node_modules/.vite',
  define:{__PARENT_SIMULATOR__:true,__PARENT_MEMORY__:process.env.NUNCHI_PARENT_MEMORY==='1'},
  server:{host,port,strictPort:true,cors:false,watch:{ignored:['**/parenting/bench/*.json','**/parenting/bench/*/*.json','**/coach-results.json','**/replay-results.json']}},
  plugins:[{name:'parenting-only',enforce:'pre',
    resolveId(source,importer){
      if(source==='./hud/appFlow'&&importer===fileURLToPath(new URL('../src/main.ts',import.meta.url)))
        return fileURLToPath(new URL('./simulatorFlow.ts',import.meta.url))
    },
    configureServer(vite){
    vite.middlewares.use((req,res,next)=>{
      const path=req.url?.split('?')[0]
      if(path?.startsWith('/api/')||path?.startsWith('/llm/')){
        res.writeHead(404)
        return res.end()
      }
      next()
    })
    vite.middlewares.use('/parenting/coach',async(req,res)=>{
      const send=(status:number,data:unknown)=>{
        if(res.destroyed)return
        res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'})
        res.end(JSON.stringify(data))
      }
      if(req.method!=='POST'||req.headers.origin!=='http://'+host+':'+port||req.headers.host!==host+':'+port||
        req.headers['content-type']!=='application/json')return send(403,{})
      const version=generation
      const stop=new AbortController()
      res.on('close',()=>stop.abort())
      try {
        let raw=''
        req.setEncoding('utf8')
        for await(const chunk of req){
          raw+=chunk
          if(raw.length>3500)return send(413,{})
        }
        const {text,previous,quality,remember,speaker,sample,operation,preview}=JSON.parse(raw)
        if(operation==='list')return send(200,await wiki.list())
        if(operation==='clear'){
          generation++
          await wiki.clear()
          return send(200,{facts:[],events:[],waiting:0,failures:0})
        }
        if(typeof text!=='string'||!text.trim()||!Array.isArray(previous)||!previous.every(v=>typeof v==='string')||
          (speaker!=='parent'&&speaker!=='child'))return send(400,{})
        const result=await decide({mode:'PARENT',text:text.slice(0,250),speaker:speaker==='parent'?'parent':'child',
          previous:previous.slice(-6).map(v=>v.slice(0,160))},stop.signal,quality===true,
          remember===true&&sample===false&&preview!==true?wiki:undefined,()=>generation===version,preview===true)
        send(200,result)
      } catch(e) {
        if(stop.signal.aborted)return
        const code=e instanceof ServiceError?e.message:'coach processing'
        console.warn('PARENT_SERVICE_ERROR',code)
        send(502,{error:code})
      }
    })
  }}],
})
attachScribe(server.httpServer as import('node:http').Server,host+':'+port)
server.httpServer?.once('close',()=>wiki.close())
await server.listen()
console.log('눈치코치 육아  http://127.0.0.1:5226/parenting/')
