// 평가용 대화 기록·채점·확인을 이 맥에만 저장하는 개발 서버 플러그인. 배포 빌드에는 없다.
// 폰은 같은 와이파이에서 문장을 보내고 그 문장의 점수만 받는다. 글자 읽기·지우기·다시 채점·확인은 이 맥에서만 된다.
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import type { Plugin } from 'vite'
import { flaggedCriteria, parseConversation, sentenceScore, type Review, type StoredRecord, type TurnJudgment } from '../replay/conversation'
import { CAPTURE_PATH, type CaptureRecord } from '../src/capture/format'
import type { Environment } from './evaluation/engines'
import { judgeOptions } from './evaluation/judge'
import { createLiveJudge } from './evaluation/liveJudge'

const MAX_RECORD_BYTES = 64 * 1024
const ID = /^\d{14}-[a-z0-9]{6}$/
const LOOPBACK_ADDRESS = /^(127\.\d+\.\d+\.\d+|::1|::ffff:127\.\d+\.\d+\.\d+)$/
const LOOPBACK_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/

type Answer = [status: number, body: unknown]

export interface CaptureStore {
  /** Vite가 파일로 내주지 않도록 앱 폴더 밖이어야 한다 */
  directory: string
  /** 심판 설정(JUDGE_*). 채점할 때만 확인한다 */
  environment: Environment
  fetchImpl: typeof fetch
}

export function conversationCaptures(store: CaptureStore): Plugin {
  return {
    name: 'nunchi-conversation-captures',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(captureMiddleware(store))
    },
  }
}

export function captureMiddleware(store: CaptureStore) {
  return (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const path = (req.url ?? '').split('?')[0]
    if (path !== CAPTURE_PATH && !path.startsWith(`${CAPTURE_PATH}/`)) return next()
    handle(req, path.slice(CAPTURE_PATH.length + 1), store).then(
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

async function handle(req: IncomingMessage, path: string, store: CaptureStore): Promise<Answer> {
  const [id, action, ...rest] = path.split('/')
  const route = `${req.method} ${action ?? ''}`
  if (rest.length) return [404, '없는 주소예요']
  if (req.method !== 'GET' && !isSameOrigin(req)) return [403, '다른 사이트에서 온 요청이에요']
  if (route === 'POST ') return append(req, id, store)
  if (route === 'POST scores') return score(req, id, store)
  if (!isThisComputer(req)) return [403, '기록은 이 맥에서만 볼 수 있어요. http://localhost 로 열어 주세요']
  if (route === 'GET ' && !id) return [200, readAll(store)]
  if (route === 'GET ' && id === 'judge') return [200, judgeDestination(store)]
  if (!ID.test(id)) return [404, '없는 주소예요']
  if (!existsSync(fileOf(id, store))) return [404, '지운 기록이에요']
  if (route === 'DELETE ') {
    rmSync(fileOf(id, store))
    return [200, { deleted: id }]
  }
  if (route === 'POST judgments') return judge(req, id, store)
  if (route === 'POST reviews') return review(req, id, store)
  return [404, '없는 주소예요']
}

async function append(req: IncomingMessage, id: string, store: CaptureStore): Promise<Answer> {
  if (!ID.test(id)) return [400, '기록 이름이 올바르지 않아요']
  const body = await readBody(req)
  if (body === null) return [413, '한 문장 기록이 너무 커요']
  const record = parseJson<CaptureRecord>(body)
  const valid = record?.type === 'start' ? record.header?.id === id : record?.type === 'turn' && isIndex(record.index)
  if (!record || !valid) return [400, '기록 형식이 올바르지 않아요']
  if (record.type === 'turn' && !existsSync(fileOf(id, store))) return [404, '맥에서 지운 기록이에요']
  mkdirSync(store.directory, { recursive: true, mode: 0o700 })
  save(record, id, store)
  return [200, { saved: true }]
}

/** 대화 중인 폰에 문장 점수만 알린다. 이미 채점한 답은 심판에게 다시 보내지 않는다 */
async function score(req: IncomingMessage, id: string, store: CaptureStore): Promise<Answer> {
  if (!ID.test(id) || !existsSync(fileOf(id, store))) return [404, '맥에 없는 기록이에요']
  const index = await readIndex(req)
  if (index === null) return [400, '채점할 문장 번호가 없어요']
  const judged = read(id, store).turns.find(turn => turn.index === index)?.judgment
  const [status, body] = judged ? [200, judged] : await judgeTurn(index, id, store)
  return status === 200 ? [200, { score: sentenceScore(body as TurnJudgment) }] : [status, body]
}

async function judge(req: IncomingMessage, id: string, store: CaptureStore): Promise<Answer> {
  const index = await readIndex(req)
  return index === null ? [400, '채점할 문장 번호가 없어요'] : judgeTurn(index, id, store)
}

async function readIndex(req: IncomingMessage): Promise<number | null> {
  const index = parseJson<{ index: number }>(await readBody(req))?.index
  return isIndex(index) ? index : null
}

/** 문장 하나를 심판 모델에 보내고 판정을 저장한다 */
async function judgeTurn(index: number, id: string, store: CaptureStore): Promise<Answer> {
  const judgment = await createLiveJudge(judgeOptions(store.environment), store.fetchImpl)(read(id, store), index)
  // 심판을 기다리는 동안 지운 대화를 되살리지 않는다
  if (!existsSync(fileOf(id, store))) return [404, '채점하는 동안 지운 기록이에요']
  save({ type: 'judgment', index, judgment }, id, store)
  return [200, judgment]
}

async function review(req: IncomingMessage, id: string, store: CaptureStore): Promise<Answer> {
  const request = parseJson<Review & { index: number }>(await readBody(req))
  const judgment = read(id, store).turns.find(turn => turn.index === request?.index)?.judgment
  if (!request || typeof request.right !== 'boolean' || !judgment || !flaggedCriteria(judgment).includes(request.criterion)) return [400, '심판이 지적한 항목이 아니에요']
  const { index, criterion, right } = request
  save({ type: 'review', index, review: { criterion, right } }, id, store)
  return [200, { saved: true }]
}

/** 채점 전에 어디로 보내는지 알리는 데 쓴다. 키는 내보내지 않는다 */
function judgeDestination({ environment }: CaptureStore) {
  const { apiUrl, model } = judgeOptions(environment)
  return { host: new URL(apiUrl).host, model }
}

function readAll(store: CaptureStore) {
  if (!existsSync(store.directory)) return []
  return readdirSync(store.directory).filter(name => name.endsWith('.jsonl')).sort().reverse().map(name => read(name.slice(0, -'.jsonl'.length), store))
}

function read(id: string, store: CaptureStore) {
  try {
    return parseConversation(readFileSync(fileOf(id, store), 'utf8'))
  } catch (error) {
    throw new Error(`${id} 기록을 읽지 못했어요: ${error instanceof Error ? error.message : error}`)
  }
}

function save(record: StoredRecord, id: string, store: CaptureStore) {
  appendFileSync(fileOf(id, store), JSON.stringify(record) + '\n', { mode: 0o600 })
}

function fileOf(id: string, { directory }: CaptureStore): string {
  return join(directory, `${id}.jsonl`)
}

/** 한도를 넘으면 null */
async function readBody(req: IncomingMessage): Promise<string | null> {
  let body = ''
  for await (const chunk of req.setEncoding('utf8')) {
    body += chunk
    if (body.length > MAX_RECORD_BYTES) return null
  }
  return body
}

function parseJson<T>(body: string | null): T | null {
  try {
    return body === null ? null : JSON.parse(body) as T
  } catch {
    return null
  }
}

function isIndex(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 0
}

/** 주소가 이 맥이어도 Host가 다르면 다른 사이트가 이름만 바꿔 들어온 것일 수 있다(DNS 리바인딩) */
export function isThisComputer(req: Pick<IncomingMessage, 'headers'> & { socket: { remoteAddress?: string } }): boolean {
  return LOOPBACK_ADDRESS.test(req.socket.remoteAddress ?? '') && LOOPBACK_HOST.test(req.headers.host ?? '')
}

function isSameOrigin({ headers }: IncomingMessage): boolean {
  return Boolean(headers.origin) && headers.origin === `http://${headers.host}`
}
