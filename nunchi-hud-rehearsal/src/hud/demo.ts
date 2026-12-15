// 데모 모드: 맥 스피커가 상대(유나)와 나(민수)를 번갈아 읽고, 안경 마이크가 실제로 받아써 해석하게 한다.
// 내 대사는 대본 대신 그 순간 안경에 뜬 가장 좋은 추천 답을 읽는다(추천 → 내가 고름 → 상대 반응 흐름을 보여 줌).
// 추천이 없으면(받아쓰기·해석 실패) 대본의 내 대사를 읽는다. 맥 음성은 G2 Simulator 개발 서버의 /__g2sim/say.
import { bestReplyIndex, type HudState } from './controller'
import type { Mode } from '../services/nuanceEngine'

export interface DemoLine {
  other: string
  /** 추천이 없을 때 읽을 내 대사 */
  me: string
}

export const DEMO_SCRIPTS: Record<Mode, DemoLine[][]> = {
  PARENT: [],
  BLIND_DATE: [],
  COUPLE: [
    [
      { other: '어제 왜 연락이 없었어?', me: '걱정했지, 미안해.' },
      { other: '아니야, 괜찮아. 신경 쓰지 마.', me: '내가 서운하게 했지?' },
      { other: '요즘 좀 변한 것 같아.', me: '내가 요즘 무심했지, 미안.' },
    ],
    [
      { other: '오늘 무슨 날인지 알아?', me: '당연히 알지, 우리 날이잖아.' },
      { other: '저녁은 아무거나 먹자. 네 마음대로 해.', me: '네가 좋아하는 걸로 하자.' },
      { other: '오늘 회사에서 진짜 힘들었어.', me: '오늘 많이 힘들었구나.' },
    ],
  ],
  WORK: [
    [
      { other: '이번 기획안은 한번 검토해 볼게요.', me: '네, 천천히 보셔도 돼요.' },
      { other: '근데 솔직히 말해서 예산이 좀 커 보여요.', me: '줄일 수 있는 부분을 찾아볼게요.' },
      { other: '바쁘실 텐데 오늘은 이만 들어가 보세요.', me: '오늘 시간 감사했어요.' },
    ],
    [
      { other: '와, 보고서 참 잘했네요. 대단하시네요.', me: '제가 놓친 게 있었나요?' },
      { other: '아니 그게 아니라 숫자가 틀렸잖아요.', me: '바로 고쳐서 다시 드릴게요.' },
      { other: '다음에 밥 한번 먹어요.', me: '좋죠, 연락드릴게요.' },
    ],
  ],
  LOVE: [
    [
      { other: '오늘 즐거웠어요. 다음에 또 봐요.', me: '저도 즐거웠어요.' },
      { other: '요즘 일이 많아서 좀 바빠요.', me: '여유 될 때 연락 줘요.' },
      { other: '주말에 뭐 해요?', me: '아직 계획 없어요.' },
    ],
    [
      { other: '나 뭐 달라진 거 없어?', me: '머리 바꿨네, 잘 어울려.' },
      { other: '괜찮아, 신경 쓰지 마.', me: '내가 서운하게 했지?' },
      { other: '아무거나 좋아. 네 마음대로 해.', me: '파스타 어때?' },
    ],
  ],
}

export interface DemoDeps {
  say: (role: 'me' | 'other', text: string) => Promise<boolean>
  state: () => HudState
  /** 진행 안내(폰 상태줄·로그) */
  note: (text: string) => void
  sleep?: (ms: number) => Promise<void>
  /** 받아쓰기·해석을 기다리는 최대 시간 */
  waitMs?: number
}

const defaultSleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms))

/** G2 Simulator 개발 서버로 띄웠는지(맥 음성을 쓸 수 있는지) */
export async function demoVoiceAvailable(fetchImpl: typeof fetch = fetch): Promise<boolean> {
  try {
    const res = await fetchImpl('/__g2sim/say', { cache: 'no-store' })
    if (!res.ok || !(res.headers.get('content-type') ?? '').includes('json')) return false
    return Boolean(((await res.json()) as { ok?: boolean }).ok)
  } catch {
    return false
  }
}

export async function macSay(role: 'me' | 'other', text: string): Promise<boolean> {
  try {
    const res = await fetch('/__g2sim/say', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ role, text }) })
    return res.ok
  } catch {
    return false
  }
}

export function createDemo(deps: DemoDeps) {
  const sleep = deps.sleep ?? defaultSleep
  const waitMs = deps.waitMs ?? 20000
  let run = 0
  let active = false
  let scriptIndex: Record<Mode, number> = { WORK: -1, LOVE: -1, PARENT: -1, BLIND_DATE: -1, COUPLE: -1 }

  /** 들은 말(heardText)이 바뀔 때까지 기다린다. 받아쓰기 → 화자 판정·해석이 끝나면 바뀐다 */
  async function heardChange(before: string, mine: number): Promise<boolean> {
    const end = Date.now() + waitMs
    while (Date.now() < end) {
      if (mine !== run) return false
      if ((deps.state().heardText ?? '') !== before) return true
      await sleep(250)
    }
    return false
  }

  return {
    get running() {
      return active
    },
    /** 모드에 맞는 대본을 차례로 하나 골라 처음부터 읽는다. 이미 돌고 있으면 멈추고 새로 시작 */
    async start(mode: Mode) {
      if (!DEMO_SCRIPTS[mode].length) return
      const mine = ++run
      active = true
      const scripts = DEMO_SCRIPTS[mode]
      scriptIndex = { ...scriptIndex, [mode]: (scriptIndex[mode] + 1) % scripts.length }
      const script = scripts[scriptIndex[mode]]
      deps.note(`데모 대화 ${scriptIndex[mode] + 1}/${scripts.length} 시작 · 맥 스피커`)
      for (const [i, line] of script.entries()) {
        if (mine !== run) return
        let before = deps.state().heardText ?? ''
        if (!(await deps.say('other', line.other))) return fail(mine)
        const heardOther = await heardChange(before, mine)
        if (mine !== run) return
        await sleep(800)
        const st = deps.state()
        const best = st.result ? bestReplyIndex(st.result.likability) : -1
        const reply = heardOther && st.result && best >= 0 ? st.result.replies[best] : line.me
        before = deps.state().heardText ?? ''
        if (!(await deps.say('me', reply))) return fail(mine)
        await heardChange(before, mine)
        deps.note(`데모 ${i + 1}/${script.length}줄`)
        await sleep(1200)
      }
      if (mine === run) {
        active = false
        deps.note('데모 끝 · 탭: 다음 대화')
      }
    },
    stop() {
      run++
      active = false
      void fetch('/__g2sim/say', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"stop":true}' }).catch(() => {})
    },
  }

  function fail(mine: number) {
    if (mine !== run) return
    active = false
    deps.note('맥 G2 Simulator 연결 필요 (데모 음성을 못 틀었어요)')
  }
}
