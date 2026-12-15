// 눈치코치 중계의 받아쓰기 엔드포인트 호출(서비스 레이어). 키는 서버에만 있고 앱은 접근 코드만 보낸다.
export interface SttToken {
  token: string
  url: string
  params: Record<string, string>
  at: number
}

export interface RelaySttDeps {
  relayBase: string
  relayCode: string
  fetchImpl?: typeof fetch
  now?: () => number
}

const TOKEN_TIMEOUT_MS = 4000
const BATCH_TIMEOUT_MS = 6000

export function toBase64(pcm: Int16Array): string {
  const bytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength)
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(bin)
}

export function createRelayStt(deps: RelaySttDeps) {
  const doFetch = deps.fetchImpl ?? ((...a: Parameters<typeof fetch>) => globalThis.fetch(...a))
  const now = deps.now ?? (() => Date.now())
  const post = (path: string, body: unknown, ms: number) =>
    doFetch(`${deps.relayBase}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-nunchi-code': deps.relayCode },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(ms),
    })
  return {
    /** 실시간 받아쓰기 1회용 토큰. 실패하면 이유와 함께 throw */
    async token(): Promise<SttToken> {
      const res = await post('/api/nunchi-stt-token', {}, TOKEN_TIMEOUT_MS)
      if (!res.ok) throw new Error(`token HTTP ${res.status}`)
      const d = (await res.json()) as Partial<SttToken>
      if (!d.token || !d.url) throw new Error('token shape')
      return { token: d.token, url: d.url, params: d.params ?? {}, at: now() }
    },
    /** 말 한 덩어리 일괄 받아쓰기. 실패하면 null(글자·소리는 로그에 안 남김) */
    async batch(pcm: Int16Array): Promise<string | null> {
      try {
        const res = await post('/api/nunchi-stt', { audio: toBase64(pcm) }, BATCH_TIMEOUT_MS)
        if (!res.ok) {
          console.warn(`[stt] 일괄 받아쓰기 ${res.status}`)
          return null
        }
        const d = (await res.json()) as { text?: unknown }
        return typeof d.text === 'string' ? d.text : null
      } catch (e) {
        console.warn('[stt] 일괄 받아쓰기 실패:', e instanceof Error ? e.name : String(e))
        return null
      }
    },
  }
}

export type RelayStt = ReturnType<typeof createRelayStt>
