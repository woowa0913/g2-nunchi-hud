// 눈치코치 중계: 접근 코드, 입력 검사, 크기·횟수 제한, 프롬프트에 화자 정보, 발화 내용을 로그에 안 남김
process.env.NUNCHI_ACCESS_CODE = 'test-code'
process.env.NUNCHI_LIMIT_PER_MINUTE = '3'
process.env.OPENAI_API_KEY = 'test-key-not-real'
delete process.env.KV_REST_API_URL
delete process.env.UPSTASH_REDIS_REST_URL

const test = require('node:test')
const assert = require('node:assert')
const { createServer } = require('../dev')
const { buildPrompt, readInput } = require('../lib/nunchi')

const SECRET_SENTENCE = '비밀 발화 문장 검사용'

test('relay decodes with auth, limits and no transcript in logs', async t => {
  const realFetch = global.fetch
  let sent
  const logs = []
  const realErr = console.error
  console.error = (...a) => { logs.push(a.map(String).join(' ')) }
  t.after(() => { console.error = realErr })
  const server = createServer()
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  t.after(() => server.close())
  const base = `http://127.0.0.1:${server.address().port}/api/nunchi`
  const post = (body, code = 'test-code') => realFetch(base, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Nunchi-Code': code }, body: JSON.stringify(body) })
  global.fetch = async (u, opts) => {
    if (String(u).startsWith('http://127.0.0.1')) return realFetch(u, opts)
    sent = JSON.parse(opts.body)
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: '{"speaker":"me","signal":"s","intent":"i","replies":[]}' } }] }) }
  }
  t.after(() => { global.fetch = realFetch })

  assert.strictEqual((await post({ mode: 'WORK', transcript: 'x' }, 'wrong')).status, 401)
  assert.strictEqual((await post({ mode: 'NOPE', transcript: 'x' })).status, 400)
  assert.strictEqual((await post({ mode: 'WORK', transcript: 'x'.repeat(9000) })).status, 413)

  const ok = await post({ mode: 'WORK', transcript: SECRET_SENTENCE, history: [{ who: 'other', text: '안녕' }], hint: 'me', gapMs: 400 })
  assert.strictEqual(ok.status, 200)
  const body = await ok.json()
  assert.strictEqual(body.result.speaker, 'me')
  assert.strictEqual(sent.response_format.type, 'json_object')
  assert.match(sent.messages[0].content, /잠정 화자: 나\(착용자\)\. .*강한 근거/)

  // 업스트림 실패는 502, 발화 내용은 로그에 남기지 않는다
  global.fetch = async (u, opts) => String(u).startsWith('http://127.0.0.1') ? realFetch(u, opts) : { ok: false, status: 500, text: async () => SECRET_SENTENCE }
  assert.strictEqual((await post({ mode: 'LOVE', transcript: SECRET_SENTENCE })).status, 502)
  assert.ok(logs.some(l => l.includes('[nunchi] HTTP 500')))
  assert.ok(!logs.join('\n').includes(SECRET_SENTENCE))

  // 분당 3회: 네 번째는 429
  assert.strictEqual((await post({ mode: 'LOVE', transcript: SECRET_SENTENCE })).status, 502)
  assert.strictEqual((await post({ mode: 'LOVE', transcript: SECRET_SENTENCE })).status, 429)
})

test('input is clamped and prompt carries history speakers and pause', () => {
  const input = readInput({ mode: 'LOVE', transcript: '  가 '.repeat(300), history: Array.from({ length: 9 }, (_, i) => ({ who: i % 2 ? 'me' : 'bad', text: `말${i}` })), gapMs: 2500 })
  assert.ok([...input.transcript].length <= 200)
  assert.strictEqual(input.history.length, 6)
  assert.strictEqual(input.history[1].who, 'unsure')
  const p = buildPrompt(input)
  assert.match(buildPrompt(readInput({ mode: 'WORK', transcript: 'x', shownReplies: ['천천히 생각해 보세요', 1, '', 'a', 'b'] })), /보여 준 추천 답: \["천천히 생각해 보세요","1"\]/)
  assert.match(p, /나\(착용자\): 말3/)
  assert.match(p, /쉼: 2\.5초/)
  assert.match(p, /음량 정보는 없다/)
})

test('two stages: fast uses the small model and short prompt, full retries when replies repeat', async t => {
  const { config } = require('../lib/config')
  const { nunchiRoute, repeatedCount } = require('../lib/nunchi')
  const realFetch = global.fetch
  t.after(() => { global.fetch = realFetch })
  const store = { incr: async () => 1 }
  const sent = []
  let replies = ['네 알겠습니다', '확인해 볼게요', '감사합니다']
  global.fetch = async (u, opts) => {
    sent.push(JSON.parse(opts.body))
    const r = replies.map((text, i) => ({ text, likability: i * 5 }))
    replies = ['새 답 하나', '새 답 둘', '새 답 셋']
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify({ speaker: 'other', signal: 's', intent: 'i', replies: r }) } }] }) }
  }
  const [code, body] = await nunchiRoute(store, { mode: 'WORK', transcript: '금요일까지 가능할까요?', stage: 'fast' })
  assert.strictEqual(code, 200)
  assert.strictEqual(body.stage, 'fast')
  assert.strictEqual(sent[0].model, config.nunchi.fastModel)
  assert.ok((sent[0].max_tokens ?? sent[0].max_completion_tokens) > 0)
  assert.strictEqual(sent[0].reasoning_effort, 'none') // gpt-5 계열은 생각 없이(가장 빠름)
  assert.doesNotMatch(sent[0].messages[0].content, /speaker_why/)

  // full: 직전 추천과 2개 이상 같으면 한 번 더(온도 올려) 만든다
  replies = ['네, 알겠습니다!', '확인해 볼게요', '감사합니다']
  sent.length = 0
  const [, full] = await nunchiRoute(store, { mode: 'WORK', transcript: '내일 회의 괜찮죠?', shownReplies: ['네 알겠습니다', '확인해 볼게요', '감사합니다'] })
  assert.strictEqual(full.stage, 'full')
  assert.strictEqual(sent.length, 2)
  assert.strictEqual(sent[0].model, config.nunchi.model)
  assert.strictEqual(sent[1].temperature, 0.8)
  assert.match(sent[0].messages[0].content, /다시 쓰지 않고/)
  assert.strictEqual(full.result.replies[0].text, '새 답 하나')
  assert.strictEqual(repeatedCount({ replies: ['a b', { text: 'c' }] }, ['ab', 'd']), 1)

  // 운영에서는 요청이 모델을 바꿀 수 없다
  sent.length = 0
  await nunchiRoute(store, { mode: 'WORK', transcript: 'x', stage: 'fast', model: 'gpt-4o' })
  assert.strictEqual(sent[0].model, config.nunchi.fastModel)
})

test('parenting mode: child is the other side, parent replies with empathy first', () => {
  const { buildPrompt, buildFastPrompt, readInput } = require('../lib/nunchi')
  const input = readInput({ mode: 'PARENT', transcript: '싫어! 더 놀고 싶어.' })
  assert.strictEqual(input.mode, 'PARENT')
  assert.match(buildPrompt(input), /상대는 아이, 안경 착용자는 부모/)
  assert.match(buildPrompt(input), /아이 마음이 열리는 정도/)
  assert.match(buildFastPrompt(input), /공감 먼저/)
  assert.match(buildPrompt(input), /"why"/)
  assert.throws(() => readInput({ mode: 'NOPE', transcript: 'x' }))
})
