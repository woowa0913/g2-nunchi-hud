// 시험 전용 음성 만들기(ElevenLabs TTS) 중계. 시뮬레이터 음성 시험에 넣을 문장을 만들 때만 잠깐 켠다.
// - NUNCHI_TTS_TEST=1일 때만 열린다(기본 꺼짐 → 404). 접근 코드 필수, 하루 한도 낮음(기본 12).
// - 미리 만든 기본 음성만 쓴다(음성 클론 없음). 글자·소리는 저장하지도 로그에 남기지도 않는다.
const { config } = require('./config')

const EL_BASE = 'https://api.elevenlabs.io'
// ElevenLabs 기본(premade) 음성: 다국어 모델로 한국어를 읽는다
const VOICES = { female: 'EXAVITQu4vr4xnSDxMaL', male: 'JBFqnCBsd6RMkjVDRZzb' }
const kstDay = now => new Date(now + 9 * 3600 * 1000).toISOString().slice(0, 10)

/** POST /api/nunchi-tts {text, voice: 'female'|'male'} → {audio: base64 PCM 16kHz s16le mono} */
async function ttsRoute(store, body, now = Date.now()) {
  const c = config.nunchiTts
  if (!c.enabled) return [404, { error: 'not found' }]
  if (!config.nunchiStt.apiKey) return [503, { error: '음성 서버 설정이 없어요' }]
  const text = typeof body?.text === 'string' ? body.text.trim() : ''
  const voice = VOICES[body?.voice] ?? VOICES.female
  if (!text || text.length > c.maxChars) return [400, { error: '문장이 비었거나 너무 길어요' }]
  const used = await store.incr(`nunchi:tts:d:${kstDay(now)}`, 2 * 86400)
  if (used > c.perDay) return [429, { error: '오늘 시험 음성 한도를 다 썼어요' }]
  let res
  try {
    res = await fetch(`${EL_BASE}/v1/text-to-speech/${voice}?output_format=pcm_16000`, {
      method: 'POST',
      headers: { 'xi-api-key': config.nunchiStt.apiKey, 'content-type': 'application/json' },
      body: JSON.stringify({ text, model_id: c.model, language_code: 'ko' }),
      signal: AbortSignal.timeout(15000),
    })
  } catch (e) {
    console.error('[nunchi-tts] fetch failed', e instanceof Error ? e.name : '')
    return [504, { error: '음성 응답이 늦어요' }]
  }
  if (!res.ok) {
    console.error('[nunchi-tts] HTTP', res.status)
    return [502, { error: `음성 요청 실패 (${res.status})` }]
  }
  const audio = Buffer.from(await res.arrayBuffer())
  return [200, { ok: true, audio: audio.toString('base64'), bytes: audio.length }]
}

module.exports = { ttsRoute, VOICES }
