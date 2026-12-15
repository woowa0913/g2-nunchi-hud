// 회사 모드 텍스트 평가(시뮬레이터·음성 없음): 상대·자리가 정해진 회사 코퍼스 대화를 앱과 같은 컨트롤러·코치로 돌린다.
// - 시작 질문을 건너뛴 경우(skip): AI가 몇 번째 상대 말에서 상대·자리를 정했는지, 정답과 맞는지
// - 답한 경우(asked): 고른 값이 끝까지 유지되는지
// - 착용자는 매 턴 목표 유형의 추천을 읽는다 → 3번째 답에서 그 유형으로 확정되는지, 확정 전 1·2·3번 유형이 서로 다른지
// - 지연: 상대 말 → 첫 추천(빠른 답), 다듬은 답
// 실행: npx tsx scripts/work-eval.ts [--url https://<중계>] [--label 이름] [--only 팀장]
// 결과: e2e-shots/work-eval/<label>.json, .md (접근 코드는 출력하지 않는다)
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { createController } from '../src/hud/controller'
import { STYLE_LABEL, type ReplyStyle } from '../src/hud/workCoach'
import { RELAY_TIMEOUT_MS, decodeNuance, type NuanceResult } from '../src/services/nuanceEngine'
import { RELAY_BASE } from '../src/services/relayDecode'
import { CORPUS } from '../tests/corpus/dialogues'
import { loadEnv } from './env'
import { required } from './evaluation/engines'

const { values } = parseArgs({ options: { url: { type: 'string' }, label: { type: 'string' }, only: { type: 'string' }, share: { type: 'string' } } })
const base = (values.url ?? RELAY_BASE).replace(/\/+$/, '')
const label = values.label ?? 'relay'
const code = required(loadEnv(), 'NUNCHI_ACCESS_CODE')
const TARGETS: ReplyStyle[] = ['pro', 'listen', 'bond']
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
// 보호된 미리보기 배포: --share <Vercel 공유 링크 토큰>으로 받은 쿠키를 붙인다(토큰·쿠키는 출력하지 않는다)
let cookie = ''
async function openShare() {
  if (!values.share) return
  const res = await fetch(`${base}/?_vercel_share=${values.share}`, { redirect: 'manual' })
  cookie = (res.headers.getSetCookie?.() ?? []).map(c => c.split(';')[0]).join('; ')
  if (!cookie) throw new Error('공유 링크 쿠키를 받지 못함')
}
const fetchImpl: typeof fetch = (u, init) => fetch(u, cookie ? { ...init, headers: { ...(init?.headers as Record<string, string>), cookie } } : init)

interface TurnRow { text: string; firstMs: number | null; fullMs: number; source: string; replies: string[]; styles: string[]; badge: string; picked: string; judged: string }
interface Run { situation: string; scenario: 'skip' | 'asked'; target: ReplyStyle; truth: { partner?: string; place?: string }; turns: TurnRow[]; partnerAt: number | null; placeAt: number | null; final: { partner: string | null; place: string | null; style: string | null }; distinctBeforeLock: boolean; sameAfterLock: boolean | null; notes: string }

async function runDialogue(d: (typeof dialogues)[number], scenario: Run['scenario'], target: ReplyStyle): Promise<Run> {
  let early = 0
  const c = createController({
    render: () => {},
    decode: (t, m, context, extra) =>
      decodeNuance(t, m, {
        apiFormat: 'relay', apiUrl: `${base}/api/nunchi`, relayCode: code, timeoutMs: RELAY_TIMEOUT_MS, fetchImpl,
        turns: context, hint: extra?.hint ?? null, gapMs: extra?.gapMs ?? null, shownReplies: extra?.shownReplies, ctx: extra?.ctx,
        onEarly: r => { early = performance.now(); extra?.onEarly?.(r) },
      }),
  })
  c.enter('WORK', false)
  if (scenario === 'asked') {
    c.choose('partner', d.partner ?? null)
    c.choose('place', d.place ?? null)
  }
  const run: Run = { situation: d.situation, scenario, target, truth: { partner: d.partner, place: d.place }, turns: [], partnerAt: null, placeAt: null, final: { partner: null, place: null, style: null }, distinctBeforeLock: true, sameAfterLock: null, notes: '' }
  for (const [i, turn] of d.turns.entries()) {
    early = 0
    const t0 = performance.now()
    await c.submit(turn.text)
    const fullMs = Math.round(performance.now() - t0)
    const r = c.state.result as NuanceResult
    const coach = c.coach!
    const styles = coach.stylesFor(r.styles)
    const lockedBefore = coach.style
    if (!lockedBefore && new Set(r.styles ?? []).size < 3) run.distinctBeforeLock = false
    if (lockedBefore) run.sameAfterLock = (run.sameAfterLock ?? true) && (r.styles ?? []).every(s => s === lockedBefore)
    if (run.partnerAt === null && coach.partner && coach.partnerBy === 'ai') run.partnerAt = i + 1
    if (run.placeAt === null && coach.place && coach.placeBy === 'ai') run.placeAt = i + 1
    // 착용자: 목표 유형의 추천을 읽는다(확정 뒤에는 가장 추천하는 줄)
    const index = lockedBefore ? Math.max(0, r.likability.indexOf(Math.max(...r.likability))) : Math.max(0, styles.indexOf(target))
    const picked = r.replies[index]
    run.turns.push({ text: turn.text, firstMs: early ? Math.round(early - t0) : null, fullMs, source: r.aiFailed ? 'rule(AI 실패)' : r.source, replies: r.replies, styles: (r.styles ?? []).map(s => s ?? '-'), badge: c.state.badge ?? '', picked, judged: r.work ? `${r.work.partner ?? ''}${r.work.partnerSure ? '!' : '?'} ${r.work.place ?? ''}${r.work.placeSure ? '!' : '?'}` : '' })
    await c.submit(picked)
    await sleep(1200) // 중계 분당 한도 아래로
  }
  const coach = c.coach!
  run.final = { partner: coach.partner, place: coach.place, style: coach.style }
  run.notes = coach.notes
  return run
}

const dialogues = (CORPUS.WORK as { dialogues: import('../tests/corpus/dialogues').Dialogue[] }).dialogues.filter(d => d.partner && (!values.only || d.situation.includes(values.only)))

const pct = (xs: number[], p: number) => {
  const s = [...xs].sort((a, b) => a - b)
  return s.length ? s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] : NaN
}

async function main() {
  await openShare()
  const runs: Run[] = []
  for (const [k, d] of dialogues.entries()) {
    for (const scenario of ['skip', 'asked'] as const) {
      const target = TARGETS[(k + (scenario === 'asked' ? 1 : 0)) % 3]
      const run = await runDialogue(d, scenario, target)
      runs.push(run)
      console.log(`${d.situation} [${scenario}] 상대 ${run.final.partner}(${run.partnerAt ?? '-'}턴) 자리 ${run.final.place}(${run.placeAt ?? '-'}턴) 유형 ${run.final.style} 목표 ${target}`)
    }
  }
  const first = runs.flatMap(r => r.turns.map(t => t.firstMs ?? t.fullMs))
  const full = runs.flatMap(r => r.turns.map(t => t.fullMs))
  const skip = runs.filter(r => r.scenario === 'skip')
  const locked = runs.filter(r => r.turns.length >= 3)
  const summary = {
    url: base, label, dialogues: dialogues.length, turns: first.length,
    firstP50: pct(first, 50), firstP90: pct(first, 90), fullP50: pct(full, 50), fullP90: pct(full, 90),
    aiFailed: runs.flatMap(r => r.turns).filter(t => t.source !== 'llm').length,
    partnerRight: skip.filter(r => r.final.partner === r.truth.partner).length, partnerDecided: skip.filter(r => r.final.partner).length,
    placeRight: skip.filter(r => r.final.place === r.truth.place).length, placeDecided: skip.filter(r => r.final.place).length,
    partnerWithin2: skip.filter(r => r.partnerAt !== null && r.partnerAt <= 2).length,
    askedKept: runs.filter(r => r.scenario === 'asked' && r.final.partner === r.truth.partner && r.final.place === r.truth.place).length,
    lockRight: locked.filter(r => r.final.style === r.target).length, lockRuns: locked.length,
    distinctBeforeLock: runs.filter(r => r.distinctBeforeLock).length,
    sameAfterLock: runs.filter(r => r.sameAfterLock !== false).length,
    runs: runs.length,
  }
  const dir = join('e2e-shots', 'work-eval')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, `${label}.json`), JSON.stringify({ summary, runs }, null, 2))
  const lines = [
    `# 회사 모드 텍스트 평가 (${label})`, '',
    `- 중계 ${base}, 대화 ${summary.dialogues}개 × (건너뛰기·답함), 상대 말 ${summary.turns}개, AI 실패 ${summary.aiFailed}개`,
    `- 첫 추천 p50 ${summary.firstP50}ms · p90 ${summary.firstP90}ms, 다듬은 답 p50 ${summary.fullP50}ms · p90 ${summary.fullP90}ms (텍스트 요청 기준, 받아쓰기 시간 제외)`,
    `- 건너뛰기: 상대 정답 ${summary.partnerRight}/${skip.length}(정함 ${summary.partnerDecided}, 2턴 안 ${summary.partnerWithin2}), 자리 정답 ${summary.placeRight}/${skip.length}(정함 ${summary.placeDecided})`,
    `- 답함: 상대·자리 유지 ${summary.askedKept}/${runs.length - skip.length}`,
    `- 유형: 3번째 답에서 목표 유형 확정 ${summary.lockRight}/${summary.lockRuns}, 확정 전 1·2·3번 유형이 서로 다름 ${summary.distinctBeforeLock}/${summary.runs}, 확정 뒤 3개 모두 그 유형 ${summary.sameAfterLock}/${summary.runs}`, '',
    ...runs.flatMap(r => [
      `## ${r.situation} [${r.scenario === 'skip' ? '질문 건너뜀' : '질문 답함'}] 목표 ${STYLE_LABEL[r.target]}`,
      `정답 ${r.truth.partner}/${r.truth.place} → 최종 ${r.final.partner}(${r.partnerAt ?? '-'}턴)/${r.final.place}(${r.placeAt ?? '-'}턴), 유형 ${r.final.style ?? '-'}, 메모 "${r.notes}"`,
      ...r.turns.map((t, i) => `${i + 1}. "${t.text}" → [${t.badge}] ${t.replies.map((x, j) => `${j + 1}) ${x}(${t.styles[j] ?? '-'})`).join(' ')} ⇒ 읽음 "${t.picked}" · 판단 ${t.judged || '-'} · 첫 ${t.firstMs ?? '-'}ms/다듬 ${t.fullMs}ms`),
      '',
    ]),
  ]
  writeFileSync(join(dir, `${label}.md`), lines.join('\n'))
  console.log(JSON.stringify({ ...summary }, null, 1))
}

void main().catch(e => {
  console.error(e instanceof Error ? e.message : e)
  process.exit(1)
})
