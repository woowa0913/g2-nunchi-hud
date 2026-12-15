import {execFileSync} from 'node:child_process'
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'
process.chdir(fileURLToPath(new URL('.',import.meta.url)))
const scripts=JSON.parse(readFileSync('scripts.json','utf8'))
const key=process.env.NUNCHI_ELEVENLABS_API_KEY||execFileSync('/usr/bin/security',['find-generic-password','-s','tidy-glass.elevenlabs','-w'],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim()
const dir='neural'
mkdirSync(dir,{recursive:true})
const selected=process.argv.slice(2).map(Number)
for(const [index,[title,expected,...lines]] of scripts.entries()){
 const id=index+1
 if(selected.length&&!selected.includes(id))continue
 const body=JSON.stringify({model_id:'eleven_v4',language_code:'ko',inputs:lines.map((text,i)=>({voice_id:i%2?'EXAVITQu4vr4xnSDxMaL':'cjVigY5qzO86Huf0OWal',text}))})
 const hash=createHash('sha256').update(body).digest('hex')
 const file=dir+'/'+id
 if(existsSync(file+'.wav')&&existsSync(file+'.sha')&&readFileSync(file+'.sha','utf8')===hash)continue
 const response=await fetch('https://api.elevenlabs.io/v1/text-to-dialogue',{method:'POST',redirect:'error',headers:{'xi-api-key':key,'Content-Type':'application/json'},body,signal:AbortSignal.timeout(95000)})
 if(!response.ok){const err=await response.json();throw Error('ElevenLabs '+response.status+' '+String(err.detail?.status??'').slice(0,50))}
 const raw=Buffer.from(await response.arrayBuffer())
 execFileSync('ffmpeg',['-loglevel','error','-y','-i','pipe:0','-ar','16000','-ac','1','-af','adelay=180:all=1,apad=pad_dur=1.4','-map_metadata','-1','-fflags','+bitexact','-flags:a','+bitexact','-c:a','pcm_s16le',file+'.wav'],{input:raw})
 const wav=readFileSync(file+'.wav')
 if(wav.toString('ascii',36,40)!=='data'||wav.length<32000*12)throw Error('Check WAV '+id)
 writeFileSync(file+'.sha',hash)
 console.log(id,title,Math.round(wav.length/32000)+'s',response.headers.get('character-cost'))
}
