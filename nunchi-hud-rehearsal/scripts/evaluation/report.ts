// 모드별 점수표와 문장별 결과를 마크다운으로 적는다.
import type { Judgment } from './judge'
import type { Sample } from './samples'
import { IN_TIME_MS, PART_WEIGHT, type Latency, type Part, type Scorecard } from './score'

export interface TargetReport {
  label: string
  card: Scorecard
  samples: Sample[]
  judgments: Judgment[] | null
  speaker: { right: number; n: number } | null
}

const PART_LABEL: Record<Part, string> = { meaning: '숨은 뜻', restraint: '절제', replies: '추천' }

export function renderReport(engineTitle: string, judgeTitle: string, reports: TargetReport[], notEvaluated: { label: string; reason: string }[]): string {
  return [
    `# 모드별 평가 (해석: ${engineTitle} · 심판: ${judgeTitle})`,
    '문장: tests/corpus/dialogues.ts, tests/corpus/speakerDialogues.ts',
    '## 점수표',
    scorecardTable(reports),
    [
      `- 품질 지수: ${(Object.keys(PART_WEIGHT) as Part[]).map(part => `${PART_LABEL[part]} ${PART_WEIGHT[part]}`).join(' · ')}. "-"인 부분은 빼고 나머지 가중치로 낸다`,
      `- 지연: 중앙값 / 95번째 백분위(표본 수). 시간 초과로 룰이 대신 답한 호출도 기다린 시간 그대로 넣는다`,
      '- 첫 답은 중계의 빠른 답이 먼저 뜬 시간, 최종 답은 다듬은 답으로 바뀐 시간이다. 품질은 최종 답만 채점한다',
      `- 제때: 고른 해석 경로의 첫 답이 ${IN_TIME_MS / 1000}초 안에 뜬 비율`,
      ...notEvaluated.map(({ label, reason }) => `- ${label}: 평가 안 함(${reason})`),
    ].join('\n'),
    ...reports.map(report => `## ${report.label} 문장별\n\n${sentenceTable(report)}`),
  ].join('\n\n') + '\n'
}

export function scorecardTable(reports: TargetReport[]): string {
  return table(
    ['모드', '문장', '품질 지수', ...Object.values(PART_LABEL), 'AI 응답률', '제때', '첫 답 지연', '최종 답 지연', '최종: 첫 문장', '최종: 문맥 가득', '룰 불명확', '화자 정확도'],
    reports.map(({ label, card, speaker }) => [
      label, String(card.sentences), card.index === null ? '-' : card.index.toFixed(0),
      ...(Object.keys(PART_LABEL) as Part[]).map(part => percent(card.parts[part])),
      percent(card.aiAnswerRate), percent(card.inTimeRate),
      milliseconds(card.latency.firstAnswer), milliseconds(card.latency.all), milliseconds(card.latency.firstSentence), milliseconds(card.latency.fullContext),
      percent(card.unclearRate), speaker ? `${speaker.right}/${speaker.n}` : '-',
    ]),
  )
}

function sentenceTable({ samples, judgments }: TargetReport): string {
  return table(
    ['상황', '상대 말', '정답', '해석', '추천', '출처', '첫 답 ms', '최종 ms', '틀린 항목', '심판 이유'],
    samples.map(({ situation, turn, result, suggestion, firstAnswerMs, elapsedMs }, i) => {
      const judgment = judgments?.[i]
      const replies = suggestion?.kind === 'choices' ? suggestion.items : suggestion ? [suggestion.text] : []
      return [
        situation, turn.text, turn.meaning ?? '(말 그대로)', `${result.signal} · ${result.intent}`, replies.join('\n'),
        result.source === 'llm' ? ['AI', result.stage].filter(Boolean).join(' ') : result.ruleId, firstAnswerMs.toFixed(0), elapsedMs.toFixed(0),
        judgment ? Object.entries(judgment.verdicts).filter(([, passed]) => !passed).map(([criterion]) => criterion).join(', ') || '없음' : '-',
        judgment?.reason ?? '-',
      ]
    }),
  )
}

function table(header: string[], rows: string[][]): string {
  const line = (cells: string[]) => `| ${cells.map(c => c.replace(/\|/g, '／').replace(/\n/g, '<br>')).join(' | ')} |`
  return [line(header), line(header.map(() => '---')), ...rows.map(line)].join('\n')
}

function percent(value: number | null): string {
  return value === null ? '-' : `${Math.round(value * 100)}%`
}

function milliseconds(latency: Latency | null): string {
  return latency ? `${latency.medianMs.toFixed(0)} / ${latency.p95Ms.toFixed(0)}ms (${latency.count})` : '-'
}
