// 평가용 대화 기록의 모양. 앱(개발 서버)이 한 줄씩 보내고, 맥이 JSONL로 이어 쓰고, 다시 보기 화면이 읽는다.
import type { SpeakerDecision } from '../hud/speaker'
import type { Mode, NuanceResult } from '../services/nuanceEngine'

export interface CaptureHeader {
  id: string
  startedAt: string
  mode: Mode
  /** 메뉴에서 고른 이름 */
  label: string
  demo: boolean
  /** 해석 경로 이름 */
  engine: string
}

export interface CapturedAnswer {
  /** early = 중계가 먼저 보낸 빠른 답 */
  step: 'early' | 'final'
  /** 문장이 확정된 뒤 걸린 시간 */
  arrivedMs: number
  /** 안경에 뜬 시간. 뜨지 않았으면 null */
  shownMs: number | null
  result: NuanceResult
}

export interface CapturedTurn {
  /** 기록 시작부터 문장이 확정될 때까지 */
  heardMs: number
  text: string
  /** 음량·쉼은 안경·폰 마이크에서만 안다 */
  dbfs: number | null
  gapMs: number | null
  decision: SpeakerDecision | null
  answers: CapturedAnswer[]
}

export type CaptureRecord =
  | { type: 'start'; header: CaptureHeader }
  | { type: 'turn'; index: number; turn: CapturedTurn }

export interface CapturedConversation extends CaptureHeader {
  turns: CapturedTurn[]
}

export const CAPTURE_PATH = '/__captures'

/** 같은 문장은 답이 도착할 때마다 다시 적히므로 마지막 줄이 이긴다 */
export function parseCapture(jsonl: string): CapturedConversation {
  const records = jsonl.split('\n').filter(Boolean).map(line => JSON.parse(line) as CaptureRecord)
  const start = records.find(record => record.type === 'start')
  if (!start) throw new Error('기록의 첫 줄(start)이 없어요')
  const turns: CapturedTurn[] = []
  for (const record of records) if (record.type === 'turn') turns[record.index] = record.turn
  return { ...start.header, turns: turns.filter(Boolean) }
}
