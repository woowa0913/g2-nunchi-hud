import { defineConfig, loadEnv } from 'vite'

// 사내 LLM 게이트웨이(OpenAI 호환) 설정은 .env의 LLM_API_URL / LLM_API_KEY(또는 DS41_API_KEY) / LLM_MODEL로 받는다.
// VITE_ 접두사가 없으므로 키는 브라우저 번들에 들어가지 않고, 개발 서버 프록시(/llm)가 요청에 붙인다.
// 게이트웨이가 브라우저 직접 호출(CORS)을 받지 않기 때문에 프록시가 필요하다.
// 배포 빌드(vite build → evenhub pack)에는 LLM·STT 설정을 넣지 않는다. 프록시는 개발 서버에만 있고,
// VITE_ 키는 번들에 그대로 박히기 때문이다. 배포본은 네트워크 없이 룰 폴백으로만 동작한다.
export default defineConfig(({ mode, command }) => {
  const isBuild = command === 'build'
  const env = isBuild ? {} as Record<string, string> : loadEnv(mode, process.cwd(), '')
  const apiUrl = (env.LLM_API_URL || '').replace(/\/+$/, '')
  const apiKey = env.LLM_API_KEY || env.DS41_API_KEY || ''
  const model = env.LLM_MODEL || ''
  const enabled = Boolean(apiUrl && apiKey && model)
  if (apiUrl && !enabled) {
    console.warn('[nunchi] LLM_API_URL은 있지만 LLM_API_KEY(또는 DS41_API_KEY)나 LLM_MODEL이 비어 있어 룰 폴백으로 동작합니다.')
  }
  const target = enabled ? new URL(apiUrl) : null
  return {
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
      __LLM_TIMEOUT_MS__: JSON.stringify(Number(env.LLM_TIMEOUT_MS) || 4000),
      ...(isBuild
        ? { 'import.meta.env.VITE_LLM_API_KEY': '""', 'import.meta.env.VITE_STT_API_KEY': '""' }
        : {}),
    },
    build: { target: 'esnext' },
  }
})
