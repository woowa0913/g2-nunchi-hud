// G2 Simulator 로컬 모드 E2E: 안경 입력·폰 화면 명령·가상 마이크 소리를 넣어 HUD가 바뀌는지 확인한다.
// 필요: G2 Simulator 0.7.0+ 실행 중, BlackHole 2ch, ffmpeg, macOS say(Yuna). 도구는 lib.ts.
// 실행: npm run e2e:g2sim [-- --ref main] [-- --mac-say] [-- --no-model-fail] [-- --only 1,3b]
import { existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import {
  ROOT, api, entries, inputUntil, input, lastId, logLines, makePcm, pickMic, playPcm, phone, pngSize, render, sayAloud,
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
