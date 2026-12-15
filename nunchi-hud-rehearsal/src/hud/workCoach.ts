// 회사 모드 코치 상태(순수 로직, 화면·SDK 없음): 상대(누구)·자리(상황)·답변 유형·짧은 상태 메모.
// - 답변 유형: 확정 전에는 추천 1·2·3번이 일잘러·경청·관계 다지기에서 하나씩 나온다. 착용자가 실제로 말한 답의
//   유형을 세어 3번째 답에서 가장 많이 고른 유형으로 확정한다(동률이면 가장 최근에 고른 유형).
// - 상대·자리: 시작 질문으로 고르거나(건너뛰기 가능), 안 고르면 다듬는 단계(full) 응답의 판단 필드로 정한다.
//   정해지기 전에는 매 턴 판단을 묻고(2턴 안에, 못 하면 4턴 안에), 정해진 뒤에는 2턴마다 다시 묻는다.
//   AI는 근거가 분명할 때(sure), 또는 모르는 칸에 같은 짐작이 두 번 연속일 때 채택한다. 착용자가 고른 값은 AI가 2번 연속 분명히 다르다고 볼 때만 바꾼다.
// - 메모: 상대 요청·마감·약속 같은 핵심. 7턴 창에서 밀려나도 잊지 않게 서버에 따로 보낸다.

export type Partner = 'boss' | 'peer' | 'junior' | 'client'
export type Place = 'meeting' | '1on1' | 'report' | 'negotiation' | 'chat'
export type ReplyStyle = 'pro' | 'listen' | 'bond'

export const PARTNER_LABEL: Record<Partner, string> = { boss: '상사', peer: '동료', junior: '후배', client: '고객' }
export const PLACE_LABEL: Record<Place, string> = { meeting: '회의', '1on1': '1on1', report: '보고', negotiation: '협상', chat: '잡담' }
export const STYLE_LABEL: Record<ReplyStyle, string> = { pro: '일잘러', listen: '경청', bond: '관계 다지기' }
/** 확정 전 추천 1·2·3번의 유형 */
export const DEFAULT_STYLES: readonly ReplyStyle[] = ['pro', 'listen', 'bond']
/** 이만큼 답하면 유형을 확정한다 */
export const LOCK_AFTER = 3
/** 착용자 말이 추천과 이만큼 비슷하면(추천 일치 문턱보다 낮음) 그 추천의 유형을 고른 것으로 센다 */
export const STYLE_MATCH = 0.35
/** AI가 착용자 선택과 다르게 볼 때 바꾸기까지 필요한 연속 판단 수 */
export const USER_OVERRIDE_AFTER = 2

/** 서버(/api/nunchi ctx)로 보내는 값 */
export interface WorkCtx {
  partner: Partner | null
  place: Place | null
  style: ReplyStyle | null
  /** 이번 턴 다듬는 단계에서 상대·자리 판단을 받을지 */
  judge: boolean
  notes: string
}

/** 다듬는 단계 응답에서 읽은 판단(없으면 undefined) */
export interface WorkJudgment {
  partner?: Partner | 'unknown'
  partnerSure?: boolean
  place?: Place | 'unknown'
  placeSure?: boolean
  memo?: string
}

interface Slot<T> {
  value: T | null
  by: 'user' | 'ai' | null
  /** 정해진 뒤 AI가 분명히 다르게 본 연속 횟수 */
  doubt: number
  /** 아직 모를 때 AI의 직전 짐작(sure 아님). 같은 짐작이 연속 2번이면 채택한다 */
  guess?: T
}

/** turn번째 상대 말에서 판단을 물을지: 정해지기 전에는 매 턴, 정해진 뒤에는 짝수 턴(2턴마다) */
export function judgeDue(turn: number, decided: boolean): boolean {
  return !decided || turn % 2 === 0
}

/** 판단 일정 단계(보고·진단용): 첫 판단(2턴 안) → 재판단(4턴 안, 그동안 중립 답) → 2턴마다 다시 */
export function judgePhase(turn: number): 'first' | 'retry' | 'periodic' {
  return turn <= 2 ? 'first' : turn <= 4 ? 'retry' : 'periodic'
}

/** 고른 유형 목록에서 확정할 유형: 가장 많이 고른 것, 동률이면 가장 최근에 고른 것 */
export function lockStyle(picks: readonly ReplyStyle[]): ReplyStyle | null {
  if (picks.length < LOCK_AFTER) return null
  const count = (s: ReplyStyle) => picks.filter(p => p === s).length
  const top = Math.max(...picks.map(count))
  for (let i = picks.length - 1; i >= 0; i--) if (count(picks[i]) === top) return picks[i]
  return null
}

/** 7턴 창: 새 턴이 들어오면 가장 오래된 턴부터 버린다 */
export function rollingWindow<T>(turns: readonly T[], limit: number): T[] {
  return turns.slice(-limit)
}

const isPartner = (v: unknown): v is Partner => typeof v === 'string' && Object.hasOwn(PARTNER_LABEL, v)
const isPlace = (v: unknown): v is Place => typeof v === 'string' && Object.hasOwn(PLACE_LABEL, v)
export const isStyle = (v: unknown): v is ReplyStyle => typeof v === 'string' && Object.hasOwn(STYLE_LABEL, v)

/** 모델 JSON에서 회사 판단 필드를 읽는다. 정해진 값 밖은 버린다 */
export function readJudgment(obj: Record<string, unknown>): WorkJudgment | undefined {
  const j: WorkJudgment = {}
  if (isPartner(obj.partner) || obj.partner === 'unknown') j.partner = obj.partner
  if (typeof obj.partner_sure === 'boolean') j.partnerSure = obj.partner_sure
  if (isPlace(obj.place) || obj.place === 'unknown') j.place = obj.place
  if (typeof obj.place_sure === 'boolean') j.placeSure = obj.place_sure
  if (typeof obj.memo === 'string') j.memo = [...obj.memo.replace(/\s+/g, ' ').trim()].slice(0, 60).join('')
  return Object.keys(j).length ? j : undefined
}

function applyJudgment<T>(slot: Slot<T>, value: T | 'unknown' | undefined, sure: boolean | undefined): void {
  if (value === undefined || value === 'unknown') {
    slot.guess = undefined
    return
  }
  if (!sure) {
    // 모르는 칸: 확신은 없어도 같은 짐작이 두 번 연속이면 채택(4턴 안에 정하려고). 정해진 칸은 짐작으로 바꾸지 않는다
    const repeat = slot.value === null && slot.guess === value
    slot.guess = value
    if (!repeat) return
  }
  slot.guess = undefined
  if (slot.value === value) {
    slot.doubt = 0
    return
  }
  if (slot.by === 'user' && ++slot.doubt < USER_OVERRIDE_AFTER) return
  slot.value = value
  slot.by = 'ai'
  slot.doubt = 0
}

export function createWorkCoach() {
  const partner: Slot<Partner> = { value: null, by: null, doubt: 0 }
  const place: Slot<Place> = { value: null, by: null, doubt: 0 }
  const picks: ReplyStyle[] = []
  let style: ReplyStyle | null = null
  let turns = 0
  let notes = ''
  /** 마지막 요청에서 판단을 물은 칸 */
  let due = { partner: false, place: false }

  return {
    get partner() { return partner.value },
    get partnerBy() { return partner.by },
    get place() { return place.value },
    get placeBy() { return place.by },
    get style() { return style },
    get picks(): readonly ReplyStyle[] { return picks },
    get turns() { return turns },
    get notes() { return notes },
    /** 시작 질문의 답. null = 건너뛰기(AI가 판단) */
    choose(kind: 'partner' | 'place', value: string | null) {
      const slot = (kind === 'partner' ? partner : place) as Slot<string>
      const ok = kind === 'partner' ? isPartner(value) : isPlace(value)
      slot.value = ok ? value : null
      slot.by = ok ? 'user' : null
      slot.doubt = 0
    },
    /** 다음 상대 말을 해석할 때 서버로 보낼 값(이번 턴 = 지금까지 상대 말 수 + 1) */
    request(): WorkCtx {
      const turn = turns + 1
      due = { partner: judgeDue(turn, partner.value !== null), place: judgeDue(turn, place.value !== null) }
      return { partner: partner.value, place: place.value, style, judge: due.partner || due.place, notes }
    },
    /** 상대 말 한 턴이 확정됐다 */
    otherTurn() {
      turns++
    },
    /** 마지막 요청의 다듬는 단계 응답을 반영한다(판단을 물은 칸만) */
    absorb(j: WorkJudgment | undefined) {
      if (!j) return
      if (j.memo) notes = j.memo
      if (due.partner) applyJudgment(partner, j.partner, j.partnerSure)
      if (due.place) applyJudgment(place, j.place, j.placeSure)
      due = { partner: false, place: false }
    },
    /** 착용자가 말한 답의 유형을 센다. 확정되면 그 뒤로는 세지 않는다 */
    pick(s: ReplyStyle | undefined) {
      if (style || !s) return
      picks.push(s)
      style = lockStyle(picks)
    },
    /** 추천 답마다의 유형 */
    stylesFor(given?: readonly (ReplyStyle | undefined)[]): ReplyStyle[] {
      return DEFAULT_STYLES.map((d, i) => given?.[i] ?? style ?? d)
    },
    /** 안경 상단 가운데 작은 표시. 예: "상사 · 회의 · 일잘러", 확정 전 "유형 1/3" */
    badge(): string {
      return [
        partner.value && PARTNER_LABEL[partner.value],
        place.value && PLACE_LABEL[place.value],
        style ? STYLE_LABEL[style] : `유형 ${picks.length}/${LOCK_AFTER}`,
      ].filter(Boolean).join(' · ')
    },
  }
}

export type WorkCoach = ReturnType<typeof createWorkCoach>
