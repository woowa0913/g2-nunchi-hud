// 텍스트 대화 코퍼스로 모드마다 점수표를 낸다. 시뮬레이터·음성 없음.
// 실행: npm run corpus -- --engine rules|gateway|relay --judge on|off [--mode 모드이름]
// 결과: e2e-shots/corpus/scorecard-<engine>.md (키와 접근 코드는 출력하지 않음)
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { entries } from '../src/hud/modes'
import { decodeByRule, decodeNuance, type DecodeOptions } from '../src/services/nuanceEngine'
import { CORPUS, type Dialogue } from '../tests/corpus/dialogues'
import { runSpeakerCorpus, speakerStats } from '../tests/corpus/runSpeaker'
import { loadEnv } from './env'
import { ENGINES, type EngineName } from './evaluation/engines'
import { createJudge, judgeOptions, type Judge, type Judgment } from './evaluation/judge'
import { renderReport, scorecardTable, type TargetReport } from './evaluation/report'
import { checkAiAnswers, collectSamples, corpusOf, evaluationTargets, sleep, type Decode, type Sample, type Target } from './evaluation/samples'
import { scorecard } from './evaluation/score'

const JUDGE_CONCURRENCY = 4

async function main() {
  const { engineName, judgeOn, modeLabel } = readArguments()
  const env = loadEnv()
  const engine = ENGINES[engineName]
  const sharedDecode = sharedDecoder(engine.options(env))
  const judgeSettings = judgeOn ? judgeOptions(env) : null
  const judge = judgeSettings && createJudge(judgeSettings, fetch)
  const { evaluated, notEvaluated } = plan(modeLabel)
  if (engineName !== 'rules' && evaluated.length) {
    const [{ target, dialogues }] = evaluated
    await checkAiAnswers(target.decode ?? sharedDecode, target.mode, dialogues[0].turns[0].text)
  }
  if (judge) await checkJudge(judge, evaluated)

  const directory = join('e2e-shots', 'corpus')
  mkdirSync(directory, { recursive: true })
  const file = join(directory, `scorecard-${engineName}.md`)
  const reports: TargetReport[] = []
  const save = () => writeFileSync(file, renderReport(engine.title, judgeSettings?.model ?? '끔', reports, notEvaluated))

  for (const { target, dialogues } of evaluated) {
    console.log(`${target.label} 해석 중`)
    const decode = target.decode ?? sharedDecode
    const samples = await collectSamples(dialogues, target.mode, decode, engine)
    const speakerRows = await runSpeakerCorpus(async (...input) => {
      await sleep(engine.paceMs)
      return decode(...input)
    }, target.mode)
    reports.push({
      label: target.label,
      card: scorecard(samples, null, engineName !== 'rules'),
      samples,
      judgments: null,
      speaker: speakerRows.length ? speakerStats(speakerRows) : null,
    })
    save()
  }
  if (judge) {
    for (const [i, { target }] of evaluated.entries()) {
      console.log(`${target.label} 채점 중`)
      const report = reports[i]
      report.judgments = await judgeAll(judge, report.samples, target)
      report.card = scorecard(report.samples, report.judgments, engineName !== 'rules')
      save()
    }
  }
  console.log(scorecardTable(reports))
  for (const { label, reason } of notEvaluated) console.log(`${label}: 평가 안 함(${reason})`)
  console.log(`결과: ${file}`)
}

function readArguments(): { engineName: EngineName; judgeOn: boolean; modeLabel?: string } {
  const { values } = parseArgs({ options: { engine: { type: 'string' }, judge: { type: 'string' }, mode: { type: 'string' } } })
  if (!values.engine || !Object.hasOwn(ENGINES, values.engine)) throw new Error(`--engine ${Object.keys(ENGINES).join('|')} 중 하나를 적어 주세요`)
  if (values.judge !== 'on' && values.judge !== 'off') throw new Error('--judge on|off 중 하나를 적어 주세요')
  return { engineName: values.engine as EngineName, judgeOn: values.judge === 'on', modeLabel: values.mode }
}

function sharedDecoder(options: DecodeOptions): Decode {
  return (transcript, mode, context, extra) =>
    decodeNuance(transcript, mode, { ...options, turns: context, hint: extra?.hint ?? null, gapMs: extra?.gapMs ?? null, shownReplies: extra?.shownReplies, onEarly: extra?.onEarly })
}

function plan(modeLabel: string | undefined) {
  const targets = evaluationTargets(entries()).filter(target => modeLabel === undefined || target.label === modeLabel)
  if (!targets.length) throw new Error(`--mode ${modeLabel}: 그런 모드가 없어요. ${evaluationTargets(entries()).map(t => t.label).join(', ')} 중에서 골라 주세요`)
  const evaluated: { target: Target; dialogues: Dialogue[] }[] = []
  const notEvaluated: { label: string; reason: string }[] = []
  for (const target of targets) {
    const corpus = corpusOf(target.mode, CORPUS)
    if ('dialogues' in corpus) evaluated.push({ target, dialogues: corpus.dialogues })
    else notEvaluated.push({ label: target.label, reason: corpus.notEvaluated })
  }
  return { evaluated, notEvaluated }
}

/** 긴 해석을 돌리기 전에 심판 설정과 모드별 채점 재료가 맞는지 한 문장씩 확인한다 */
async function checkJudge(judge: Judge, evaluated: { target: Target; dialogues: Dialogue[] }[]) {
  for (const { target, dialogues } of evaluated) {
    const oneSentence = [{ ...dialogues[0], turns: dialogues[0].turns.slice(0, 1) }]
    const [sample] = await collectSamples(oneSentence, target.mode, async (text, mode) => decodeByRule(text, mode), { repeats: 1, paceMs: 0 })
    await judge(sample, target.mode)
  }
}

async function judgeAll(judge: Judge, samples: Sample[], target: Target): Promise<Judgment[]> {
  const judgments: Judgment[] = []
  for (let i = 0; i < samples.length; i += JUDGE_CONCURRENCY) {
    judgments.push(...await Promise.all(samples.slice(i, i + JUDGE_CONCURRENCY).map(sample => judge(sample, target.mode))))
  }
  return judgments
}

main().catch(err => {
  console.error('코퍼스 실패:', err instanceof Error ? err.message : err)
  process.exitCode = 1
})
