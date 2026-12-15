// 시험 전용 TTS: 플래그 꺼지면 404, 접근 코드 필수, 하루 한도, 키를 응답에 안 남김
process.env.NUNCHI_ACCESS_CODE = 'test-code'
process.env.ELEVENLABS_API_KEY = 'el-test-key-not-real'
process.env.NUNCHI_TTS_PER_DAY = '1'
delete process.env.KV_REST_API_URL
delete process.env.UPSTASH_REDIS_REST_URL

const test = require('node:test')
const assert = require('node:assert')
const { config } = require('../lib/config')
const { ttsRoute } = require('../lib/tts')
const { memoryStore } = require('../lib/store')

test('tts test route: off by default, limited when on', async () => {
  const store = memoryStore()
  assert.equal((await ttsRoute(store, { text: '안녕하세요' }))[0], 404)
  config.nunchiTts.enabled = true
  const realFetch = global.fetch
  let sentKey = ''
  global.fetch = async (url, init) => {
    sentKey = init.headers['xi-api-key']
    assert.match(String(url), /text-to-speech\/.+output_format=pcm_16000/)
    return new Response(new Uint8Array([1, 2, 3, 4]))
  }
  try {
    const [status, body] = await ttsRoute(store, { text: '안녕하세요', voice: 'female' })
    assert.equal(status, 200)
    assert.equal(body.bytes, 4)
    assert.equal(sentKey, 'el-test-key-not-real')
    assert.ok(!JSON.stringify(body).includes('el-test-key'))
    assert.equal((await ttsRoute(store, { text: '두 번째' }))[0], 429)
    assert.equal((await ttsRoute(store, { text: '' }))[0], 400)
  } finally {
    global.fetch = realFetch
    config.nunchiTts.enabled = false
  }
})
