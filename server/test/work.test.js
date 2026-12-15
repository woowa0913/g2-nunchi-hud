// 회사 모드 ctx(상대·자리·답변 유형·메모): 다른 모드와 예전 앱(ctx 없음) 프롬프트는 글자 하나 바뀌지 않는다
const test = require('node:test')
const assert = require('node:assert')
const { buildPrompt, buildFastPrompt, readInput } = require('../lib/nunchi')
const FIXTURE = require('./fixtures-prompts.json') // 회사 모드 개선 전(main 6ad64ab) 프롬프트

const base = { transcript: '이거 오늘까지 가능할까요?', history: [{ who: 'other', text: '안녕하세요' }, { who: 'me', text: '네 안녕하세요' }], hint: 'other', gapMs: 1200, shownReplies: ['네 알겠어요'] }
const ctx = { partner: 'boss', place: 'meeting', style: null, judge: true, notes: '금요일까지 보고서' }

test('다른 모드는 ctx를 보내도 무시하고 프롬프트가 예전과 같다', () => {
  for (const mode of ['LOVE', 'PARENT', 'BLIND_DATE', 'COUPLE']) {
    const input = readInput({ ...base, mode, ctx })
    assert.strictEqual(input.work, null)
    assert.strictEqual(buildPrompt(input), FIXTURE[mode].full, mode)
    assert.strictEqual(buildFastPrompt(input), FIXTURE[mode].fast, mode)
  }
})

test('ctx 없는 예전 앱의 회사 요청도 프롬프트가 예전과 같다', () => {
  const input = readInput({ ...base, mode: 'WORK' })
  assert.strictEqual(input.work, null)
  assert.strictEqual(buildPrompt(input), FIXTURE.WORK.full)
  assert.strictEqual(buildFastPrompt(input), FIXTURE.WORK.fast)
})

test('회사 기억은 7턴, 다른 모드는 6턴 창', () => {
  const history = Array.from({ length: 10 }, (_, i) => ({ who: 'other', text: `말 ${i}` }))
  const work = readInput({ mode: 'WORK', transcript: 'x', history })
  assert.deepStrictEqual(work.history.map(h => h.text), ['말 3', '말 4', '말 5', '말 6', '말 7', '말 8', '말 9'])
  assert.strictEqual(readInput({ mode: 'LOVE', transcript: 'x', history }).history.length, 6)
})

test('ctx는 정해진 값만 받는다', () => {
  const w = readInput({ mode: 'WORK', transcript: 'x', ctx: { partner: 'ceo', place: '1on1', style: 'bond', judge: 'yes', notes: 'a'.repeat(200) } }).work
  assert.deepStrictEqual({ ...w, notes: w.notes.length }, { partner: null, place: '1on1', style: 'bond', judge: false, notes: 60 })
})

test('회사 프롬프트: 유형 미확정이면 1·2·3번 유형을 나누고, 판단 턴에만 상대·자리 필드를 묻는다', () => {
  const judged = buildPrompt(readInput({ ...base, mode: 'WORK', ctx: { judge: true } }))
  assert.match(judged, /1번 일잘러.*2번 경청.*3번 관계 다지기/)
  assert.match(judged, /상대·자리를 아직 모른다/)
  assert.match(judged, /partner_sure/)
  const quiet = buildPrompt(readInput({ ...base, mode: 'WORK', ctx: { partner: 'boss', place: 'meeting', judge: false, notes: '금요일까지 보고서' } }))
  assert.doesNotMatch(quiet, /partner_sure/)
  assert.match(quiet, /상대 = 상사, 자리 = 회의/)
  assert.match(quiet, /금요일까지 보고서/)
  assert.doesNotMatch(quiet, /아직 모른다/)
})

test('회사 프롬프트: 유형이 확정되면 3개 모두 그 유형, 빠른 단계는 짧게', () => {
  const input = readInput({ ...base, mode: 'WORK', ctx: { style: 'listen' } })
  assert.match(buildPrompt(input), /"경청".*확정/)
  const fast = buildFastPrompt(input)
  assert.match(fast, /답 3개 모두 경청/)
  assert.doesNotMatch(fast, /partner_sure|memo/)
  // 빠른 단계에 더하는 글은 몇 줄뿐이다(속도)
  assert.ok(fast.length - FIXTURE.WORK.fast.length < 260, String(fast.length - FIXTURE.WORK.fast.length))
})
