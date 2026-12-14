// 폰 WebView 안에서 Whisper base Q5_1(whisper.cpp WASM)로 한국어를 받아쓴다. 키·서버가 필요 없다.
// 대화는 문장이 이어지므로 모델을 한 번만 읽어 두고 덩어리마다 재사용한다(CheckGlass는 녹음 1회마다 새로 읽음).
// 초기화에 실패한 워커는 다시 쓰지 않는다: configureWasm은 런타임을 한 번 읽으면 다시 부를 수 없어서(2차 오류)
// 클라이언트(localWhisper.ts)가 이 워커를 끝내고 새로 만든다.
// @fugood/node-whisper-wasm 1.2.0-rc.3, whisper.cpp, Whisper base Q5_1 모두 MIT.
import { MODEL_BYTES, MODEL_FILE, fetchVerifiedModel } from './modelCheck'

interface InitMsg { type: 'init'; api: string; js: string; wasm: string; model: string }
interface RunMsg { type: 'run'; id: number; pcm: Int16Array }
type Msg = InitMsg | RunMsg
type Speech = typeof import('@fugood/node-whisper-wasm')
type Context = Awaited<ReturnType<Speech['initWhisper']>>
interface WasmFs { mkdir(p: string): void; writeFile(p: string, d: Uint8Array): void }

const VIRTUAL_PATH = `/models/${MODEL_FILE}`
let ready: Promise<Context> | null = null
let initStarted = false

/** 실패한 단계를 이유 앞에 붙여 어디서 멈췄는지 보이게 한다 */
async function step<T>(name: string, fn: () => Promise<T> | T): Promise<T> {
  try {
    return await fn()
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    throw new Error(msg.startsWith('음성 모델') ? msg : `${name}: ${msg}`)
  }
}

async function load(m: InitMsg): Promise<Context> {
  if (![m.api, m.js, m.wasm, m.model].every(p => new URL(p).origin === self.location.origin)) {
    throw new Error('앱 밖의 파일은 읽지 않아요')
  }
  // 모델부터 받아 검증한다. HTML·잘린 파일이면 WASM을 띄우기 전에 원인이 그대로 보인다.
  const bytes = await step('모델 받기', () => fetchVerifiedModel(m.model))
  const speech: Speech = await step('WASM 스크립트', () => import(/* @vite-ignore */ m.api))
  await step('WASM 설정', () => speech.configureWasm({ worker: false, threads: false, jsPath: m.js, wasmPath: m.wasm }))
  const runtime = (await step('WASM 시작', () => speech.loadWasmModule())) as { FS?: WasmFs }
  // 검증한 바이트를 WASM 파일시스템에 바로 쓴다. 라이브러리가 같은 60MB를 다시 받지 않게(폰 메모리).
  let filePath = m.model
  if (runtime.FS) {
    const fs = runtime.FS
    try {
      fs.mkdir('/models')
    } catch {
      // 이미 있음
    }
    await step('모델 쓰기', () => fs.writeFile(VIRTUAL_PATH, bytes))
    filePath = VIRTUAL_PATH
  }
  return step('모델 초기화', () =>
    speech.initWhisper({ filePath, cacheModel: false, useGpu: false, maxModelBytes: MODEL_BYTES + 1 }),
  )
}

self.onmessage = async ({ data }: MessageEvent<Msg>) => {
  if (data.type === 'init') {
    if (initStarted && !ready) {
      self.postMessage({ type: 'error', message: '이 워커는 이미 초기화에 실패했어요(새 워커 필요)' })
      return
    }
    initStarted = true
    ready ??= load(data)
    try {
      await ready
      self.postMessage({ type: 'ready' })
    } catch (err) {
      ready = null
      self.postMessage({ type: 'error', message: err instanceof Error ? err.message : String(err) })
    }
    return
  }
  const { id, pcm } = data
  try {
    if (!ready) throw new Error('모델을 아직 불러오지 않았어요')
    const context = await ready
    const result = await context.transcribeData(pcm, {
      language: 'ko', translate: false, maxThreads: 1, temperature: 0, temperatureInc: 0,
      suppressBlank: true, suppressNst: true, maxContext: 0,
      // 짧은 말에 30초 창 전체를 인코딩하지 않게 입력 길이에 맞춘다(대화 지연을 줄이는 핵심 설정).
      audioCtx: 'auto', singleSegment: true, maxTokens: 96,
    }).promise
    const text = result.segments
      .filter(s => (s.noSpeechProb ?? 0) < 0.6 && (s.avgLogprob ?? 0) > -1.0)
      .map(s => s.text.trim())
      .join(' ')
    self.postMessage({ type: 'text', id, text })
  } catch (err) {
    self.postMessage({ type: 'text', id, text: '', error: err instanceof Error ? err.message : String(err) })
  } finally {
    pcm.fill(0) // 원음은 남기지 않는다
  }
}
