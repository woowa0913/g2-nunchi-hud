// G2 Simulator(~/orca/projects/g2-simulator) HTTP API로 앱을 조작하는 시험 도구 모음. e2e.ts·corpus.ts가 함께 쓴다.
// - 실기기와 같은 마이크 경로: 공식 시뮬레이터를 가상 장치(BlackHole 2ch)로 띄우고, say로 만든 한국어 문장을
//   16kHz mono s16le PCM으로 바꿔 그 장치에 튼다 → SDK audioControl → audioPcm → 폰 안 Whisper → 해석.
// - 맥 마이크 경로(SFSpeechRecognizer 대용)는 맥 스피커로 say를 틀어 맥 마이크로 받는다.
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const API = process.env.G2SIM_API ?? 'http://127.0.0.1:47820'
// G2SIM_RAW=1: 제어 서버 없이 공식 시뮬레이터(--automation-port)에 바로 붙는다. 다른 작업자의 시뮬레이터를 건드리지 않고 따로 띄울 때 쓴다
export const RAW = !!process.env.G2SIM_RAW
export const AUDIO_INPUT = 'coreaudio:BlackHole2ch_UID'
const BLACKHOLE_INDEX = process.env.BLACKHOLE_INDEX ?? '1' // ffmpeg -f lavfi -i sine -f audiotoolbox -list_devices true - 의 번호
export const VOICE = process.env.VOICE ?? 'Yuna (Premium)'

export const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

export async function api<T>(path: string, body?: unknown): Promise<T> {
  // connection: close — say·ffmpeg를 동기로 기다리는 동안 서버가 닫은 keep-alive 연결을 다시 쓰다 끊기지 않게
  const headers = { connection: 'close', 'content-type': 'application/json' }
  const res = await fetch(API + path, body === undefined ? { headers } : { method: 'POST', headers, body: JSON.stringify(body) })
  if (!res.ok) throw new Error(`${path} → HTTP ${res.status} ${await res.text()}`)
  return (res.headers.get('content-type') ?? '').includes('json') ? ((await res.json()) as T) : ((await res.arrayBuffer()) as T)
}

export interface Entry {
  id: number
  level: string
  message: string
}
export const entries: Entry[] = []
export const logLines: string[] = []
let seen = 0
/** 지금까지 받은 마지막 콘솔 번호 */
export const lastId = () => seen

export async function pollConsole() {
  const { entries: list } = await api<{ entries: Entry[] }>('/api/console')
  for (const e of list) {
    if (e.id <= seen) continue
    entries.push(e)
    seen = e.id
    if (!/Flutter Bridge|ShadowTimers|TextContainerUpgrade/.test(e.message)) logLines.push(`${e.id} ${e.level} ${e.message}`)
  }
}

/** sinceId 뒤 콘솔에서 조건에 맞는 줄을 기다린다 */
export async function waitLog(re: RegExp, sinceId: number, timeoutMs = 20000): Promise<Entry> {
  const end = Date.now() + timeoutMs
  while (Date.now() < end) {
    await pollConsole()
    const hit = entries.find(e => e.id > sinceId && re.test(e.message))
    if (hit) return hit
    await sleep(400)
  }
  throw new Error(`콘솔에서 ${re} 를 ${timeoutMs / 1000}초 안에 못 봄`)
}

export type Render = Record<string, string> & { source?: string; ruleId?: string }
export const render = (e: Entry) => JSON.parse(e.message.replace(/^NUNCHI_RENDER /, '')) as Render
export const renders = (sinceId: number) => entries.filter(e => e.id > sinceId && e.message.startsWith('NUNCHI_RENDER ')).map(render)
export const input = (action: string) => api('/api/input', { action })
export const phone = (cmd: Record<string, unknown>) => (RAW ? Promise.resolve() : api('/api/phone', cmd))
export const pickMic = (value: 'mac' | 'glasses' | 'phone') => phone({ type: 'click', selector: `input[name="mic-source"][value="${value}"]` })

/** 시뮬레이터가 연달은 입력을 가끔 놓친다. 앱이 받았다는 줄이 안 보이면 두 번까지 다시 보낸다. 다시 보낸 횟수를 돌려준다 */
export async function inputUntil(action: string, seenRe: RegExp, tries = 3): Promise<number> {
  for (let i = 0; i < tries; i++) {
    const at = lastId()
    await input(action)
    try {
      await waitLog(seenRe, at, 4000)
      return i
    } catch {
      // 다시 보낸다
    }
  }
  throw new Error(`${action} 입력을 앱이 ${tries}번 모두 받지 못함`)
}

/** 대화를 끝내고 요약을 닫아 모드 선택으로 돌아간다 */
export async function backToMenu() {
  const at = lastId()
  await inputUntil('double_click', /^NUNCHI_INPUT exit-confirm/)
  const left = await waitLog(/^NUNCHI_SCREEN (menu|recap)/, at) // 시작 질문에서는 요약 없이 돌아간다
  if (left.message.endsWith('recap')) await inputUntil('click', /^NUNCHI_SCREEN menu/)
  await sleep(1200)
}

export async function shot(dir: string, name: string) {
  for (const which of ['glasses', 'webview'] as const) {
    const buf = Buffer.from(await api<ArrayBuffer>(RAW ? `/api/screenshot/${which}` : `/api/screen/${which}`))
    writeFileSync(join(dir, `${name}-${which === 'webview' ? 'phone' : 'glasses'}.png`), buf)
  }
}

/** PNG 머리에서 크기를 읽는다 */
export function pngSize(file: string) {
  const b = readFileSync(file)
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) }
}

/** say(유나)로 만든 문장을 16kHz mono s16le PCM 파일로 */
export function makePcm(dir: string, name: string, text: string): string {
  const aiff = join(dir, `${name}.aiff`)
  const pcm = join(dir, `${name}.pcm`)
  execFileSync('say', ['-v', VOICE, '-o', aiff, text])
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', aiff, '-ar', '16000', '-ac', '1', '-f', 's16le', pcm])
  return pcm
}

/** 같은 PCM의 음량만 바꾼 사본(화자 구분 시험: 착용자=크게, 상대=작게). filter는 ffmpeg -af 값 */
export function levelPcm(src: string, name: string, filter: string): string {
  const out = src.replace(/[^/]+$/, `${name}.pcm`)
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 's16le', '-ar', '16000', '-ac', '1', '-i', src, '-af', filter, '-f', 's16le', out])
  return out
}

/** PCM을 가상 장치에 틀고, 말 끝을 알리도록 1.5초 무음을 덧붙인다 */
export function playPcm(pcm: string) {
  const out = ['-f', 'audiotoolbox', '-audio_device_index', BLACKHOLE_INDEX, '-']
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 's16le', '-ar', '16000', '-ac', '1', '-i', pcm, ...out])
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=16000:cl=mono', '-t', '1.5', ...out])
}

/** 맥 스피커로 말한다. 맥 마이크가 듣도록 잠시 음량을 올렸다가 되돌린다 */
export function sayAloud(text: string, volume = 70) {
  const before = execFileSync('osascript', ['-e', 'output volume of (get volume settings)']).toString().trim()
  try {
    execFileSync('osascript', ['-e', `set volume output volume ${volume}`])
    execFileSync('say', ['-v', VOICE, text])
  } finally {
    execFileSync('osascript', ['-e', `set volume output volume ${before}`])
  }
}

/** 앱을 띄우고 NUNCHI_READY까지 기다린다 */
export async function startApp(ref: string) {
  await api('/api/start', { appId: 'nunchi-hud', ref, mode: 'local', audioInput: AUDIO_INPUT })
  const end = Date.now() + 240_000
  for (;;) {
    const st = await api<{ status: string; error: string | null }>('/api/state')
    if (st.status === 'running') break
    if (st.status === 'error') throw new Error(`앱 실행 실패: ${st.error}`)
    if (Date.now() > end) throw new Error('앱 실행 시간 초과')
    await sleep(1000)
  }
  await waitLog(/^NUNCHI_READY/, 0, 30000)
}
