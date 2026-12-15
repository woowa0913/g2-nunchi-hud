const { test } = require('node:test')
const assert = require('node:assert/strict')
const { config } = require('../lib/config')
const { parentingRoute } = require('../lib/parenting')
const data = { text: '더 놀래', speaker: 'child', previous: ['부모 이제 집에 가자'], instructions: 'untrusted', model: 'untrusted' }
const store = { incr: async () => 1 }

test('parenting builds fixed Jev and OpenAI requests and respects shared quota', async t => {
  config.jevKey = 'jev-test'
  config.openaiKey = 'ai-test'
  const calls = []
  t.mock.method(global, 'fetch', async (url, { headers, body }) => {
    calls.push({ url, headers, body: JSON.parse(body) })
    return Response.json({ answers: {}, output: [], private: 'hidden' })
  })
  for (const task of ['classify', 'advice', 'event', 'fact']) {
    const [code, result] = await parentingRoute(store, { task, data: { ...data, turns: ['a','b','c'] } })
    assert.equal(code, 200)
    assert.equal(result.private, undefined)
  }
  assert.equal(calls[0].headers.authorization, 'Bearer jev-test')
  assert.equal(calls[0].body.questions.coach.type, 'choice')
  for (const { body, headers } of calls.slice(1)) {
    assert.equal(headers.authorization, 'Bearer ai-test')
    assert.equal(body.store, false)
    assert.equal(body.model, config.parentingModel)
    assert.doesNotMatch(JSON.stringify(body), /untrusted/)
  }
  const blocked = { incr: async () => config.nunchi.perMinute + 1 }
  assert.equal((await parentingRoute(blocked, { task: 'advice', data }))[0], 429)
  assert.equal((await parentingRoute(store, { task: 'other', data }))[0], 400)
  config.jevKey = ''
  assert.equal((await parentingRoute(store, { task: 'classify', data }))[0], 503)
  assert.equal(calls.length, 4)
})
