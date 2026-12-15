// 설정값은 여기에만 모은다. 비밀값(키·접근 코드)은 환경변수로만 받는다.
const env = process.env
const num = (v, d) => (v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : d)

const config = {
  port: num(env.PORT, 8790),
  // 앱(.ehpk)에 굽는 비공개 베타 접근 코드. Vercel(VERCEL=1)에서 비어 있으면 API가 503으로 닫힌다(fail closed)
  accessCode: env.NUNCHI_ACCESS_CODE || '',
  requireAccessCode: env.VERCEL === '1',
  // 요청 횟수 저장소(Upstash Redis REST). 비우면 메모리(인스턴스마다 따로 센다)
  redisUrl: env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL || '',
  redisToken: env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN || '',
  storeTimeoutMs: 3000,
  // 공유 DB 보호: 이 접두어 밖 키는 건드리지 않는다
  keyPrefix: 'nunchi:',
  maxBodyBytes: 1024 * 1024,
  // AI 해석(OpenAI 호환 chat/completions). 키가 없으면 MOCK 응답
  jevKey: env.JEV_API_KEY || env.NUNCHI_JEV_API_KEY || '',
  parentingModel: env.NUNCHI_PARENT_MODEL || env.NUNCHI_MODEL || 'gpt-4.1',
  openaiKey: env.OPENAI_API_KEY || '',
  openaiUrl: env.OPENAI_API_URL || 'https://api.openai.com/v1/chat/completions',
  // 1회 약 1k 토큰. 2단계(fast+full)라 한 문장에 요청 2번
  nunchi: {
    // 2026-12-15 운영 중계 실측(회사 4문장×2, 서울 리전): 2단계 gpt-4.1 p50 1.9초·p90 2.1초(gpt-4.1-mini 3.3/6.6초),
    // 1단계 gpt-5.4-mini(생각 없음) 1.9/2.1초. gpt-4.1-nano·gpt-5-nano·gpt-5-mini는 이 키에서 404
    model: env.NUNCHI_MODEL || 'gpt-4.1',
    fastModel: env.NUNCHI_FAST_MODEL || 'gpt-5.4-mini',
    fastTimeoutMs: 6000,
    // 빠른 단계를 Jev(분류 모델, lib/jevFast.js)로 고를지: 'openai'(기본) | 'jev'. 요청의 engine이 우선(비교 실측용)
    fastEngine: env.NUNCHI_FAST_ENGINE === 'jev' ? 'jev' : 'openai',
    // Jev를 기본으로 쓸 모드. 2026-12-15 운영 실측(20문장×2): Jev p50 0.40초·p90 0.56초 vs OpenAI 1.38/1.66초.
    // 육아는 공감형 후보가 잘 맞았고, 회사·연애는 구체적 질문에 엉뚱한 일반 답("점심 같이 드실래요?" → "일정 맞춰 드리겠습니다")이 떠서 뺐다
    jevModes: (env.NUNCHI_JEV_MODES || 'PARENT').split(',').map(s => s.trim()).filter(Boolean),
    // Jev가 이보다 늦으면 OpenAI 빠른 경로로 넘어간다(넘어가면 그만큼 늦어지므로 짧게)
    jevTimeoutMs: num(env.NUNCHI_JEV_TIMEOUT_MS, 2500),
    // gpt-5 계열을 고를 때 생각 깊이. 'none'이 가장 빠르다(모델이 지원하지 않으면 'minimal')
    reasoningEffort: env.NUNCHI_REASONING_EFFORT || 'none',
    timeoutMs: 12000,
    // 한 사람이 5초에 한 문장이면 분당 24회(2단계). 베타 몇 명이 동시에 써도 막히지 않게 분당 120.
    // 하루 1500회 최악 약 $3(gpt-4.1 full + gpt-5.4-mini fast)
    perMinute: num(env.NUNCHI_LIMIT_PER_MINUTE, 120),
    perDay: num(env.NUNCHI_LIMIT_PER_DAY, 1500),
    maxBodyChars: 8 * 1024,
    // 모델 실측: 미리보기 배포에서만 요청이 모델을 고를 수 있다(허용 목록 안). 운영은 항상 위 설정값
    allowModelOverride: env.VERCEL_ENV === 'preview' || env.NUNCHI_ALLOW_MODEL_OVERRIDE === '1',
    modelChoices: ['gpt-4.1-nano', 'gpt-4.1-mini', 'gpt-4o-mini', 'gpt-4o', 'gpt-4.1', 'gpt-5-nano', 'gpt-5-mini', 'gpt-5.1', 'gpt-5.2', 'gpt-5.4-mini', 'gpt-5.4-nano'],
  },
  // 받아쓰기(ElevenLabs Scribe). 키가 없으면 /api/nunchi-stt*가 503 → 앱은 폰 안 Whisper로 받아쓴다.
  // 실시간(토큰)은 말할 때만 소리를 보내므로 1시간 대화에 토큰 몇 개면 된다. 일괄 경로는 실시간이 막힌 기기용 예비.
  // 시험 전용 TTS(lib/tts.js). 운영에서는 꺼 둔다
  nunchiTts: {
    enabled: env.NUNCHI_TTS_TEST === '1',
    model: env.NUNCHI_TTS_MODEL || 'eleven_multilingual_v2',
    perDay: num(env.NUNCHI_TTS_PER_DAY, 12),
    maxChars: 80,
  },
  nunchiStt: {
    apiKey: env.ELEVENLABS_API_KEY || '',
    realtimeModel: env.ELEVENLABS_STT_REALTIME_MODEL || 'scribe_v2_realtime',
    batchModel: env.ELEVENLABS_STT_MODEL || 'scribe_v2',
    language: 'ko',
    // enable_logging=false(보관 안 함)는 ElevenLabs 엔터프라이즈 전용이라 기본은 끔. 계정이 지원하면 1로 켠다
    zeroRetention: env.ELEVENLABS_ZERO_RETENTION === '1',
    sessionSec: 15 * 60,
    timeoutMs: 8000,
    // 15초 PCM(16kHz s16le) = 480KB → base64 약 640KB
    maxAudioChars: 660 * 1024,
    limits: {
      token: { perMinute: num(env.NUNCHI_STT_TOKEN_PER_MINUTE, 6), perDay: num(env.NUNCHI_STT_TOKEN_PER_DAY, 200) },
      batch: { perMinute: num(env.NUNCHI_STT_PER_MINUTE, 30), perDay: num(env.NUNCHI_STT_PER_DAY, 1500) },
    },
  },
}
config.mock = !config.openaiKey

module.exports = { config }
