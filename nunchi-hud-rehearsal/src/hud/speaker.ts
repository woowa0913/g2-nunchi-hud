// 화자 구분(나 = 안경 착용자 / 상대). 오너 확정 설계(2026-12-15, docs/speaker-separation-plan.md):
// (1) 들린 문장이 직전 추천 3개 중 하나와 비슷하면 내 말 → 그 줄을 "선택함"으로 표시, 새 해석 안 함
// (2) 안경 마이크 덩어리 음량으로 1차 구분(입이 마이크에 가까워 착용자 말이 크다)
// (3) LLM이 대화 흐름·쉼으로 보정. LLM이 없으면 (2)가 애매할 때 추천하지 않는다.
// 순수 함수만 둔다(SDK·화면 없이 텍스트 코퍼스로 시험).

export type Speaker = 'me' | 'other' | 'unsure'

/** 말 덩어리 하나의 숫자 정보. 원음은 남기지 않는다. 웹·맥 받아쓰기 경로는 PCM이 없어 meta가 없다 */
export interface SpeechMeta {
  glassesRole?: 'me' | 'other'
  transcriptOnly?: boolean
  /** 말소리 프레임만의 RMS, dBFS(0이 최대). 정규화(normalizeGain) 전 값 */
  dbfs: number
  /** 최대 진폭, dBFS */
  peakDbfs: number
  /** 앞 덩어리 끝에서 이 덩어리 시작까지 쉼(ms). 첫 덩어리면 null */
  gapMs: number | null
}

export interface LevelCalib {
  /** 이 값 이상이면 착용자 */
  meAtLeast: number
  /** 이 값 이하이면 상대. 둘 사이는 애매 */
  otherAtMost: number
}

// 실기기 음량을 아직 모른다. 거리(5~10cm vs 1m)로는 약 20dB 차이가 기대되지만 AGC가 줄일 수 있다.
// 기본값은 G2 Simulator에 같은 문장을 0dB/-20dB로 넣어 본 값 사이에 둔 것이라 실기기에서 진단 줄 dB로 다시 정한다.
export const DEFAULT_CALIB: LevelCalib = { meAtLeast: -32, otherAtMost: -40 }

export function toDbfs(amplitude: number): number {
  return amplitude > 0 ? Math.round(20 * Math.log10(amplitude / 32768) * 10) / 10 : -120
}

export function classifyByLevel(meta: SpeechMeta | undefined, calib: LevelCalib = DEFAULT_CALIB): Speaker | null {
  if (!meta) return null
  if (meta.dbfs >= calib.meAtLeast) return 'me'
  if (meta.dbfs <= calib.otherAtMost) return 'other'
  return 'unsure'
}

/** 비교용 정규화: 공백·문장부호 제거, 받아쓰기에서 흔한 숫자 표기("1번"↔"한번") 통일 */
export function normalizeForMatch(text: string): string {
  return (text ?? '')
    .toLowerCase()
    .replace(/1\s?번/g, '한번')
    .replace(/2\s?번/g, '두번')
    .replace(/[^0-9a-z가-힣]/g, '')
}

function bigrams(s: string): string[] {
  const chars = [...s]
  if (chars.length < 2) return chars
  return chars.slice(1).map((c, i) => chars[i] + c)
}

/** 글자 2-gram Dice 유사도(0~1) */
export function similarity(a: string, b: string): number {
  const x = bigrams(normalizeForMatch(a))
  const y = bigrams(normalizeForMatch(b))
  if (!x.length || !y.length) return 0
  const pool = new Map<string, number>()
  for (const g of y) pool.set(g, (pool.get(g) ?? 0) + 1)
  let hit = 0
  for (const g of x) {
    const n = pool.get(g) ?? 0
    if (n > 0) {
      hit++
      pool.set(g, n - 1)
    }
  }
  return (2 * hit) / (x.length + y.length)
}

export const MATCH_THRESHOLD = 0.6

/** 추천 답과 가장 비슷한 줄. 문턱 아래면 null. 추천을 앞부분만 읽거나 말을 덧붙인 경우도 잡는다 */
export function matchReply(text: string, replies: string[], threshold = MATCH_THRESHOLD): { index: number; score: number } | null {
  const said = normalizeForMatch(text)
  if ([...said].length < 3) return null
  let best: { index: number; score: number } | null = null
  replies.forEach((reply, index) => {
    const r = normalizeForMatch(reply)
    let score = similarity(said, r)
    // 추천 문장을 통째로 포함하거나(덧붙임) 추천의 앞 70% 이상을 읽었으면 같은 말로 본다
    if (r.length >= 4 && (said.includes(r) || (r.startsWith(said) && said.length >= r.length * 0.7))) score = Math.max(score, 0.95)
    if (score >= threshold && (!best || score > best.score)) best = { index, score }
  })
  return best
}

/** 해석이 끝나기 전에 짐작한 화자. calib = 음량으로 가릴 수 없는 대화(데모)면 null */
export function expectedSpeaker(meta: SpeechMeta | undefined, calib: LevelCalib | null): Speaker {
  if (meta?.glassesRole) return meta.glassesRole
  if (meta?.transcriptOnly) return 'unsure'
  return (calib && classifyByLevel(meta, calib)) ?? 'other'
}

export interface SpeakerDecision {
  speaker: Speaker
  /** 무엇으로 정했나: reply(추천 일치) · llm · level(음량) · conflict(음량과 LLM이 나↔상대로 엇갈림) · default(정보 없음 → 상대로 봄) */
  by: 'glasses' | 'reply' | 'llm' | 'level' | 'conflict' | 'default'
  /** 추천 일치일 때 그 줄 번호(0부터) */
  replyIndex?: number
  /** 다듬은 답으로 바뀌기 전의 빠른 답을 읽었다. replyIndex는 빠른 답의 줄 번호 */
  quick?: true
}

/**
 * 결정 순서: 추천 일치 → 나 확정. 아니면 LLM 판단(있으면) → 음량 → 정보 없음이면 상대.
 * LLM은 음량이 애매하거나 없을 때 화자를 정하고, 음량과 같으면 확정한다. 음량이 분명히 나(또는 상대)인데
 * LLM이 반대로 보면 둘 중 하나가 틀린 것이므로 애매로 두고 추천을 바꾸지 않는다(G2 Simulator에서 LLM이
 * 큰 소리 내 말을 상대로 본 사례, 2026-12-15).
 * 음량 정보가 없는 경로(웹·맥 받아쓰기)는 예전처럼 상대 말로 본다.
 */
export function decideSpeaker(input: {
  replyMatch: { index: number } | null
  level: Speaker | null
  llm?: Speaker | null
  /** 대화 첫 줄(앞 문맥 없음): LLM은 흐름 근거가 없어 짐작이므로 음량이 분명하면 음량을 따른다 */
  firstTurn?: boolean
}): SpeakerDecision {
  if (input.replyMatch) return { speaker: 'me', by: 'reply', replyIndex: input.replyMatch.index }
  const definite = (s: Speaker | null | undefined) => s === 'me' || s === 'other'
  if (input.firstTurn && definite(input.level)) return { speaker: input.level!, by: 'level' }
  if (input.llm && definite(input.level) && definite(input.llm) && input.llm !== input.level) return { speaker: 'unsure', by: 'conflict' }
  if (input.llm) return { speaker: input.llm, by: 'llm' }
  if (input.level) return { speaker: input.level, by: 'level' }
  return { speaker: 'other', by: 'default' }
}

export const SPEAKER_LABEL: Record<Speaker, string> = { me: '나', other: '상대', unsure: '?' }
