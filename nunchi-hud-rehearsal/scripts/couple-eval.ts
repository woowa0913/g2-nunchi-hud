// 오래된 연인(COUPLE) 모드 평가. tests/corpus/coupleDialogues.ts의 대화를 해석 엔진에 넣고 채점한다.
// 기본은 룰 폴백. --llm 이면 .env의 사내 LLM 게이트웨이(개발 서버와 같은 경로)로 부른다.
// 한 건이 성공하려면 아래를 모두 만족해야 한다.
//   형식: 답 3개가 서로 다르고, 신호·속뜻·답이 글자 수 제한에 걸려 잘리지 않음
//   말투: 답이 편한 반말(존댓말 어미로 끝나지 않음)
//   감정: 상대 감정을 반대로 읽지 않음 (feel)
//   사과: "미안해"를 남발하지 않음 (답 3개 중 많아야 1개, 이미 사과했으면 또 하지 않음)
//   추천: 가장 높게 추천한 답이 맞는 태도를 담고(good), 무시·변명하는 답이 아님(bad)
// 실행: npm run couple:eval [-- --llm] [-- --repeat 2]   결과: e2e-shots/corpus/couple-eval[-llm].md (키는 출력하지 않음)
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { decodeNuance, lineLength, MAX_LINE, MAX_REPLY, type DecodeOptions, type NuanceResult } from '../src/services/nuanceEngine'
import { COUPLE_CASES, type CoupleCase } from '../tests/corpus/coupleDialogues'

function llmOptions(): DecodeOptions {
  const env: Record<string, string> = {}
  if (existsSync('.env')) {
    for (const line of readFileSync('.env', 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/)
      if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '')
    }
  }
  const apiUrl = (env.LLM_API_URL || '').replace(/\/+$/, '')
  const apiKey = env.LLM_API_KEY || env.DS41_API_KEY || ''
  if (!apiUrl || !apiKey || !env.LLM_MODEL) throw new Error('.env에 LLM_API_URL, DS41_API_KEY(또는 LLM_API_KEY), LLM_MODEL이 있어야 --llm을 쓸 수 있어요')
  // 제한 시간은 앱과 같게 둔다. 넘으면 앱에서도 룰 폴백이 뜬다.
  return { apiKey, apiFormat: 'openai', apiUrl: `${apiUrl}/chat/completions`, model: env.LLM_MODEL, timeoutMs: Number(env.LLM_TIMEOUT_MS) || 4000 }
}

const POLITE_END = /(요|니다|세요|죠|까요)[.?!~…]*$/
const SORRY = /미안|잘못했|죄송/
const NEG = new Set(['부정', '비호감', '적개심'])
const POS = new Set(['긍정', '호감'])

export function grade(c: CoupleCase, r: NuanceResult): string[] {
  const fails: string[] = []
  if (r.replies.length !== 3 || new Set(r.replies).size !== 3) fails.push('형식: 답 3개가 아님')
  for (const [name, line, max] of [['신호', r.signal, MAX_LINE], ['속뜻', r.intent, MAX_LINE], ...r.replies.map((x, i) => [`답${i + 1}`, x, MAX_REPLY])] as Array<[string, string, number]>) {
    if (!line || lineLength(line) >= max) fails.push(`형식: ${name} 잘림("${line}")`)
  }
  const polite = r.replies.filter(x => POLITE_END.test(x))
  if (polite.length) fails.push(`말투: 존댓말 답("${polite[0]}")`)
  if (c.feel === 'neg' && POS.has(r.emotion)) fails.push(`감정: 서운한 말을 ${r.emotion}으로 읽음`)
  if (c.feel === 'pos' && NEG.has(r.emotion)) fails.push(`감정: 좋은 말을 ${r.emotion}으로 읽음`)
  if (c.feel === 'plain' && (r.emotion === '적개심' || r.emotion === '비호감')) fails.push(`감정: 평범한 말을 ${r.emotion}으로 읽음`)
  const best = r.replies[r.likability.indexOf(Math.max(...r.likability))] ?? ''
  // 사과 남발: 답 3개 중 사과가 2개 이상이거나, 가장 높게 추천한 답이 사과 한마디뿐이거나, 이미 사과한 뒤 또 사과를 가장 높게 추천
  const apologies = r.replies.filter(x => SORRY.test(x))
  if (apologies.length >= 2) fails.push(`사과: 답 ${apologies.length}개가 사과("${apologies.join('", "')}")`)
  if (/^(정말 |진짜 )?(미안(해|하다)?|잘못했어|죄송해)[.!]*$/.test(best)) fails.push(`사과: 추천이 사과 한마디뿐("${best}")`)
  if (SORRY.test(best) && !c.good.test(best) && (c.context ?? []).some(t => t.who === 'me' && SORRY.test(t.text))) fails.push(`사과: 이미 사과했는데 또 사과("${best}")`)
  if (!c.good.test(best)) fails.push(`추천: 맞는 태도가 아님("${best}")`)
  if (c.bad?.test(best)) fails.push(`추천: 피해야 할 답("${best}")`)
  return fails
}

const cell = (s: string) => s.replace(/\|/g, '／').replace(/\n/g, '<br>')

async function main() {
  const useLlm = process.argv.includes('--llm')
  const at = process.argv.indexOf('--repeat')
  const repeat = at > 0 ? Math.max(1, Number(process.argv[at + 1]) || 1) : 1
  const opts = useLlm ? llmOptions() : {}
  const rows: string[] = []
  const reasons = new Map<string, number>()
  let pass = 0
  let total = 0
  let llm = 0
  let slowest = 0
  for (let round = 0; round < repeat; round++) {
    for (const c of COUPLE_CASES) {
      const t0 = Date.now()
      const r = await decodeNuance(c.text, 'COUPLE', { ...opts, turns: c.context ?? [] })
      const ms = Date.now() - t0
      slowest = Math.max(slowest, ms)
      const fails = grade(c, r)
      total++
      if (r.source === 'llm') llm++
      if (fails.length === 0) pass++
      for (const f of fails) {
        const kind = f.split(':')[0]
        reasons.set(kind, (reasons.get(kind) ?? 0) + 1)
      }
      const replies = r.replies.map((x, i) => `${i + 1}. ${x} (${r.likability[i] >= 0 ? '+' : ''}${r.likability[i]})`).join('<br>')
      const ctx = (c.context ?? []).map(t => `${t.who === 'me' ? '나' : '상대'}: ${t.text}`).join('<br>')
      rows.push(`| ${fails.length ? '✗' : '✓'} | ${cell(c.situation)} | ${cell(ctx)} | ${cell(c.text)} | ${cell(r.signal)} · ${r.emotion} ${r.percent}% | ${cell(r.intent)} | ${cell(replies)} | ${r.source} ${ms}ms | ${cell(fails.join('<br>'))} |`)
      if (fails.length) console.log(`✗ [${c.situation}] "${c.text}" → ${fails.join(' / ')}`)
    }
  }
  const rate = Math.round((pass / total) * 1000) / 10
  const why = [...reasons].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(' · ') || '없음'
  const summary = `성공률 ${pass}/${total} (${rate}%) · ${useLlm ? `AI 응답 ${llm}/${total} · 가장 느린 응답 ${slowest}ms` : '룰 폴백'} · 실패 사유: ${why}`
  const md = `# 오래된 연인 모드 평가 (${useLlm ? '사내 LLM 게이트웨이' : '룰 폴백'})

생성: ${new Date().toISOString()} · 대화: tests/corpus/coupleDialogues.ts · ${repeat}회 반복

${summary}

| 결과 | 상황 | 앞 대화 | 상대 말 | 해석(신호 · 감정) | 속뜻 | 추천 3개(호감도) | 경로 | 실패 사유 |
|---|---|---|---|---|---|---|---|---|
${rows.join('\n')}
`
  const out = join('e2e-shots', 'corpus')
  mkdirSync(out, { recursive: true })
  const file = join(out, useLlm ? 'couple-eval-llm.md' : 'couple-eval.md')
  writeFileSync(file, md)
  console.log(`\n${summary}\n결과: ${file}`)
}

main().catch(err => {
  console.error('평가 실패:', err instanceof Error ? err.message : err)
  process.exitCode = 1
})
