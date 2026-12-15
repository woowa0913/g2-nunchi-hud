// 눈치코치 AI 해석 중계. 키는 이 서버 환경변수(OPENAI_API_KEY)에만 있고 앱(.ehpk)에는 없다.
// 앱이 프롬프트를 통째로 보내면 아무 질문이나 시킬 수 있는 공짜 중계가 되므로, 앱은 구조화된 값만 보내고
// 프롬프트는 여기서 만든다. 받아쓴 문장(발화 내용)은 로그에 남기지 않는다(상태 코드·길이만).
const { config } = require('./config')
const { jevFast, wantsJev } = require('./jevFast')
const { readWorkCtx, workFullLines, workFastLines } = require('./workCoach')

class NunchiError extends Error {
  constructor(status, message) { super(message); this.status = status }
}

const MAX_TEXT = 200
const MAX_TURNS = 6
// 회사 모드는 7턴 창(가장 오래된 1턴을 버리고 굴러간다). 창에서 밀려난 핵심은 ctx.notes로 따로 온다
const maxTurns = mode => (mode === 'WORK' ? 7 : MAX_TURNS)
const SPEAKERS = ['me', 'other', 'unsure']
const MAX_LINE = 20

const kstDay = now => new Date(now + 9 * 3600 * 1000).toISOString().slice(0, 10)

async function takeNunchiQuota(store, now = Date.now()) {
  const perMin = await store.incr(`nunchi:ai:m:${Math.floor(now / 60000)}`, 120)
  if (perMin > config.nunchi.perMinute) throw new NunchiError(429, '요청이 몰렸어요. 1분 뒤 다시 말해 주세요.')
  const perDay = await store.incr(`nunchi:ai:d:${kstDay(now)}`, 2 * 86400)
  if (perDay > config.nunchi.perDay) throw new NunchiError(429, '오늘 AI 해석 한도를 다 썼어요. 룰로 해석할게요.')
}

const oneLine = (v, max = MAX_TEXT) => [...String(v ?? '').replace(/\s+/g, ' ').trim()].slice(0, max).join('')

/** 앱이 보낸 값을 검사해 정해진 모양으로만 받는다. 틀리면 400 */
function readInput(b) {
  const mode = typeof b.mode === 'string' && Object.hasOwn(SCENES, b.mode) ? b.mode : null
  const transcript = oneLine(b.transcript)
  if (!mode || !transcript) throw new NunchiError(400, 'mode와 transcript가 필요해요')
  const history = (Array.isArray(b.history) ? b.history : [])
    .slice(-maxTurns(mode))
    .map(h => ({ who: SPEAKERS.includes(h?.who) ? h.who : 'unsure', text: oneLine(h?.text) }))
    .filter(h => h.text)
  const hint = SPEAKERS.includes(b.hint) ? b.hint : null
  const gapMs = Number.isFinite(Number(b.gapMs)) && b.gapMs !== null ? Math.max(0, Math.min(600000, Math.round(Number(b.gapMs)))) : null
  // 직전에 안경에 보여 준 추천 답(착용자가 읽거나 비슷하게 말할 수 있는 문장)
  const shown = (Array.isArray(b.shownReplies) ? b.shownReplies : []).slice(0, 3).map(r => oneLine(r, 40)).filter(Boolean)
  // 2단계: fast(작은 모델·짧은 프롬프트로 먼저 띄움) → full(문맥 반영 다듬은 답). 예전 앱(1.2.0)은 stage가 없어 full
  const stage = b.stage === 'fast' ? 'fast' : 'full'
  // 모델 실측용: 미리보기 배포에서만, 허용 목록 안에서만 바꿀 수 있다(운영에서는 무시)
  const model = config.nunchi.allowModelOverride && config.nunchi.modelChoices.includes(b.model) ? b.model : null
  // 회사 모드: 상대·자리·답변 유형·상태 메모(다른 모드·예전 앱은 null)
  const work = readWorkCtx(mode, b.ctx)
  // 빠른 단계 엔진 비교용(lib/jevFast.js). 없으면 설정 기본값
  const engine = b.engine === 'jev' || b.engine === 'openai' ? b.engine : null
  return { mode, transcript, history, hint, gapMs, shown, stage, model, work, engine }
}

const WHO = { me: '나(착용자)', other: '상대', unsure: '누군지 모름' }

// 모드별 장면·신호 예시·답 말투. 육아: 상대 = 아이, 착용자 = 부모. 아이 말·행동에서 속마음을 읽고 부모가 할 말을 고른다
const SCENES = {
  WORK: {
    scene: '직장·업무 대화',
    examples: '완곡한 거절, 반어법, 인사치레, 대화 마무리 신호, 맥 못 짚음, 혼자 떠듦, 필터 없음',
    tone: '정중한 업무 말투(존댓말)',
    fastTone: '정중한 존댓말',
    gain: '상대의 호감',
  },
  LOVE: {
    scene: '소개팅·썸·연인 사이의 대화',
    examples: '친구 선 긋기, 어장 관리, 질투, 정답 있는 질문, 아무거나 함정, 괜찮지 않음, 바쁨 핑계, 기약 없는 약속, 관심 신호',
    tone: '다정하고 설레는 말투. 부담스럽거나 느끼하지 않게. 상대가 존댓말이면 존댓말, 반말이면 부드러운 반말',
    fastTone: '다정한 말투(상대 말투에 맞춤)',
    gain: '상대의 호감',
  },
  PARENT: {
    scene: '부모와 아이(유아~초등)의 대화. 상대는 아이, 안경 착용자는 부모',
    examples: '떼쓰기, 아쉬움, 회피, 관심 끌기, 서운함, 억울함, 불안, 비교, 허락 구하기, 자랑',
    tone: '아이 눈높이의 다정하고 짧은 반말. 먼저 마음을 읽어 주고("~하고 싶었구나") 놀이나 고를 수 있는 선택으로 이어 준다. 훈계·협박·비교 없이',
    fastTone: '아이 눈높이의 다정한 반말, 공감 먼저',
    gain: '아이 마음이 열리는 정도',
  },
  // 앱 main의 소개팅 모드(BLIND_DATE, 연애 하위 메뉴)와 같은 장면
  BLIND_DATE: {
    scene: '처음 만난 소개팅 자리의 대화',
    examples: '애프터 신호, 예의상 칭찬, 자리 마무리 신호, 기약 없는 약속, 떠보는 질문, 관심 신호',
    tone: '처음 만난 사이의 예의 바른 존댓말. 가볍고 편안하게, 부담스럽거나 느끼하지 않게',
    fastTone: '예의 바른 존댓말, 가볍게',
    gain: '상대의 호감',
  },
  // 앱 main의 연인 모드(COUPLE, 연애 하위 메뉴): 1년 넘게 사귄 사이
  COUPLE: {
    scene: '1년 넘게 사귀어 서로를 잘 아는 연인 사이의 대화(익숙함에서 온 무심함, 쌓인 서운함, 확인받고 싶은 마음. 평범한 말을 싸움 신호로 과하게 읽지 않음)',
    examples: '괜찮지 않음, 아무거나 함정, 정답 있는 질문, 기념일 확인, 애정 확인 요청, 연락 서운함, 질투, 비교로 돌려 말하기, 진지한 대화 신호, 미래 확인 질문, 위로 요청, 사과 검증, 반어법, 애정 표현',
    // PR #12와 같은 기준: 화난 상대에게 답 3개가 다 "미안해"가 되지 않게
    tone: '오래 사귄 연인답게 편하고 다정한 반말(상대가 존댓말을 쓸 때만 존댓말). 사과는 3개 중 많아야 1개, 이미 사과했으면 다시 하지 않는다. 이유 짚기·지금 할 행동·더 듣기를 섞고, 장난이나 되묻기로 넘기지 않는다. 14자 이내 한 문장',
    fastTone: '편한 반말, 사과는 많아야 1개, 이유 짚기·행동·더 듣기를 섞음',
    gain: '상대의 서운함이 풀리는 정도',
  },
}

function buildPrompt({ mode, transcript, history, hint, gapMs, shown = [], work = null }) {
  const { scene, examples, tone, gain } = SCENES[mode]
  // 음량 힌트를 약하게 쓰면 모델이 큰 소리 착용자 말을 상대로 뒤집었다(G2 Simulator, 2026-12-15). 강한 근거로 준다.
  const levelHint = hint ? `마이크 음량으로 본 잠정 화자: ${WHO[hint]}. 착용자 입이 마이크에 가까워 착용자 말이 훨씬 크게 들리므로 강한 근거다. 대화 흐름이 분명히 반대일 때만 뒤집고, 헷갈리면 "unsure".` : '마이크 음량 정보는 없다.'
  return [
    `당신은 ${scene}에서 상대가 한 말의 속뜻을 읽어 주는 눈치 코치입니다. 듣는 사람(안경 착용자)이 바로 소리 내어 말할 답을 골라 줍니다.`,
    '마이크에는 착용자 자신의 말도 들어옵니다. 먼저 마지막 말을 누가 했는지 정하고, 설명 없이 JSON 객체 하나만 출력하세요.',
    '0) speaker_why: 마지막 말을 누가 했는지 근거를 20자 이내로 먼저 적습니다. 착용자는 보통 안경에 보여 준 추천 답을 읽거나 비슷하게 말하고, 상대의 질문·요청에 대답합니다. 상대는 착용자의 말에 반응하거나 자기 사정을 말합니다.',
    `   speaker: "other"(상대), "me"(착용자), "unsure"(판단 어려움) 중 하나. 대화 흐름과 쉼 길이, 음량 힌트를 함께 봅니다. 확신이 없으면 "unsure".`,
    '1) want: 상대가 지금 바라는 것을 한 문장으로. 앞 대화 흐름에서 읽습니다.',
    `2) signal: 신호 종류. 말 그대로가 진심이면 숨은 뜻을 지어내지 말고 "진심 어린 호감"처럼 있는 그대로 적습니다. 참고 예시(${examples})는 들어맞을 때만 씁니다.`,
    '3) intent: 속뜻을 16자 이내의 완결된 짧은 말로.',
    `4) replies: 서로 다른 답 3개. 상대의 마지막 말에 바로 이어 할 수 있는 대답. 상대 말을 그대로 되풀이하지 않는다. 대화에 없는 장소·물건·사람·약속을 지어내지 않습니다. 비난·비꼼·훈계 없이 ${tone}로.`,
    `5) likability: 그 답에 ${gain}가 몇 퍼센트포인트 오르내릴지 -30~30 정수. 3개 값은 서로 다르게. why: 그 답을 권하는 이유를 12자 이내로.`,
    '6) emotions: 상대의 감정 분포. 정수, 합 100.',
    `signal, intent, reply text는 한국어, 공백 포함 ${MAX_LINE}자를 넘지 않는 8~16자 한 문장.`,
    'speaker가 "me"나 "unsure"여도 나머지 필드는 직전 상대 말 기준으로 채웁니다.',
    ...workFullLines(work),
    '출력 형식: {"speaker_why":"...","speaker":"other","want":"...","signal":"...","intent":"...","replies":[{"text":"...","likability":10,"why":"..."},{"text":"...","likability":5,"why":"..."},{"text":"...","likability":15,"why":"..."}],"emotions":{"긍정":0,"부정":0,"호감":0,"비호감":0,"궁금":0,"확신":0,"적개심":0,"질의":0}}',
    history.length
      ? `앞 대화(오래된 것부터, 화자는 앱이 잠정으로 붙인 것): ${JSON.stringify(history.map(h => `${WHO[h.who]}: ${h.text}`))}`
      : '앞 대화는 없습니다. 모르는 상황을 지어내지 않습니다.',
    shown.length ? `직전에 착용자 안경에 보여 준 추천 답: ${JSON.stringify(shown)}. replies는 이것과 같거나 거의 같은 문장을 다시 쓰지 않고, 이번 말에 맞춰 새로 만든다.` : '직전에 보여 준 추천 답은 없다.',
    levelHint,
    gapMs === null ? '앞 말과의 쉼: 모름.' : `앞 말과의 쉼: ${(gapMs / 1000).toFixed(1)}초 (짧으면 같은 사람이 이어 말했을 가능성이 크다).`,
    `마지막 말: ${JSON.stringify(transcript)}`,
  ].join('\n')
}

/** 1단계 빠른 프롬프트: 생각 과정(speaker_why·want) 없이 바로 답한다. 출력 토큰이 적어 빠르다 */
function buildFastPrompt({ mode, transcript, history, hint, gapMs, shown = [], work = null }) {
  const { scene, fastTone: tone } = SCENES[mode]
  return [
    `${scene}에서 마지막 말의 속뜻과 착용자가 바로 말할 답 3개를 JSON 하나로만 답하세요.`,
    `speaker: 마지막 말을 한 사람. "other"(상대) | "me"(안경 착용자, 보통 보여 준 추천 답을 읽음) | "unsure".`,
    `signal(신호 종류), intent(속뜻), replies[].text(${tone}, 상대 말을 그대로 되풀이하지 않음, 대화에 없는 사실을 지어내지 않음)는 한국어 8~16자. 말 그대로가 진심이면 그대로 적는다.`,
    // 첫 화면을 빨리 띄우려고 이유(why)·감정 분포는 다듬은 답(full)에만 맡긴다(출력 토큰을 줄인다)
    'replies 3개는 서로 다르게, likability는 -30~30 정수(서로 다름).',
    ...workFastLines(work),
    '형식: {"speaker":"other","signal":"...","intent":"...","replies":[{"text":"...","likability":10},{"text":"...","likability":5},{"text":"...","likability":-5}]}',
    history.length ? `앞 대화: ${JSON.stringify(history.map(h => `${WHO[h.who]}: ${h.text}`))}` : '앞 대화 없음.',
    shown.length ? `직전 추천 답(다시 쓰지 말 것): ${JSON.stringify(shown)}` : '',
    hint ? `음량 힌트: ${WHO[hint]}(강한 근거).` : '',
    gapMs === null ? '' : `앞 말과 쉼 ${(gapMs / 1000).toFixed(1)}초.`,
    `마지막 말: ${JSON.stringify(transcript)}`,
  ].filter(Boolean).join('\n')
}

const norm = t => String(t ?? '').replace(/[\s.,!?~…·'"]/g, '')
/** 새 추천 답 중 직전에 보여 준 답과 똑같은 것의 수 */
function repeatedCount(result, shown) {
  const prev = new Set(shown.map(norm))
  const list = Array.isArray(result?.replies) ? result.replies : []
  return list.filter(r => prev.has(norm(typeof r === 'string' ? r : r?.text))).length
}

const MOCK = { speaker: 'other', want: '확인', signal: '테스트 응답', intent: 'MOCK 모드예요', replies: [{ text: '네, 알겠어요', likability: 5 }, { text: '조금 더 말해 주세요', likability: 10 }, { text: '고마워요', likability: 15 }], emotions: { 확신: 100 } }

/** OpenAI 호환 chat/completions를 불러 모델이 낸 JSON 객체를 그대로 돌려준다(검증·자르기는 앱이 한다). */
async function callModel(input, temperature) {
  const fast = input.stage === 'fast'
  const model = input.model || (fast ? config.nunchi.fastModel : config.nunchi.model)
  let res
  try {
    res = await fetch(config.openaiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.openaiKey}` },
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: fast ? buildFastPrompt(input) : buildPrompt(input) }],
        // gpt-5 계열은 max_tokens·temperature 대신 max_completion_tokens와 생각 깊이(reasoning_effort)를 받는다
        ...(/^gpt-5/.test(model)
          ? { max_completion_tokens: fast ? 600 : 1200, reasoning_effort: config.nunchi.reasoningEffort }
          : { max_tokens: fast ? 260 : input.work ? 520 : 400, temperature }),
        response_format: { type: 'json_object' },
      }),
      signal: AbortSignal.timeout(fast ? config.nunchi.fastTimeoutMs : config.nunchi.timeoutMs),
    })
  } catch (e) {
    console.error('[nunchi] fetch failed', input.stage, e instanceof Error ? e.name : '')
    throw new NunchiError(504, 'AI 응답이 늦어요')
  }
  if (!res.ok) {
    console.error('[nunchi] HTTP', res.status, input.stage) // 응답 본문엔 프롬프트 일부가 섞일 수 있어 남기지 않는다
    throw new NunchiError(502, `AI 요청 실패 (${res.status})`)
  }
  const json = await res.json().catch(() => null)
  const text = String(json?.choices?.[0]?.message?.content || '')
  try {
    return { model, result: JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)) }
  } catch {
    throw new NunchiError(502, 'AI 응답 형식이 달라요')
  }
}

async function decode(input) {
  if (config.mock) return { model: 'mock', result: MOCK }
  if (wantsJev(input)) {
    const result = await jevFast(input)
    if (result) return { model: 'jev-latest', result }
  }
  const first = await callModel(input, 0.2)
  // 같은 답 반복 금지: 다듬은 답(full)이 직전 추천과 2개 이상 똑같으면 한 번 더 만든다(온도를 올려)
  if (input.stage === 'full' && repeatedCount(first.result, input.shown) >= 2) {
    try {
      return await callModel(input, 0.8)
    } catch {
      return first
    }
  }
  return first
}

/** POST /api/nunchi */
async function nunchiRoute(store, body) {
  if (JSON.stringify(body ?? {}).length > config.nunchi.maxBodyChars) return [413, { error: '요청이 너무 커요' }]
  try {
    const input = readInput(body ?? {})
    // 한도 확인(Redis 왕복)을 모델 호출과 겹쳐 지연을 줄인다. 한도 초과면 결과는 버린다
    const decoding = decode(input)
    decoding.catch(() => {})
    await takeNunchiQuota(store)
    const { model, result } = await decoding
    return [200, { ok: true, stage: input.stage, model, result }]
  } catch (e) {
    if (e instanceof NunchiError) return [e.status, { error: e.message }]
    throw e
  }
}

module.exports = { takeNunchiQuota, nunchiRoute, buildPrompt, buildFastPrompt, readInput, repeatedCount, NunchiError }
