// 평가할 해석 경로. 주소·제한 시간은 앱이 쓰는 값과 같다.
import { GATEWAY_TIMEOUT_MS, RELAY_TIMEOUT_MS, type DecodeOptions } from '../../src/services/nuanceEngine'
import { RELAY_DECODE_URL } from '../../src/services/relayDecode'

export type EngineName = 'rules' | 'gateway' | 'relay'
export type Environment = Record<string, string>

export interface Engine {
  title: string
  /** 같은 문장을 몇 번 해석해 평균 내는가. 룰은 답이 늘 같다 */
  repeats: number
  /** 호출 사이 쉼(ms). 지연 시간에는 넣지 않는다 */
  paceMs: number
  options: (env: Environment) => DecodeOptions
}

export const ENGINES: Record<EngineName, Engine> = {
  rules: { title: '룰', repeats: 1, paceMs: 0, options: () => ({}) },
  gateway: {
    title: '개발 게이트웨이',
    repeats: 3,
    paceMs: 0,
    options: env => ({
      apiFormat: 'openai',
      apiUrl: `${required(env, 'LLM_API_URL').replace(/\/+$/, '')}/chat/completions`,
      apiKey: env.LLM_API_KEY || required(env, 'DS41_API_KEY'),
      model: required(env, 'LLM_MODEL'),
      timeoutMs: Number(env.LLM_TIMEOUT_MS) || GATEWAY_TIMEOUT_MS,
    }),
  },
  relay: {
    title: '중계',
    repeats: 3,
    paceMs: 1500, // 문장마다 두 번 부른다. 앱 사용자와 나눠 쓰는 중계 한도(NUNCHI_LIMIT_PER_MINUTE) 아래로 둔다
    options: env => ({ apiFormat: 'relay', apiUrl: RELAY_DECODE_URL, relayCode: required(env, 'NUNCHI_ACCESS_CODE'), timeoutMs: RELAY_TIMEOUT_MS }),
  },
}

export function required(env: Environment, key: string): string {
  if (!env[key]) throw new Error(`.env에 ${key}가 없어요`)
  return env[key]
}
