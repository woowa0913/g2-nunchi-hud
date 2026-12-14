// 텍스트 대화 코퍼스(tests/corpus/dialogues.ts)를 해석 엔진에 바로 넣어 표를 만든다. 시뮬레이터·음성 없음.
// 기본은 룰 폴백(키 없는 배포본과 같은 엔진). --llm 이면 .env 게이트웨이로 LLM을 부르고 실패하면 룰로 떨어진 것을 표에 남긴다.
// 실행: npm run corpus [-- --llm]   결과: e2e-shots/corpus/text-corpus.md (키 값은 출력하지 않음)
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { decodeNuance, type DecodeOptions } from '../src/services/nuanceEngine'
import { DIALOGUES } from '../tests/corpus/dialogues'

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
  if (!apiUrl || !apiKey || !env.LLM_MODEL) throw new Error('.env에 LLM_API_URL·키·LLM_MODEL이 없어 --llm을 쓸 수 없어요')
  return { apiKey, apiFormat: 'openai', apiUrl: `${apiUrl}/chat/completions`, model: env.LLM_MODEL, timeoutMs: 20000 }
}

const cell = (s: string) => s.replace(/\|/g, '／').replace(/\n/g, '<br>')

async function main() {
  const useLlm = process.argv.includes('--llm')
  const opts = useLlm ? llmOptions() : {}
  const rows: string[] = []
  const stats = { WORK: { n: 0, unclear: 0, llm: 0, expectMiss: 0 }, LOVE: { n: 0, unclear: 0, llm: 0, expectMiss: 0 } }
  for (const d of DIALOGUES) {
    const history: string[] = []
    for (const t of d.turns) {
      const r = await decodeNuance(t.text, d.mode, { ...opts, history: [...history] })
      history.push(t.text)
      const s = stats[d.mode]
      s.n++
      if (r.ruleId === 'unclear') s.unclear++
      if (r.source === 'llm') s.llm++
      if (t.expect && r.source === 'rule' && r.ruleId !== t.expect) s.expectMiss++
      const replies = r.replies.map((x, i) => `${i + 1}. ${x} (${r.likability[i] >= 0 ? '+' : ''}${r.likability[i]})`).join('<br>')
      rows.push(`| ${d.mode === 'WORK' ? '회사' : '연애'} | ${cell(d.situation)} | ${t.kind} | ${cell(t.text)} | ${cell(r.signal)} · ${r.emotion} ${r.percent}% | ${cell(r.intent)} | ${cell(replies)} | ${r.source} | ${r.ruleId} |`)
    }
  }
  const pct = (a: number, b: number) => `${a}/${b} (${Math.round((a / Math.max(1, b)) * 100)}%)`
  const summary = (['WORK', 'LOVE'] as const)
    .map(m => `- ${m === 'WORK' ? '회사' : '연애'}: ${stats[m].n}문장 · unclear ${pct(stats[m].unclear, stats[m].n)} · LLM 응답 ${stats[m].llm} · 기대 룰 불일치 ${stats[m].expectMiss}`)
    .join('\n')
  const md = `# 텍스트 대화 코퍼스 결과 (${useLlm ? 'LLM 요청, 실패 시 룰' : '룰 폴백 = 키 없는 배포본 엔진'})\n\n생성: ${new Date().toISOString()} · 문장: tests/corpus/dialogues.ts\n\n## 요약\n\n${summary}\n\n## 문장별\n\n| 모드 | 상황 | 유형 | 상대 말 | 해석(신호 · 감정) | 숨은 뜻 | 추천 3개(호감도) | source | ruleId |\n|---|---|---|---|---|---|---|---|---|\n${rows.join('\n')}\n`
  const out = join('e2e-shots', 'corpus')
  mkdirSync(out, { recursive: true })
  const file = join(out, useLlm ? 'text-corpus-llm.md' : 'text-corpus.md')
  writeFileSync(file, md)
  console.log(`${summary}\n결과: ${file}`)
}

main().catch(err => {
  console.error('코퍼스 실패:', err instanceof Error ? err.message : err)
  process.exitCode = 1
})
