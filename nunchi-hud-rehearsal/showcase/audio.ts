// 16 kHz mono signed PCM -> 8 kHz G.711 μ-law for congested venue Wi-Fi.
export function compact(pcm:Buffer){
  const out=Buffer.alloc(pcm.length>>2)
  for(let i=0;i<out.length;i++){
    const v=(pcm.readInt16LE(i*4)+pcm.readInt16LE(i*4+2))>>1
    const magnitude=Math.min(32635,Math.abs(v))+132
    const exp=24-Math.clz32(magnitude)
    const mantissa=(magnitude>>(exp+3))&15
    out[i]=~((v<0?128:0)|(exp<<4)|mantissa)&255
  }
  return out
}
