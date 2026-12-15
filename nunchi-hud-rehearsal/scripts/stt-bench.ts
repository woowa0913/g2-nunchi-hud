// 받아쓰기·AI 지연 측정(맥에서). 같은 한국어 문장을 맥 음성(say)으로 만들어 실제 마이크처럼 100ms씩 실시간으로 넣고
//   전: 폰 안 Whisper(맥 Node에서 같은 WASM·같은 설정) + 카메라 릴레이 /api/nunchi(1단계)
//   후: ElevenLabs 실시간(눈치코치 중계 토큰) + 눈치코치 중계 2단계(fast → full)
// 를 잰다. "말 끝" = 마지막 말소리 프레임을 넣은 때. 실행: npx tsx scripts/stt-bench.ts [--only=whisper|cloud] [--n=10]
// 맥 Whisper는 폰보다 빠르다(폰 실측은 실기기에서). 글자·소리는 결과 표에만 쓰고 서버 로그에는 남지 않는다.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { createCloudStt } from '../src/asr/cloudStt'
import { CLOUD_END_SILENCE_MS } from '../src/asr/sdkMic'
import { createSegmenter, frameRms, normalizeGain } from '../src/asr/segmenter'
import { createRelayStt } from '../src/services/relayStt'
import { decodeNuance, parseLlmJson, type NuanceResult } from '../src/services/nuanceEngine'

const SENTENCES = [
  '금요일까지 가능할까요?',
  '아, 네. 한번 생각해 볼게요.',
  '이번 보고서는 조금 아쉽네요.',
  '내일 회의 시간 괜찮으세요?',
  '그건 제가 알아서 처리할게요.',
  '요즘 많이 바쁘시죠?',
  '이 부분은 다시 검토해 주시겠어요?',
  '와, 참 잘한다. 대단하시네요.',
  '점심 같이 드실래요?',
  '지난번 건은 어떻게 됐어요?',
]
const NEW_BASE = 'https://g2-nunchi-coach.vercel.app'
const OLD_URL = 'https://g2-camera-relay.vercel.app/api/nunchi'
const ROOT = path.resolve(import.meta.dirname, '..')
const arg = (k: string) => process.argv.find(a => a.startsWith(`--${k}=`))?.split('=')[1]

function readEnv(): Record<string, string> {
  const out: Record<string, string> = {}
  for (const line of fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split('\n')) {
    const m = line.match(/^([A-Z_]+)=(.*)$/)
    if (m) out[m[1]] = m[2].trim()
  }
  return out
}

function synth(text: string, dir: string, i: number): Int16Array {
  const wav = path.join(dir, `s${i}.wav`)
  execFileSync('say', ['-v', 'Yuna (Premium)', '-o', wav, '--file-format=WAVE', '--data-format=LEI16@16000', text])
  const b = fs.readFileSync(wav)
  const speech = new Int16Array(b.buffer.slice(b.byteOffset + 44, b.byteOffset + b.length))
  const pad = (s: number) => new Int16Array(16000 * s)
  const all = new Int16Array(8000 + speech.length + 24000)
  all.set(pad(0.5))
  all.set(speech, 8000)
  return all
}

/** 마지막 말소리 프레임(100ms) 끝 위치 */
function lastVoicedFrame(pcm: Int16Array): number {
  let last = 0
  for (let i = 0; i + 1600 <= pcm.length; i += 1600) if (frameRms(pcm, i, i + 1600) > 300) last = i / 1600
  return last
}

export function cer(ref: string, hyp: string): number {
  const n = (s: string) => [...s.replace(/[\s.,!?~…·'"]/g, '')]
  const a = n(ref)
  const b = n(hyp)
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)])
  for (let j = 1; j <= b.length; j++) d[0][j] = j
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
  return a.length ? d[a.length][b.length] / a.length : 0
}

async function loadWhisper() {
  const M = path.join(ROOT, 'node_modules/@fugood/node-whisper-wasm/')
  const srv = http.createServer((q, r) => r.end(fs.readFileSync(q.url === '/model' ? path.join(ROOT, 'public/voice/ggml-base-q5_1.bin') : path.join(M, 'wasm', q.url!)))).listen(8799)
  ;(globalThis as Record<string, unknown>).window = globalThis // 브라우저용 WASM 로더가 fetch를 쓰게
  const speech = await import(path.join(M, 'index.js'))
  await speech.configureWasm({ worker: false, threads: false, jsPath: `file://${M}wasm/whisper-node.js`, wasmPath: 'http://127.0.0.1:8799/whisper-node.wasm' })
  const ctx = await speech.initWhisper({ filePath: 'http://127.0.0.1:8799/model', cacheModel: false, useGpu: false, maxModelBytes: 60e6 })
  srv.close()
  return async (pcm: Int16Array) => {
    const r = await ctx.transcribeData(pcm, { language: 'ko', translate: false, maxThreads: 1, temperature: 0, temperatureInc: 0, suppressBlank: true, suppressNst: true, maxContext: 0, audioCtx: 'auto', singleSegment: true, maxTokens: 96 }).promise
    return (r.segments as Array<{ text: string; noSpeechProb?: number; avgLogprob?: number }>).filter(s => (s.noSpeechProb ?? 0) < 0.6 && (s.avgLogprob ?? 0) > -1.0).map(s => s.text.trim()).join(' ')
  }
}

interface Row { i: number; path: string; text: string; cer: number; sttMs: number; firstAiMs: number | null; fullAiMs: number | null; aiSource: string }

/** 오디오를 실시간으로 흘려 말 끝 → 확정 글자 시간을 잰다 */
async function stream(pcm: Int16Array, transcribe: (seg: Int16Array) => Promise<string>, opts: { endSilenceMs: number; hooks?: Parameters<typeof createSegmenter>[3]; onStart?: () => void }) {
  const endFrame = lastVoicedFrame(pcm)
  let tEnd = 0
  return new Promise<{ text: string; ms: number }>(resolve => {
    let done = false
    const seg = createSegmenter(
      p => {
        if (done) return
        done = true
        void transcribe(p).then(text => resolve({ text, ms: performance.now() - tEnd }))
      },
      opts.onStart,
      { endSilenceMs: opts.endSilenceMs },
      opts.hooks,
    )
    let f = 0
    const tick = () => {
      if (f * 1600 >= pcm.length) return seg.flush()
      seg.push(pcm.slice(f * 1600, (f + 1) * 1600))
      if (f === endFrame) tEnd = performance.now() + 100 // 이 프레임 끝이 말 끝
      f++
      setTimeout(tick, 100)
    }
    tick()
  })
}

async function oldAi(text: string, code: string): Promise<{ ms: number; ok: boolean }> {
  const t0 = performance.now()
  try {
    const res = await fetch(OLD_URL, { method: 'POST', headers: { 'content-type': 'application/json', 'x-relay-code': code }, body: JSON.stringify({ mode: 'WORK', transcript: text, history: [] }), signal: AbortSignal.timeout(9000) })
    await res.json()
    return { ms: performance.now() - t0, ok: res.ok }
  } catch {
    return { ms: performance.now() - t0, ok: false }
  }
}

async function newAi(text: string, code: string) {
  const t0 = performance.now()
  let first: number | null = null
  const r: NuanceResult = await decodeNuance(text, 'WORK', {
    apiFormat: 'relay', relayCode: code, apiUrl: `${NEW_BASE}/api/nunchi`, timeoutMs: 12000,
    onEarly: () => (first ??= performance.now() - t0),
  })
  const full = performance.now() - t0
  void parseLlmJson
  return { first: first ?? full, full: r.source === 'llm' ? full : null, source: r.aiFailed ? 'AI 실패' : `${r.source}/${r.stage ?? '-'}` }
}

async function main() {
  const env = readEnv()
  const n = Number(arg('n') ?? SENTENCES.length)
  const only = arg('only')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stt-bench-'))
  const audio = SENTENCES.slice(0, n).map((s, i) => synth(s, dir, i))
  const rows: Row[] = []
  if (only !== 'cloud') {
    const whisper = await loadWhisper()
    await whisper(new Int16Array(16000)) // 첫 호출 준비(폰에서도 모델은 미리 읽어 둔다)
    for (let i = 0; i < n; i++) {
      const r = await stream(audio[i], p => whisper(normalizeGain(p)), { endSilenceMs: 800 })
      const ai = await oldAi(r.text, env.NUNCHI_RELAY_CODE ?? '')
      rows.push({ i, path: 'whisper', text: r.text, cer: cer(SENTENCES[i], r.text), sttMs: r.ms, firstAiMs: r.ms + ai.ms, fullAiMs: r.ms + ai.ms, aiSource: ai.ok ? 'llm(카메라 릴레이)' : '규칙 폴백' })
      console.log(JSON.stringify(rows.at(-1)))
    }
  }
  if (only !== 'whisper') {
    const code = env.NUNCHI_ACCESS_CODE ?? ''
    const cloud = createCloudStt({ relay: createRelayStt({ relayBase: NEW_BASE, relayCode: code }) })
    cloud.warm()
    await new Promise(r => setTimeout(r, 1500))
    for (let i = 0; i < n; i++) {
      const r = await stream(audio[i], async p => (await cloud.finish(normalizeGain(p))) ?? '(실패)', {
        endSilenceMs: CLOUD_END_SILENCE_MS,
        onStart: () => cloud.begin(),
        hooks: { onFrame: f => cloud.push(f), onDiscard: () => cloud.discard() },
      })
      const ai = await newAi(r.text, code)
      rows.push({ i, path: `cloud(${cloud.lastPath})`, text: r.text, cer: cer(SENTENCES[i], r.text), sttMs: r.ms, firstAiMs: r.ms + ai.first, fullAiMs: ai.full === null ? null : r.ms + ai.full, aiSource: ai.source })
      console.log(JSON.stringify(rows.at(-1)))
    }
    cloud.close()
  }
  fs.writeFileSync(path.join(dir, 'rows.json'), JSON.stringify(rows, null, 2))
  console.log(`결과: ${path.join(dir, 'rows.json')}`)
  process.exit(0)
}

if (process.argv[1]?.endsWith('stt-bench.ts')) void main()
