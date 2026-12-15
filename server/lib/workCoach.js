// 회사 모드 전용 프롬프트 조각: 상대(누구)·자리(상황)·답변 유형(일잘러·경청·관계 다지기)·짧은 상태 메모.
// 앱이 ctx로 보낸 값만 쓰고(정해진 값 밖은 버림), 다른 모드 프롬프트에는 아무것도 더하지 않는다.
// 상대·자리 판단은 별도 왕복 없이 다듬는 단계(full) 응답의 필드로 받는다(ctx.judge가 켜진 턴만).

const PARTNERS = { boss: '상사', peer: '동료', junior: '후배', client: '고객' }
const PLACES = { meeting: '회의', '1on1': '1on1 면담', report: '보고', negotiation: '협상', chat: '잡담' }
const STYLES = {
  pro: { name: '일잘러', how: '결론·일정·담당을 분명히(누가 언제까지 무엇을)' },
  listen: { name: '경청', how: '맞장구·되묻기·요약으로 상대 말을 받아 줌' },
  bond: { name: '관계 다지기', how: '노고 인정·감사·부드러운 완충으로 관계를 지킴' },
}
const STYLE_ORDER = ['pro', 'listen', 'bond']
const PARTNER_TONE = {
  boss: '상사에게: 공손하게, 결론 먼저, 할 수 있는 것과 시점을 분명히',
  peer: '동료에게: 편하지만 예의 있는 존댓말, 같이 푸는 말',
  junior: '후배에게: 다정하되 분명하게, 도와주는 선배 말투(존댓말 유지)',
  client: '고객에게: 가장 격식 있게, 약속·확약은 신중히',
}
const PLACE_TONE = {
  meeting: '회의 자리: 여럿 앞이라 짧고 공적으로',
  '1on1': '1on1 자리: 속마음을 꺼낼 수 있게 열린 말',
  report: '보고 자리: 결론·근거·다음 단계 순서',
  negotiation: '협상 자리: 양보와 조건을 함께, 그 자리에서 바로 확약하지 않음',
  chat: '잡담 자리: 가볍고 편하게, 업무 얘기는 짧게',
}
const MAX_NOTES = 60

const pick = (v, table) => (typeof v === 'string' && Object.hasOwn(table, v) ? v : null)

/** 앱이 보낸 회사 대화 정보. 회사 모드가 아니거나 형식이 틀리면 null(예전 앱은 ctx가 없다) */
function readWorkCtx(mode, raw) {
  if (mode !== 'WORK' || !raw || typeof raw !== 'object') return null
  const notes = [...String(raw.notes ?? '').replace(/\s+/g, ' ').trim()].slice(0, MAX_NOTES).join('')
  return {
    partner: pick(raw.partner, PARTNERS),
    place: pick(raw.place, PLACES),
    style: pick(raw.style, STYLES),
    judge: raw.judge === true,
    notes,
  }
}

function styleLine(ctx, short) {
  if (ctx.style) {
    const s = STYLES[ctx.style]
    return short
      ? `답 3개 모두 ${s.name}(${s.how}) 유형, 결은 서로 다르게.`
      : `답변 유형은 "${s.name}"(${s.how})로 확정됐다. 답 3개 모두 이 유형으로 쓰되 결을 서로 다르게(예: 바로 답하기·확인 질문·다음 행동). 각 reply의 style은 "${ctx.style}".`
  }
  const list = STYLE_ORDER.map((k, i) => `${i + 1}번 ${STYLES[k].name}(${STYLES[k].how})`).join(', ')
  return short ? `답 3개 유형 순서: ${list}.` : `답 3개는 순서대로 유형이 다르다: ${list}. 각 reply에 style("pro"|"listen"|"bond")을 붙인다.`
}

/** 상대·자리를 모를 때: 무난한 답 + 답 3개의 격식을 달리해 착용자가 고르는 답으로 관계를 가늠하게 한다 */
function unknownLine(ctx) {
  const missing = [!ctx.partner && '상대', !ctx.place && '자리'].filter(Boolean)
  if (!missing.length) return ''
  return `${missing.join('·')}를 아직 모른다. 누구에게나 무난한 존댓말로 쓰고, 답 3개의 격식(높음·중간·편함)을 서로 다르게 해 착용자가 고르는 답으로 ${missing.join('·')}를 가늠할 수 있게 한다.`
}

function knownLine(ctx) {
  const who = ctx.partner ? `상대 = ${PARTNERS[ctx.partner]}` : '상대 = 모름'
  const where = ctx.place ? `자리 = ${PLACES[ctx.place]}` : '자리 = 모름'
  return `${who}, ${where}.`
}

/** 다듬는 단계(full) 프롬프트에 더할 줄. 회사 모드가 아니면 빈 배열 */
function workFullLines(ctx) {
  if (!ctx) return []
  return [
    `회사 대화 정보: ${knownLine(ctx)}`,
    ...[ctx.partner && PARTNER_TONE[ctx.partner], ctx.place && PLACE_TONE[ctx.place]].filter(Boolean).map(t => `- ${t}`),
    unknownLine(ctx),
    styleLine(ctx, false),
    '유형을 지키되 각 reply는 8~16자 한 문장(20자를 넘으면 안경에서 잘린다).',
    ctx.notes ? `앞에서 기억해 둔 핵심(창에서 밀려난 말 포함): ${JSON.stringify(ctx.notes)}. 이 약속·마감과 어긋나는 답을 쓰지 않는다.` : '',
    'memo: 상대 요청·마감·약속처럼 계속 기억할 핵심을 앞 핵심과 합쳐 40자 이내로(없으면 "").',
    ...(ctx.judge
      ? [
          'partner: 상대가 착용자에게 누구인지 "boss"(상사) | "peer"(동료) | "junior"(후배) | "client"(고객) 중 가장 그럴듯한 하나를 반드시 고른다("unknown"은 쓰지 않는다). 단서: 일을 맡기거나 마감·결론을 요구하고 평가하면 boss, "선배님" 호칭·허락 구하기·고민 털어놓기면 junior, "저희/그쪽"·가격·계약·납품 얘기면 client, 편한 하소연·잡담·같이 하자는 말이면 peer. 착용자가 고른 답의 격식도 근거. 이런 단서가 하나라도 분명하면 partner_sure=true, 짐작이면 false.',
          'place: 지금 자리 "meeting"(회의) | "1on1" | "report"(보고) | "negotiation"(협상) | "chat"(잡담) 중 가장 그럴듯한 하나를 반드시 고른다. 단서: 안건·회의 진행·여럿에게 하는 말이면 meeting, 결론·근거·승인을 묻는 보고면 report, 가격·조건·계약 줄다리기면 negotiation, 둘만의 고민·면담이면 1on1, 커피·일상·하소연이면 chat. 단서가 분명하면 place_sure=true, 짐작이면 false.',
        ]
      : []),
    `회사 추가 필드: replies 항목마다 "style", 객체에 "memo"${ctx.judge ? ', "partner", "partner_sure", "place", "place_sure"' : ''}.`,
  ].filter(Boolean)
}

/** 빠른 단계(fast) 프롬프트에 더할 줄: 필요한 만큼만(출력 토큰을 늘리지 않게 style 한 단어만 더 받는다) */
function workFastLines(ctx) {
  if (!ctx) return []
  const tone = [ctx.partner && PARTNER_TONE[ctx.partner], ctx.place && PLACE_TONE[ctx.place]].filter(Boolean).join(' / ')
  return [
    `${knownLine(ctx)}${tone ? ` ${tone}.` : ''}`,
    ctx.partner && ctx.place ? '' : '상대·자리를 모르면 무난한 존댓말, 답 3개의 격식을 서로 다르게.',
    styleLine(ctx, true),
    '각 reply는 8~16자.',
    ctx.notes ? `기억할 핵심: ${JSON.stringify(ctx.notes)}` : '',
    'replies 항목마다 "style"("pro"|"listen"|"bond")을 붙인다.',
  ].filter(Boolean)
}

module.exports = { readWorkCtx, workFullLines, workFastLines, PARTNERS, PLACES, STYLES }
