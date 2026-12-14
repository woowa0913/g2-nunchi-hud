// 텍스트 대화 코퍼스를 해석 엔진에 바로 넣어 표를 만든다. 시뮬레이터·음성 없음.
// 1) tests/corpus/dialogues.ts: 상대 말 해석(신호·추천) 2) tests/corpus/speakerDialogues.ts: 화자 구분(나/상대)
// 기본은 룰 폴백(키 없는 배포본과 같은 엔진). --llm 이면 .env의 NUNCHI_RELAY_CODE로 카메라 릴레이 중계(실기기와 같은 경로)를 부른다.
// 중계 한도(분당 20회)를 넘지 않게 호출 사이를 띄운다. 실패하면 룰로 떨어진 것을 표에 남긴다.
// 실행: npm run corpus [-- --llm]   결과: e2e-shots/corpus/text-corpus[-llm].md (접근 코드는 출력하지 않음)
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { decodeByRule, decodeNuance, type DecodeOptions, type Mode } from '../src/services/nuanceEngine'
import type { ContextTurn } from '../src/services/nuanceEngine'
import { DIALOGUES } from '../tests/corpus/dialogues'
import { runSpeakerCorpus, speakerStats } from '../tests/corpus/runSpeaker'

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

function llmOptions(): DecodeOptions {
  const env: Record<string, string> = {}
  if (existsSync('.env')) {
    for (const line of readFileSync('.env', 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/)
      if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '')
    }
  }
  if (!env.NUNCHI_RELAY_CODE) throw new Error('.env에 NUNCHI_RELAY_CODE가 없어 --llm을 쓸 수 없어요')
  return { apiFormat: 'relay', relayCode: env.NUNCHI_RELAY_CODE, timeoutMs: 20000 }
}

const cell = (s: string) => s.replace(/\|/g, '／').replace(/\n/g, '<br>')
const pct = (a: number, b: number) => `${a}/${b} (${Math.round((a / Math.max(1, b)) * 100)}%)`

async function main() {
  const useLlm = process.argv.includes('--llm')
  const opts = useLlm ? llmOptions() : {}
  const pace = useLlm ? 3300 : 0 // 분당 20회 한도 아래
  const decode = async (t: string, m: Mode, ctx: ContextTurn[], extra?: { hint: ContextTurn['who'] | null; gapMs: number | null; shownReplies?: string[] }) => {
    if (pace) await sleep(pace)
    return decodeNuance(t, m, { ...opts, turns: ctx, hint: extra?.hint ?? null, gapMs: extra?.gapMs ?? null, shownReplies: extra?.shownReplies })
  }

  // 1) 상대 말 해석
  const rows: string[] = []
  const stats = { WORK: { n: 0, unclear: 0, llm: 0, expectMiss: 0 }, LOVE: { n: 0, unclear: 0, llm: 0, expectMiss: 0 } }
  for (const d of DIALOGUES) {
    const turns: ContextTurn[] = []
    for (const t of d.turns) {
      const r = await decode(t.text, d.mode, [...turns])
      turns.push({ who: 'other', text: t.text })
      const s = stats[d.mode]
      s.n++
      if (r.ruleId === 'unclear') s.unclear++
      if (r.source === 'llm') s.llm++
      if (t.expect && r.source === 'rule' && r.ruleId !== t.expect) s.expectMiss++
      const replies = r.replies.map((x, i) => `${i + 1}. ${x} (${r.likability[i] >= 0 ? '+' : ''}${r.likability[i]})`).join('<br>')
      rows.push(`| ${d.mode === 'WORK' ? '회사' : '연애'} | ${cell(d.situation)} | ${t.kind} | ${cell(t.text)} | ${cell(r.signal)} · ${r.emotion} ${r.percent}% | ${cell(r.intent)} | ${cell(replies)} | ${r.source} | ${r.ruleId} |`)
    }
  }
  const summary = (['WORK', 'LOVE'] as const)
    .map(m => `- ${m === 'WORK' ? '회사' : '연애'}: ${stats[m].n}문장 · unclear ${pct(stats[m].unclear, stats[m].n)} · LLM 응답 ${stats[m].llm} · 기대 룰 불일치 ${stats[m].expectMiss}`)
    .join('\n')

  // 2) 화자 구분
  const sp = await runSpeakerCorpus(decode)
  const st = speakerStats(sp)
  const otherRows = sp.filter(r => r.who === 'other')
  // 화자 구분 전에는 모든 말을 상대 말로 해석해 화면에 냈다. 지금은 상대로 본 말만 해석이 바뀐다
  const shownUnclear = sp.filter(r => r.shown === 'unclear').length
  const shown = sp.filter(r => r.shown).length
  // 화자 구분 전(모든 말을 상대 말로 룰 해석)의 unclear 비율 — 내 말까지 해석해 엉뚱한 추천이 나오던 몫을 본다
  const beforeUnclear = sp.filter(r => decodeByRule(r.text, r.mode).ruleId === 'unclear').length
  const spSummary = [
    `- 화자 정확도: ${pct(st.right, st.n)} · 나↔상대 뒤바뀜 ${st.swapped} · 애매(추천 그대로) ${st.unsure}`,
    `- 상대 말 ${otherRows.length}개 중 상대로 맞힘 ${otherRows.filter(r => r.got === 'other').length} · 내 말 ${st.n - otherRows.length}개 중 나로 맞힘 ${sp.filter(r => r.who === 'me' && r.got === 'me').length}`,
    `- 화면에 새 해석을 낸 말: ${shown}/${st.n} (화자 구분 전에는 ${st.n}/${st.n}, 그중 룰 unclear ${pct(beforeUnclear, st.n)}) · 지금 그중 unclear ${pct(shownUnclear, shown)}`,
  ].join('\n')
  const spRows = sp.map(r => `| ${r.mode === 'WORK' ? '회사' : '연애'} | ${cell(r.situation)} | ${cell(r.text)} | ${r.db ?? '없음'} | ${r.who} | ${r.got}${r.got === r.who ? '' : r.got === 'unsure' ? ' (애매)' : ' ✗'} | ${r.by} | ${r.shown ?? '-'} |`)

  const title = useLlm ? 'LLM(카메라 릴레이 중계, 실패 시 룰)' : '룰 폴백 = 중계 없는 배포본 엔진'
  const md = `# 텍스트 대화 코퍼스 결과 (${title})

생성: ${new Date().toISOString()} · 문장: tests/corpus/dialogues.ts, tests/corpus/speakerDialogues.ts

## 요약: 상대 말 해석

${summary}

## 요약: 화자 구분 (음량은 가상 dBFS, 문턱 나 ≥ -32 · 상대 ≤ -40)

${spSummary}

## 화자 구분 문장별

| 모드 | 상황 | 들린 말 | dB | 정답 | 판정 | 근거 | 새 해석 |
|---|---|---|---|---|---|---|---|
${spRows.join('\n')}

## 상대 말 해석 문장별

| 모드 | 상황 | 유형 | 상대 말 | 해석(신호 · 감정) | 숨은 뜻 | 추천 3개(호감도) | source | ruleId |
|---|---|---|---|---|---|---|---|---|
${rows.join('\n')}
`
  const out = join('e2e-shots', 'corpus')
  mkdirSync(out, { recursive: true })
  const file = join(out, useLlm ? 'text-corpus-llm.md' : 'text-corpus.md')
  writeFileSync(file, md)
  console.log(`${summary}\n${spSummary}\n결과: ${file}`)
}

main().catch(err => {
  console.error('코퍼스 실패:', err instanceof Error ? err.message : err)
  process.exitCode = 1
})
