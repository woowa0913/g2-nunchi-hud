// 평가용 대화 기록을 이 맥에만 저장하는 개발 서버 플러그인. 배포 빌드에는 없다.
// 쓰기는 같은 와이파이의 폰에서 오고, 읽기·지우기는 이 맥에서만 된다.
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import type { Plugin } from 'vite'
import { CAPTURE_PATH, parseCapture, type CaptureRecord } from '../src/capture/format'

const MAX_RECORD_BYTES = 64 * 1024
const ID = /^\d{14}-[a-z0-9]{6}$/
const LOOPBACK_ADDRESS = /^(127\.\d+\.\d+\.\d+|::1|::ffff:127\.\d+\.\d+\.\d+)$/
const LOOPBACK_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/

/** directory는 Vite가 파일로 내주지 않도록 앱 폴더 밖이어야 한다 */
export function conversationCaptures(directory: string): Plugin {
  return {
    name: 'nunchi-conversation-captures',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(captureMiddleware(directory))
    },
  }
}

export function captureMiddleware(directory: string) {
  return (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const path = (req.url ?? '').split('?')[0]
    if (path !== CAPTURE_PATH && !path.startsWith(`${CAPTURE_PATH}/`)) return next()
    handle(req, path.slice(CAPTURE_PATH.length + 1), directory).then(
      ([status, body]) => {
        res.writeHead(status, { 'content-type': typeof body === 'string' ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8', 'cache-control': 'no-store' })
        res.end(typeof body === 'string' ? body : JSON.stringify(body))
      },
      error => {
        res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' })
        res.end(error instanceof Error ? error.message : String(error))
      },
    )
  }
}

async function handle(req: IncomingMessage, id: string, directory: string): Promise<[number, unknown]> {
  if (req.method === 'POST') return append(req, id, directory)
  if (!isThisComputer(req)) return [403, '기록은 이 맥에서만 볼 수 있어요. http://localhost 로 열어 주세요']
  if (req.method === 'GET' && !id) return [200, readAll(directory)]
  if (req.method === 'DELETE' && ID.test(id)) {
    if (!isSameOrigin(req)) return [403, '다른 사이트에서 온 요청이에요']
    rmSync(join(directory, `${id}.jsonl`))
    return [200, { deleted: id }]
  }
  return [404, '없는 주소예요']
}

async function append(req: IncomingMessage, id: string, directory: string): Promise<[number, unknown]> {
  if (!isSameOrigin(req)) return [403, '다른 사이트에서 온 요청이에요']
  if (!ID.test(id)) return [400, '기록 이름이 올바르지 않아요']
  let body = ''
  for await (const chunk of req.setEncoding('utf8')) {
    body += chunk
    if (body.length > MAX_RECORD_BYTES) return [413, '한 문장 기록이 너무 커요']
  }
  let record: CaptureRecord
  try {
    record = JSON.parse(body) as CaptureRecord
  } catch {
    return [400, '기록 형식이 올바르지 않아요']
  }
  const file = join(directory, `${id}.jsonl`)
  const valid = record.type === 'start' ? record.header?.id === id : record.type === 'turn' && Number.isInteger(record.index) && record.index >= 0
  if (!valid) return [400, '기록 형식이 올바르지 않아요']
  if (record.type === 'turn' && !existsSync(file)) return [404, '맥에서 지운 기록이에요']
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  appendFileSync(file, JSON.stringify(record) + '\n', { mode: 0o600 })
  return [200, { saved: true }]
}

function readAll(directory: string) {
  if (!existsSync(directory)) return []
  return readdirSync(directory).filter(name => name.endsWith('.jsonl')).sort().reverse().map(name => {
    try {
      return parseCapture(readFileSync(join(directory, name), 'utf8'))
    } catch (error) {
      throw new Error(`${name}을 읽지 못했어요: ${error instanceof Error ? error.message : error}`)
    }
  })
}

/** 주소가 이 맥이어도 Host가 다르면 다른 사이트가 이름만 바꿔 들어온 것일 수 있다(DNS 리바인딩) */
export function isThisComputer(req: Pick<IncomingMessage, 'headers'> & { socket: { remoteAddress?: string } }): boolean {
  return LOOPBACK_ADDRESS.test(req.socket.remoteAddress ?? '') && LOOPBACK_HOST.test(req.headers.host ?? '')
}

function isSameOrigin({ headers }: IncomingMessage): boolean {
  return Boolean(headers.origin) && headers.origin === `http://${headers.host}`
}
