// 화자 구분: 순수 함수 + 컨트롤러 동작 + 화자 라벨 텍스트 코퍼스(정확도·혼동 0 확인)
import { describe, expect, it } from 'vitest'
import { UNSURE_NOTE, buildView, createController } from '../src/hud/controller'
import { classifyByLevel, DEFAULT_CALIB, decideSpeaker, expectedSpeaker, matchReply, normalizeForMatch, similarity, toDbfs, type SpeechMeta } from '../src/hud/speaker'
import { decodeByRule, type NuanceResult } from '../src/services/nuanceEngine'
import { runSpeakerCorpus, speakerStats } from './corpus/runSpeaker'
import { SPEAKER_DIALOGUES } from './corpus/speakerDialogues'

const meta = (dbfs: number, gapMs: number | null = 800): SpeechMeta => ({ dbfs, peakDbfs: dbfs + 12, gapMs })

describe('speaker 순수 함수', () => {
  it('정규화: 공백·문장부호 제거, 1번↔한번', () => {
    expect(normalizeForMatch('아, 네… 1번 생각해 볼게요!')).toBe('아네한번생각해볼게요')
  })
  it('유사도와 추천 일치(받아쓰기 띄어쓰기·끝 생략·덧붙임)', () => {
    const replies = ['천천히 생각해 보세요', '걸리는 점 있으실까요?', '다른 안도 준비해 볼게요']
    expect(similarity('천천히 생각해보세요', replies[0])).toBe(1)
    expect(matchReply('천천히 생각해보세요', replies)?.index).toBe(0)
    expect(matchReply('걸리는 점이 있으실까요', replies)?.index).toBe(1)
    expect(matchReply('네 다른 안도 준비해 볼게요 그럼', replies)?.index).toBe(2)
    expect(matchReply('다른 안도 준비', replies)?.index).toBe(2) // 앞부분만 읽어도 같은 줄
    expect(matchReply('다른 사람한테 물어볼게요', replies)).toBeNull()
    expect(matchReply('오늘 날씨 좋네요', replies)).toBeNull()
    expect(matchReply('네', replies)).toBeNull()
  })
  it('음량: 문턱 위 나, 아래 상대, 사이 애매, 정보 없음 null', () => {
    expect(classifyByLevel(meta(-25))).toBe('me')
    expect(classifyByLevel(meta(-45))).toBe('other')
    expect(classifyByLevel(meta(-36))).toBe('unsure')
    expect(classifyByLevel(undefined)).toBeNull()
    expect(toDbfs(32768)).toBe(0)
    expect(toDbfs(0)).toBe(-120)
  })

  it('해석이 끝나기 전에는 안경 판정, 음량 순으로 짐작하고 둘 다 없으면 상대 말로 본다', () => {
    const loud = meta(-25)
    expect(expectedSpeaker({ ...loud, glassesRole: 'other' }, DEFAULT_CALIB)).toBe('other')
    expect(expectedSpeaker({ ...loud, transcriptOnly: true }, DEFAULT_CALIB)).toBe('unsure')
    expect(expectedSpeaker(loud, DEFAULT_CALIB)).toBe('me')
    expect(expectedSpeaker(loud, null)).toBe('other')
    expect(expectedSpeaker(undefined, DEFAULT_CALIB)).toBe('other')
  })
  it('결정 순서: 추천 일치 > LLM > 음량 > 상대', () => {
    expect(decideSpeaker({ replyMatch: { index: 1 }, level: 'other', llm: 'other' })).toEqual({ speaker: 'me', by: 'reply', replyIndex: 1 })
    expect(decideSpeaker({ replyMatch: null, level: 'unsure', llm: 'other' })).toEqual({ speaker: 'other', by: 'llm' })
    expect(decideSpeaker({ replyMatch: null, level: null, llm: 'me' })).toEqual({ speaker: 'me', by: 'llm' })
    expect(decideSpeaker({ replyMatch: null, level: 'me', llm: 'unsure' })).toEqual({ speaker: 'unsure', by: 'llm' })
    // 음량은 분명히 나인데 LLM은 상대 → 애매(추천 안 바꿈)
    expect(decideSpeaker({ replyMatch: null, level: 'me', llm: 'other' })).toEqual({ speaker: 'unsure', by: 'conflict' })
    expect(decideSpeaker({ replyMatch: null, level: 'unsure' })).toEqual({ speaker: 'unsure', by: 'level' })
    expect(decideSpeaker({ replyMatch: null, level: null })).toEqual({ speaker: 'other', by: 'default' })
    // 대화 첫 줄은 LLM이 흐름 근거가 없어 분명한 음량을 따른다(애매한 음량이면 LLM)
    expect(decideSpeaker({ replyMatch: null, level: 'other', llm: 'me', firstTurn: true })).toEqual({ speaker: 'other', by: 'level' })
    expect(decideSpeaker({ replyMatch: null, level: 'unsure', llm: 'me', firstTurn: true })).toEqual({ speaker: 'me', by: 'llm' })
  })
})

describe('컨트롤러 화자 처리', () => {
  const ruleController = () => {
    const decodes: string[] = []
    const c = createController({ render: () => {}, decode: async (t, m) => (decodes.push(t), decodeByRule(t, m)) })
    return { c, decodes }
  }

  it('추천 답을 읽으면 내 말: 새 해석 없이 그 줄을 > 로 표시하고 가장 밝게', async () => {
    const { c, decodes } = ruleController()
    await c.submit('검토해 볼게요.', meta(-45))
    await c.submit('걸리는 점 있으실까요', meta(-27))
    expect(decodes).toEqual(['검토해 볼게요.'])
    expect(c.state.selected).toBe(1)
    const view = buildView(c.state)
    expect(view.bottom.split('\n')[1].startsWith('>2.')).toBe(true)
    expect(view.best).toBe(1)
    expect(view.heard).toBe('나: 걸리는 점 있으실까요')
    expect(c.state.history.map(h => h.who)).toEqual(['other', 'me'])
  })

  it('큰 소리(내 말)는 기록만, 애매하면 추천을 바꾸지 않고 알림', async () => {
    const { c } = ruleController()
    await c.submit('그건 좀 어려울 것 같아요.', meta(-44))
    const before = c.state.result
    await c.submit('그럼 금요일은 어떠세요?', meta(-26))
    expect(c.state.result).toBe(before)
    expect(c.state.utterance).toBe('그건 좀 어려울 것 같아요.')
    await c.submit('바빠서요.', meta(-36))
    expect(c.state.result).toBe(before)
    expect(buildView(c.state).top.startsWith(UNSURE_NOTE)).toBe(true)
    expect(buildView(c.state).heard).toBe('?: 바빠서요.')
    // 다음 상대 말은 새로 해석하고 알림·선택을 지운다
    await c.submit('솔직히 말해서 이건 아니에요.', meta(-46))
    expect(c.state.result?.ruleId).toBe('work-no-filter')
    expect(c.state.speakerNote).toBeNull()
  })

  it('LLM이 애매한 음량을 정하고, 음량과 엇갈리면 애매로 두며, 문맥·힌트·쉼을 넘긴다', async () => {
    const llm = (speaker: NuanceResult['speaker']): NuanceResult => ({ ...decodeByRule('x', 'WORK'), source: 'llm', ruleId: 'llm', speaker, signal: 'LLM 신호' })
    const calls: Array<{ hint: unknown; gap: unknown; ctx: string[] }> = []
    let next: NuanceResult['speaker'] = 'other'
    const c = createController({
      render: () => {},
      decode: async (t, m, ctx, extra) => (calls.push({ hint: extra?.hint, gap: extra?.gapMs, ctx: ctx.map(x => `${x.who}:${x.text}`) }), llm(next)),
    })
    await c.submit('첫 말', meta(-36, null)) // 음량은 애매, LLM은 상대
    expect(c.state.result?.signal).toBe('LLM 신호')
    next = 'me'
    await c.submit('둘째 말', meta(-36, 300)) // 음량 애매, LLM이 나 → 기록만
    expect(c.state.utterance).toBe('첫 말')
    expect(c.state.heardWho).toBe('me')
    expect(calls[1]).toEqual({ hint: 'unsure', gap: 300, ctx: ['other:첫 말'] })
    next = 'other'
    await c.submit('셋째 말', meta(-25, 4500)) // 음량은 분명히 나, LLM은 상대 → 애매, 추천 그대로
    expect(c.state.utterance).toBe('첫 말')
    expect(c.state.heardWho).toBe('unsure')
    expect(c.state.speakerNote).toBe(UNSURE_NOTE)
  })

  it('음량 정보가 없으면(맥·웹 받아쓰기, 직접 입력) 추천 일치가 아닌 말은 예전처럼 상대 말', async () => {
    const { c, decodes } = ruleController()
    await c.submit('괜찮아.')
    await c.submit('됐어.')
    expect(decodes).toHaveLength(2)
    expect(c.state.heardWho).toBe('other')
  })
})

describe('화자 라벨 텍스트 코퍼스(룰 엔진, LLM 없음)', () => {
  it('나↔상대를 서로 바꿔 판정한 문장이 없고, 추천 읽기는 모두 잡으며, 정확도 75% 이상', async () => {
    const modes = [...new Set(SPEAKER_DIALOGUES.map(d => d.mode))]
    const rows = (await Promise.all(modes.map(mode => runSpeakerCorpus(async (t, m) => decodeByRule(t, m), mode)))).flat()
    expect(rows).toHaveLength(SPEAKER_DIALOGUES.flatMap(d => d.turns).length)
    const wrong = rows.filter(r => r.got !== 'unsure' && r.got !== r.who)
    expect(wrong, JSON.stringify(wrong)).toEqual([])
    const reads = SPEAKER_DIALOGUES.flatMap(d => d.turns).filter(t => t.reads).map(t => t.text)
    expect(rows.filter(r => reads.includes(r.text)).every(r => r.got === 'me' && r.by === 'reply')).toBe(true)
    const st = speakerStats(rows)
    expect(st.right / st.n).toBeGreaterThanOrEqual(0.75)
    // 내 말로 본 문장은 새 해석을 내지 않는다
    expect(rows.filter(r => r.got !== 'other' && r.shown)).toEqual([])
  })
})
