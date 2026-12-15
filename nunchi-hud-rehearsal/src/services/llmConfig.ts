// AI 해석 연결 설정(빌드 때 vite.config.ts가 값을 넣는다). 키는 여기 없다: 중계는 접근 코드, 개발 게이트웨이는 프록시가 키를 붙인다.
import { RELAY_TIMEOUT_MS } from './nuanceEngine'

const LLM_API_KEY = (import.meta.env.VITE_LLM_API_KEY as string | undefined) || undefined
// 사내 LLM 게이트웨이(OpenAI 호환)는 개발 서버 프록시(/llm)로 부른다. 키는 프록시가 붙이므로 브라우저에 실리지 않는다.
declare const __LLM_PROXY__: boolean
declare const __LLM_MODEL__: string
declare const __LLM_TIMEOUT_MS__: number
// 실기기(.ehpk)용: 카메라 릴레이 서버(/api/nunchi)가 키를 대신 붙인다. 앱에는 비공개 베타 접근 코드만 굽는다.
declare const __RELAY_CODE__: string
const LLM_PROXY = typeof __LLM_PROXY__ !== 'undefined' && __LLM_PROXY__
const RELAY_CODE = typeof __RELAY_CODE__ !== 'undefined' ? __RELAY_CODE__ : ''
export const LLM_ON = LLM_PROXY || Boolean(RELAY_CODE) || Boolean(LLM_API_KEY)
// 중계 코드가 있으면 개발 서버에서도 중계를 먼저 쓴다(실기기와 같은 경로로 시험). 사내 게이트웨이는 그다음.
export const LLM_LABEL = RELAY_CODE ? 'AI 중계' : 'LLM'
export const LLM_OPTIONS = RELAY_CODE
  ? { apiFormat: 'relay' as const, relayCode: RELAY_CODE, timeoutMs: RELAY_TIMEOUT_MS }
  : LLM_PROXY
    ? { keyViaProxy: true, apiFormat: 'openai' as const, apiUrl: '/llm/chat/completions', model: __LLM_MODEL__, timeoutMs: __LLM_TIMEOUT_MS__ }
    : { apiKey: LLM_API_KEY }
