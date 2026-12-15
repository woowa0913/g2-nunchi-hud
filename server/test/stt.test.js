// 눈치코치 받아쓰기 중계: 접근 코드, 키 없음 503, 토큰 발급, 일괄 받아쓰기, 크기·횟수 제한, 키·발화를 로그·응답에 안 남김
process.env.NUNCHI_ACCESS_CODE = 'test-code'
process.env.ELEVENLABS_API_KEY = 'el-test-key-not-real'
process.env.NUNCHI_STT_TOKEN_PER_MINUTE = '2'
process.env.NUNCHI_STT_PER_MINUTE = '2'
delete process.env.KV_REST_API_URL
delete process.env.UPSTASH_REDIS_REST_URL

const test = require('node:test')
const assert = require('node:assert')
const { createServer } = require('../dev')
const { config } = require('../lib/config')
const { realtimeParams } = require('../lib/stt')

const SECRET_TEXT = '비밀 받아쓰기 문장'

test('stt relay: token, batch, limits, no key or text in logs', async t => {
  const realFetch = global.fetch
  const calls = []
  const logs = []
  const realErr = console.error
  console.error = (...a) => { logs.push(a.map(String).join(' ')) }
  t.after(() => { console.error = realErr; global.fetch = realFetch })
  const server = createServer()
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  t.after(() => server.close())
  const base = `http://127.0.0.1:${server.address().port}/api/`
  const post = (path, body = {}, code = 'test-code') => realFetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Nunchi-Code': code }, body: JSON.stringify(body) })
  let upstream = { ok: true, status: 200 }
  global.fetch = async (u, opts) => {
    if (String(u).startsWith('http://127.0.0.1')) return realFetch(u, opts)
    calls.push({ url: String(u), opts })
    return { ...upstream, json: async () => (String(u).includes('single-use-token') ? { token: 'sutkn_x' } : { text: ` ${SECRET_TEXT} ` }) }
  }

  assert.strictEqual((await post('nunchi-stt-token', {}, 'wrong')).status, 401)
  assert.strictEqual((await post('nunchi-warm')).status, 200)

  const tok = await post('nunchi-stt-token')
  assert.strictEqual(tok.status, 200)
  const tb = await tok.json()
  assert.strictEqual(tb.token, 'sutkn_x')
  assert.strictEqual(tb.params.model_id, 'scribe_v2_realtime')
  assert.strictEqual(tb.params.commit_strategy, 'manual')
  assert.strictEqual(tb.params.language_code, 'ko')
  assert.match(calls[0].url, /\/v1\/single-use-token\/realtime_scribe\?max_session_duration_seconds=900$/)
  assert.strictEqual(calls[0].opts.headers['xi-api-key'], 'el-test-key-not-real')
  assert.ok(!JSON.stringify(tb).includes('el-test-key'))

  // 일괄: 형식 검사·크기 제한·결과
  assert.strictEqual((await post('nunchi-stt', { audio: '' })).status, 400)
  assert.strictEqual((await post('nunchi-stt', { audio: 'not base64!' })).status, 400)
  assert.strictEqual((await post('nunchi-stt', { audio: 'A'.repeat(config.nunchiStt.maxAudioChars + 4) })).status, 413)
  const pcm = Buffer.alloc(32000).toString('base64') // 1초
  const ok = await post('nunchi-stt', { audio: pcm })
  assert.strictEqual(ok.status, 200)
  const ob = await ok.json()
  assert.strictEqual(ob.text, SECRET_TEXT)
  assert.strictEqual(ob.seconds, 1)
  const form = calls[1].opts.body
  assert.strictEqual(form.get('model_id'), 'scribe_v2')
  assert.strictEqual(form.get('file_format'), 'pcm_s16le_16')
  assert.strictEqual(form.get('language_code'), 'ko')

  // 업스트림 실패는 502, 키·발화는 로그에 안 남김
  upstream = { ok: false, status: 500 }
  assert.strictEqual((await post('nunchi-stt', { audio: pcm })).status, 502)
  assert.ok(logs.some(l => l.includes('[nunchi-stt] batch HTTP 500')))
  // 분당 2회: 세 번째는 429
  assert.strictEqual((await post('nunchi-stt', { audio: pcm })).status, 429)
  upstream = { ok: true, status: 200 }
  assert.strictEqual((await post('nunchi-stt-token')).status, 200)
  assert.strictEqual((await post('nunchi-stt-token')).status, 429)
  const all = logs.join('\n')
  assert.ok(!all.includes(SECRET_TEXT) && !all.includes('el-test-key'))
})

test('no key → 503 so the app falls back to on-phone Whisper', async () => {
  const saved = config.nunchiStt.apiKey
  config.nunchiStt.apiKey = ''
  try {
    const { sttTokenRoute, sttBatchRoute } = require('../lib/stt')
    const store = { incr: async () => 1 }
    assert.strictEqual((await sttTokenRoute(store))[0], 503)
    assert.strictEqual((await sttBatchRoute(store, { audio: 'AAAA' }))[0], 503)
  } finally {
    config.nunchiStt.apiKey = saved
  }
})

test('zero retention only when the account supports it', () => {
  assert.strictEqual(realtimeParams().enable_logging, undefined)
  config.nunchiStt.zeroRetention = true
  try {
    assert.strictEqual(realtimeParams().enable_logging, 'false')
  } finally {
    config.nunchiStt.zeroRetention = false
  }
})
