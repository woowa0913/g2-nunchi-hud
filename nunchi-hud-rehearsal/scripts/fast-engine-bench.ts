// 빠른 첫 추천 엔진 비교(운영 중계): 같은 문장을 OpenAI 빠른 단계와 Jev 경로로 번갈아 보내 걸린 시간과 답을 남긴다.
// 말끝→첫 추천 = 받아쓰기 + 이 시간이다(받아쓰기는 엔진과 무관). 접근 코드는 .env에서 읽고 출력하지 않는다.
// 실행: npx tsx scripts/fast-engine-bench.ts [반복 수=2]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { DIALOGS } from './g2sim/coach-loop'

const BASE = 'https://g2-nunchi-coach.vercel.app'
const code = readFileSync(new URL('../.env', import.meta.url), 'utf8').match(/^NUNCHI_ACCESS_CODE=(.*)$/m)?.[1]?.trim()
if (!code) throw new Error('.env에 NUNCHI_ACCESS_CODE가 없어요')
const ROUNDS = Number(process.argv[2] ?? 2)
const CASES: Array<[string, string]> = [
  ...DIALOGS.work.lines.map(t => ['WORK', t] as [string, string]),
  ...DIALOGS.love.lines.map(t => ['LOVE', t] as [string, string]),
  ...DIALOGS.parent.lines.map(t => ['PARENT', t] as [string, string]),
]

async function once(mode: string, transcript: string, engine: string) {
  const t0 = performance.now()
  const res = await fetch(`${BASE}/api/nunchi`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-nunchi-code': code! },
    body: JSON.stringify({ mode, transcript, history: [], stage: 'fast', engine }),
    signal: AbortSignal.timeout(15000),
  }).catch((e: unknown) => ({ ok: false, status: e instanceof Error ? e.name : 'error', json: async () => ({}) }))
  const ms = Math.round(performance.now() - t0)
  const d = (await res.json().catch(() => ({}))) as { model?: string; result?: { replies?: Array<{ text?: string }>; signal?: string } }
  return { ms, status: res.ok ? 200 : res.status, model: d.model ?? '-', signal: d.result?.signal ?? '', replies: (d.result?.replies ?? []).map(r => r.text ?? '') }
}

const q = (a: number[], p: number) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.ceil(p * a.length) - 1)]
const rows: unknown[] = []
const ms: Record<string, number[]> = { openai: [], jev: [] }
const models: Record<string, Record<string, number>> = { openai: {}, jev: {} }
await once('WORK', '안녕하세요', 'openai') // 함수 깨우기(콜드 스타트는 재지 않는다)
for (let r = 0; r < ROUNDS; r++) {
  for (const [mode, text] of CASES) {
    for (const engine of r % 2 ? ['jev', 'openai'] : ['openai', 'jev']) {
      const x = await once(mode, text, engine)
      rows.push({ round: r, mode, text, engine, ...x })
      if (x.status === 200) ms[engine].push(x.ms)
      models[engine][x.model] = (models[engine][x.model] ?? 0) + 1
      if (r === 0) console.log(`${engine.padEnd(6)} ${String(x.ms).padStart(5)}ms ${x.model} | ${text} → ${x.replies.join(' / ')}`)
    }
  }
}
for (const e of ['openai', 'jev']) {
  const a = ms[e]
  console.log(`${e}: 성공 ${a.length}건 p50 ${q(a, 0.5)}ms p90 ${q(a, 0.9)}ms 모델 ${JSON.stringify(models[e])}`)
}
mkdirSync(new URL('../e2e-shots/fast-engine/', import.meta.url), { recursive: true })
writeFileSync(new URL('../e2e-shots/fast-engine/rows.json', import.meta.url), JSON.stringify(rows, null, 1))
