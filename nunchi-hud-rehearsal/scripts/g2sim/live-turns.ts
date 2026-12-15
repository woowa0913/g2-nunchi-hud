// 실기기 턴제 시연: 상대(ElevenLabs Sarah)가 맥북 스피커로 말하고, 오너는 실제 G2 마이크로 대답한다.
// 폰 앱 로그(/__g2sim/logs)로 회사 화면 진입·받아쓰기·추천을 보고, 오너 대답에 맞춘 다음 상대 말을 중계로 만들어 튼다.
// 실행: npx tsx scripts/g2sim/live-turns.ts  (멈춤: 같은 폴더에 STOP 파일). 키·접근 코드는 출력하지 않는다.
import { spawn } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ROOT } from './lib'
import { ttsPcm } from './tts-cache'

const APP = 'http://localhost:47830'
const RELAY = 'https://g2-nunchi-coach.vercel.app'
const SPEAKER = process.env.SPEAKER_FFMPEG_INDEX ?? '2'
const TURNS = Number(process.env.TURNS ?? 5)
const OUT = join(ROOT, 'e2e-shots', 'live-turns.json')
const STOP = join(ROOT, 'scripts', 'g2sim', 'STOP')
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
const code = readFileSync(join(ROOT, '.env'), 'utf8').split('\n').find(l => l.startsWith('NUNCHI_ACCESS_CODE='))!.split('=').slice(1).join('=').trim()

type Log = { id: number; t: number; line: string }
let since = 0
async function logs(): Promise<Log[]> {
  const l = (await (await fetch(`${APP}/__g2sim/logs?since=${since}`)).json()) as Log[]
  const fresh = l.filter(x => x.id > since)
  if (fresh.length) since = fresh[fresh.length - 1].id
  return fresh
}
const now = () => new Date().toLocaleTimeString('ko-KR', { hour12: false })

function play(pcm: string): Promise<number> {
  return new Promise(r => spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 's16le', '-ar', '16000', '-ac', '1', '-i', pcm, '-f', 'audiotoolbox', '-audio_device_index', SPEAKER, '-']).on('exit', c => r(c ?? -1)))
}

/** 다음 받아쓰기+추천 한 덩어리를 기다린다 */
async function nextHeard(prev: string, timeoutMs: number) {
  const end = Date.now() + timeoutMs
  let sttAt = 0
  let stt = ''
  while (Date.now() < end && !existsSync(STOP)) {
    for (const l of await logs()) {
      if (/^\[mic\] 받아쓰기/.test(l.line)) { sttAt = Date.now(); stt = l.line.slice(0, 80) }
      if (!l.line.startsWith('NUNCHI_RENDER ')) continue
      const r = JSON.parse(l.line.slice(14))
      if (r.analyzing || !r.heardText || r.heardText === prev) continue
      if (r.source === 'llm' && r.stage !== 'full' && r.heardWho === 'other') continue
      return { heard: r.heardText as string, who: r.heardWho as string, replies: (r.replies ?? []) as string[], reasons: r.reasons ?? [], source: r.source, stage: r.stage, aiFailed: r.aiFailed, sttLine: stt, sttAt, renderAt: Date.now() }
    }
    await sleep(300)
  }
  return null
}

async function colleagueLine(history: { who: string; text: string }[], last: string): Promise<string> {
  // 동료 입장에서 오너 말을 '상대 말'로 넣어 받은 추천 1번을 동료의 다음 말로 쓴다
  const res = await fetch(`${RELAY}/api/nunchi`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-nunchi-code': code }, body: JSON.stringify({ mode: 'WORK', stage: 'full', transcript: last, history }) })
  if (!res.ok) throw new Error(`문장 생성 실패 HTTP ${res.status}`)
  const b = (await res.json()) as { result?: { replies?: { text: string }[] } }
  const t = b.result?.replies?.[0]?.text
  if (!t) throw new Error('문장 생성 응답이 비었음')
  return t
}

async function main() {
  const rows: unknown[] = []
  await logs()
  console.log(`${now()} 회사 화면 진입 대기`)
  for (;;) {
    if ((await logs()).some(l => l.line.startsWith('NUNCHI_SCREEN chat'))) break
    await sleep(400)
  }
  await sleep(2000)
  let line = '이번 주 금요일까지 보고서 가능할까요?'
  const hist: { who: string; text: string }[] = [] // 동료 시점: me=동료, other=오너
  let prev = ''
  for (let turn = 1; turn <= TURNS && !existsSync(STOP); turn++) {
    const { path } = await ttsPcm(line)
    const startAt = now()
    const exit = await play(path)
    const endMs = Date.now()
    console.log(`${startAt} 턴${turn} 상대 재생 종료코드 ${exit}: ${line}`)
    const other = await nextHeard(prev, 20000)
    if (other) prev = other.heard
    console.log(`  상대 말 받아쓰기: ${other?.heard ?? '(없음)'} · 화자 ${other?.who} · 추천 ${other?.replies.join(' / ')} · 말끝→추천 ${other ? other.renderAt - endMs : '-'}ms`)
    const me = await nextHeard(prev, 90000)
    if (me) prev = me.heard
    console.log(`  오너 대답 받아쓰기: ${me?.heard ?? '(없음)'} · 화자 ${me?.who}`)
    rows.push({ turn, line, startAt, exit, otherHeard: other?.heard, otherWho: other?.who, replies: other?.replies, reasons: other?.reasons, source: other?.source, stage: other?.stage, aiFailed: other?.aiFailed, otherRenderMs: other ? other.renderAt - endMs : null, otherSttMs: other?.sttAt ? other.sttAt - endMs : null, ownerHeard: me?.heard, ownerWho: me?.who, ownerReplies: me?.replies })
    writeFileSync(OUT, JSON.stringify(rows, null, 2))
    if (!me) break
    hist.push({ who: 'me', text: line }, { who: 'other', text: me.heard })
    line = await colleagueLine(hist.slice(0, -1), me.heard)
  }
  console.log(`${now()} 끝 · ${OUT}`)
}
void main().catch(e => { console.error(e instanceof Error ? e.message : e); process.exit(1) })
