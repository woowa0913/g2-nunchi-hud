// 이 맥에 저장한 대화를 문장 순서대로, 그때 안경에 뜬 것과 함께 보여 주고, 심판에게 채점시키고, 지적을 사람이 확인한다.
import type { Criterion } from '../scripts/evaluation/judge'
import { CAPTURE_PATH, type CapturedAnswer, type CapturedTurn } from '../src/capture/format'
import { SPEAKER_LABEL } from '../src/hud/speaker'
import { MODE_LABEL, PROMPT_PROFILE } from '../src/services/nuanceEngine'
import { failedCriteria, lastShownAnswer, unjudgedTurns, type StoredConversation, type StoredTurn } from './conversation'
import { findings, repliesOf, summarize, usedReplies, type Finding } from './summary'

const JUDGE_CONCURRENCY = 4
const BY_LABEL = { reply: '추천 일치', llm: 'AI 판단', level: '음량', conflict: '음량과 AI가 엇갈림', default: '정보 없음' }
const FINDING_LABEL: Record<Criterion, string> = {
  meaning: '속뜻을 놓치거나 잘못 읽음',
  restraint: '없는 속뜻을 지어냄',
  follows: '추천이 말에 이어지지 않음',
  grounded: '대화에 없는 것을 추천함',
  tone: '추천 말투가 안 맞음',
  polite: '추천이 무례함',
}

const list = document.querySelector<HTMLElement>('#conversations')!
const main = document.querySelector<HTMLElement>('#conversation')!

let conversations: StoredConversation[] = []
/** 보고 있는 대화의 id, 또는 지적 확인 목록 */
let view: string | 'findings' = ''
let judging: { id: string; done: number; total: number } | null = null

async function load() {
  const response = await fetch(CAPTURE_PATH)
  if (!response.ok) {
    list.replaceChildren()
    main.replaceChildren(element('p', 'warn', await response.text()))
    return
  }
  conversations = await response.json()
  show()
}

function show() {
  if (!conversations.length) {
    list.replaceChildren()
    main.replaceChildren(element('p', 'dim', '아직 기록이 없어요. 폰 화면에서 "이 대화를 평가용으로 기록"을 켜고 대화를 시작해 주세요.'))
    return
  }
  const selected = conversations.find(({ id }) => id === view) ?? conversations[0]
  if (view !== 'findings') view = selected.id
  list.replaceChildren(findingsLink(), ...conversations.map(conversationLink))
  main.replaceChildren(...(view === 'findings' ? findingsPage() : [heading(selected), numbers(selected), timeline(selected.turns)]))
}

function findingsLink() {
  const pending = findings(conversations).filter(({ right }) => right === undefined).length
  return link('findings', '심판 지적 확인', pending ? `${pending}개 남음` : '남은 것 없음')
}

function conversationLink(conversation: StoredConversation) {
  return link(conversation.id, title(conversation), `${when(conversation)} · ${conversation.turns.length}문장`)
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
    const response = await fetch(`${CAPTURE_PATH}/${conversation.id}`, { method: 'DELETE' })
    if (!response.ok) alert(await response.text())
    await load()
  })
  const actions = element('div', 'actions')
  actions.append(judgeButton(conversation), remove)
  const box = element('div', 'heading')
  box.append(text, actions)
  return box
}

function judgeButton(conversation: StoredConversation) {
  const waiting = unjudgedTurns(conversation).length
  const label = judging?.id === conversation.id ? `눈치 점수 매기는 중 ${judging.done}/${judging.total}`
    : !PROMPT_PROFILE[conversation.mode] ? `${MODE_LABEL[conversation.mode]}는 눈치 점수 기준이 없어요`
    : waiting ? `눈치 점수 매기기 (${waiting}문장)` : '점수 매길 문장 없음'
  const button = element('button', '', label)
  button.disabled = Boolean(judging) || !PROMPT_PROFILE[conversation.mode] || !waiting
  button.addEventListener('click', () => void judgeAll(conversation))
  return button
}

/** 실제 대화 글자가 밖으로 나가므로 어디로 무엇을 보내는지 매번 알리고 시작한다 */
async function judgeAll(conversation: StoredConversation) {
  const destination = await fetch(`${CAPTURE_PATH}/judge`)
  if (!destination.ok) return alert(await destination.text())
  const { host, model } = await destination.json() as { host: string; model: string }
  const waiting = unjudgedTurns(conversation)
  if (judging || !confirm(`이 대화의 ${waiting.length}문장을 ${host}의 ${model}에 보내 눈치 점수를 매길까요?\n\n상대가 한 말과 앞 대화, 안경에 뜬 해석·추천이 글자 그대로 나갑니다.`)) return
  const progress = judging = { id: conversation.id, done: 0, total: waiting.length }
  show()
  let failure = ''
  for (let i = 0; i < waiting.length && !failure; i += JUDGE_CONCURRENCY) {
    await Promise.all(waiting.slice(i, i + JUDGE_CONCURRENCY).map(async ({ index }) => {
      try {
        await post(`${conversation.id}/judgments`, { index })
        progress.done++
        show()
      } catch (error) {
        failure = error instanceof Error ? error.message : String(error)
      }
    }))
  }
  judging = null
  await load()
  if (failure) alert(`눈치 점수 매기기를 멈췄어요. 끝낸 문장은 저장했어요.\n\n${failure}`)
}

function numbers(conversation: StoredConversation) {
  const summary = summarize(conversation)
  return numberList([
    ['들은 문장', String(summary.heard)],
    ['첫 답까지(중앙값)', summary.medianFirstShownMs === null ? '-' : seconds(summary.medianFirstShownMs)],
    ['말한 추천', `${summary.used} / ${summary.shown}`],
    ['AI 응답 없음', String(summary.aiFailed)],
    ['화자 애매', String(summary.unsure)],
    ['눈치 점수(지적 없는 문장)', summary.judged ? `${summary.passed} / ${summary.judged}` : '-'],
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
    item.append(element('div', 'dim', about(turn)), element('div', 'said', turn.text), ...turn.answers.map(answer => answerCard(answer, used.get(i))))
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
      try {
        await post(`${conversation.id}/reviews`, { index: turn.index, criterion, right: value })
      } catch (error) {
        alert(error instanceof Error ? error.message : error)
      }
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

async function post(path: string, body: unknown) {
  const response = await fetch(`${CAPTURE_PATH}/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  if (!response.ok) throw new Error(await response.text())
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

/** 대화 글자는 항상 textContent로만 넣는다 */
function element<Name extends keyof HTMLElementTagNameMap>(name: Name, className = '', text = ''): HTMLElementTagNameMap[Name] {
  const created = document.createElement(name)
  created.className = className
  created.textContent = text
  return created
}

await load()
