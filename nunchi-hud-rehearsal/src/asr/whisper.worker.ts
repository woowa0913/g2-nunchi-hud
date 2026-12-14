// 폰 WebView 안에서 Whisper base Q5_1(whisper.cpp WASM)로 한국어를 받아쓴다. 키·서버가 필요 없다.
// 대화는 문장이 이어지므로 모델을 한 번만 읽어 두고 덩어리마다 재사용한다(CheckGlass는 녹음 1회마다 새로 읽음).
// @fugood/node-whisper-wasm 1.2.0-rc.3, whisper.cpp, Whisper base Q5_1 모두 MIT.
interface InitMsg { type: 'init'; api: string; js: string; wasm: string; model: string }
interface RunMsg { type: 'run'; id: number; pcm: Int16Array }
type Msg = InitMsg | RunMsg
type Context = Awaited<ReturnType<typeof import('@fugood/node-whisper-wasm').initWhisper>>

const MODEL_BYTE_LIMIT = 60_000_000
let ready: Promise<Context> | null = null

function load(m: InitMsg): Promise<Context> {
  return (async () => {
    if (![m.api, m.js, m.wasm, m.model].every(p => new URL(p).origin === self.location.origin)) {
      throw new Error('앱 밖의 파일은 읽지 않아요')
    }
    const speech: typeof import('@fugood/node-whisper-wasm') = await import(/* @vite-ignore */ m.api)
    speech.configureWasm({ worker: false, threads: false, jsPath: m.js, wasmPath: m.wasm })
    return speech.initWhisper({ filePath: m.model, cacheModel: false, useGpu: false, maxModelBytes: MODEL_BYTE_LIMIT })
  })()
}

self.onmessage = async ({ data }: MessageEvent<Msg>) => {
  if (data.type === 'init') {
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
