// 마이크 진단. 실기기에서 받아쓰기가 안 될 때 어느 단계에서 멈췄는지 안경·폰 화면에 그대로 보여 준다.
// 단계: 마이크 열기 → 소리(PCM) 수신 → 말 덩어리 → 음성 모델 로드 → 받아쓰기 결과/오류.
// 원음·받아쓴 글자는 담지 않는다(크기·횟수·시간·오류 문장만).
// 마이크 오류(error)와 모델 오류(modelError)를 따로 둔다: 모델이 실패해 마이크를 닫아도 마이크가 소리를 받았는지는 남아야 해서.
export type DiagSource = 'glasses' | 'phone' | 'web' | 'mac'

/** 첫 PCM 묶음의 집계값(원음 아님). source는 SDK가 붙인 출처(없으면 null) */
export interface FirstPcm {
  source: string | null
  bytes: number
  rms: number
  afterMs: number
}

export interface MicDiag {
  source: DiagSource | null
  open: 'off' | 'opening' | 'on' | 'fail'
  chunks: number
  bytes: number
  lastRms: number
  peakRms: number
  segments: number
  /** 마지막 말 덩어리의 말소리 음량(dBFS, 정규화 전). 화자 구분 문턱을 실기기에서 정하는 데 쓴다 */
  lastDb: number | null
  /** 화자 판정 횟수(나/상대/애매)와 마지막 판정 */
  speakers: { me: number; other: number; unsure: number }
  lastSpeaker: 'me' | 'other' | 'unsure' | null
  model: 'idle' | 'loading' | 'ready' | 'fail'
  modelStartedAt: number | null
  modelMs: number | null
  asrOk: number
  asrEmpty: number
  asrMs: number | null
  error: string | null
  /** audioControl(true) 반환값: true/false/'timeout'/'throw' */
  openResult: boolean | 'timeout' | 'throw' | null
  openedAt: number | null
  firstPcm: FirstPcm | null
  modelError: string | null
  /** 마이크를 닫은 이유. 'model'이면 모델 실패로 닫힌 것(마이크 고장 아님) */
  closedBy: 'user' | 'model' | null
}

export const emptyDiag = (): MicDiag => ({
  source: null, open: 'off', chunks: 0, bytes: 0, lastRms: 0, peakRms: 0, segments: 0,
  lastDb: null, speakers: { me: 0, other: 0, unsure: 0 }, lastSpeaker: null,
  model: 'idle', modelStartedAt: null, modelMs: null, asrOk: 0, asrEmpty: 0, asrMs: null, error: null,
  openResult: null, openedAt: null, firstPcm: null, modelError: null, closedBy: null,
})

const SOURCE_LABEL: Record<DiagSource, string> = { glasses: '안경', phone: '폰', web: '웹', mac: '맥' }
/** 웹 음성(브라우저·G2 Simulator 맥 받아쓰기): 소리·말 덩어리·모델 단계가 없다 */
const isSpeechApi = (d: MicDiag) => d.source === 'web' || d.source === 'mac'

const kb = (bytes: number) => (bytes < 1024 ? `${bytes}B` : `${Math.round(bytes / 1024)}K`)
const sec = (ms: number) => `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)}s`

/** 모델 로드 칸. 로딩 중이면 지금까지 걸린 시간을 보여 줘서 멈춤과 느림을 구분한다. */
function modelCell(d: MicDiag, now: number): string {
  if (d.model === 'ready') return `O${d.modelMs !== null ? sec(d.modelMs) : ''}`
  if (d.model === 'fail') return 'X'
  if (d.model === 'loading') return `${d.modelStartedAt !== null ? sec(now - d.modelStartedAt) : ''}..`
  return '-'
}

const width = (ch: string) => ((ch.codePointAt(0) ?? 0) > 0x2e7f ? 2 : 1)
/** 한 줄 폭(한글 2칸·영문 1칸)에 맞게 뒤를 자른다. */
export function fitHead(text: string, budget = 44): string {
  let used = 0
  let out = ''
  for (const ch of text) {
    if (used + width(ch) > budget) return out + '..'
    used += width(ch)
    out += ch
  }
  return out
}

/** 안경 맨 아래 한 줄(폭 44칸 안). 안경 글꼴에 확실히 있는 글자(ASCII·한글)만 쓴다. */
export function hudDiagLine(d: MicDiag, now = Date.now()): string {
  if (d.open === 'off' && !d.error && !d.modelError) return '마이크: 길게 누르기 또는 탭 후 길게(메뉴)'
  const src = d.source ? SOURCE_LABEL[d.source] : ''
  const open = d.open === 'on' ? 'O' : d.open === 'fail' ? 'X' : d.open === 'opening' ? '..' : '-'
  const mic = `${src}${open} 소리${kb(d.bytes)}/${d.lastRms}`
  if (d.error) return fitHead(`X ${d.error}`, 42)
  if (isSpeechApi(d)) return fitHead(`${src}${open} 받아쓰기 문장${d.asrOk}`, 42)
  // 모델 실패여도 마이크 칸(열림·소리)은 남겨서 마이크 문제와 구분한다.
  if (d.model === 'fail') return fitHead(`${mic} 모델X ${shortModelError(d.modelError)}`, 42)
  return fitHead(`${mic} 말${d.segments}${levelCell(d)} 모델${modelCell(d, now)} 글${d.asrOk}/${d.asrEmpty}`, 42)
}

const WHO = { me: '나', other: '상대', unsure: '?' } as const
/** 마지막 덩어리 dB와 화자 판정. 예: (-35나) */
function levelCell(d: MicDiag): string {
  if (d.lastDb === null) return ''
  return `(${Math.round(d.lastDb)}${d.lastSpeaker ? WHO[d.lastSpeaker] : ''})`
}

/** 안경 한 줄용 모델 오류 요약(앞의 공통 문구를 뗀다) */
function shortModelError(msg: string | null): string {
  return (msg ?? '').replace(/^음성 모델을 불러오지 못했어요:\s*/, '')
}

const openResultText = (r: MicDiag['openResult']) =>
  r === null ? '-' : r === 'timeout' ? '응답 없음(6초)' : r === 'throw' ? '오류' : String(r)

/** 폰 화면용 단계 목록. 어디서 멈췄는지 한눈에 보이게 단계마다 한 줄. */
export function phoneDiagText(d: MicDiag, now = Date.now()): string {
  const mark = (ok: boolean, fail = false) => (fail ? '✗' : ok ? '✓' : '…')
  if (isSpeechApi(d)) {
    const who = d.source === 'mac' ? '맥 마이크 · G2 Simulator 받아쓰기' : '브라우저 음성'
    const out = [
      `${mark(d.open === 'on', d.open === 'fail')} 1. 마이크 열기 (${who}): ${d.open}`,
      `${mark(d.asrOk > 0)} 2. 받아쓴 문장: ${d.asrOk}번`,
    ]
    if (d.error) out.push(`마이크 오류: ${d.error}`)
    return out.join('\n')
  }
  const lines = [
    `${mark(d.open === 'on' || d.openResult === true, d.open === 'fail')} 1. 마이크 열기 (${d.source ? SOURCE_LABEL[d.source] : '-'}): ${d.open} · audioControl=${openResultText(d.openResult)}${d.closedBy === 'model' ? ' · 모델 실패로 닫음' : ''}`,
    `${mark(d.chunks > 0)} 2. 소리 수신: ${d.chunks}번 · ${kb(d.bytes)} · 지금 RMS ${d.lastRms} · 최대 ${d.peakRms}${firstPcmText(d.firstPcm)}`,
    `${mark(d.segments > 0)} 3. 말 덩어리: ${d.segments}개 (RMS 50 넘는 말이 0.3초 이상이어야 잡힘)${d.lastDb !== null ? ` · 마지막 ${d.lastDb}dBFS` : ''}`,
    `${mark(d.model === 'ready', d.model === 'fail')} 4. 음성 모델: ${d.model}${d.model === 'loading' && d.modelStartedAt !== null ? ` ${sec(now - d.modelStartedAt)}째` : ''}${d.modelMs !== null ? ` (${sec(d.modelMs)})` : ''}`,
    `${mark(d.asrOk > 0)} 5. 받아쓰기: 글자 ${d.asrOk}번 · 빈 결과 ${d.asrEmpty}번${d.asrMs !== null ? ` · 최근 ${sec(d.asrMs)}` : ''}`,
  ]
  const sp = d.speakers
  if (sp.me + sp.other + sp.unsure > 0) lines.push(`화자 판정: 나 ${sp.me} · 상대 ${sp.other} · 애매 ${sp.unsure}`)
  if (d.modelError) lines.push(`모델 오류: ${d.modelError}`)
  if (d.error) lines.push(`마이크 오류: ${d.error}`)
  return lines.join('\n')
}

function firstPcmText(p: FirstPcm | null): string {
  return p ? `\n   첫 소리: 출처 ${p.source ?? '없음'} · ${p.bytes}B · RMS ${p.rms} · 연 뒤 ${sec(p.afterMs)}` : ''
}

export function createDiagStore(now: () => number = () => Date.now()) {
  let d = emptyDiag()
  const listeners = new Set<(d: MicDiag) => void>()
  const emit = () => listeners.forEach(fn => fn(d))
  const set = (patch: Partial<MicDiag>) => {
    d = { ...d, ...patch }
    emit()
  }
  return {
    get value() {
      return d
    },
    subscribe(fn: (d: MicDiag) => void) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    /** 새로 듣기 시작. 모델 상태는 앞 시도 것을 이어 간다(이미 읽었으면 다시 읽지 않으므로). */
    begin(source: DiagSource) {
      set({ ...emptyDiag(), model: d.model === 'fail' ? 'idle' : d.model, modelMs: d.modelMs, modelStartedAt: d.modelStartedAt, source, open: 'opening' })
    },
    /** result: audioControl(true) 반환값(시간 초과·예외 포함) */
    opened(ok: boolean, result: MicDiag['openResult'] = ok) {
      set({ open: ok ? 'on' : 'fail', openResult: result, openedAt: now() })
    },
    /** source: SDK가 이벤트에 붙인 출처(첫 묶음만 기록) */
    audio(bytes: number, rms: number, source: string | null = null) {
      const r = Math.round(rms)
      if (!d.firstPcm) {
        set({ firstPcm: { source, bytes, rms: r, afterMs: d.openedAt !== null ? now() - d.openedAt : 0 } })
      }
      // 오디오는 초당 수십 번 오므로 숫자만 바꾸고 알림은 화면 쪽 타이머에 맡긴다.
      d = { ...d, chunks: d.chunks + 1, bytes: d.bytes + bytes, lastRms: r, peakRms: Math.max(d.peakRms, r) }
    },
    segment(db: number | null = null) {
      set({ segments: d.segments + 1, lastDb: db })
    },
    speaker(who: 'me' | 'other' | 'unsure') {
      set({ speakers: { ...d.speakers, [who]: d.speakers[who] + 1 }, lastSpeaker: who })
    },
    modelLoading() {
      if (d.model !== 'loading') set({ model: 'loading', modelStartedAt: now(), modelMs: null })
    },
    modelReady() {
      if (d.model === 'ready') return
      set({ model: 'ready', modelMs: d.modelStartedAt !== null ? now() - d.modelStartedAt : null })
    },
    modelFailed(message: string) {
      set({ model: 'fail', modelError: message })
    },
    asr(ms: number, gotText: boolean) {
      set(gotText ? { asrOk: d.asrOk + 1, asrMs: ms } : { asrEmpty: d.asrEmpty + 1, asrMs: ms })
    },
    error(message: string) {
      set({ error: message })
    },
    stopped(by: 'user' | 'model' = 'user') {
      set({ open: 'off', closedBy: by })
    },
  }
}

export type DiagStore = ReturnType<typeof createDiagStore>
