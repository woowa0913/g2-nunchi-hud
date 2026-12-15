const { config } = require('./config')
const { takeNunchiQuota, NunchiError } = require('./nunchi')
const { classification, advice, eventPrompt, factPrompt } = require('./parentPrompts')

const lines = (v, n) => Array.isArray(v) && v.length <= n && v.every(x => typeof x === 'string' && x.length <= 500)
function payload(task, data) {
  if (!data || typeof data !== 'object') return
  const { speaker, text, previous, history = [], turns } = data
  const model = config.parentingModel
  const response = (instructions, input, max_output_tokens) => ({
    model, store: false, instructions, input: JSON.stringify(input), max_output_tokens,
    ...(/^gpt-[56]/.test(model) ? { reasoning: { effort: 'none' } } : {}),
  })
  if (task === 'event') {
    if (!lines(turns, 3) || turns.length !== 3) return
    return response(eventPrompt, turns, 240)
  }
  if (!['child', 'parent'].includes(speaker) || typeof text !== 'string' || !text.trim() ||
      text.length > 500 || !lines(previous, 6)) return
  const s = { mode: 'PARENT', speaker, previous, text }
  if (task === 'classify') return classification(s, { event: data.event === true, facts: data.facts === true })
  if (task === 'fact') return response(factPrompt, { speaker, previous, latest: text }, 100)
  if (task === 'advice' && lines(history, 4)) {
    return response(advice(history), { ...s, history: history.map(x => x.slice(0, 180)) }, 140)
  }
}

async function parentingRoute(store, request) {
  const { task, data } = request || {}
  if (JSON.stringify(request || {}).length > config.nunchi.maxBodyChars) return [413, { error: 'size' }]
  const body = payload(task, data)
  if (!body) return [400, { error: 'invalid parenting request' }]
  const jev = task === 'classify'
  const key = jev ? config.jevKey : config.openaiKey
  if (!key) return [503, { error: jev ? 'Jev unavailable' : 'OpenAI unavailable' }]
  try {
    await takeNunchiQuota(store)
    const res = await fetch(jev ? 'https://api.typesafe.ai/v1/systemone' : 'https://api.openai.com/v1/responses', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(jev ? 5500 : 10000),
      headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (!res.ok) return [res.status === 429 ? 429 : 502, { error: 'provider failed' }]
    const result = await res.json()
    if (jev && result.answers) return [200, { answers: result.answers }]
    if (!jev && Array.isArray(result.output)) {
      const { output, usage, status } = result
      return [200, { output, usage, status }]
    }
    return [502, { error: 'invalid response' }]
  } catch (err) {
    if (err instanceof NunchiError) return [err.status, { error: 'quota' }]
    return [502, { error: 'parenting service unavailable' }]
  }
}
module.exports = { parentingRoute }
