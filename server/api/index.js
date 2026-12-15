// Vercel 함수 진입점. 모든 /api/* 요청을 vercel.json rewrite로 이 함수 하나에 모은다.
const { handle } = require('../lib/handler')

module.exports = (req, res) => handle(req, res)
