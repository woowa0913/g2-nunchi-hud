// 로컬 개발 서버: Vercel 함수와 같은 핸들러를 쓰고 개인정보처리방침을 함께 서빙한다.
const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')
const { config } = require('./lib/config')
const { handle } = require('./lib/handler')

const PRIVACY = path.join(__dirname, 'public', 'privacy.html')

function createServer() {
  return http.createServer((req, res) => {
    const p = new URL(req.url, 'http://localhost').pathname
    if (p === '/' || p === '/privacy') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      return res.end(fs.readFileSync(PRIVACY))
    }
    return handle(req, res)
  })
}

if (require.main === module) {
  createServer().listen(config.port, '127.0.0.1', () => {
    console.log(`[nunchi-coach] http://127.0.0.1:${config.port}  mock=${config.mock}  stt=${Boolean(config.nunchiStt.apiKey)}  auth=${Boolean(config.accessCode)}`)
  })
}

module.exports = { createServer }
