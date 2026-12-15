// 요청 횟수 저장소. Redis REST 환경변수가 있으면 Upstash Redis, 없으면 프로세스 메모리.
// 메모리는 서버리스 인스턴스마다 따로 세므로 한도가 느슨해진다(운영은 Redis 권장).
const { config } = require('./config')

function memoryStore() {
  const kv = new Map() // key -> { n, expiresAt }
  return {
    kind: 'memory',
    async incr(key, ttlSec) {
      const e = kv.get(key)
      const n = (e && e.expiresAt > Date.now() ? e.n : 0) + 1
      kv.set(key, { n, expiresAt: Date.now() + ttlSec * 1000 })
      if (kv.size > 1000) for (const [k, v] of kv) if (v.expiresAt <= Date.now()) kv.delete(k)
      return n
    },
  }
}

function redisStore(url, token) {
  return {
    kind: 'redis',
    // 공유 DB라 접두어 밖 키는 쓰지 않고, 모든 키에 TTL을 둔다
    async incr(key, ttlSec) {
      if (!key.startsWith(config.keyPrefix)) throw new Error(`key outside prefix: ${key}`)
      const res = await fetch(`${url.replace(/\/$/, '')}/pipeline`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify([['INCR', key], ['EXPIRE', key, ttlSec]]),
        signal: AbortSignal.timeout(config.storeTimeoutMs),
      })
      if (!res.ok) throw new Error(`redis pipeline ${res.status}`)
      const out = await res.json()
      const err = out.find(r => r.error)
      if (err) throw new Error(`redis pipeline: ${err.error}`)
      return Number(out[0].result)
    },
  }
}

let store = null
function getStore() {
  if (store) return store
  const { redisUrl, redisToken } = config
  if (redisUrl && !redisToken) throw new Error('Redis URL은 있는데 토큰이 없습니다 (KV_REST_API_TOKEN)')
  store = redisUrl ? redisStore(redisUrl, redisToken) : memoryStore()
  return store
}

module.exports = { getStore, memoryStore }
