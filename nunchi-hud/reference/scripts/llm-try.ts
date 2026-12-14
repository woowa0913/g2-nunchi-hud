// 문장 묶음을 실제 AI로 여러 번 디코딩해 품질을 눈으로 본다. 사용: npx tsx scripts/llm-try.ts [반복 횟수]
import { readFileSync } from 'node:fs'
import { decodeNuance, type Mode } from '../src/services/nuanceEngine'

const env: Record<string, string> = {}
for (const line of readFileSync('.env', 'utf8').split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/)
  if (m) env[m[1]] = m[2]
}
const opts = {
  apiKey: env.LLM_API_KEY || env.DS41_API_KEY,
  apiFormat: 'openai' as const,
  apiUrl: `${env.LLM_API_URL.replace(/\/+$/, '')}/chat/completions`,
  model: env.LLM_MODEL,
  timeoutMs: 20000,
}
const CASES: Array<[Mode, string, string[]]> = [
  ['LOVE', '좀 더 천천히 우리 이야기 하시고 가요', []],
  ['LOVE', '좀 더 천천히 우리 이야기 하시고 가요', ['오늘 영화 재밌었어요.', '벌써 열 시네요, 이제 일어날까요?']],
  ['LOVE', '어제도 늦었잖아.', []],
  ['LOVE', '괜찮아.', ['어제도 늦었잖아.', '연락도 없었고.']],
  ['LOVE', '오빠는 참 좋은 사람이에요.', ['오늘 고백하려고 했어요.']],
  ['WORK', '아, 네… 한번 생각해 볼게요.', ['이번 견적은 지난번보다 20% 올랐습니다.']],
  ['WORK', '이 기획안 정말 좋네요, 바로 진행하시죠.', []],
]
const repeat = Number(process.argv[2]) || 1
for (const [mode, text, history] of CASES) {
  console.log(`\n[${mode}] ${history.length ? history.join(' / ') + ' → ' : ''}"${text}"`)
  for (let i = 0; i < repeat; i++) {
    const t0 = Date.now()
    const r = await decodeNuance(text, mode, { ...opts, history })
    const best = r.likability.indexOf(Math.max(...r.likability))
    console.log(`  ${r.source} ${Date.now() - t0}ms · ${r.signal} / ${r.intent} / ${r.emotion} ${r.percent}%`)
    r.replies.forEach((x, j) => console.log(`    ${j === best ? '★' : ' '} ${x} (${r.likability[j]})`))
  }
}
