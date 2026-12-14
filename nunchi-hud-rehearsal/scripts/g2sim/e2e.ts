// G2 Simulator 로컬 모드 E2E: 안경 입력·폰 화면 명령·가상 마이크 소리를 넣어 HUD가 바뀌는지 확인한다.
// 필요: G2 Simulator 0.7.0+ 실행 중, BlackHole 2ch, ffmpeg, macOS say(Yuna). 도구는 lib.ts.
// 실행: npm run e2e:g2sim [-- --ref main] [-- --mac-say] [-- --no-model-fail] [-- --only 1,3b]
import { existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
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

/** 안경 마이크를 켜고 열릴 때까지 기다린다 */
async function micOn(label: 'G2 안경 마이크' | '폰 마이크') {
  const at = lastId()
  await inputUntil('long_press', /^NUNCHI_INPUT mic/)
  await waitLog(new RegExp(`\\[mic\\] audioControl\\(true, ${label}\\) → true`), at)
}

async function main() {
  mkdirSync(OUT, { recursive: true })
  const s1 = makePcm(OUT, 'pcm-s1', '아, 네. 한번 생각해 볼게요.')
  const s2 = makePcm(OUT, 'pcm-s2', '시간이 벌써 이렇게 됐네요.')
  await startApp(REF)

  await step('1. 시작 화면(오류 없음, 576×288)', async () => {
    await sleep(1000)
    await shot('1-start')
    const { w, h } = pngSize(join(OUT, '1-start-glasses.png'))
    const errors = entries.filter(e => e.level === 'error' && !/Fetch is aborted \/llm/.test(e.message))
    if (w !== 576 || h !== 288) throw new Error(`안경 화면 ${w}×${h}`)
    if (errors.length) throw new Error(`콘솔 오류: ${errors[0].message}`)
    return `안경 ${w}×${h}, 콘솔 오류 0`
  })

  await step('2a. 탭 = 예시 문장 해석', async () => {
    const at = lastId()
    await inputUntil('click', /^NUNCHI_INPUT next/)
    const r = render(await waitLog(NEW_UTTERANCE(''), at))
    await shot('2a-tap')
    if (!r.top || r.top.includes('신호 불명확')) throw new Error(`해석 없음: ${r.top}`)
    return `${r.utterance} → ${r.top} (${r.source}/${r.ruleId})`
  })

  await step('2b. 위로 = 회사↔연애', async () => {
    let at = lastId()
    const retry1 = await inputUntil('up', /^NUNCHI_INPUT mode/)
    const love = render(await waitLog(/^NUNCHI_RENDER .*"mode":"LOVE"/, at))
    await sleep(500)
    await shot('2b-up-love')
    at = lastId()
    const retry2 = await inputUntil('up', /^NUNCHI_INPUT mode/)
    await waitLog(/^NUNCHI_RENDER .*"mode":"WORK"/, at)
    return `${love.top} → 다시 회사${retry1 + retry2 ? ` (시뮬레이터가 입력 ${retry1 + retry2}번 놓쳐 다시 보냄)` : ''}`
  })

  await step('2c. 아래로 = 새 대화', async () => {
    const at = lastId()
    await inputUntil('down', /^NUNCHI_INPUT reset/)
    const r = render(await waitLog(/^NUNCHI_RENDER .*"utterance":""/, at))
    await shot('2c-down-reset')
    return r.top
  })

  if (MODEL_FAIL) {
    await step('3b-0. 모델 없음 → 한국어 오류·진단 줄', async () => {
      const bin = join(CACHE_VOICE, 'ggml-base-q5_1.bin')
      if (!existsSync(bin)) throw new Error(`캐시에 모델 없음: ${bin}`)
      await pickMic('glasses')
      renameSync(bin, bin + '.hidden')
      try {
        const at = lastId()
        await inputUntil('long_press', /^NUNCHI_INPUT mic/)
        const fail = await waitLog(/\[mic\] 모델 실패로 마이크 닫음/, at, 30000)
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
    await pickMic('glasses')
    const at = lastId()
    await micOn('G2 안경 마이크')
    await waitLog(/\[whisper\] 모델 준비 완료/, at, 90000)
    playPcm(s1)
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
    playPcm(s2)
    const r = render(await waitLog(NEW_UTTERANCE('시간'), at, 60000))
    await sleep(1200)
    await shot('5b-after-background')
    return `"${r.utterance}" → ${r.top}`
  })

  // 화자 구분: 같은 받아쓰기 경로에 음량만 다른 PCM을 넣는다. G2 Simulator는 넣은 소리를 약 31dB 줄여 받으므로
  // (원본 말소리 -15dBFS → 앱 -46dBFS) 상대 = -8dB(앱 약 -54), 착용자 = +12dB+리미터(앱 약 -38)로 넣고 문턱을 -44/-50으로 맞춘다.
  // 실기기 문턱은 실제 안경 PCM으로 다시 정한다(시뮬레이터 dB는 근거 아님).
  await step('6. 화자 구분(상대 작게 → 새 추천 / 내가 추천 읽기 크게 → 선택 표시 / 내 말 크게 → 기록만)', async () => {
    await phone({ type: 'click', selector: '.calib summary' })
    for (const [sel, v] of [['#calib-me', '-44'], ['#calib-other', '-50']]) {
      await phone({ type: 'click', selector: sel })
      await phone({ type: 'text', text: v })
    }
    await waitLog(/^NUNCHI_CALIB \{"meAtLeast":-44,"otherAtMost":-50\}/, 0, 5000)
    if (!entries.some(e => /\[mic\] audioControl\(true, G2 안경 마이크\) → true/.test(e.message))) {
      await pickMic('glasses')
      await micOn('G2 안경 마이크')
    }
    await inputUntil('down', /^NUNCHI_INPUT reset/)
    const speakerAfter = async (at: number) => JSON.parse((await waitLog(/^NUNCHI_SPEAKER /, at, 60000)).message.replace(/^NUNCHI_SPEAKER /, ''))
    const out: string[] = []

    let at = lastId()
    playPcm(levelPcm(s1, 'pcm-other-quiet', 'volume=-8dB'))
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
    await inputUntil('long_press', /^NUNCHI_INPUT mic/) // 안경 마이크 끄기
    await sleep(800)
    await pickMic('phone')
    const at = lastId()
    await micOn('폰 마이크')
    await sleep(1000)
    playPcm(s1)
    const r = render(await waitLog(NEW_UTTERANCE('생각'), at, 60000))
    await sleep(1200)
    await shot('3b-2-whisper-phone-mic')
    await inputUntil('long_press', /^NUNCHI_INPUT mic/)
    await sleep(3000) // 늦게 끝난 받아쓰기가 다음 단계에 섞이지 않게
    return `"${r.utterance}" → ${r.top}`
  })

  if (MAC_SAY) {
    await step('3a. 맥 마이크(SFSpeechRecognizer) ← 스피커 say', async () => {
      await pickMic('mac')
      const at = lastId()
      await inputUntil('long_press', /^NUNCHI_INPUT mic/)
      await sleep(4000) // 맥 받아쓰기가 처음 켜질 때 몇 초 걸린다
      sayAloud('언제 커피 한잔 해요.')
      const r = render(await waitLog(NEW_UTTERANCE('커피'), at, 45000))
      await sleep(1000)
      await shot('3a-mac-mic')
      await inputUntil('long_press', /^NUNCHI_INPUT mic/)
      return `"${r.utterance}" → ${r.top}`
    })
  }

  await step('2d. 두 번 탭 = 종료 확인(shutDownPageContainer(1))', async () => {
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
