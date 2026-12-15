// G2 Simulator 로컬 모드 대화 시험(눈치코치): 상대 역(유나)이 말하고, 안경에 뜬 첫 추천 답을 내 역(민수, 더 크게)이 읽는다.
// 소리는 가상 장치(BlackHole)로 SDK 안경 마이크에 넣는다 → ElevenLabs 실시간 받아쓰기 → 중계 2단계 추천.
// 문장마다 받아쓰기·말 끝→확정·말 끝→첫 추천/다듬은 추천 시간·추천 3개·화자·source를 기록한다.
// 실행: npx tsx scripts/g2sim/coach-loop.ts [--ref @worktree] [--only work,love,parent,demo] [--speaker]
// --speaker: 회사 데모 모드(맥 마이크)에서 회사 10문장을 맥 스피커로 실제로 읽는다(유나/민수, 시스템 볼륨은 건드리지 않음).
//   앱 데모 대본(3줄)이 먼저 시작되면 그 say를 끊고, 같은 데모 모드(화자 판정 replyOnly)에서 10문장을 읽는다.
// 시뮬레이터 결과이며 실기기 결과가 아니다.
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ttsPcm } from './tts-cache'
import { AUDIO_INPUT, ROOT, api, entries, input, lastId, levelPcm, makePcm, phone, pickMic, pngSize, pollConsole, render, shot, sleep, waitLog } from './lib'

const args = process.argv.slice(2)
const REF = args.includes('--ref') ? args[args.indexOf('--ref') + 1] : '@worktree'
const ONLY = args.includes('--only') ? args[args.indexOf('--only') + 1].split(',') : ['work', 'love', 'parent', 'demo']
// --tts: 회사(데모) 모드에서 ElevenLabs로 만든 10문장(캐시)을 가상 입력(BlackHole → 안경 마이크)에 넣는다.
//   오너가 듣도록 같은 소리를 맥북 스피커에도 틀지만, 앱은 가상 입력만 들어 이중 입력이 없다. 상대 말 10개만(내 역 없음)
const TTS = args.includes('--tts')
const SPEAKER = args.includes('--speaker') || TTS
const OUT = join(ROOT, 'e2e-shots', TTS ? 'coach-tts' : SPEAKER ? 'coach-speaker' : 'coach-loop')
const SPEAKER_FFMPEG_INDEX = process.env.SPEAKER_FFMPEG_INDEX ?? '2'
const VOICES = { other: 'Yuna (Premium)', me: 'Minsu (Enhanced)' } as const
const BLACKHOLE_INDEX = process.env.BLACKHOLE_INDEX ?? '1'
mkdirSync(OUT, { recursive: true })

export const DIALOGS: Record<'work' | 'love' | 'parent', { menu: string[]; lines: string[] }> = {
  // 메뉴: 회사(시작 질문은 말이 들어오면 건너뜀) / 연애 / 육아
  work: {
    menu: ['click'],
    lines: [
      '이번 주 금요일까지 보고서 가능할까요?',
      '아, 네. 한번 생각해 볼게요.',
      '이번 자료는 조금 아쉽네요.',
      '내일 회의 시간 괜찮으세요?',
      '그건 제가 알아서 처리할게요.',
      '요즘 많이 바쁘시죠?',
      '이 부분은 다시 검토해 주시겠어요?',
      '와, 참 잘한다. 대단하시네요.',
      '점심 같이 드실래요?',
      '지난번 건은 어떻게 됐어요?',
    ],
  },
  love: {
    menu: ['down', 'click'],
    lines: ['오빠는 참 좋은 사람이에요.', '나 뭐 달라진 거 없어?', '아무거나 먹어도 괜찮아.', '요즘 좀 바빠서 연락을 못 했어.', '다음에 시간 되면 한번 봐요.'],
  },
  parent: {
    menu: ['down', 'down', 'click'],
    lines: ['엄마, 나 오늘 학교 가기 싫어.', '친구가 나랑 안 놀아 줘.', '숙제 다 했어, 이제 게임해도 돼?', '나만 핸드폰 없단 말이야.', '동생이 먼저 때렸어!'],
  },
}

export interface Row {
  played: boolean
  mode: string
  role: 'other' | 'me'
  ref: string
  heard: string
  cer: number
  sttMs: number | null
  firstMs: number | null
  fullMs: number | null
  source: string
  stage: string
  who: string
  replies: string[]
  reasons: string
  /** 회사 모드: 상단 표시·추천별 유형·상대/자리/유형 상태 */
  badge?: string
  styles?: string[]
  work?: unknown
}
const rows: Row[] = []
const stamp = new Map<number, number>() // 콘솔 번호 → 받은 시각
let prevHeard = '' // 직전 줄의 확정 글자(화면 다시 그리기에 남아 있는 옛 줄과 구분)

export async function poll() {
  const before = lastId()
  await pollConsole()
  const now = Date.now()
  for (const e of entries) if (e.id > before && !stamp.has(e.id)) stamp.set(e.id, now)
}

/** 맥북 스피커로 바로 읽는다(출력 장치만 -a로 지정, 시스템 기본 장치·볼륨은 그대로). 종료 코드 0만 성공 */
const SPEAKER_DEVICE = process.env.SPEAKER_DEVICE ?? '94'
const sayAloud = (role: 'other' | 'me', text: string) =>
  new Promise<boolean>(r => {
    const p = spawn('say', ['-a', SPEAKER_DEVICE, '-v', VOICES[role], '--', text], { stdio: 'ignore' })
    p.on('exit', c => r(c === 0))
    p.on('error', () => r(false))
  })

function play(pcm: string, extra: string[] = [], device = BLACKHOLE_INDEX): Promise<void> {
  return new Promise((resolve, reject) => {
    const p = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', ...extra, '-f', 's16le', '-ar', '16000', '-ac', '1', '-i', pcm, '-f', 'audiotoolbox', '-audio_device_index', device, '-'])
    p.on('exit', c => (c === 0 ? resolve() : reject(new Error(`ffmpeg ${c}`))))
  })
}
const silence = () =>
  new Promise<void>(r => spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=16000:cl=mono', '-t', '1.5', '-f', 'audiotoolbox', '-audio_device_index', BLACKHOLE_INDEX, '-']).on('exit', () => r()))

export function cer(ref: string, hyp: string): number {
  const n = (s: string) => [...s.replace(/[\s.,!?~…·'"]/g, '')]
  const a = n(ref)
  const b = n(hyp)
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)])
  for (let j = 1; j <= b.length; j++) d[0][j] = j
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
  return a.length ? d[a.length][b.length] / a.length : 0
}

/** 한 줄을 말하고(가상 마이크) 받아쓰기·첫 추천·다듬은 추천까지 기다린다 */
export async function speak(mode: string, role: 'other' | 'me', text: string, i: number, pcmOverride?: string): Promise<Row> {
  // 착용자 입은 마이크에 가까워 크게 들린다(화자 구분 근거). 상대는 그대로
  const pcm = pcmOverride ?? (TTS ? (await ttsPcm(text)).path : SPEAKER ? '' : role === 'me' ? levelPcm(makePcm(OUT, `${mode}-${i}-${role}`, text), `${mode}-${i}-me-loud`, 'volume=6dB') : makePcm(OUT, `${mode}-${i}-${role}`, text))
  await poll() // 앞 줄의 늦은 화면 갱신을 비운다
  const since = lastId()
  // 가상 입력에 넣는 소리를 맥북 스피커에도 같이 튼다(--tts, 또는 ECHO_SPEAKER=1). 앱은 가상 입력만 듣는다
  const echo = TTS || process.env.ECHO_SPEAKER === '1'
  let played = true
  if (SPEAKER && !pcmOverride && !TTS) played = await sayAloud(role, text)
  else played = await Promise.all([play(pcm), ...(echo ? [play(pcm, [], SPEAKER_FFMPEG_INDEX)] : [])]).then(() => true, () => false)
  const tEnd = Date.now()
  if (SPEAKER) console.log(`재생 ${played ? '성공' : '실패'} ${new Date(tEnd).toLocaleTimeString('ko-KR')} ${role} ${text}`)
  if (!SPEAKER || TTS || pcmOverride) void silence()
  const row: Row = { played, mode, role, ref: text, heard: '', cer: 1, sttMs: null, firstMs: null, fullMs: null, source: '', stage: '', who: '', replies: [], reasons: '' }
  const deadline = tEnd + 16000
  while (Date.now() < deadline) {
    await poll()
    for (const e of entries) {
      if (e.id <= since) continue
      const at = stamp.get(e.id) ?? Date.now()
      if (row.sttMs === null && /^\[mic\] 받아쓰기/.test(e.message)) row.sttMs = at - tEnd
      if (!e.message.startsWith('NUNCHI_RENDER ') || row.sttMs === null) continue
      const r = render(e) as unknown as { analyzing: boolean; heardText: string; heardWho: string; source: string; stage: string | null; replies: string[]; reasons?: string[]; aiFailed: boolean; badge?: string | null; styles?: string[]; work?: unknown }
      if (r.analyzing || !r.heardText || r.heardText === prevHeard) continue
      row.heard = r.heardText
      row.who = r.heardWho
      if (r.badge) row.badge = r.badge
      if (r.work) row.work = r.work
      if (row.sttMs === null) row.sttMs = at - tEnd
      if (r.heardWho !== 'other') {
        if (row.firstMs === null) row.firstMs = at - tEnd
        continue
      }
      if (row.firstMs === null) row.firstMs = at - tEnd
      row.source = r.aiFailed ? 'rule(AI 실패)' : r.source
      row.stage = r.stage ?? '-'
      row.replies = r.replies
      row.reasons = (r.reasons ?? []).join(' / ')
      if (r.styles?.length) row.styles = r.styles
      if (r.stage === 'full' || r.source === 'rule') row.fullMs = at - tEnd
    }
    if (row.fullMs !== null || (row.firstMs !== null && row.who !== 'other')) break
    await sleep(150)
  }
  row.cer = cer(text, row.heard)
  if (row.heard) prevHeard = row.heard
  console.log(JSON.stringify(row))
  return row
}

export async function startLocal() {
  for (;;) {
    const st = await api<{ status: string; appId: string | null }>('/api/state')
    if (st.status !== 'running' && st.status !== 'starting' && st.status !== 'preparing') break
    if (st.appId === 'nunchi-hud') {
      await api('/api/stop', {})
      break
    }
    console.log(`다른 앱(${st.appId}) 실행 중 → 30초 뒤 다시 확인`)
    await sleep(30000)
  }
  await api('/api/start', { appId: 'nunchi-hud', ref: REF, mode: 'local', audioInput: AUDIO_INPUT, follow: false }) // 시험 중 새 커밋 자동 재시작 끔
  for (const end = Date.now() + 240_000; ; ) {
    const st = await api<{ status: string; error: string | null }>('/api/state')
    if (st.status === 'running') break
    if (st.status === 'error') throw new Error(`앱 실행 실패: ${st.error}`)
    if (Date.now() > end) throw new Error('앱 실행 시간 초과')
    await sleep(1000)
  }
  await waitLog(/^NUNCHI_READY/, 0, 60000)
}

export async function enterMode(menu: string[], demo = false, mic: 'mac' | 'glasses' = demo ? 'mac' : 'glasses') {
  // 새로 띄운 앱은 데모 체크가 꺼져 있다. 데모는 맨 마지막에 한 번만 켠다
  if (demo) await phone({ type: 'click', selector: '#demo-mode' })
  for (const a of menu) {
    await input(a)
    await sleep(500)
  }
  await waitLog(/^NUNCHI_SCREEN (chat|ask)/, 0, 8000).catch(() => {})
  // 데모는 맥 스피커로 두 역할을 읽으므로 맥 마이크로 듣는다. 나머지는 가상 장치 → SDK 안경 마이크 → ElevenLabs
  await pickMic(mic)
  await sleep(2500) // 마이크 열고 받아쓰기 연결 미리 받기
}

export async function backToMenu() {
  const at = lastId()
  await input('double_click')
  const left = await waitLog(/^NUNCHI_SCREEN (menu|recap)/, at)
  if (left.message.endsWith('recap')) await input('click') // 요약을 닫는다
  await sleep(1200)
}

/** 회사 데모 모드로 들어가 앱 데모 대본 say를 끊는다(데모 모드·맥 마이크는 그대로 남는다) */
async function enterSpeakerDemo() {
  const at = lastId()
  await enterMode(DIALOGS.work.menu, true, TTS ? 'glasses' : 'mac')
  await waitLog(/^NUNCHI_DEMO 데모 대화/, at, 60000)
  // 앱 데모 대본 say는 앱 자신의 멈춤 요청으로만 끊는다(다른 say 프로세스는 건드리지 않는다)
  const { url } = await api<{ url: string | null }>('/api/state')
  if (url) await fetch(new URL('/__g2sim/say', url), { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"stop":true}' }).catch(() => {})
  await sleep(4000)
  await poll()
}

async function main() {
  await startLocal()
  if (SPEAKER) {
    await enterSpeakerDemo()
    await shot(OUT, 'work-start')
    const lines = DIALOGS.work.lines
    for (let i = 0; i < lines.length; i++) {
      const other = await speak('work', 'other', lines[i], i)
      rows.push(other)
      if (i === 2) await shot(OUT, `work-${i}`)
      if (other.replies[0] && !TTS) rows.push(await speak('work', 'me', other.replies[0], i))
    }
    await backToMenu()
  }
  for (const key of SPEAKER ? [] : ONLY) {
    if (key === 'demo') continue
    const d = DIALOGS[key as keyof typeof DIALOGS]
    await enterMode(d.menu)
    await shot(OUT, `${key}-start`)
    for (let i = 0; i < d.lines.length; i++) {
      const other = await speak(key, 'other', d.lines[i], i)
      rows.push(other)
      if (i === 2) await shot(OUT, `${key}-${i}`)
      // 내 역: 첫 추천 답을 읽는다(다음 상대 말의 문맥이 된다)
      if (other.replies[0] && key !== 'parent') rows.push(await speak(key, 'me', other.replies[0], i))
    }
    await backToMenu()
  }
  if (!SPEAKER && ONLY.includes('demo')) {
    const at = lastId()
    await enterMode(['down', 'click'], true)
    await sleep(45000)
    await poll()
    const demoRenders = entries.filter(e => e.id > at && e.message.startsWith('NUNCHI_RENDER ')).map(render)
    console.log(`데모: 렌더 ${demoRenders.length}개, AI ${demoRenders.filter(r => r.source === 'llm').length}개`)
    await shot(OUT, 'demo')
    await backToMenu()
  }
  await poll()
  const errors = entries.filter(e => e.level === 'error' && !/Flutter Bridge|ShadowTimers/.test(e.message)).map(e => e.message.slice(0, 200))
  const size = pngSize(join(OUT, 'work-start-glasses.png'))
  writeFileSync(join(OUT, 'rows.json'), JSON.stringify({ rows, errors, glasses: size }, null, 2))
  // 원인 분석용: 받아쓰기 경로·중계 지연·오류 줄만(NUNCHI_RENDER 제외)
  writeFileSync(join(OUT, 'console.txt'), entries.filter(e => !e.message.startsWith('NUNCHI_RENDER')).map(e => `${stamp.get(e.id) ?? ''} ${e.level} ${e.message.slice(0, 300)}`).join('\n'))
  console.log(`콘솔 오류 ${errors.length}개 · 안경 화면 ${size.w}x${size.h} · 결과 ${join(OUT, 'rows.json')}`)
  await api('/api/stop', {})
}

if (process.argv[1]?.endsWith('coach-loop.ts')) void main().catch(async e => {
  console.error(e)
  await api('/api/stop', {}).catch(() => {})
  process.exit(1)
})
