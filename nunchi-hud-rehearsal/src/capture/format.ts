// 평가용 대화 기록의 모양. 폰이 문장마다 보내고 맥이 JSONL로 이어 쓴다. 읽는 쪽은 replay/conversation.ts다.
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

export const CAPTURE_PATH = '/__captures'

/**
 * 채점할 답의 번호. 마지막으로 뜬 답이고, 뜬 답이 없으면 마지막에 온 답이다. 채점할 답이 없으면 -1.
 * AI가 상대 말로 보지 않은 문장의 답은 그 앞의 상대 말에 대한 것이라, 뜨지 않았으면 채점하지 않는다
 */
export function scoredAnswer({ answers }: CapturedTurn): number {
  const shown = answers.map(answer => answer.shownMs !== null).lastIndexOf(true)
  return shown >= 0 ? shown : answers.map(({ result }) => (result.speaker ?? 'other') === 'other').lastIndexOf(true)
}

/** 눈치 점수(0~100): 문장 점수의 평균. 채점한 문장이 없으면 null */
export function nunchiScore(sentenceScores: number[]): number | null {
  return sentenceScores.length ? Math.round(sentenceScores.reduce((sum, score) => sum + score, 0) / sentenceScores.length) : null
}
