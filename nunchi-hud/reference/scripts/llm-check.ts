// .env의 사내 LLM 게이트웨이 설정을 점검한다: 모델 목록, 연애 모드 한 문장 디코딩, 걸린 시간.
// 키 값은 출력하지 않는다.
import { readFileSync, existsSync } from 'node:fs'
import { decodeNuance } from '../src/services/nuanceEngine'

function loadEnv(): Record<string, string> {
  const out: Record<string, string> = {}
  if (!existsSync('.env')) return out
  for (const line of readFileSync('.env', 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/)
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, '')
  }
  return out
}

async function main() {
  const env = loadEnv()
  const apiUrl = (env.LLM_API_URL || '').replace(/\/+$/, '')
  const apiKey = env.LLM_API_KEY || env.DS41_API_KEY || ''
  const model = env.LLM_MODEL || ''
  console.log(`주소: ${apiUrl || '(없음)'} · 키: ${apiKey ? '있음' : '없음'} · 모델: ${model || '(없음)'}`)
  if (!apiUrl || !apiKey) throw new Error('.env에 LLM_API_URL과 DS41_API_KEY(또는 LLM_API_KEY)를 넣어 주세요')

  const res = await fetch(`${apiUrl}/models`, { headers: { authorization: `Bearer ${apiKey}` } })
  if (!res.ok) throw new Error(`모델 목록 실패: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`)
  const list = ((await res.json()) as { data?: Array<{ id?: string }> }).data ?? []
  console.log(`쓸 수 있는 모델 ${list.length}개:`)
  for (const m of list) console.log(`  - ${m.id}`)
  if (!model) throw new Error('위 목록에서 하나를 골라 .env의 LLM_MODEL에 넣어 주세요')

  const opts = { apiKey, apiFormat: 'openai' as const, apiUrl: `${apiUrl}/chat/completions`, model, timeoutMs: 20000 }
  for (const [mode, text, history] of [
    ['LOVE', '괜찮아.', ['어제도 늦었잖아.', '연락도 없었고.']],
    ['WORK', '아, 네… 한번 생각해 볼게요.', []],
  ] as const) {
    const t0 = Date.now()
    const r = await decodeNuance(text, mode, { ...opts, history: [...history] })
    const ms = Date.now() - t0
    console.log(`\n[${mode}] "${text}" → ${r.source === 'llm' ? 'AI 응답' : '실패(룰 폴백)'} · ${ms}ms · 앞 대화 ${r.contextTurns}개 반영`)
    console.log(`  ${r.signal} / ${r.intent} / ${r.emotion} ${r.percent}%`)
    r.replies.forEach((x, i) => console.log(`  ${i + 1}. ${x} (${r.likability[i]})`))
    if (r.source !== 'llm') process.exitCode = 1
  }
}

main().catch(err => {
  console.error(`점검 실패: ${(err as Error).message}`)
  process.exit(1)
})
