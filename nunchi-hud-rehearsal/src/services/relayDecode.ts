// 눈치코치 중계(/api/nunchi) 2단계 해석. 키는 서버에만 있고 앱은 접근 코드만 보낸다. 프롬프트는 서버가 만든다.
// fast(작은 모델·짧은 프롬프트)와 full(문맥 반영 다듬은 답)을 동시에 보낸다. fast가 먼저 오면 onEarly로 바로 띄우고,
// full이 오면 그것으로 바꾼다. 둘 다 실패하면 null → 부르는 쪽이 규칙 폴백("AI 응답 없음")을 쓴다.
import type { Speaker } from '../hud/speaker'
import type { ContextTurn, Mode, NuanceResult } from './nuanceEngine'
import type { WorkCtx } from '../hud/workCoach'

/** 눈치코치 중계(AI 해석·받아쓰기 토큰, Vercel 프로젝트 g2-nunchi-coach). app.json network whitelist와 같아야 한다 */
export const RELAY_BASE = 'https://g2-nunchi-coach.vercel.app'
export const RELAY_DECODE_URL = `${RELAY_BASE}/api/nunchi`

export type Stage = 'fast' | 'full'

export interface RelayDecodeInput {
  transcript: string
  mode: Mode
  turns: ContextTurn[]
  hint: Speaker | null
  gapMs: number | null
  shownReplies: string[]
  /** 회사 모드 상대·자리·답변 유형·메모. 다른 모드는 없다(요청 본문도 예전과 같다) */
  ctx?: WorkCtx
}

export interface RelayDecodeOptions {
  url: string
  code: string
  fetchImpl?: typeof fetch
  /** full 기다리는 한도(ms). fast는 이보다 짧다 */
  timeoutMs: number
  fastTimeoutMs?: number
  /** 서버 JSON → 앱 결과(검증·자르기). nuanceEngine.parseLlmJson */
  parse: (json: string, mode: Mode, contextTurns: number) => NuanceResult | null
  /** fast 결과가 full보다 먼저 오면 */
  onEarly?: (r: NuanceResult) => void
}

async function callStage(stage: Stage, input: RelayDecodeInput, o: RelayDecodeOptions): Promise<NuanceResult | null> {
  const doFetch = o.fetchImpl ?? ((...a: Parameters<typeof fetch>) => globalThis.fetch(...a))
  const t0 = performance.now()
  try {
    const res = await doFetch(o.url, {
      method: 'POST',
      signal: AbortSignal.timeout(stage === 'fast' ? (o.fastTimeoutMs ?? 6000) : o.timeoutMs),
      headers: { 'content-type': 'application/json', 'x-nunchi-code': o.code },
      body: JSON.stringify({
        stage,
        mode: input.mode,
        transcript: input.transcript,
        history: input.turns,
        hint: input.hint,
        gapMs: input.gapMs,
        shownReplies: input.shownReplies,
        ctx: input.ctx,
      }),
    })
    if (!res.ok) {
      console.warn(`[llm] 중계 ${stage} 응답 ${res.status}`) // 발화 내용은 남기지 않는다
      return null
    }
    const data = (await res.json()) as { result?: unknown }
    const r = data.result ? o.parse(JSON.stringify(data.result), input.mode, input.turns.length) : null
    console.info(`[llm] ${stage} ${Math.round(performance.now() - t0)}ms ${r ? '성공' : '형식 오류'}`)
    return r ? { ...r, stage } : null
  } catch (e) {
    console.warn(`[llm] 중계 ${stage} 실패:`, e instanceof Error ? e.name : String(e))
    return null
  }
}

export async function decodeTwoStage(input: RelayDecodeInput, o: RelayDecodeOptions): Promise<NuanceResult | null> {
  let fullDone = false
  const full = callStage('full', input, o).finally(() => (fullDone = true))
  const fast = callStage('fast', input, o).then(r => {
    if (r && !fullDone) o.onEarly?.(r)
    return r
  })
  return (await full) ?? (await fast)
}

/** 대화 화면에 들어가면 중계 함수를 깨워 둔다(콜드 스타트를 첫 문장 전에 치른다). 실패해도 조용히 넘어간다 */
export function warmRelay(base: string, code: string, fetchImpl: typeof fetch = (...a) => globalThis.fetch(...a)): void {
  if (!code) return
  void fetchImpl(`${base}/api/nunchi-warm`, { method: 'POST', headers: { 'x-nunchi-code': code }, signal: AbortSignal.timeout(8000) }).catch(() => {})
}
