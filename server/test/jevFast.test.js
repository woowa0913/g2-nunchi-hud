const test = require('node:test')
const assert = require('node:assert')
const { config } = require('../lib/config')
const { jevFast, wantsJev, toResult, POOLS } = require('../lib/jevFast')

const input = { mode: 'PARENT', transcript: '학교 가기 싫어', history: [], hint: null, shown: [], stage: 'fast', engine: 'jev' }
const probs = Object.fromEntries(POOLS.PARENT.map((_, i) => [`r${i}`, i / 100]))
const answers = { speaker: { choice: 'other' }, signal: { choice: 'hurt' }, reply: { choice: 'r9', probabilities: probs } }

test('Jev 확률 상위 3개 답을 고르고, 직전에 보여 준 답은 뺀다', () => {
  const r = toResult({ ...input, shown: [POOLS.PARENT[9][0]] }, answers)
  assert.deepStrictEqual(r.replies.map(x => x.text), [POOLS.PARENT[8][0], POOLS.PARENT[7][0], POOLS.PARENT[6][0]])
  assert.strictEqual(r.speaker, 'other')
  assert.strictEqual(r.signal, '서운함·불만')
})

test('형식이 다르면 null(→ OpenAI 빠른 경로)', () => {
  assert.strictEqual(toResult(input, { reply: { probabilities: { r0: 1 } } }), null)
  assert.strictEqual(toResult(input, null), null)
})

test('키가 없거나 다듬은 단계면 Jev를 쓰지 않는다', () => {
  const key = config.jevKey
  config.jevKey = ''
  assert.strictEqual(wantsJev(input), false)
  config.jevKey = 'k'
  assert.strictEqual(wantsJev({ ...input, stage: 'full' }), false)
  assert.strictEqual(wantsJev(input), true)
  const engine = config.nunchi.fastEngine
  config.nunchi.fastEngine = 'jev'
  assert.strictEqual(wantsJev({ ...input, engine: null }), true) // 육아는 기본 Jev
  assert.strictEqual(wantsJev({ ...input, mode: 'WORK', engine: null }), false) // 회사는 OpenAI
  assert.strictEqual(wantsJev({ ...input, mode: 'WORK' }), true) // 요청이 고르면(실측)
  config.nunchi.fastEngine = engine
  config.jevKey = key
})

test('Jev가 실패·시간 초과하면 null', async () => {
  const err = console.error
  console.error = () => {}
  assert.strictEqual(await jevFast(input, async () => ({ ok: false, status: 401, body: null })), null)
  assert.strictEqual(await jevFast(input, async () => { throw new DOMException('t', 'TimeoutError') }), null)
  console.error = err
  assert.ok((await jevFast(input, async () => ({ ok: true, json: async () => ({ answers }) }))).replies.length === 3)
})
