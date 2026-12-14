// 음성 인식 모델(Whisper base Q5_1, MIT)을 public/voice/에 받아 SHA-256으로 확인한다.
// 60MB라 저장소에 넣지 않는다. 이미 맞는 파일이 있으면 다시 받지 않는다. 해시가 다르면 실패한다.
import { createHash } from 'node:crypto'
import { createReadStream, existsSync } from 'node:fs'
import { mkdir, rename, rm, writeFile } from 'node:fs/promises'

const URL = 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base-q5_1.bin'
const SHA256 = '422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898'
const DIR = new globalThis.URL('../public/voice/', import.meta.url)
const FILE = new globalThis.URL('ggml-base-q5_1.bin', DIR)
const TMP = new globalThis.URL('ggml-base-q5_1.bin.part', DIR)

function hash(path) {
  return new Promise((resolve, reject) => {
    const h = createHash('sha256')
    createReadStream(path).on('data', d => h.update(d)).on('end', () => resolve(h.digest('hex'))).on('error', reject)
  })
}

if (existsSync(FILE) && await hash(FILE) === SHA256) {
  console.log('model ok')
  process.exit(0)
}
await mkdir(DIR, { recursive: true })
const res = await fetch(URL, { signal: AbortSignal.timeout(10 * 60_000) })
if (!res.ok) throw new Error(`model download failed: HTTP ${res.status}`)
await writeFile(TMP, Buffer.from(await res.arrayBuffer()))
const got = await hash(TMP)
if (got !== SHA256) {
  await rm(TMP)
  throw new Error(`model checksum mismatch: ${got}`)
}
await rename(TMP, FILE)
console.log('model downloaded')
