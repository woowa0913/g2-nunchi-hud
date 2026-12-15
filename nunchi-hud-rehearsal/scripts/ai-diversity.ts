// 추천 다양성·지연 측정(텍스트). 회사 대화 22문장을 이어서 넣고(앞 대화 문맥·직전 추천 포함)
//   전: 카메라 릴레이 /api/nunchi(1단계 gpt-4.1-mini, 9초 제한, 실패 시 규칙)
//   후: 눈치코치 중계 2단계(fast → full, 12초 제한, 실패 시 규칙 + AI 응답 없음)
// 문장마다 추천 3개가 직전 추천과 겹치는지(중복률), 같은 추천 묶음이 다시 나오는지, 규칙 폴백 수, 지연 p50/p90을 낸다.
// 실행: npx tsx scripts/ai-diversity.ts [--only=old|new]
import fs from 'node:fs'
import path from 'node:path'
import { decodeByRule, decodeNuance, parseLlmJson, type ContextTurn, type Mode, type NuanceResult } from '../src/services/nuanceEngine'

export const WORK_DIALOG = [
  '이번 주 금요일까지 보고서 가능할까요?',
  '아, 네. 한번 생각해 볼게요.',
  '이번 자료는 조금 아쉽네요.',
  '내일 회의 시간 괜찮으세요?',
  '그건 제가 알아서 처리할게요.',
  '요즘 많이 바쁘시죠?',
  '이 부분은 다시 검토해 주시겠어요?',
  '와, 참 잘한다. 대단하시네요.',
  '점심 같이 드실래요?',
  '지난번 건은 어떻게 됐어요?',
  '팀장님이 좀 서운해하시는 것 같던데요.',
  '이건 제 권한 밖이라서요.',
  '다음 분기 계획은 따로 얘기하죠.',
  '그 방식은 예전에 해 봤는데 잘 안 됐어요.',
  '혹시 주말에 시간 되세요?',
  '고객사에서 일정이 당겨졌대요.',
  '이 정도면 충분하지 않을까요?',
  '제가 말씀드린 거 기억하시죠?',
  '오늘은 이만 정리할까요?',
  '수고 많으셨어요, 덕분에 잘 끝났네요.',
  '그럼 그 건은 없던 걸로 하죠.',
  '다들 의견 없으시면 이대로 진행할게요.',
]
export const PARENT_DIALOG = [
  '싫어! 뭉치랑 더 놀고 싶어.',
  '양치 안 하면 안 돼?',
  '엄마, 나 오늘 유치원 가기 싫어.',
  '친구가 나랑 안 놀아 줘.',
  '숙제 다 했어, 이제 게임해도 돼?',
  '나만 핸드폰 없단 말이야.',
  '동생이 먼저 때렸어!',
  '이거 내가 혼자 만들었어, 봐 봐.',
  '배 아파… 오늘 학교 안 가면 안 돼?',
  '아빠는 맨날 바쁘잖아.',
  '나 이제 아기 아니거든?',
  '선생님이 나만 혼냈어.',
]
const ROOT = path.resolve(import.meta.dirname, '..')
const env = Object.fromEntries(
  fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split('\n').map(l => l.match(/^([A-Z_]+)=(.*)$/)).filter(Boolean).map(m => [m![1], m![2].trim()]),
)
const q = (a: number[], p: number) => {
  const s = [...a].sort((x, y) => x - y)
  return s.length ? Math.round(s[Math.min(s.length - 1, Math.floor(p * s.length))]) : NaN
}
const norm = (t: string) => t.replace(/[\s.,!?~…·'"]/g, '')

async function oldDecode(text: string, turns: ContextTurn[], shown: string[], mode: Mode): Promise<NuanceResult> {
  if (mode === 'PARENT') return decodeByRule(text, mode) // 예전: 육아는 규칙 전용
  try {
    const res = await fetch('https://g2-camera-relay.vercel.app/api/nunchi', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-relay-code': env.NUNCHI_RELAY_CODE ?? '' },
      body: JSON.stringify({ mode, transcript: text, history: turns, shownReplies: shown }),
      signal: AbortSignal.timeout(9000),
    })
    const d = (await res.json()) as { result?: unknown }
    const r = res.ok && d.result ? parseLlmJson(JSON.stringify(d.result), mode, turns.length) : null
    return r ?? { ...decodeByRule(text, mode), aiFailed: true }
  } catch {
    return { ...decodeByRule(text, mode), aiFailed: true }
  }
}

async function run(which: 'old' | 'new', mode: Mode, dialog: string[]) {
  const turns: ContextTurn[] = []
  let shown: string[] = []
  const seenSets = new Set<string>()
  const first: number[] = []
  const full: number[] = []
  let overlap = 0
  let repeatedSet = 0
  let fallback = 0
  const out: Array<Record<string, unknown>> = []
  for (const text of dialog) {
    const t0 = performance.now()
    let early: number | null = null
    const r =
      which === 'old'
        ? await oldDecode(text, turns.slice(-6), shown, mode)
        : await decodeNuance(text, mode, {
            apiFormat: 'relay', relayCode: env.NUNCHI_ACCESS_CODE, apiUrl: 'https://g2-nunchi-coach.vercel.app/api/nunchi', timeoutMs: 12000,
            turns: turns.slice(-6), shownReplies: shown, onEarly: () => (early ??= performance.now() - t0),
          })
    const ms = performance.now() - t0
    first.push(early ?? ms)
    if (r.source === 'llm') full.push(ms)
    if (r.source !== 'llm') fallback++
    const dup = r.replies.filter(x => shown.some(s => norm(s) === norm(x))).length
    overlap += dup
    const key = r.replies.map(norm).sort().join('|')
    if (seenSets.has(key)) repeatedSet++
    seenSets.add(key)
    out.push({ text, reasons: r.suggestion?.kind === 'choices' ? r.suggestion.reasons : [], source: r.source, stage: r.stage ?? '-', firstMs: Math.round(early ?? ms), fullMs: Math.round(ms), replies: r.replies, dupWithPrev: dup })
    turns.push({ who: 'other', text })
    turns.push({ who: 'me', text: r.replies[0] ?? '네' })
    shown = r.replies
  }
  const n = dialog.length
  const summary = {
    which, mode, n,
    firstP50: q(first, 0.5), firstP90: q(first, 0.9), fullP50: q(full, 0.5), fullP90: q(full, 0.9),
    dupRepliesWithPrev: `${overlap}/${n * 3}`, repeatedSets: repeatedSet, ruleFallback: fallback,
  }
  console.log(JSON.stringify(summary))
  return { summary, out }
}

async function main() {
  const only = process.argv.find(a => a.startsWith('--only='))?.split('=')[1]
  const res = []
  for (const [mode, dialog] of [['WORK', WORK_DIALOG], ['PARENT', PARENT_DIALOG]] as const) {
    if (only !== 'new') res.push(await run('old', mode, [...dialog]))
    if (only !== 'old') res.push(await run('new', mode, [...dialog]))
  }
  const file = path.join(ROOT, 'e2e-shots', 'ai-diversity.json')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(res, null, 2))
  console.log(`결과: ${file}`)
}

if (process.argv[1]?.endsWith('ai-diversity.ts')) void main()
