// G2 Simulator 로컬 모드 턴제 대화 시험(눈치코치): 모드마다 상대(ElevenLabs Sarah, 캐시)가 말하고,
// 안경에 뜬 추천 1번을 내 역(맥 Minsu, 더 크게)이 읽고, 상대의 다음 말은 중계 AI가 내 말에 맞춰 만든다(육아는 대본).
// 소리는 가상 입력(BlackHole → 안경 마이크)으로만 넣는다. 시뮬레이터 결과이며 실기기 결과가 아니다.
// 실행: npx tsx scripts/g2sim/turn-loop.ts --ref main [--modes work,dating,blind,couple,parent] [--turns 4]
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DIALOGS, backToMenu, poll, speak, startLocal, type Row } from './coach-loop'
import { ROOT, api, entries, input, lastId, makePcm, pickMic, pngSize, shot, sleep, waitLog } from './lib'
import { ttsPcm } from './tts-cache'

const args = process.argv.slice(2)
const arg = (k: string, d: string) => (args.includes(k) ? args[args.indexOf(k) + 1] : d)
const TURNS = Number(arg('--turns', '4'))
const OUT = join(ROOT, 'e2e-shots', 'turn-loop')
const RELAY = 'https://g2-nunchi-coach.vercel.app'
mkdirSync(OUT, { recursive: true })

type Key = 'work' | 'dating' | 'blind' | 'couple' | 'parent'
// path: 메뉴 글자(최상위, 하위). 메뉴는 마지막 위치를 기억하므로 화면 로그(NUNCHI_MENU)를 보며 찾아간다
const MODES: Record<Key, { mode: string; path: string[]; screen: string; first: string; script?: string[] }> = {
  // 회사는 하위 메뉴 없이 들어가 시작 질문(상대·자리)을 띄운다. --ask 상사,회의로 답하고, 없으면 말이 들어와 건너뛴다
  work: { mode: 'WORK', path: ['회사'], screen: 'work', first: '이번 주 금요일까지 보고서 가능할까요?' },
  dating: { mode: 'LOVE', path: ['연애', '썸·연인'], screen: 'love/dating', first: '오늘 즐거웠어요. 다음에 또 봐요.' },
  blind: { mode: 'BLIND_DATE', path: ['연애', '소개팅'], screen: 'love/blind-date', first: '사진보다 실물이 훨씬 나으시네요.' },
  couple: { mode: 'COUPLE', path: ['연애', '오래된 연인'], screen: 'love/couple', first: '요즘 나한테 좀 무심한 것 같아.' },
  parent: { mode: 'PARENT', path: ['육아'], screen: 'parenting', first: DIALOGS.parent.lines[0], script: DIALOGS.parent.lines.slice(1) },
}

/** 마지막 메뉴 화면: 단계(최상위면 null, 하위면 부모 글자)와 커서 글자 */
function menuState(): { parent: string | null; cursor: string } | null {
  const e = [...entries].reverse().find(x => x.message.startsWith('NUNCHI_MENU ') || /^NUNCHI_SCREEN (chat|ask)/.test(x.message))
  if (!e || e.message.startsWith('NUNCHI_SCREEN')) return null
  const m = JSON.parse(e.message.slice(12)) as { heard: string; bottom: string }
  const parent = m.heard.includes('/') ? m.heard.split('/').pop()!.trim() : null
  const cursor = (m.bottom.split('\n').find(l => l.startsWith('>')) ?? '').replace('>', '').trim()
  return { parent, cursor }
}

async function goto(path: string[], screen: string) {
  const since = lastId()
  const entered = new RegExp(`^NUNCHI_SCREEN (chat|ask) ${screen}$`)
  for (let step = 0; step < 16; step++) {
    await poll()
    // 시작 질문 화면도 메뉴 모양(NUNCHI_MENU)이라, 들어갔다는 줄이 보이면 더 누르지 않는다
    if (entries.some(x => x.id > since && entered.test(x.message))) break
    const st = menuState()
    if (!st) break
    const want = st.parent === null ? path[0] : st.parent === path[0] ? path[1] : null
    if (want === null) await input('double_click') // 다른 하위 메뉴 → 최상위로
    else await input(st.cursor === want ? 'click' : 'down')
    await sleep(700)
  }
  await waitLog(entered, since, 8000)
  await pickMic('glasses')
  await sleep(2500)
}

/** 시작 질문에 답한다(안경 화면 글자를 보며 아래로 밀어 찾고 탭). 질문 화면 스크린샷을 남긴다 */
async function answerAsk(labels: string[], key: string) {
  for (const [i, want] of labels.entries()) {
    await shot(OUT, `${key}-ask-${i + 1}`)
    for (let step = 0; step < 8; step++) {
      await poll()
      const e = [...entries].reverse().find(x => x.message.startsWith('NUNCHI_MENU '))
      const cursor = e ? ((JSON.parse(e.message.slice(12)) as { bottom: string }).bottom.split('\n').find(l => l.startsWith('>')) ?? '').replace('>', '').trim() : ''
      if (cursor === want) break
      await input('down')
      await sleep(600)
    }
    await input('click')
    await sleep(800)
  }
}
const KEYS = arg('--modes', 'work,dating,blind,couple,parent').split(',') as Key[]
const ASK = arg('--ask', '') ? arg('--ask', '').split(',') : []

const code = () => readFileSync(join(ROOT, '.env'), 'utf8').split('\n').find(l => l.startsWith('NUNCHI_ACCESS_CODE='))?.split('=').slice(1).join('=').trim() ?? ''

/** 내 역 음성: 맥 Minsu로 만들고 6dB 키운다(착용자 입이 마이크에 가깝다) */
function mePcm(name: string, text: string): string {
  const aiff = join(OUT, `${name}.aiff`)
  const pcm = join(OUT, `${name}.pcm`)
  execFileSync('say', ['-v', 'Minsu (Enhanced)', '-o', aiff, text])
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', aiff, '-af', 'volume=6dB', '-ar', '16000', '-ac', '1', '-f', 's16le', pcm])
  return pcm
}

/** 상대 음성: 상대는 착용자보다 마이크에서 멀다. ElevenLabs 음성은 맥 음성보다 커서 8dB 줄여 거리를 흉내 낸다 */
function otherPcm(name: string, src: string): string {
  const pcm = join(OUT, `${name}.pcm`)
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 's16le', '-ar', '16000', '-ac', '1', '-i', src, '-af', 'volume=-8dB', '-f', 's16le', pcm])
  return pcm
}

/** 상대 음성: ElevenLabs(캐시 우선). 시험용 TTS 한도(하루)를 넘으면 맥 Yuna로 대신하고 행에 표시한다 */
async function otherVoice(key: string, t: number, text: string): Promise<{ pcm: string; by: string }> {
  try {
    const r = await ttsPcm(text)
    return { pcm: otherPcm(`${key}-${t}-other`, r.path), by: r.cached ? 'elevenlabs(캐시)' : 'elevenlabs' }
  } catch (e) {
    console.warn(`ElevenLabs 음성 실패(${e instanceof Error ? e.message : e}) → 맥 Yuna`)
    return { pcm: makePcm(OUT, `${key}-${t}-other-mac`, text), by: 'mac-yuna' }
  }
}

/** 상대 시점으로 내 말을 넣어 받은 추천 1번을 상대의 다음 말로 쓴다 */
async function nextOther(mode: string, history: { who: string; text: string }[], myLine: string, avoid: string[]): Promise<string | null> {
  const res = await fetch(`${RELAY}/api/nunchi`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-nunchi-code': code() },
    body: JSON.stringify({ mode, stage: 'full', transcript: myLine, history, shownReplies: avoid }),
  })
  if (!res.ok) return null
  const b = (await res.json()) as { result?: { replies?: { text: string }[] } }
  // 착용자에게 보여 준 추천과 같은 말을 상대가 하면 화자 판정(추천과 같으면 나)이 시험기 탓에 틀린다
  const norm = (t: string) => t.replace(/[\s.,!?~…]/g, '')
  return b.result?.replies?.map(r => r.text).find(t => !avoid.some(a => norm(a) === norm(t))) ?? null
}

const sameSet = (a: string[], b: string[]) => a.length > 0 && a.filter(x => b.includes(x)).length >= 2

async function main() {
  const rows: (Row & { turn: number; dupPrev: boolean; voice?: string })[] = []
  await startLocal()
  for (const key of KEYS) {
    const m = MODES[key]
    await goto(m.path, m.screen)
    if (key === 'work' && ASK.length) await answerAsk(ASK, key)
    await shot(OUT, `${key}-start`)
    let other = m.first
    let prevReplies: string[] = []
    const hist: { who: string; text: string }[] = [] // 상대 시점: me = 상대, other = 착용자
    for (let t = 0; t < TURNS && other; t++) {
      const voice = await otherVoice(key, t, other)
      const o = await speak(key, 'other', other, t, voice.pcm)
      rows.push({ ...o, turn: t, dupPrev: sameSet(o.replies, prevReplies), voice: voice.by })
      prevReplies = o.replies
      if (t === 1) await shot(OUT, `${key}-${t}`)
      const mine = o.replies[0]
      if (!mine) break
      const me = await speak(key, 'me', mine, t, mePcm(`${key}-${t}-me`, mine))
      rows.push({ ...me, turn: t, dupPrev: false })
      hist.push({ who: 'me', text: other })
      other = m.script ? (m.script[t] ?? '') : ((await nextOther(m.mode, hist, mine, o.replies)) ?? '')
      hist.push({ who: 'other', text: mine })
    }
    await backToMenu()
  }
  await poll()
  const errors = entries.filter(e => e.level === 'error' && !/Flutter Bridge|ShadowTimers/.test(e.message)).map(e => e.message.slice(0, 200))
  const size = pngSize(join(OUT, `${KEYS[0]}-start-glasses.png`))
  writeFileSync(join(OUT, 'rows.json'), JSON.stringify({ rows, errors, glasses: size }, null, 2))
  writeFileSync(join(OUT, 'console.txt'), entries.filter(e => !e.message.startsWith('NUNCHI_RENDER')).map(e => `${e.level} ${e.message.slice(0, 300)}`).join('\n'))
  console.log(`콘솔 오류 ${errors.length}개 · 안경 ${size.w}x${size.h} · ${join(OUT, 'rows.json')}`)
  await api('/api/stop', {})
}

void main().catch(async e => {
  console.error(e instanceof Error ? e.message : e)
  await api('/api/stop', {}).catch(() => {})
  process.exit(1)
})
