// G2 Simulator 로컬 모드 E2E: 안경 입력·폰 화면 명령·가상 마이크 소리를 넣어 HUD가 바뀌는지 확인한다.
// 필요: G2 Simulator 0.7.0+ 실행 중, BlackHole 2ch, ffmpeg, macOS say(Yuna). 도구는 lib.ts.
// 실행: npm run e2e:g2sim [-- --ref main] [-- --mac-say] [-- --no-model-fail] [-- --only 1,3b]
import { existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import {
  ROOT, api, entries, inputUntil, input, lastId, levelPcm, logLines, makePcm, pickMic, playPcm, phone, pngSize, render, sayAloud,
  shot as shotTo, sleep, startApp, waitLog,
} from './lib'

const args = process.argv.slice(2)
const REF = args.includes('--ref') ? args[args.indexOf('--ref') + 1] : '@worktree'
const MAC_SAY = args.includes('--mac-say')
const MODEL_FAIL = !args.includes('--no-model-fail') && REF === '@worktree'
const ONLY = args.includes('--only') ? args[args.indexOf('--only') + 1].split(',') : null // 단계 번호 앞부분(디버깅용)
const OUT = process.env.OUT ?? join(ROOT, 'e2e-shots', 'g2sim')
const CACHE_VOICE = join(homedir(), 'Library/Application Support/G2 Simulator/cache/nunchi-hud/worktree/public/voice')
const results: Array<{ step: string; ok: boolean; detail: string }> = []
const shot = (name: string) => shotTo(OUT, name)
const NEW_UTTERANCE = (word: string) => new RegExp(`^NUNCHI_RENDER .*"utterance":"[^"]*${word}`)

async function step(name: string, fn: () => Promise<string>) {
  if (ONLY && !ONLY.some(p => name.startsWith(p))) return
  try {
    const detail = await fn()
    results.push({ step: name, ok: true, detail })
    console.log(`✓ ${name} — ${detail}`)
  } catch (err) {
    const cause = err instanceof Error && err.cause instanceof Error ? ` (${err.cause.message})` : ''
    const detail = (err instanceof Error ? err.message : String(err)) + cause
    results.push({ step: name, ok: false, detail })
    console.log(`✗ ${name} — ${detail}`)
  }
}

/** 모델 파일을 되돌린 뒤 vite가 다시 내줄 때까지 기다린다(파일 감시가 늦으면 그동안 index.html을 준다) */
async function waitModelServed() {
  const { url } = await api<{ url: string }>('/api/state')
  const end = Date.now() + 20000
  while (Date.now() < end) {
    const res = await fetch(new URL('voice/ggml-base-q5_1.bin', url), { method: 'HEAD' }).catch(() => null)
    if (res?.ok && !(res.headers.get('content-type') ?? '').includes('html')) return
    await sleep(500)
  }
  throw new Error('모델 파일을 되돌렸는데 개발 서버가 20초 안에 다시 내주지 않음')
}

// 대화 화면에 들어가면 마이크가 자동으로 켜진다(로컬 모드 기본 = 맥 마이크). 스크립트가 지금 상태를 따라간다.
let micListening = false
let micNow: 'mac' | 'glasses' | 'phone' = 'mac'
const LABEL = { glasses: 'G2 안경 마이크', phone: '폰 마이크' } as const

/** 출처를 바꾸고(듣는 중이면 앱이 새 출처로 다시 연다) 꺼져 있으면 길게 눌러 켠 뒤, SDK 마이크가 열릴 때까지 기다린다 */
async function micOn(value: 'glasses' | 'phone') {
  if (micListening && micNow === value) return
  const at = lastId()
  await pickMic(value)
  micNow = value
  if (!micListening) {
    await inputUntil('long_press', /^NUNCHI_INPUT mic/)
    micListening = true
  }
  await waitLog(new RegExp(`\\[mic\\] audioControl\\(true, ${LABEL[value]}\\) → true`), at)
}

async function micToggle() {
  await inputUntil('long_press', /^NUNCHI_INPUT mic/)
  micListening = !micListening
}

/** 모드 선택 화면이면 탭으로 회사 대화에 들어간다(마이크 자동 켜짐 = 로컬 기본 맥 마이크) */
async function ensureChat() {
  const last = entries.filter(e => /^NUNCHI_SCREEN /.test(e.message)).at(-1)
  if (last && /^NUNCHI_SCREEN chat/.test(last.message)) return
  const at = lastId()
  await inputUntil('click', /^NUNCHI_INPUT next/)
  await waitLog(/^NUNCHI_SCREEN chat/, at)
  micListening = true
  micNow = 'mac'
  await sleep(1000)
}

/** 폰 화면의 화자 구분 음량 문턱을 바꾼다. 값은 폰 WebView에 남으므로(앞 실행 값이 남음) 시작할 때 기본값으로 되돌린다.
 *  폰 명령이 가끔 페이지에 닿지 않아 로그로 확인하며 세 번까지 다시 넣는다 */
let calibOpen = false
async function setCalib(me: number, other: number) {
  const want = new RegExp(`^NUNCHI_CALIB \\{"meAtLeast":${me},"otherAtMost":${other}\\}`)
  for (let i = 0; ; i++) {
    const at = lastId()
    if (!calibOpen) {
      await phone({ type: 'click', selector: '.calib summary' })
      calibOpen = true
    }
    // 상대 문턱을 먼저 낮춰야 중간값이 '상대 ≤ 나' 검사에 걸리지 않는다(올릴 때는 나 먼저)
    const order: Array<[string, number]> = other < -40 ? [['#calib-other', other], ['#calib-me', me]] : [['#calib-me', me], ['#calib-other', other]]
    const got: unknown[] = []
    for (const [sel, v] of order) {
      // 명령을 몰아 보내면 폰 페이지의 받기(poll)가 가끔 멈춰서 간격을 둔다
      got.push(await phone({ type: 'click', selector: sel }))
      await sleep(400)
      got.push(await phone({ type: 'text', text: String(v) }))
      await sleep(400)
    }
    if (await waitLog(want, at, 4000).then(() => true, () => false)) return
    // 폰 페이지가 다시 읽히는 중이면(listeners 0) 붙을 때까지 기다리고, 접힌 설정을 다시 연다
    if (got.some(r => (r as { listeners?: number }).listeners === 0)) {
      calibOpen = false
      for (let t = 0; t < 30; t++) {
        const r = await phone({ type: 'key', key: 'Escape' }) as { listeners?: number }
        if (r.listeners) break
        await sleep(1000)
      }
    }
    if (i === 4) throw new Error(`문턱 입력이 앱에 닿지 않음: ${JSON.stringify(got)}`)
  }
}

const menuLine = (e: { message: string }) => JSON.parse(e.message.replace(/^NUNCHI_MENU /, '')) as { bottom: string }

async function main() {
  mkdirSync(OUT, { recursive: true })
  const s1 = makePcm(OUT, 'pcm-s1', '아, 네. 한번 생각해 볼게요.')
  const s2 = makePcm(OUT, 'pcm-s2', '시간이 벌써 이렇게 됐네요.')
  // 상대 말은 조금 작게 넣는다(앱 약 -54dBFS): 앞 실행이 폰에 남긴 문턱(기본 -32/-40, 6단계 -44/-50) 어느 쪽에서도 '상대'로 읽히게
  const s1q = levelPcm(s1, 'pcm-s1-quiet', 'volume=-8dB')
  const s2q = levelPcm(s2, 'pcm-s2-quiet', 'volume=-8dB')
  await startApp(REF)

  await step('1. 시작 화면 = 모드 선택(오류 없음, 576×288)', async () => {
    await sleep(1000)
    await shot('1-start-menu')
    const { w, h } = pngSize(join(OUT, '1-start-menu-glasses.png'))
    const errors = entries.filter(e => e.level === 'error' && !/Fetch is aborted \/llm/.test(e.message))
    if (w !== 576 || h !== 288) throw new Error(`안경 화면 ${w}×${h}`)
    if (errors.length) throw new Error(`콘솔 오류: ${errors[0].message}`)
    const menu = entries.filter(e => e.message.startsWith('NUNCHI_MENU ')).at(-1)
    if (!menu || !menuLine(menu).bottom.includes('> 1. 회사')) throw new Error('모드 선택 화면이 아님')
    return `안경 ${w}×${h}, 콘솔 오류 0, 모드 선택(회사 고름)`
  })

  await step('2a. 모드 선택에서 탭 = 회사 대화 시작(마이크 자동 켜짐) → 탭 = 예시 문장', async () => {
    let at = lastId()
    await inputUntil('click', /^NUNCHI_INPUT next/)
    await waitLog(/^NUNCHI_SCREEN chat work/, at)
    micListening = true
    micNow = 'mac'
    await sleep(1500)
    at = lastId()
    await inputUntil('click', /^NUNCHI_INPUT next/)
    const r = render(await waitLog(NEW_UTTERANCE(''), at, 40000)) // 중계 첫 호출은 콜드 스타트로 느릴 수 있다
    await shot('2a-chat-tap')
    if (!r.top || r.top.includes('신호 불명확')) throw new Error(`해석 없음: ${r.top}`)
    return `${r.utterance} → ${r.top} (${r.source}/${r.ruleId})`
  })

  await step('2b. 대화 중 위/아래 밀기는 모드를 바꾸지 않음', async () => {
    const at = lastId()
    await inputUntil('up', /^NUNCHI_INPUT mode/)
    await inputUntil('down', /^NUNCHI_INPUT reset/)
    await sleep(1500)
    const changed = entries.filter(e => e.id > at && (/^NUNCHI_RENDER .*"mode":"LOVE"/.test(e.message) || /^NUNCHI_SCREEN/.test(e.message)))
    if (changed.length) throw new Error(`밀기로 화면·모드가 바뀜: ${changed[0].message.slice(0, 80)}`)
    await shot('2b-chat-swipe-ignored')
    return '위·아래 밀기 뒤에도 회사 대화 그대로'
  })

  await step('2c. 두 번 탭 = 모드 선택으로 → 아래로 연애 → 탭 → 다시 회사로', async () => {
    let at = lastId()
    await inputUntil('double_click', /^NUNCHI_INPUT exit-confirm/)
    await waitLog(/^NUNCHI_SCREEN menu/, at)
    micListening = false
    if (entries.some(e => e.id > at && /^NUNCHI_EXIT_CONFIRM/.test(e.message))) throw new Error('대화 화면 두 번 탭이 종료 확인을 띄움')
    at = lastId()
    await inputUntil('down', /^NUNCHI_INPUT reset/)
    const menu = menuLine(await waitLog(/^NUNCHI_MENU .*> 2\. 연애/, at))
    await sleep(800)
    await shot('2c-menu-love')
    at = lastId()
    await inputUntil('click', /^NUNCHI_INPUT next/)
    await waitLog(/^NUNCHI_SCREEN chat love/, at)
    const love = render(await waitLog(/^NUNCHI_RENDER .*"mode":"LOVE"/, at))
    // 다시 회사로(뒤 단계는 회사 모드 문장)
    await sleep(1500)
    at = lastId()
    await inputUntil('double_click', /^NUNCHI_INPUT exit-confirm/)
    await waitLog(/^NUNCHI_SCREEN menu/, at)
    await inputUntil('up', /^NUNCHI_INPUT mode/)
    await waitLog(/^NUNCHI_MENU .*> 1\. 회사/, at)
    await inputUntil('click', /^NUNCHI_INPUT next/)
    await waitLog(/^NUNCHI_SCREEN chat work/, at)
    micListening = true
    micNow = 'mac'
    return `메뉴(${menu.bottom.split('\n').find(l => l.startsWith('>'))}) → ${love.top} → 회사`
  })

  if (MODEL_FAIL) {
    await step('3b-0. 모델 없음 → 한국어 오류·진단 줄', async () => {
      const bin = join(CACHE_VOICE, 'ggml-base-q5_1.bin')
      if (!existsSync(bin)) throw new Error(`캐시에 모델 없음: ${bin}`)
      renameSync(bin, bin + '.hidden')
      try {
        const at = lastId()
        await pickMic('glasses') // 듣는 중(맥 마이크)이라 앱이 안경 마이크로 다시 연다 → 모델 실패로 닫힘
        micNow = 'glasses'
        const fail = await waitLog(/\[mic\] 모델 실패로 마이크 닫음/, at, 30000)
        micListening = false
        await sleep(1500)
        await shot('3b-0-model-fail')
        return fail.message
      } finally {
        renameSync(bin + '.hidden', bin)
        await waitModelServed()
      }
    })
  }

  await step('3b. 안경 마이크(SDK audioControl → PCM → Whisper) → 해석 (모델 실패 뒤면 재시도)', async () => {
    await ensureChat()
    const at = lastId()
    await micOn('glasses')
    if (!entries.some(e => /\[whisper\] 모델 준비 완료/.test(e.message))) await waitLog(/\[whisper\] 모델 준비 완료/, at, 90000)
    playPcm(s1q)
    const r = render(await waitLog(NEW_UTTERANCE('생각'), at, 60000))
    await sleep(1200)
    await shot('3b-whisper-glasses-mic')
    const asr = entries.find(e => e.id > at && /\[mic\] 받아쓰기 \d+ms/.test(e.message))
    return `"${r.utterance}" → ${r.top} (${r.source}/${r.ruleId}; ${asr?.message ?? ''})`
  })

  await step('5a. 시스템 메뉴(탭 후 길게) → 마이크 끄기·켜기, 메뉴 뒤 복귀(resume)', async () => {
    const at = lastId()
    await input('context_menu')
    await sleep(1200)
    await shot('5a-menu')
    await input('click')
    await waitLog(/^NUNCHI_INPUT mic/, at)
    await sleep(1500) // 메뉴가 닫히기 전에 다시 열면 시뮬레이터가 탭으로 받는다
    const at2 = lastId()
    await input('context_menu')
    await sleep(1200)
    await input('click')
    await waitLog(/\[mic\] audioControl\(true, G2 안경 마이크\) → true/, at2)
    await sleep(1500)
    await shot('5a-menu-mic-on')
    const resumes = entries.filter(e => e.id > at && /^NUNCHI_INPUT resume/.test(e.message)).length
    return `메뉴 항목으로 마이크 껐다 켬, 복귀 이벤트 ${resumes}번`
  })

  await step('5b. 폰 백그라운드 → 복귀 뒤 마이크 계속 받아씀', async () => {
    const at = lastId()
    await phone({ type: 'visibility', state: 'hidden' })
    await sleep(3000)
    await phone({ type: 'visibility', state: 'visible' })
    await waitLog(/^NUNCHI_VISIBILITY visible/, at)
    playPcm(s2q)
    const r = render(await waitLog(NEW_UTTERANCE('시간'), at, 60000))
    await sleep(1200)
    await shot('5b-after-background')
    return `"${r.utterance}" → ${r.top}`
  })

  // 화자 구분: 같은 받아쓰기 경로에 음량만 다른 PCM을 넣는다. G2 Simulator는 넣은 소리를 약 31dB 줄여 받으므로
  // (원본 말소리 -15dBFS → 앱 -46dBFS) 상대 = -8dB(앱 약 -54), 착용자 = +12dB+리미터(앱 약 -38)로 넣고 문턱을 -44/-50으로 맞춘다.
  // 실기기 문턱은 실제 안경 PCM으로 다시 정한다(시뮬레이터 dB는 근거 아님).
  await step('6. 화자 구분(상대 작게 → 새 추천 / 내가 추천 읽기 크게 → 선택 표시 / 내 말 크게 → 기록만)', async () => {
    await setCalib(-44, -50)
    await ensureChat()
    await micOn('glasses')
    await phone({ type: 'click', selector: '#btn-reset' }) // 새 대화(대화 중 밀기는 동작 없음)
    const speakerAfter = async (at: number) => JSON.parse((await waitLog(/^NUNCHI_SPEAKER /, at, 60000)).message.replace(/^NUNCHI_SPEAKER /, ''))
    const out: string[] = []

    let at = lastId()
    playPcm(s1q)
    const first = await speakerAfter(at)
    const r1 = render(await waitLog(NEW_UTTERANCE('생각'), at, 30000))
    if (first.speaker !== 'other') throw new Error(`상대(작게)를 ${first.speaker}로 판정: ${JSON.stringify(first)}`)
    const reply = String(r1.bottom).split('\n')[0].replace(/^\d+\.\s*/, '').replace(/\s*\([^)]*\)\s*$/, '')
    await sleep(1000)
    await shot('6a-other-quiet')
    out.push(`상대 "${r1.utterance}" → ${first.speaker}/${first.by}, ${r1.source}`)

    at = lastId()
    playPcm(levelPcm(makePcm(OUT, 'pcm-me-reply', reply), 'pcm-me-reply-loud', 'volume=12dB,alimiter=limit=0.95:level=disabled'))
    const second = await speakerAfter(at)
    const r2 = render(await waitLog(/^NUNCHI_RENDER .*"heardWho":"me"/, at, 10000))
    if (second.speaker !== 'me' || second.by !== 'reply' || Number(r2.selected) !== 0) throw new Error(`추천 1번 읽기를 못 잡음: ${JSON.stringify(second)} selected=${r2.selected}`)
    if (r2.utterance !== r1.utterance) throw new Error('내 말인데 새로 해석함')
    await sleep(1000)
    await shot('6b-me-reads-reply')
    out.push(`나 "${reply}" 읽기 → me/reply, 1번 줄 선택 표시`)

    at = lastId()
    playPcm(levelPcm(makePcm(OUT, 'pcm-me-free', '그럼 다음 주에 다시 말씀드릴게요.'), 'pcm-me-free-loud', 'volume=12dB,alimiter=limit=0.95:level=disabled'))
    const third = await speakerAfter(at)
    const r3 = render(await waitLog(/^NUNCHI_RENDER .*"heardWho":"(me|unsure)"/, at, 10000).catch(() => entries.filter(e => e.message.startsWith('NUNCHI_RENDER ')).at(-1)!))
    await sleep(1500)
    await shot('6c-me-free-loud')
    const asr = entries.filter(e => e.id > at && /\[mic\] 받아쓰기/.test(e.message)).map(e => e.message.match(/-?\d+(\.\d+)?dBFS/)?.[0])
    out.push(`나(자유 발화, 크게) → ${third.speaker}/${third.by} (${asr.join(',')}), 추천 ${r3.utterance === r1.utterance ? '그대로' : '바뀜'}`)
    // 큰 소리 내 말은 나(기록만) 또는 LLM과 엇갈리면 애매(추천 그대로)여야 한다. 상대로 보고 새 추천을 내면 실패
    if (third.speaker === 'other' || r3.utterance !== r1.utterance) throw new Error(out.join(' · '))
    return out.join(' · ')
  })

  await step('3b-2. 폰 마이크(SDK Phone)도 같은 경로로 받아씀', async () => {
    await ensureChat()
    const at = lastId()
    await micOn('phone') // 듣는 중이면 앱이 폰 마이크로 다시 연다
    await sleep(1000)
    playPcm(s1q)
    const r = render(await waitLog(NEW_UTTERANCE('생각'), at, 60000))
    await sleep(1200)
    await shot('3b-2-whisper-phone-mic')
    await micToggle() // 끔
    await sleep(3000) // 늦게 끝난 받아쓰기가 다음 단계에 섞이지 않게
    return `"${r.utterance}" → ${r.top}`
  })

  if (MAC_SAY) {
    await step('3a. 맥 마이크(SFSpeechRecognizer) ← 스피커 say', async () => {
      await pickMic('mac')
      micNow = 'mac'
      const at = lastId()
      if (!micListening) await micToggle()
      await sleep(4000) // 맥 받아쓰기가 처음 켜질 때 몇 초 걸린다
      sayAloud('언제 커피 한잔 해요.')
      const r = render(await waitLog(NEW_UTTERANCE('커피'), at, 45000))
      await sleep(1000)
      await shot('3a-mac-mic')
      await micToggle()
      return `"${r.utterance}" → ${r.top}`
    })
  }

  // 데모: 앱이 G2 Simulator 앱 서버(/__g2sim/say)로 맥 say를 부르는지 본다. 밤에 소리가 나지 않게 맥 출력은 잠시 음소거한다.
  // (로컬 모드의 받아쓰기는 BlackHole 입력이라 맥 스피커 소리를 듣지 못한다 → 여기서는 음성 재생 연결·흐름만 본다)
  await step('7. 회사(데모) = 맥 음성으로 대화 재생(/__g2sim/say) → 두 번 탭으로 멈춤', async () => {
    const osa = (cmd: string) => execFileSync('osascript', ['-e', cmd]).toString().trim()
    const muted = osa('output muted of (get volume settings)')
    osa('set volume with output muted')
    try {
      let at = lastId()
      const last = entries.filter(e => /^NUNCHI_SCREEN /.test(e.message)).at(-1)
      if (last && /^NUNCHI_SCREEN chat/.test(last.message)) {
        await inputUntil('double_click', /^NUNCHI_INPUT exit-confirm/)
        await waitLog(/^NUNCHI_SCREEN menu/, at)
      }
      // 회사 → 연애 → 회사(데모)
      for (let i = 0; i < 2; i++) await inputUntil('down', /^NUNCHI_INPUT reset/)
      await waitLog(/^NUNCHI_MENU .*> 3\. 회사\(데모\)/, at)
      at = lastId()
      await inputUntil('click', /^NUNCHI_INPUT next/)
      await waitLog(/^NUNCHI_SCREEN chat work-demo/, at)
      const started = await waitLog(/^NUNCHI_DEMO /, at, 60000)
      if (/연결 필요/.test(started.message)) throw new Error(started.message)
      const line = await waitLog(/^NUNCHI_DEMO (데모 1\/|맥 G2 Simulator 연결 필요)/, at, 90000)
      if (/연결 필요/.test(line.message)) throw new Error(line.message)
      await shot('7-demo-work')
      at = lastId()
      await inputUntil('double_click', /^NUNCHI_INPUT exit-confirm/)
      await waitLog(/^NUNCHI_SCREEN menu/, at)
      micListening = false
      // 다음 단계(2d)를 위해 회사로 돌아가 들어간다
      for (let i = 0; i < 2; i++) await inputUntil('up', /^NUNCHI_INPUT mode/)
      await inputUntil('click', /^NUNCHI_INPUT next/)
      await waitLog(/^NUNCHI_SCREEN chat work$/, at)
      micListening = true
      micNow = 'mac'
      return `${started.message.replace('NUNCHI_DEMO ', '')} → ${line.message.replace('NUNCHI_DEMO ', '')} (맥 say 호출 성공, 음소거 상태)`
    } finally {
      if (muted !== 'true') osa('set volume without output muted')
    }
  })

  await step('2d. 대화에서 두 번 탭 = 모드 선택 → 거기서 두 번 탭 = 종료 확인(shutDownPageContainer(1))', async () => {
    const at = lastId()
    await inputUntil('double_click', /^NUNCHI_INPUT exit-confirm/)
    await waitLog(/^NUNCHI_SCREEN menu/, at)
    await sleep(800)
    await inputUntil('double_click', /^NUNCHI_EXIT_CONFIRM/)
    await sleep(1500)
    await shot('2d-double-tap-exit')
    return 'NUNCHI_EXIT_CONFIRM'
  })

  writeFileSync(join(OUT, 'console.log'), logLines.join('\n') + '\n')
  writeFileSync(join(OUT, 'results.json'), JSON.stringify(results, null, 2))
  const failed = results.filter(r => !r.ok)
  console.log(`\n${results.length - failed.length}/${results.length} 통과 · 증거: ${OUT}`)
  process.exitCode = failed.length ? 1 : 0
}

main().catch(err => {
  console.error('E2E 중단:', err instanceof Error ? err.message : err)
  writeFileSync(join(OUT, 'console.log'), logLines.join('\n') + '\n')
  process.exitCode = 1
})
