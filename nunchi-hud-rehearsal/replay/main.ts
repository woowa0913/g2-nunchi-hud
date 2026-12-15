// 이 맥에 저장한 대화를 문장 순서대로, 그때 안경에 뜬 것과 함께 보여 주고, 심판에게 채점시키고, 지적을 사람이 확인한다.
import type { Criterion } from '../scripts/evaluation/judge'
import type { CapturedAnswer, CapturedTurn } from '../src/capture/format'
import { SPEAKER_LABEL } from '../src/hud/speaker'
import { MODE_LABEL, PROMPT_PROFILE } from '../src/services/nuanceEngine'
import { failedCriteria, lastShownAnswer, unjudgedTurns, type StoredConversation, type StoredTurn } from './conversation'
import { element } from './dom'
import { createSampleSource } from './sampleSource'
import { savedConversations } from './source'
import { findings, repliesOf, summarize, usedReplies, type Finding } from './summary'
import type { MetricName } from './trends'
import { trendsPage } from './trendsPage'

const JUDGE_CONCURRENCY = 4
const BY_LABEL = { glasses: '안경 화자 판정', reply: '추천 일치', llm: 'AI 판단', level: '음량', conflict: '음량과 AI가 엇갈림', default: '정보 없음' }
const FINDING_LABEL: Record<Criterion, string> = {
  meaning: '속뜻을 놓치거나 잘못 읽음',
  restraint: '없는 속뜻을 지어냄',
  follows: '추천이 말에 이어지지 않음',
  grounded: '대화에 없는 것을 추천함',
  tone: '추천 말투가 안 맞음',
  polite: '추천이 무례함',
}

const isSample = new URLSearchParams(location.search).has('sample')
const source = isSample ? createSampleSource(new Date()) : savedConversations

const list = document.querySelector<HTMLElement>('#conversations')!
const main = document.querySelector<HTMLElement>('#conversation')!

let conversations: StoredConversation[] = []
/** 보고 있는 대화의 id, 또는 모든 대화를 모은 화면 */
let view: string | 'trends' | 'findings' = 'trends'
let metric: MetricName = 'score'
let judging: { id: string; done: number; total: number } | null = null

async function load() {
  try {
    conversations = await source.list()
  } catch (error) {
    list.replaceChildren()
    main.replaceChildren(element('p', 'warn', messageOf(error)))
    return
  }
  show()
}

function show() {
  if (!conversations.length) {
    list.replaceChildren()
    const sampleLink = element('a', '', '예시 데이터로 먼저 보기')
    sampleLink.href = '?sample'
    main.replaceChildren(element('p', 'dim', '아직 기록이 없어요. 폰 화면에서 "이 대화를 평가용으로 기록"을 켜고 대화를 시작해 주세요.'), ...(isSample ? [] : [sampleLink]))
    return
  }
  const selected = conversations.find(({ id }) => id === view)
  if (!selected && view !== 'findings') view = 'trends'
  list.replaceChildren(link('trends', '모드별 흐름', '주별 변화'), findingsLink(), ...conversations.map(conversationLink))
  main.replaceChildren(...(selected ? conversationPage(selected) : view === 'findings' ? findingsPage() : trendsPage(conversations, metric, selectMetric)))
}

function selectMetric(selected: MetricName) {
  metric = selected
  show()
}

function conversationPage(conversation: StoredConversation): HTMLElement[] {
  return [heading(conversation), scoreBoard(conversation), numbers(conversation), timeline(conversation.turns)]
}

function findingsLink() {
  const pending = findings(conversations).filter(({ right }) => right === undefined).length
  return link('findings', '심판 지적 확인', pending ? `${pending}개 남음` : '남은 것 없음')
}

function conversationLink(conversation: StoredConversation) {
  const button = link(conversation.id, title(conversation), `${when(conversation)} · ${conversation.turns.length}문장`)
  const { score } = summarize([conversation])
  const badge = element('span', score === null ? 'score none' : 'score', score === null ? unscoredLabel(conversation) : String(score))
  badge.title = '눈치 점수'
  button.append(badge)
  return button
}

function link(target: string, name: string, note: string) {
  const button = element('button', '', name)
  button.append(element('small', '', note))
  button.setAttribute('aria-current', String(target === view))
  button.addEventListener('click', () => {
    view = target
    show()
  })
  return button
}

function heading(conversation: StoredConversation) {
  const text = element('div')
  text.append(element('h2', '', title(conversation)), element('p', 'dim', `${when(conversation)} · 해석: ${conversation.engine}`))
  const remove = element('button', '', '기록 지우기')
  remove.addEventListener('click', async () => {
    if (!confirm('이 대화 기록과 채점을 지울까요? 되돌릴 수 없어요.')) return
    await source.remove(conversation.id).catch(error => alert(messageOf(error)))
    await load()
  })
  const box = element('div', 'heading')
  box.append(text, remove)
  return box
}

function scoreBoard(conversation: StoredConversation) {
  const { judged, passed, score } = summarize([conversation])
  const waiting = unjudgedTurns(conversation).length
  const canJudge = PROMPT_PROFILE[conversation.mode] !== null
  const value = element('p', score === null ? 'hero none' : 'hero', score === null ? unscoredLabel(conversation) : String(score))
  if (score !== null) value.append(element('small', '', ' / 100'))
  const basis = !canJudge ? `${MODE_LABEL[conversation.mode]} 대화는 아직 채점 기준이 없어요`
    : [
        judged ? `채점한 ${judged}문장 중 ${passed}문장이 지적 없음` : '채점하면 지적 없는 문장의 비율이 나와요',
        judged > 0 && waiting > 0 && `${waiting}문장은 채점 전`,
      ].filter(Boolean).join(' · ')
  const box = element('section', 'score-board')
  box.append(element('h3', '', '눈치 점수'), value, element('p', 'dim', basis))
  if (canJudge && waiting) box.append(judgeButton(conversation, waiting))
  return box
}

function unscoredLabel({ mode }: StoredConversation): string {
  return PROMPT_PROFILE[mode] ? '채점 전' : '기준 없음'
}

function judgeButton(conversation: StoredConversation, waiting: number) {
  const button = element('button', '', judging?.id === conversation.id ? `채점 중 ${judging.done}/${judging.total}` : `눈치 점수 매기기 (${waiting}문장)`)
  button.disabled = Boolean(judging)
  button.addEventListener('click', () => void judgeAll(conversation))
  return button
}

/** 실제 대화 글자가 밖으로 나갈 수 있으므로 매번 알리고 시작한다 */
async function judgeAll(conversation: StoredConversation) {
  const waiting = unjudgedTurns(conversation)
  let notice: string
  try {
    notice = await source.judgeNotice(waiting.length)
  } catch (error) {
    return alert(messageOf(error))
  }
  if (judging || !confirm(notice)) return
  const progress = judging = { id: conversation.id, done: 0, total: waiting.length }
  show()
  let failure = ''
  for (let i = 0; i < waiting.length && !failure; i += JUDGE_CONCURRENCY) {
    await Promise.all(waiting.slice(i, i + JUDGE_CONCURRENCY).map(async ({ index }) => {
      try {
        await source.judge(conversation.id, index)
        progress.done++
        show()
      } catch (error) {
        failure = messageOf(error)
      }
    }))
  }
  judging = null
  await load()
  if (failure) alert(`눈치 점수 매기기를 멈췄어요. 끝낸 문장은 저장했어요.\n\n${failure}`)
}

function numbers(conversation: StoredConversation) {
  const summary = summarize([conversation])
  return numberList([
    ['들은 문장', String(summary.heard)],
    ['첫 답까지(중앙값)', summary.medianFirstShownMs === null ? '-' : seconds(summary.medianFirstShownMs)],
    ['말한 추천', `${summary.used} / ${summary.shown}`],
    ['AI 응답 없음', String(summary.aiFailed)],
    ['화자 애매', String(summary.unsure)],
  ])
}

function numberList(entries: [label: string, value: string][]) {
  const box = element('dl', 'numbers')
  box.append(...entries.map(([label, value]) => {
    const item = element('div')
    item.append(element('dt', '', label), element('dd', '', value))
    return item
  }))
  return box
}

function timeline(turns: StoredTurn[]) {
  const used = usedReplies(turns)
  const box = element('ol')
  box.append(...turns.map((turn, i) => {
    const item = element('li', `turn ${turn.decision?.speaker ?? 'unsure'}`)
    item.append(element('div', 'dim', about(turn)), element('div', 'said', turn.text), ...turn.answers.map((answer, at) => answerCard(answer, used.get(i)?.answer === at ? used.get(i)!.reply : undefined)))
    if (turn.judgment) item.append(verdict(turn))
    return item
  }))
  return box
}

function answerCard({ step, arrivedMs, shownMs, result }: CapturedAnswer, usedReply: number | undefined) {
  const shown = shownMs !== null
  const card = element('div', shown ? 'answer' : 'answer hidden-answer')
  const name = result.aiFailed ? 'AI 응답 없음 · 룰 답' : result.source === 'rule' ? '룰 답' : step === 'early' ? '빠른 답' : 'AI 답'
  card.append(
    element('p', 'dim', `${name} · ${shown ? `${seconds(shownMs)}에 뜸` : `${seconds(arrivedMs)}에 왔지만 안 뜸`}`),
    element('p', '', `${result.signal} · ${result.intent}`),
  )
  const replies = element('ul')
  replies.append(...repliesOf(result).map((reply, i) => {
    const spoken = shown && i === usedReply
    return element('li', spoken ? 'used' : '', `${i + 1}. ${reply}${spoken ? ' ← 말함' : ''}`)
  }))
  card.append(replies)
  return card
}

function verdict({ judgment }: StoredTurn) {
  const failed = failedCriteria(judgment!)
  return element('p', failed.length ? 'verdict warn' : 'verdict dim', `심판: ${failed.length ? `${failed.map(criterion => FINDING_LABEL[criterion]).join(', ')}. ${judgment!.reason}` : '지적 없음'}`)
}

/** 지적을 눌러도 줄이 옮겨 다니지 않게, 확인한 것도 제자리에 둔다 */
function findingsPage(): HTMLElement[] {
  const all = findings(conversations)
  const right = all.filter(finding => finding.right === true).length
  const reviewed = all.filter(finding => finding.right !== undefined).length
  const box = element('ol')
  box.append(...all.map(findingItem))
  return [
    element('h2', '', '심판 지적 확인'),
    element('p', 'dim', '심판이 지적한 것만 모았습니다. 심판이 놓친 잘못은 여기서 알 수 없습니다.'),
    numberList([['남은 지적', String(all.length - reviewed)], ['맞은 지적', reviewed ? `${right} / ${reviewed}` : '-']]),
    all.length ? box : element('p', 'dim', '아직 지적이 없어요. 대화를 골라 "눈치 점수 매기기"를 눌러 주세요.'),
  ]
}

function findingItem({ conversation, turn, criterion, right }: Finding) {
  const item = element('li', 'finding')
  const before = conversation.turns.filter(({ index }) => index < turn.index).slice(-2)
  const choices = element('div', 'choices')
  for (const [label, value] of [['지적이 맞음', true], ['지적이 틀림', false]] as const) {
    const button = element('button', '', label)
    button.setAttribute('aria-pressed', String(right === value))
    button.addEventListener('click', async () => {
      await source.review(conversation.id, turn.index, { criterion, right: value }).catch(error => alert(messageOf(error)))
      await load()
    })
    choices.append(button)
  }
  item.append(
    element('h3', '', FINDING_LABEL[criterion]),
    element('p', 'dim', `${title(conversation)} · ${when(conversation)} · 심판 ${turn.judgment!.model}`),
    ...before.map(({ decision, text }) => element('p', 'dim', `${SPEAKER_LABEL[decision?.speaker ?? 'unsure']}: ${text}`)),
    element('div', 'said', turn.text),
    answerCard(turn.answers[lastShownAnswer(turn)], undefined),
    element('p', 'verdict', `심판: ${turn.judgment!.reason}`),
    choices,
  )
  return item
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function about({ heardMs, decision, dbfs, gapMs }: CapturedTurn): string {
  return [
    clock(heardMs),
    decision ? `${decision.speaker === 'unsure' ? '누군지 애매' : SPEAKER_LABEL[decision.speaker]} (${BY_LABEL[decision.by]})` : '해석 전에 다음 말이 시작됨',
    dbfs !== null && `${dbfs}dB`,
    gapMs !== null && `쉼 ${seconds(gapMs)}`,
  ].filter(Boolean).join(' · ')
}

function title({ mode, label, demo }: StoredConversation): string {
  return [...new Set([MODE_LABEL[mode], label]), demo && '데모'].filter(Boolean).join(' · ')
}

function when({ startedAt }: StoredConversation): string {
  return new Date(startedAt).toLocaleString('ko-KR', { dateStyle: 'medium', timeStyle: 'short' })
}

function clock(ms: number): string {
  const total = Math.floor(ms / 1000)
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

function seconds(ms: number): string {
  return `${(ms / 1000).toFixed(1)}초`
}

document.querySelector<HTMLElement>('#sample-note')!.hidden = !isSample
document.querySelector<HTMLElement>('#saved-note')!.hidden = isSample
await load()
