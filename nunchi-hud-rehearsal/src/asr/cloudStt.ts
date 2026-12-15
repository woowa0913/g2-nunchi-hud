// ElevenLabs Scribe 받아쓰기(폰 안 Whisper보다 빠르고 정확). 키는 카메라 릴레이 서버에만 있다.
// 1) 실시간: 릴레이가 준 1회용 토큰으로 ElevenLabs WebSocket에 직접 붙어, 말하는 동안 소리를 흘려 보내고
//    말이 끝나면(앱의 쉼 판단) commit → 확정 글자를 받는다. 모델이 말하는 동안 이미 듣고 있어 말 끝 뒤 지연이 짧다.
// 2) 실시간이 막히면(토큰 실패·연결 끊김·시간 초과) 그 덩어리는 릴레이 일괄 받아쓰기(/api/nunchi-stt)로 보낸다.
// 3) 둘 다 실패하면 null → 부르는 쪽이 폰 안 Whisper로 받아쓴다.
// 소리는 말소리 덩어리(앞 0.3초 포함)만 보내고 조용한 구간은 보내지 않는다(요금·개인정보).

import { toBase64, type RelayStt, type SttToken } from '../services/relayStt'
import { firstText } from './firstText'

export interface CloudSttDeps {
  relay: Pick<RelayStt, 'token' | 'batch'>
  makeSocket?: (url: string) => WebSocket
  now?: () => number
}

export interface CloudStt {
  /** 미리 토큰을 받고 연결해 둔다(첫 문장 지연을 줄이려고). 실패해도 조용히 넘어간다 */
  warm(): void
  /** 말 시작: 연결이 없으면 연다. 연결되는 동안 들어온 소리는 모아 뒀다 보낸다 */
  begin(): void
  /** 말소리 100ms 프레임 */
  push(frame: Int16Array): void
  /** 말 끝: 확정 글자. null이면 실패 → Whisper로 */
  finish(pcm: Int16Array): Promise<string | null>
  /** 잡음으로 버린 덩어리: 서버 쪽 버퍼를 비우기만 하고 결과는 버린다 */
  discard(): void
  /** 말하는 도중의 글자(실시간만) */
  onPartial: (text: string) => void
  /** 마지막으로 글자를 준 경로(진단용) */
  readonly lastPath: 'realtime' | 'batch' | null
  close(): void
}

/** 실시간 확정을 이만큼 기다려도 안 오면 일괄 받아쓰기를 함께 띄운다(보통 확정은 0.2~0.6초) */
const HEDGE_MS = 1200
const COMMIT_WAIT_MS = 2500
/** 실시간이 실패하면 이 시간 동안은 일괄 경로만 쓴다 */
const REALTIME_COOLDOWN_MS = 60_000
/** 토큰은 15분 유효. 여유를 두고 12분 지나면 새로 받는다 */
const TOKEN_TTL_MS = 12 * 60_000
const SILENCE_100MS = new Int16Array(1600)

type Pending = { resolve: (t: string | null) => void; keep: boolean; timer: ReturnType<typeof setTimeout> }

export function createCloudStt(deps: CloudSttDeps): CloudStt {
  const makeSocket = deps.makeSocket ?? (url => new WebSocket(url))
  const now = deps.now ?? (() => Date.now())
  let ws: WebSocket | null = null
  let open = false
  let outbox: string[] = [] // 연결되기 전 소리
  const pending: Pending[] = []
  let token: SttToken | null = null
  let tokenReq: Promise<SttToken | null> | null = null
  let downUntil = 0
  let lastPath: CloudStt['lastPath'] = null
  let inSegment = false
  let connecting = false
  let attempt = 0 // close() 뒤에 온 토큰으로 연결을 열지 않으려고 센다
  let stalled = false // 바로 앞 확정이 시간 초과였는가

  function fetchToken(): Promise<SttToken | null> {
    if (token && now() - token.at < TOKEN_TTL_MS) return Promise.resolve(token)
    // 토큰이 가끔 늦게 온다(중계 첫 호출). 한 번은 바로 다시 받아 보고, 그래도 안 되면 1분간 일괄 받아쓰기
    tokenReq ??= deps.relay
      .token()
      .catch(() => deps.relay.token())
      .then(t => (token = t))
      .catch((e: unknown) => {
        console.warn('[stt] 토큰 실패:', e instanceof Error ? e.message : String(e))
        markDown()
        return null
      })
      .finally(() => (tokenReq = null))
    return tokenReq
  }

  function markDown() {
    downUntil = now() + REALTIME_COOLDOWN_MS
  }

  function settleAll(text: string | null) {
    for (const p of pending.splice(0)) {
      clearTimeout(p.timer)
      p.resolve(text)
    }
  }

  function drop(socket: WebSocket) {
    if (ws !== socket) return
    ws = null
    open = false
    outbox = []
    settleAll(null)
  }

  async function connect() {
    if (ws || connecting || now() < downUntil) return
    connecting = true
    const mine = ++attempt
    const t = await fetchToken()
    if (mine !== attempt) return
    connecting = false
    if (!t || ws || now() < downUntil) {
      if (!ws) outbox = []
      return
    }
    token = null // 1회용
    const q = new URLSearchParams({ ...t.params, token: t.token })
    let socket: WebSocket
    try {
      socket = makeSocket(`${t.url}?${q}`)
    } catch (e) {
      console.warn('[stt] 연결 실패:', e instanceof Error ? e.message : String(e))
      return markDown()
    }
    ws = socket
    socket.onopen = () => {
      if (ws !== socket) return
      open = true
      for (const m of outbox.splice(0)) socket.send(m)
    }
    socket.onmessage = ev => {
      if (ws !== socket) return // 버린 연결의 늦은 글자가 새 연결의 문장에 붙지 않게
      let m: { message_type?: string; text?: string; error?: string }
      try {
        m = JSON.parse(String(ev.data))
      } catch {
        return
      }
      const type = m.message_type ?? ''
      if (type === 'partial_transcript') {
        if (inSegment && m.text) api.onPartial(m.text)
      } else if (type === 'committed_transcript') {
        stalled = false
        const p = pending.shift()
        if (p) {
          clearTimeout(p.timer)
          p.resolve(p.keep ? (m.text ?? '') : null)
        }
      } else if (type.endsWith('error') || type.endsWith('exceeded') || type === 'rate_limited' || type === 'queue_overflow' || type === 'resource_exhausted' || type === 'invalid_request') {
        // 글자·키는 남기지 않는다. 종류만
        console.warn(`[stt] 실시간 오류: ${type}`)
        if (type !== 'insufficient_audio_activity') {
          if (type !== 'session_time_limit_exceeded') markDown() // 세션 시간 끝은 다음 말에 새로 연다
          socket.close()
          drop(socket)
        }
      }
    }
    socket.onerror = () => console.warn('[stt] 실시간 연결 오류')
    socket.onclose = (ev?: CloseEvent) => {
      // 우리가 닫은 옛 연결(close(), 모드 전환)은 무시한다. 예전에는 이때도 1분 쿨다운이 걸려 다음 모드가 통째로 일괄 받아쓰기였다
      if (ws !== socket) return
      // 닫힌 까닭(코드·서버 사유)만 남긴다. 받아쓴 글자는 남기지 않는다
      console.warn(`[stt] 실시간 연결 닫힘 ${open ? '(사용 중)' : '(열리기 전, 1분 일괄 받아쓰기)'} code=${ev?.code ?? '-'} ${String(ev?.reason ?? '').slice(0, 80)}`)
      if (!open) markDown() // 열리기 전에 닫힘 = 이 기기에서 막힘
      drop(socket)
    }
  }

  function send(frame: Int16Array, commit: boolean) {
    const msg = JSON.stringify({ message_type: 'input_audio_chunk', audio_base_64: toBase64(frame), commit, sample_rate: 16000 })
    if (open && ws) ws.send(msg)
    else if (ws || connecting) outbox.push(msg) // 토큰 받는 중·연결 중이면 모아 둔다
  }

  /** 확정이 늦으면 그 글자가 다음 문장에 붙을 수 있으므로 연결째 버린다. 다음 말에 새로 열고, 거듭되면 잠시 일괄만 쓴다 */
  function replaceStalled() {
    console.warn('[stt] 실시간 확정 시간 초과')
    if (stalled) markDown()
    stalled = !stalled
    const s = ws
    if (!s) return
    drop(s)
    s.close()
  }

  function commit(keep: boolean): Promise<string | null> {
    if (!ws) {
      outbox = [] // 이 문장은 일괄로 간다. 모아 둔 소리가 다음 문장에 섞이지 않게
      return Promise.resolve(null)
    }
    return new Promise(resolve => {
      const p: Pending = {
        keep,
        resolve,
        timer: setTimeout(replaceStalled, COMMIT_WAIT_MS),
      }
      pending.push(p)
      send(SILENCE_100MS, true)
    })
  }

  const api: CloudStt = {
    warm() {
      void connect()
    },
    begin() {
      inSegment = true
      void connect()
    },
    push(frame) {
      if (ws || connecting) send(frame, false)
    },
    async finish(pcm) {
      inSegment = false
      const rt = commit(true)
      // 실시간 확정이 HEDGE_MS 안에 안 오면 일괄 받아쓰기를 같이 띄우고 먼저 온 글자를 쓴다(확정 지연 2.5초+일괄 4초를 겹침)
      const early = await Promise.race([rt, new Promise<undefined>(r => setTimeout(r, HEDGE_MS))])
      if (typeof early === 'string') {
        lastPath = 'realtime'
        return early
      }
      const won = await firstText(rt, deps.relay.batch(pcm))
      if (won) lastPath = won.which === 0 ? 'realtime' : 'batch'
      return won?.text ?? null
    },
    discard() {
      inSegment = false
      void commit(false)
    },
    onPartial: () => {},
    get lastPath() {
      return lastPath
    },
    close() {
      attempt++
      connecting = false
      inSegment = false
      outbox = []
      const s = ws
      if (s) {
        drop(s)
        s.close()
      }
    },
  }
  return api
}
