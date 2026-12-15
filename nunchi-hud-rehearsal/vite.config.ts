import { existsSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import { conversationCaptures } from './scripts/captureServer'
import { GATEWAY_TIMEOUT_MS } from './src/services/nuanceEngine'

// 음성 모델(public/voice, git 제외)이 없으면 개발 서버가 index.html을 HTTP 200으로 대신 돌려줘
// 폰이 HTML을 모델로 읽고 실패했다(2026-12-14). 없으면 404로 분명히 알리고, 빌드는 멈춘다.
// 크기는 src/asr/modelCheck.ts MODEL_BYTES와 같다.
const MODEL_URL = '/voice/ggml-base-q5_1.bin'
const MODEL_BYTES = 59_707_625
function voiceModel(): Plugin {
  const file = new URL(`./public${MODEL_URL}`, import.meta.url)
  const ok = () => existsSync(file) && statSync(file).size === MODEL_BYTES
  const hint = `음성 모델이 없거나 크기가 다릅니다: public${MODEL_URL} (npm run model)`
  return {
    name: 'nunchi-voice-model',
    configureServer(server) {
      if (!ok()) server.config.logger.warn(`[nunchi] ${hint}`)
      server.middlewares.use((req, res, next) => {
        if (req.url?.split('?')[0] !== MODEL_URL || ok()) return next()
        res.statusCode = 404
        res.setHeader('Content-Type', 'text/plain; charset=utf-8')
        res.end(hint)
      })
    },
    buildStart() {
      if (!ok()) this.error(hint)
    },
  }
}

// 사내 LLM 게이트웨이(OpenAI 호환) 설정은 .env의 LLM_API_URL / LLM_API_KEY(또는 DS41_API_KEY) / LLM_MODEL로 받는다.
// VITE_ 접두사가 없으므로 키는 브라우저 번들에 들어가지 않고, 개발 서버 프록시(/llm)가 요청에 붙인다.
// 게이트웨이가 브라우저 직접 호출(CORS)을 받지 않기 때문에 프록시가 필요하다.
// 배포 빌드(vite build → evenhub pack)에는 LLM 키를 넣지 않는다. 프록시는 개발 서버에만 있고,
// VITE_ 키는 번들에 그대로 박히기 때문이다. 배포본은 NUNCHI_ACCESS_CODE가 있으면 눈치코치 중계 서버(/api/nunchi)로
// AI 해석을 받고(키는 서버에만), 없거나 실패하면 룰 폴백으로 동작한다.
export default defineConfig(({ mode, command }) => {
  const isBuild = command === 'build'
  // 가벼운 배포판(Even Hub 업로드용): 폰 안 Whisper(모델 60MB·wasm)를 빼고 클라우드 받아쓰기만 쓴다.
  // 개발 서버·시뮬레이터는 그대로 Whisper를 둔다. public/에는 음성 모델만 있어 통째로 뺀다.
  const lite = process.env.NUNCHI_LITE === '1'
  const fileEnv = loadEnv(mode, process.cwd(), '')
  const env = isBuild ? {} as Record<string, string> : fileEnv
  // 실기기 AI·받아쓰기: 눈치코치 중계(g2-nunchi-coach) 접근 코드(비공개 베타 코드, OpenAI·ElevenLabs 키 아님)는 빌드에도 굽는다.
  // 키는 서버에만 있다.
  const relayCode = fileEnv.NUNCHI_ACCESS_CODE || ''
  const apiUrl = (env.LLM_API_URL || '').replace(/\/+$/, '')
  const apiKey = env.LLM_API_KEY || env.DS41_API_KEY || ''
  const model = env.LLM_MODEL || ''
  const enabled = Boolean(apiUrl && apiKey && model)
  if (apiUrl && !enabled) {
    console.warn('[nunchi] LLM_API_URL은 있지만 LLM_API_KEY(또는 DS41_API_KEY)나 LLM_MODEL이 비어 있어 룰 폴백으로 동작합니다.')
  }
  const target = enabled ? new URL(apiUrl) : null
  return {
    plugins: [...(lite ? [] : [voiceModel()]), conversationCaptures({ directory: fileURLToPath(new URL('../captures', import.meta.url)), environment: fileEnv, fetchImpl: fetch })],
    server: {
      // AI 프록시가 켜져 있으면 이 PC에서만 접속을 받는다. 같은 와이파이의 다른 기기가 /llm을 통해 키를 빌려 쓰지 못하게 한다.
      host: enabled ? 'localhost' : true,
      port: 5173,
      proxy: target
        ? {
            '/llm': {
              target: target.origin,
              changeOrigin: true,
              rewrite: path => path.replace(/^\/llm/, target.pathname.replace(/\/+$/, '')),
              headers: { authorization: `Bearer ${apiKey}` },
            },
          }
        : undefined,
    },
    define: {
      __LLM_PROXY__: JSON.stringify(enabled),
      __LLM_MODEL__: JSON.stringify(model),
      __LLM_TIMEOUT_MS__: JSON.stringify(Number(env.LLM_TIMEOUT_MS) || GATEWAY_TIMEOUT_MS),
      __RELAY_CODE__: JSON.stringify(relayCode),
      ...(isBuild
        ? { 'import.meta.env.VITE_LLM_API_KEY': '""' }
        : {}),
    },
    build: { target: 'esnext' },
    ...(lite
      ? {
          publicDir: false as const,
          resolve: { alias: [{ find: /^\.\/localWhisper$/, replacement: fileURLToPath(new URL('./src/asr/noWhisper.ts', import.meta.url)) }] },
        }
      : {}),
  }
})
