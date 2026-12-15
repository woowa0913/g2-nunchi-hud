// API 핸들러. 로컬 서버(dev.js)와 Vercel 함수(api/index.js)가 함께 쓴다.
// 발화 내용·소리·키는 어떤 로그에도 남기지 않는다(상태 코드·길이만).
const crypto = require('node:crypto')
const { config } = require('./config')
const { getStore } = require('./store')
const { nunchiRoute } = require('./nunchi')
const { sttTokenRoute, sttBatchRoute } = require('./stt')
const { parentingRoute } = require('./parenting')
const { ttsRoute } = require('./tts')

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type, X-Nunchi-Code',
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  'Cache-Control': 'no-store',
}

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status }
}

function sendJson(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', ...CORS })
  res.end(code === 204 ? undefined : JSON.stringify(obj))
}

// Vercel은 req.body를 미리 파싱해 줄 수 있고, 로컬 http 서버는 스트림을 직접 읽는다
async function readBody(req) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return req.body
  if (typeof req.body === 'string') {
    try { return req.body ? JSON.parse(req.body) : {} } catch { throw new HttpError(400, 'JSON 형식이 아니에요') }
  }
  const chunks = []
  let size = 0
  for await (const c of req) {
    size += c.length
    if (size > config.maxBodyBytes) throw new HttpError(413, '요청이 너무 커요')
    chunks.push(c)
  }
  if (!chunks.length) return {}
  try { return JSON.parse(Buffer.concat(chunks).toString()) } catch { throw new HttpError(400, 'JSON 형식이 아니에요') }
}

const routes = {
  'GET /api/health': async () => [200, { ok: true, mock: config.mock, stt: Boolean(config.nunchiStt.apiKey), auth: Boolean(config.accessCode) }],
  // 대화 화면 진입 때 함수를 깨워 둔다(콜드 스타트를 첫 문장 전에 치른다). 접근 코드 검사만 한다
  'POST /api/nunchi-warm': async () => [200, { ok: true, stt: Boolean(config.nunchiStt.apiKey), ai: !config.mock }],
  'POST /api/nunchi-parenting': async (store, req) => parentingRoute(store, await readBody(req)),
  'POST /api/nunchi': async (store, req) => nunchiRoute(store, await readBody(req)),
  'POST /api/nunchi-stt-token': async store => sttTokenRoute(store),
  'POST /api/nunchi-stt': async (store, req) => sttBatchRoute(store, await readBody(req)),
  'POST /api/nunchi-tts': async (store, req) => ttsRoute(store, await readBody(req)),
}

function sameCode(given, expected) {
  const h = v => crypto.createHash('sha256').update(String(v)).digest()
  return crypto.timingSafeEqual(h(given), h(expected))
}

async function handle(req, res) {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`)
  // Vercel rewrite(/api/:path* → /api/index?__path=...)로 들어오면 원래 경로를 복원
  const p = url.searchParams.get('__path') ? `/api/${url.searchParams.get('__path')}` : url.pathname
  try {
    if (req.method === 'OPTIONS') return sendJson(res, 204, null)
    const route = routes[`${req.method} ${p}`]
    if (!route) return sendJson(res, 404, { error: 'not found' })
    if (p === '/api/health') return sendJson(res, ...(await route()))
    if (config.requireAccessCode && !config.accessCode) return sendJson(res, 503, { error: '서버 설정이 끝나지 않았어요 (접근 코드 미설정)' })
    if (config.accessCode && !sameCode(req.headers['x-nunchi-code'] || '', config.accessCode)) return sendJson(res, 401, { error: '접근 코드가 맞지 않아요' })
    return sendJson(res, ...(await route(getStore(), req)))
  } catch (e) {
    console.error('[nunchi]', req.method, p, e instanceof Error ? e.message : '')
    const status = e instanceof HttpError ? e.status : 500
    return sendJson(res, status, { error: e instanceof HttpError ? e.message : '서버 오류가 났어요. 잠시 뒤 다시 시도해 주세요.' })
  }
}

module.exports = { handle }
