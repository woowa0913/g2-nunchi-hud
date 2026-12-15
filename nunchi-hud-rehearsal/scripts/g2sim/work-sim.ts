// G2 Simulator 로컬 모드 회사 대화 전후 비교: 같은 ElevenLabs 캐시 음성 8문장(상대)과 맥 Minsu(나, 추천을 읽음)로
// 첫 추천 지연(말 끝 → 첫 추천 화면)·시작 질문·상단 표시·유형 확정을 기록한다. 시뮬레이터 결과이며 실기기 결과가 아니다.
// 다른 시험과 겹치지 않게 시뮬레이터가 쉬고 있을 때만 띄운다(돌고 있으면 기다린다. 남의 실행을 멈추지 않는다).
// 가상 장치 번호는 BLACKHOLE_INDEX(ffmpeg -list_devices 순서, 장치를 꽂고 빼면 바뀐다)
// 실행: npx tsx scripts/g2sim/work-sim.ts --ref main --label before
//       npx tsx scripts/g2sim/work-sim.ts --ref main --label after --ask 상사,회의 --pick 1,1,0
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DIALOGS, poll, speak, type Row } from './coach-loop'
import { AUDIO_INPUT, RAW, ROOT, api, entries, input, lastId, pickMic, shot, sleep, waitLog } from './lib'
import { ttsPcm } from './tts-cache'

const args = process.argv.slice(2)
const arg = (k: string, d: string) => (args.includes(k) ? args[args.indexOf(k) + 1] : d)
const REF = arg('--ref', 'main')
const LABEL = arg('--label', REF)
const ASK = arg('--ask', '') ? arg('--ask', '').split(',') : []
const PICK = arg('--pick', '0').split(',').map(Number) // 턴마다 읽을 추천 번호(0부터), 모자라면 마지막 값
const LINES = DIALOGS.work.lines.slice(0, Number(arg('--lines', '8')))
// 상대 음량(dB). coach-loop --tts(머지 전 기준 측정)는 캐시 음성을 그대로 넣었으므로 비교할 때는 --gain 0
const GAIN = arg('--gain', '-8')
const OUT = join(ROOT, 'e2e-shots', 'work-sim', LABEL)
mkdirSync(OUT, { recursive: true })

async function waitIdle() {
  for (;;) {
    const st = await api<{ status: string; appId: string | null }>('/api/state')
    if (!['running', 'starting', 'preparing'].includes(st.status)) return
    console.log(`시뮬레이터 사용 중(${st.appId}) → 60초 뒤 다시 확인`)
    await sleep(60000)
  }
}

function mePcm(name: string, text: string): string {
  const aiff = join(OUT, `${name}.aiff`)
  const pcm = join(OUT, `${name}.pcm`)
  execFileSync('say', ['-v', 'Minsu (Enhanced)', '-o', aiff, text])
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', aiff, '-af', 'volume=6dB', '-ar', '16000', '-ac', '1', '-f', 's16le', pcm])
  return pcm
}

function otherPcm(name: string, src: string): string {
  const pcm = join(OUT, `${name}.pcm`)
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 's16le', '-ar', '16000', '-ac', '1', '-i', src, '-af', `volume=${GAIN}dB`, '-f', 's16le', pcm])
  return pcm
}

const cursorOf = () => {
  const e = [...entries].reverse().find(x => x.message.startsWith('NUNCHI_MENU '))
  if (!e) return { heard: '', cursor: '' }
  const m = JSON.parse(e.message.slice(12)) as { heard: string; bottom: string }
  return { heard: m.heard, cursor: (m.bottom.split('\n').find(l => l.startsWith('>')) ?? '').replace('>', '').trim() }
}

async function enterWork(): Promise<'ask' | 'chat'> {
  const since = lastId()
  await input('click')
  for (let i = 0; i < 20; i++) {
    await sleep(500)
    await poll()
    const hit = entries.find(x => x.id > since && /^NUNCHI_SCREEN (chat|ask) /.test(x.message))
    if (hit) return hit.message.includes(' ask ') ? 'ask' : 'chat'
    // 예전 앱(main): 회사 → 하위 메뉴(일잘러)로 한 번 더 누른다
    if (cursorOf().heard.endsWith('회사') && i === 2) await input('click')
  }
  throw new Error('회사 대화 화면에 들어가지 못함')
}

async function answerAsk(labels: string[]) {
  for (const [i, want] of labels.entries()) {
    await sleep(800)
    await poll()
    await shot(OUT, `ask-${i + 1}`)
    for (let step = 0; step < 8 && cursorOf().cursor !== want; step++) {
      await input('down')
      await sleep(600)
      await poll()
    }
    await input('click')
  }
  await waitLog(/^NUNCHI_SCREEN chat /, 0, 8000)
}

const p50 = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]

async function main() {
  if (!RAW) await waitIdle()
  if (!RAW) await api('/api/start', { appId: 'nunchi-hud', ref: REF, mode: 'local', audioInput: AUDIO_INPUT, follow: false })
  for (const end = Date.now() + 300_000; !RAW; ) {
    const st = await api<{ status: string; error: string | null }>('/api/state')
    if (st.status === 'running') break
    if (st.status === 'error') throw new Error(`앱 실행 실패: ${st.error}`)
    if (Date.now() > end) throw new Error('앱 실행 시간 초과')
    await sleep(1000)
  }
  await waitLog(/^NUNCHI_READY/, 0, 60000)
  await sleep(1500)
  const screen = await enterWork()
  if (screen === 'ask' && ASK.length) await answerAsk(ASK)
  await pickMic('glasses')
  await sleep(2500)
  await shot(OUT, 'start')
  const rows: Row[] = []
  for (const [i, line] of LINES.entries()) {
    const cached = await ttsPcm(line)
    if (!cached.cached) console.warn(`캐시 없음(새로 만듦): ${line}`)
    const o = await speak('work', 'other', line, i, otherPcm(`${i}-other`, cached.path))
    rows.push(o)
    if (i === 2 || i === LINES.length - 1) await shot(OUT, `turn-${i + 1}`)
    const k = PICK[Math.min(i, PICK.length - 1)]
    const mine = o.replies[k] ?? o.replies[0]
    if (mine) {
      rows.push(await speak('work', 'me', mine, i, mePcm(`${i}-me`, mine)))
      await sleep(1500)
      await poll()
      if (i === 2) await shot(OUT, `turn-${i + 1}-picked`)
    }
  }
  const other = rows.filter(r => r.role === 'other')
  const first = other.map(r => r.firstMs).filter((x): x is number => x !== null)
  const summary = { ref: REF, label: LABEL, screen, ask: ASK, lines: other.length, firstP50: p50(first), fullP50: p50(other.map(r => r.fullMs).filter((x): x is number => x !== null)), aiOk: other.filter(r => r.source === 'llm').length, last: rows.at(-1)?.work ?? null, badge: [...rows].reverse().find(r => r.badge)?.badge ?? null }
  const errors = entries.filter(e => e.level === 'error' && !/Flutter Bridge|ShadowTimers/.test(e.message)).map(e => e.message.slice(0, 200))
  writeFileSync(join(OUT, 'rows.json'), JSON.stringify({ summary, rows, errors }, null, 2))
  console.log(JSON.stringify(summary))
  if (!RAW) await api('/api/stop', {})
}

void main().catch(async e => {
  console.error(e instanceof Error ? e.message : e)
  if (!RAW) await api('/api/stop', {}).catch(() => {})
  process.exit(1)
})
