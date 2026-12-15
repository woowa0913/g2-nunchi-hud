// 눈치코치 받아쓰기(ElevenLabs Scribe) 중계. 키(ELEVENLABS_API_KEY)는 이 서버 환경변수에만 있다.
// - POST /api/nunchi-stt-token: 실시간 받아쓰기(WebSocket)용 1회용 토큰을 발급한다. 앱은 이 토큰으로 ElevenLabs에 직접 붙는다
//   (소리가 이 서버를 거치지 않아 지연이 가장 짧다). 토큰은 15분 안에 한 번만 쓸 수 있다.
// - POST /api/nunchi-stt: 실시간 연결이 막힌 기기용 예비 경로. 말 한 덩어리(PCM 16kHz s16le, base64)를 받아 일괄 받아쓰기를 한다.
// 소리와 받아쓴 글자는 저장하지도 로그에 남기지도 않는다(상태 코드·길이만).
const { config } = require('./config')

class SttError extends Error {
  constructor(status, message) { super(message); this.status = status }
}

const EL_BASE = 'https://api.elevenlabs.io'
const kstDay = now => new Date(now + 9 * 3600 * 1000).toISOString().slice(0, 10)

// 오너 ElevenLabs 크레딧 보호: 토큰(연결)과 일괄 요청을 따로 센다
async function takeQuota(store, kind, now = Date.now()) {
  const lim = config.nunchiStt.limits[kind]
  const perMin = await store.incr(`nunchi:stt:${kind}:m:${Math.floor(now / 60000)}`, 120)
  if (perMin > lim.perMinute) throw new SttError(429, '받아쓰기 요청이 몰렸어요. 잠시 뒤 다시 말해 주세요.')
  const perDay = await store.incr(`nunchi:stt:${kind}:d:${kstDay(now)}`, 2 * 86400)
  if (perDay > lim.perDay) throw new SttError(429, '오늘 받아쓰기 한도를 다 썼어요. 폰 안 받아쓰기로 바꿀게요.')
}

function requireKey() {
  if (!config.nunchiStt.apiKey) throw new SttError(503, '받아쓰기 서버 설정이 없어요')
}

async function elFetch(path, init, what) {
  let res
  try {
    res = await fetch(EL_BASE + path, { ...init, signal: AbortSignal.timeout(config.nunchiStt.timeoutMs) })
  } catch (e) {
    console.error(`[nunchi-stt] ${what} fetch failed`, e instanceof Error ? e.name : '')
    throw new SttError(504, '받아쓰기 응답이 늦어요')
  }
  if (!res.ok) {
    // 본문에 키 일부나 입력이 섞일 수 있어 상태만 남긴다
    console.error(`[nunchi-stt] ${what} HTTP`, res.status)
    throw new SttError(res.status === 429 ? 429 : 502, `받아쓰기 요청 실패 (${res.status})`)
  }
  return res.json().catch(() => { throw new SttError(502, '받아쓰기 응답 형식이 달라요') })
}

/** 실시간 받아쓰기 연결 설정. 앱은 이 값을 그대로 WebSocket 주소에 붙인다(설정을 서버에서 바꿀 수 있게) */
function realtimeParams() {
  const c = config.nunchiStt
  return {
    model_id: c.realtimeModel,
    audio_format: 'pcm_16000',
    language_code: c.language,
    commit_strategy: 'manual', // 말 끝은 앱의 음량 판단(쉼)이 정한다: 화자 구분 숫자와 덩어리를 맞추려고
    ...(c.zeroRetention ? { enable_logging: 'false' } : {}),
  }
}

/** POST /api/nunchi-stt-token */
async function sttTokenRoute(store) {
  try {
    requireKey()
    await takeQuota(store, 'token')
    const c = config.nunchiStt
    const q = new URLSearchParams({ max_session_duration_seconds: String(c.sessionSec) })
    const data = await elFetch(`/v1/single-use-token/realtime_scribe?${q}`, { method: 'POST', headers: { 'xi-api-key': c.apiKey } }, 'token')
    if (typeof data?.token !== 'string' || !data.token) throw new SttError(502, '받아쓰기 토큰을 받지 못했어요')
    return [200, { ok: true, token: data.token, url: 'wss://api.elevenlabs.io/v1/speech-to-text/realtime', params: realtimeParams(), expiresInSec: 15 * 60 }]
  } catch (e) {
    if (e instanceof SttError) return [e.status, { error: e.message }]
    throw e
  }
}

/** POST /api/nunchi-stt { audio: base64(PCM 16kHz s16le mono) } → { text } */
async function sttBatchRoute(store, body) {
  try {
    const c = config.nunchiStt
    const audio = typeof body?.audio === 'string' ? body.audio : ''
    if (!audio || !/^[A-Za-z0-9+/]+={0,2}$/.test(audio)) return [400, { error: '소리가 비어 있어요' }]
    if (audio.length > c.maxAudioChars) return [413, { error: '말이 너무 길어요' }]
    requireKey()
    await takeQuota(store, 'batch')
    const pcm = Buffer.from(audio, 'base64')
    const form = new FormData()
    form.append('model_id', c.batchModel)
    form.append('language_code', c.language)
    form.append('file_format', 'pcm_s16le_16')
    form.append('tag_audio_events', 'false')
    form.append('timestamps_granularity', 'none')
    form.append('file', new Blob([pcm], { type: 'application/octet-stream' }), 'speech.pcm')
    const q = c.zeroRetention ? '?enable_logging=false' : ''
    const data = await elFetch(`/v1/speech-to-text${q}`, { method: 'POST', headers: { 'xi-api-key': c.apiKey }, body: form }, 'batch')
    return [200, { ok: true, text: String(data?.text ?? '').trim(), seconds: pcm.length / 32000 }]
  } catch (e) {
    if (e instanceof SttError) return [e.status, { error: e.message }]
    throw e
  }
}

module.exports = { sttTokenRoute, sttBatchRoute, realtimeParams, SttError }
