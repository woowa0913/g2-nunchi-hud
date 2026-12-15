import { afterEach, describe, expect, it, vi } from 'vitest'
import { failedCriteria, unjudgedTurns } from '../replay/conversation'
import { sampleConversations } from '../replay/sampleConversations'
import { createSampleSource } from '../replay/sampleSource'
import { findings, repliesOf, usedReplies } from '../replay/summary'
import { REPLY_CRITERIA } from '../scripts/evaluation/judge'
import { entries } from '../src/hud/modes'
import { MAX_LINE, MODE_LABEL, PROMPT_PROFILE, type Mode } from '../src/services/nuanceEngine'

const now = new Date('2000-01-31T12:00:00Z')

describe('예시 대화', () => {
  it('대화마다 이름이 달라 서로 덮어쓰지 않는다', () => {
    const ids = sampleConversations(now).map(({ id }) => id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('앱에 있는 모드와 항목을 빠짐없이 쓰고, 안경에 들어가는 길이만 보여 준다', async () => {
    const conversations = await createSampleSource(now).list()
    expect(new Set(conversations.map(({ mode }) => mode))).toEqual(new Set(Object.keys(MODE_LABEL) as Mode[]))
    const menu = entries().map(({ mode, label }) => `${mode} ${label}`)
    for (const { mode, label } of conversations) expect(menu).toContain(`${mode} ${label}`)
    const lines = conversations.flatMap(({ turns }) => turns.flatMap(({ answers }) => answers.flatMap(({ result }) => [result.signal, result.intent, ...repliesOf(result)])))
    expect(lines.filter(line => line.length > MAX_LINE)).toEqual([])
  })

  it('화면이 다루는 상태를 모두 담는다', async () => {
    const conversations = await createSampleSource(now).list()
    const turns = conversations.flatMap(conversation => conversation.turns)
    const answers = turns.flatMap(turn => turn.answers)
    expect(turns.some(turn => turn.decision === null)).toBe(true)
    expect(turns.some(turn => turn.decision?.speaker === 'unsure')).toBe(true)
    expect(answers.some(answer => answer.result.aiFailed)).toBe(true)
    expect(turns.some(turn => turn.answers.length > 1 && turn.answers[0].shownMs !== null && turn.answers[1].shownMs === null)).toBe(true)
    const all = findings(conversations)
    expect(new Set(all.map(({ right }) => right))).toEqual(new Set([true, false, undefined]))
    expect(new Set(all.map(({ criterion }) => criterion))).toEqual(new Set(['meaning', 'restraint', ...REPLY_CRITERIA]))
    const waiting = conversations.filter(conversation => unjudgedTurns(conversation).length)
    expect(new Set(waiting.map(({ mode }) => PROMPT_PROFILE[mode] === null))).toEqual(new Set([true, false]))
  })

  it('추천을 읽은 말은 그때 떠 있던 추천과 글자가 같다', async () => {
    for (const { turns } of await createSampleSource(now).list()) {
      const spoken = turns.filter(turn => turn.decision?.by === 'reply').map(turn => turn.text)
      const shown = [...usedReplies(turns)].map(([i, reply]) => repliesOf(turns[i].answers.filter(answer => answer.shownMs !== null).at(-1)!.result)[reply])
      expect(shown).toEqual(spoken)
    }
  })
})

describe('예시 저장소', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('서버를 부르지 않고 채점·확인·지우기를 기억하며, 다시 열면 처음으로 돌아간다', async () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    const source = createSampleSource(now)
    const find = async (id: string) => (await source.list()).find(conversation => conversation.id === id)
    const { id } = (await source.list()).find(conversation => PROMPT_PROFILE[conversation.mode] && unjudgedTurns(conversation).length)!
    for (const { index } of unjudgedTurns((await find(id))!)) await source.judge(id, index)
    expect(unjudgedTurns((await find(id))!)).toEqual([])
    const flagged = (await find(id))!.turns.find(turn => turn.judgment && failedCriteria(turn.judgment).length)!
    const [criterion] = failedCriteria(flagged.judgment!)
    await source.review(id, flagged.index, { criterion, right: false })
    expect((await find(id))!.turns[flagged.index].reviews).toEqual({ [criterion]: false })
    await source.remove(id)
    expect(await find(id)).toBeUndefined()
    expect((await createSampleSource(now).list()).some(conversation => conversation.id === id && unjudgedTurns(conversation).length)).toBe(true)
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})
