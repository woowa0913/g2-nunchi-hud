// 이 맥에 저장한 대화를 문장 순서대로, 그때 안경에 뜬 것과 함께 보여 준다.
import { CAPTURE_PATH, type CapturedAnswer, type CapturedConversation, type CapturedTurn } from '../src/capture/format'
import { SPEAKER_LABEL } from '../src/hud/speaker'
import { MODE_LABEL } from '../src/services/nuanceEngine'
import { repliesOf, summarize, usedReplies } from './summary'

const BY_LABEL = { reply: '추천 일치', llm: 'AI 판단', level: '음량', conflict: '음량과 AI가 엇갈림', default: '정보 없음' }

const list = document.querySelector<HTMLElement>('#conversations')!
const main = document.querySelector<HTMLElement>('#conversation')!

async function load(selectedId?: string) {
  const response = await fetch(CAPTURE_PATH)
  if (!response.ok) {
    list.replaceChildren()
    main.replaceChildren(element('p', 'warn', await response.text()))
    return
  }
  const conversations = await response.json() as CapturedConversation[]
  if (!conversations.length) {
    list.replaceChildren()
    main.replaceChildren(element('p', 'dim', '아직 기록이 없어요. 폰 화면에서 "이 대화를 평가용으로 기록"을 켜고 대화를 시작해 주세요.'))
    return
  }
  show(conversations, conversations.find(({ id }) => id === selectedId) ?? conversations[0])
}

function show(conversations: CapturedConversation[], selected: CapturedConversation) {
  list.replaceChildren(...conversations.map(conversation => {
    const button = element('button', '', title(conversation))
    button.append(element('small', '', `${when(conversation)} · ${conversation.turns.length}문장`))
    button.setAttribute('aria-current', String(conversation === selected))
    button.addEventListener('click', () => show(conversations, conversation))
    return button
  }))
  main.replaceChildren(heading(selected), numbers(selected), timeline(selected.turns))
}

function heading(conversation: CapturedConversation) {
  const text = element('div')
  text.append(element('h2', '', title(conversation)), element('p', 'dim', `${when(conversation)} · 해석: ${conversation.engine}`))
  const remove = element('button', '', '기록 지우기')
  remove.addEventListener('click', async () => {
    if (!confirm('이 대화 기록을 지울까요? 되돌릴 수 없어요.')) return
    const response = await fetch(`${CAPTURE_PATH}/${conversation.id}`, { method: 'DELETE' })
    if (!response.ok) alert(await response.text())
    await load()
  })
  const box = element('div', 'heading')
  box.append(text, remove)
  return box
}

function numbers(conversation: CapturedConversation) {
  const summary = summarize(conversation)
  const box = element('dl', 'numbers')
  for (const [label, value] of [
    ['들은 문장', String(summary.heard)],
    ['첫 답까지(중앙값)', summary.medianFirstShownMs === null ? '-' : seconds(summary.medianFirstShownMs)],
    ['말한 추천', `${summary.used} / ${summary.shown}`],
    ['AI 응답 없음', String(summary.aiFailed)],
    ['화자 애매', String(summary.unsure)],
  ]) {
    const item = element('div')
    item.append(element('dt', '', label), element('dd', '', value))
    box.append(item)
  }
  return box
}

function timeline(turns: CapturedTurn[]) {
  const used = usedReplies(turns)
  const box = element('ol')
  box.append(...turns.map((turn, i) => {
    const item = element('li', `turn ${turn.decision?.speaker ?? 'unsure'}`)
    item.append(element('div', 'dim', about(turn)), element('div', 'said', turn.text), ...turn.answers.map(answer => answerCard(answer, used.get(i))))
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

function about({ heardMs, decision, dbfs, gapMs }: CapturedTurn): string {
  return [
    clock(heardMs),
    decision ? `${decision.speaker === 'unsure' ? '누군지 애매' : SPEAKER_LABEL[decision.speaker]} (${BY_LABEL[decision.by]})` : '해석 전에 다음 말이 시작됨',
    dbfs !== null && `${dbfs}dB`,
    gapMs !== null && `쉼 ${seconds(gapMs)}`,
  ].filter(Boolean).join(' · ')
}

function title({ mode, label, demo }: CapturedConversation): string {
  return [...new Set([MODE_LABEL[mode], label]), demo && '데모'].filter(Boolean).join(' · ')
}

function when({ startedAt }: CapturedConversation): string {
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
