import { RELAY_TIMEOUT_MS } from './nuanceEngine'
// AI 해석 연결 설정(빌드 때 vite.config.ts가 값을 넣는다). 키는 여기 없다: 중계는 접근 코드, 개발 게이트웨이는 프록시가 키를 붙인다.

const LLM_API_KEY = (import.meta.env.VITE_LLM_API_KEY as string | undefined) || undefined
// 사내 LLM 게이트웨이(OpenAI 호환)는 개발 서버 프록시(/llm)로 부른다. 키는 프록시가 붙이므로 브라우저에 실리지 않는다.
declare const __LLM_PROXY__: boolean
declare const __LLM_MODEL__: string
declare const __LLM_TIMEOUT_MS__: number
// 실기기(.ehpk)용: 눈치코치 중계 서버(/api/nunchi)가 키를 대신 붙인다. 앱에는 비공개 베타 접근 코드만 굽는다.
declare const __RELAY_CODE__: string
const LLM_PROXY = typeof __LLM_PROXY__ !== 'undefined' && __LLM_PROXY__
export const RELAY_CODE = typeof __RELAY_CODE__ !== 'undefined' ? __RELAY_CODE__ : ''
/** 눈치코치 중계(AI 해석·받아쓰기 토큰, Vercel 프로젝트 g2-nunchi-coach). app.json network whitelist와 같아야 한다 */
export const RELAY_BASE = 'https://g2-nunchi-coach.vercel.app'
/** ElevenLabs 받아쓰기: 릴레이 접근 코드가 있으면 켠다(키는 서버에만). 서버에 키가 없으면 503 → Whisper */
export const CLOUD_STT_ON = Boolean(RELAY_CODE)
export const LLM_ON = LLM_PROXY || Boolean(RELAY_CODE) || Boolean(LLM_API_KEY)
// 중계 코드가 있으면 개발 서버에서도 중계를 먼저 쓴다(실기기와 같은 경로로 시험). 사내 게이트웨이는 그다음.
export const LLM_LABEL = RELAY_CODE ? 'AI 중계' : 'LLM'
// 중계는 Vercel 첫 호출(콜드 스타트)과 모델 응답을 합쳐 5초 넘게 걸릴 수 있다. 대화 화면 진입 때 깨워 두고(warmRelay),
// 다듬은 답(full)은 12초까지 기다린다. 빠른 답(fast)은 6초
export const LLM_OPTIONS = RELAY_CODE
  ? { apiFormat: 'relay' as const, relayCode: RELAY_CODE, apiUrl: `${RELAY_BASE}/api/nunchi`, timeoutMs: RELAY_TIMEOUT_MS }
  : LLM_PROXY
    ? { keyViaProxy: true, apiFormat: 'openai' as const, apiUrl: '/llm/chat/completions', model: __LLM_MODEL__, timeoutMs: __LLM_TIMEOUT_MS__ }
    : { apiKey: LLM_API_KEY }
