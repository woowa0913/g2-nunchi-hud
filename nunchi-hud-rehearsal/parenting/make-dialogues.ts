import {execFileSync as run} from 'node:child_process'
import {mkdirSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {dialogues} from './short-dialogues'
const temp=mkdtempSync(join(tmpdir(),'parenting-wav-'))
mkdirSync('dialogues',{recursive:true})
function say(text:string,voice:string){
  const path=join(temp,'voice.aiff')
  run('say',['-v',voice+' (한국어(한국))','-r','165','-o',path,text])
  return run('ffmpeg',['-loglevel','error','-i',path,'-ar','16000','-ac','1','-f','s16le','-'])
}
try{
  for(const [i,[name,parent,child]] of dialogues.entries()){
    const pcm=Buffer.concat([Buffer.alloc(4800),say(parent,'Eddy'),Buffer.alloc(25600),say(child,'Yuna'),Buffer.alloc(38400)])
    const header=Buffer.alloc(44)
    header.write('RIFF');header.writeUInt32LE(pcm.length+36,4);header.write('WAVEfmt ',8)
    header.writeUInt32LE(16,16);header.writeUInt16LE(1,20);header.writeUInt16LE(1,22)
    header.writeUInt32LE(16000,24);header.writeUInt32LE(32000,28);header.writeUInt16LE(2,32)
    header.writeUInt16LE(16,34);header.write('data',36);header.writeUInt32LE(pcm.length,40)
    writeFileSync('dialogues/'+(i+1)+'.wav',Buffer.concat([header,pcm]))
    console.log(i+1,name,pcm.length/32000)
  }
}finally{rmSync(temp,{recursive:true,force:true})}
