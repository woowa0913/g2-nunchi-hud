// evenhub-simulator 자동화 포트 E2E 검증.
// 개발 서버와 시뮬레이터를 띄우고, 탭·위로/아래로 밀기·두 번 탭을 보내 HUD가 런타임 에러 없이 바뀌는지 확인한다.
// 조작: 탭 = 예시 문장, 위로 밀기 = 회사↔연애, 아래로 밀기 = 새 대화,
// 길게 누르기·앱 메뉴(탭 후 길게) = 마이크 켜기/끄기, 두 번 탭 = 시스템 종료 확인(shutDownPageContainer(1)).
// 실행: npx tsx scripts/e2e-verify.ts   (끝나면 띄운 프로세스를 정리한다)

import { spawn, type ChildProcess } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const BIN = join(ROOT, 'node_modules', '.bin')
const APP_PORT = Number(process.env.E2E_APP_PORT ?? 5183)
const AUTO_PORT = Number(process.env.E2E_AUTO_PORT ?? 9898)
const APP_URL = `http://localhost:${APP_PORT}`
const API = `http://127.0.0.1:${AUTO_PORT}`
const SHOTS = join(ROOT, 'e2e-shots')

interface ConsoleEntry {
  id: number
  level: string
  message: string
}
interface RenderLog {
  heard: string
  mode: string
  notice: string | null
  utterance: string
  top: string
  mid: string
  bottom: string
  best: number
}

const children: ChildProcess[] = []
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

function start(cmd: string, args: string[], env: NodeJS.ProcessEnv = process.env): ChildProcess {
  // detached로 띄워 프로세스 그룹째 종료한다. 래퍼만 죽이면 시뮬레이터 본체가 남아
  // 자동화 포트를 계속 잡고, 다음 실행이 그 남은 창과 대화하게 된다.
  const child = spawn(cmd, args, { cwd: ROOT, stdio: 'ignore', detached: true, env })
  children.push(child)
  return child
}

function stopAll() {
  for (const child of children) {
    if (child.pid === undefined) continue
    try {
      process.kill(-child.pid, 'SIGTERM')
    } catch {
      // 이미 종료됨
    }
  }
}

async function waitFor<T>(what: string, fn: () => Promise<T | null | false>, timeoutMs = 30000): Promise<T> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const value = await fn()
      if (value) return value
    } catch {
      // 아직 안 떴으면 다시 시도
    }
    await sleep(300)
  }
  throw new Error(`시간 초과: ${what}`)
}

const allEntries: ConsoleEntry[] = []
let lastId: number | null = null

async function pollConsole(): Promise<ConsoleEntry[]> {
  const url = lastId === null ? `${API}/api/console` : `${API}/api/console?since_id=${lastId}`
  const res = await fetch(url)
  const data = (await res.json()) as { entries: ConsoleEntry[] }
  for (const entry of data.entries) {
    allEntries.push(entry)
    lastId = Math.max(lastId ?? 0, entry.id)
  }
  return data.entries
}

function renders(): RenderLog[] {
  return allEntries
    .filter(e => e.message.includes('NUNCHI_RENDER '))
    .map(e => JSON.parse(e.message.slice(e.message.indexOf('NUNCHI_RENDER ') + 14)) as RenderLog)
}

async function waitForRender(what: string, match: (r: RenderLog) => boolean, from: number): Promise<RenderLog> {
  return waitFor(what, async () => {
    await pollConsole()
    return renders().slice(from).find(match) ?? null
  }, 10000)
}

async function input(action: 'click' | 'double_click' | 'up' | 'down' | 'long_press' | 'long_press_release' | 'context_menu') {
  const res = await fetch(`${API}/api/input`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action }),
  })
  if (!res.ok) throw new Error(`input ${action} 실패: ${res.status}`)
}

async function screenshot(name: string): Promise<Buffer> {
  const res = await fetch(`${API}/api/screenshot/glasses`)
  if (!res.ok) throw new Error(`스크린샷 실패: ${res.status}`)
  const png = Buffer.from(await res.arrayBuffer())
  writeFileSync(join(SHOTS, `${name}.png`), png)
  return png
}

const checks: string[] = []
function check(ok: boolean, label: string) {
  if (!ok) throw new Error(`검증 실패: ${label}`)
  checks.push(label)
  console.log(`  ✓ ${label}`)
}

async function main() {
  mkdirSync(SHOTS, { recursive: true })

  // 포트를 이미 쓰는 프로세스가 있으면 엉뚱한 화면을 검증하게 되므로 바로 멈춘다.
  for (const [name, url] of [['자동화 포트', `${API}/api/ping`], ['개발 서버 포트', APP_URL]] as const) {
    const busy = await fetch(url).then(() => true, () => false)
    if (busy) throw new Error(`${name}가 이미 사용 중: ${url} (E2E_AUTO_PORT / E2E_APP_PORT로 바꾸거나 기존 프로세스를 종료)`)
  }

  // 기본은 룰 폴백으로 검증한다(LLM 게이트웨이 상태와 무관하게 결과가 같도록). E2E_LLM=1이면 .env의 LLM을 쓴다.
  const viteEnv = process.env.E2E_LLM === '1' ? process.env : { ...process.env, LLM_API_URL: '' }
  start(join(BIN, 'vite'), ['--port', String(APP_PORT), '--strictPort'], viteEnv)
  await waitFor('개발 서버', async () => (await fetch(APP_URL)).ok)
  console.log(`개발 서버 준비: ${APP_URL}`)

  start(join(BIN, 'evenhub-simulator'), [APP_URL, '--automation-port', String(AUTO_PORT)])
  await waitFor('시뮬레이터 자동화 포트', async () => (await (await fetch(`${API}/api/ping`)).text()).includes('pong'))
  console.log('시뮬레이터 준비')

  await waitFor('앱 준비 로그(NUNCHI_READY)', async () => {
    await pollConsole()
    return allEntries.some(e => e.message.includes('NUNCHI_READY'))
  })
  await sleep(800)
  const shotIdle = await screenshot('0-idle')
  check(renders().length > 0 && renders()[0].top.startsWith('Nunchi Coach'), '시작 화면 렌더링')
  check(
    renders()[0].bottom === '탭: 예시 문장\n위로 밀기: 회사↔연애\n아래로 밀기: 새 대화',
    '첫 화면 안내 = 실제 조작(탭·위로·아래로 밀기)',
  )

  // 싱글탭 4회: 데모 발화 4종 순환 (회사 2, 연애 2)
  const expected = ['완곡한 거절', '반어법 감지', '친구 선 긋기', '정답 있는 질문']
  const shots: Buffer[] = [shotIdle]
  for (let i = 0; i < expected.length; i++) {
    const from = renders().length
    await input('click')
    const r = await waitForRender(`탭 ${i + 1}`, x => x.top.startsWith(expected[i]), from)
    check(r.mid.length > 0 && r.bottom.split('\n').length === 3 && r.best >= 0 && r.best < 3, `탭 ${i + 1}: "${expected[i]}" 3단 표시, 답변 3개 (${r.mode})`)
    await sleep(800)
    shots.push(await screenshot(`${i + 1}-tap`))
  }
  check(new Set(shots.map(s => s.toString('base64'))).size === shots.length, '탭마다 안경 화면이 바뀜')

  // 위로 밀기: 연애 → 회사 전환, 2초 알림 후 복귀
  let from = renders().length
  await input('up')
  const notice = await waitForRender('모드 알림', x => x.notice === '모드: 회사', from)
  check(notice.mode === 'WORK' && notice.top === '모드: 회사', '위로 밀기: 회사 모드 전환 알림')
  await sleep(600)
  await screenshot('5-mode-notice')
  const after = await waitForRender('알림 해제', x => x.notice === null && x.mode === 'WORK', from + 1)
  check(after.top.includes('[회사]'), '2초 뒤 알림 해제, 3단 화면 복귀')

  // 다시 위로 밀기: 회사 → 연애
  from = renders().length
  await input('up')
  const back = await waitForRender('모드 재전환', x => x.notice === '모드: 연애', from)
  check(back.mode === 'LOVE', '위로 밀기: 연애 모드 재전환')
  await waitForRender('알림 해제', x => x.notice === null && x.mode === 'LOVE', from + 1)
  await sleep(5000) // LLM이 켜진 개발 환경이면 재해석(최대 4초)이 끝날 때까지

  // 모드 전환 뒤 탭: 예시가 계속 순환
  from = renders().length
  await input('click')
  const again = await waitForRender('전환 뒤 탭', x => x.top.startsWith('완곡한 거절'), from)
  check(again.mode === 'WORK', '모드 전환 뒤에도 탭 예시 순환')
  await sleep(800)
  await screenshot('6-after')

  // 아래로 밀기: 새 대화(지난 말·결과 비움, 첫 화면)
  from = renders().length
  await input('down')
  const reset = await waitForRender('새 대화', x => x.utterance === '' && x.top.startsWith('Nunchi Coach'), from)
  check(reset.heard === '' && reset.mode === 'WORK', '아래로 밀기: 새 대화, 모드 유지')
  await sleep(800)
  await screenshot('7-new-conversation')

  // 길게 누르기 = 마이크 켜기/끄기. 앱 메뉴(context_menu → click) = 같은 동작.
  const inputs = (name: string) => allEntries.filter(e => e.message.includes(`NUNCHI_INPUT ${name}`)).length
  await input('long_press')
  await input('long_press_release')
  await waitFor('길게 누르기 → 마이크', async () => (await pollConsole(), inputs('mic') >= 1), 5000)
  await sleep(2500)
  await screenshot('8-mic-on')
  await pollConsole()
  const diagShown = allEntries.some(e => e.message.includes('[mic]') || e.message.includes('audioControl'))
  console.log(`  (참고) 시뮬레이터 마이크 로그 ${diagShown ? '있음' : '없음'}`)
  check(inputs('mic') === 1, '길게 누르기: 마이크 켜기/끄기 동작')
  await input('context_menu')
  await sleep(800)
  await screenshot('9-context-menu')
  await input('click')
  await waitFor('메뉴 항목 → 마이크', async () => (await pollConsole(), inputs('mic') >= 2), 5000)
  check(inputs('mic') === 2 && inputs('next') === 5, '앱 메뉴 "마이크 켜기/끄기": menuItemClickEvent 처리(탭으로 새지 않음)')
  await sleep(1500)

  // 두 번 탭(루트 페이지) = 시스템 종료 확인 창. 앱은 shutDownPageContainer(1)를 부른다.
  await pollConsole()
  const beforeExit = await screenshot('10-before-exit')
  await input('double_click')
  await waitFor('종료 확인 요청 로그', async () => {
    await pollConsole()
    return allEntries.some(e => e.message.includes('NUNCHI_EXIT_CONFIRM'))
  }, 5000)
  await sleep(1200)
  const exitShot = await screenshot('11-exit-dialog')
  check(!exitShot.equals(beforeExit), '두 번 탭: shutDownPageContainer(1) 호출, 안경 화면 바뀜(시뮬레이터 0.9.5는 확인 창 대신 빈 화면 — 실기기 확인)')

  await pollConsole()
  const errors = allEntries.filter(
    e => e.level === 'error' || e.message.startsWith('[uncaught]') || e.message.startsWith('[unhandledrejection]'),
  )
  for (const e of errors) console.error(`  런타임 에러: ${e.message}`)
  check(errors.length === 0, '런타임 에러 없음')

  console.log(`\nE2E 통과: ${checks.length}개 검증, 스크린샷 ${SHOTS}`)
}

main()
  .then(() => {
    stopAll()
    process.exit(0)
  })
  .catch(err => {
    console.error(`\nE2E 실패: ${(err as Error).message}`)
    const tail = allEntries.slice(-8).map(e => `  [${e.level}] ${e.message}`)
    if (tail.length) console.error(tail.join('\n'))
    stopAll()
    process.exit(1)
  })
