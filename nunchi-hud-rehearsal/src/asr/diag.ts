// 마이크 진단. 실기기에서 받아쓰기가 안 될 때 어느 단계에서 멈췄는지 안경·폰 화면에 그대로 보여 준다.
// 단계: 마이크 열기 → 소리(PCM) 수신 → 말 덩어리 → 음성 모델 로드 → 받아쓰기 결과/오류.
// 원음·받아쓴 글자는 담지 않는다(크기·횟수·시간·오류 문장만).
export type DiagSource = 'glasses' | 'phone' | 'web'

export interface MicDiag {
  source: DiagSource | null
  open: 'off' | 'opening' | 'on' | 'fail'
  chunks: number
  bytes: number
  lastRms: number
  peakRms: number
  segments: number
  model: 'idle' | 'loading' | 'ready' | 'fail'
  modelStartedAt: number | null
  modelMs: number | null
  asrOk: number
  asrEmpty: number
  asrMs: number | null
  error: string | null
}

export const emptyDiag = (): MicDiag => ({
  source: null, open: 'off', chunks: 0, bytes: 0, lastRms: 0, peakRms: 0, segments: 0,
  model: 'idle', modelStartedAt: null, modelMs: null, asrOk: 0, asrEmpty: 0, asrMs: null, error: null,
})

const SOURCE_LABEL: Record<DiagSource, string> = { glasses: '안경', phone: '폰', web: '웹' }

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
  if (d.open === 'off' && !d.error) return '마이크: 길게 누르기 또는 탭 후 길게(메뉴)'
  const src = d.source ? SOURCE_LABEL[d.source] : ''
  const open = d.open === 'on' ? 'O' : d.open === 'fail' ? 'X' : d.open === 'opening' ? '..' : '-'
  const line = `${src}${open} 소리${kb(d.bytes)}/${d.lastRms} 말${d.segments} 모델${modelCell(d, now)} 글${d.asrOk}/${d.asrEmpty}`
  return fitHead(d.error ? `X ${d.error}` : line, 42)
}

/** 폰 화면용 단계 목록. 어디서 멈췄는지 한눈에 보이게 단계마다 한 줄. */
export function phoneDiagText(d: MicDiag, now = Date.now()): string {
  const mark = (ok: boolean, fail = false) => (fail ? '✗' : ok ? '✓' : '…')
  const lines = [
    `${mark(d.open === 'on', d.open === 'fail')} 1. 마이크 열기 (${d.source ? SOURCE_LABEL[d.source] : '-'}): ${d.open}`,
    `${mark(d.chunks > 0)} 2. 소리 수신: ${d.chunks}번 · ${kb(d.bytes)} · 지금 RMS ${d.lastRms} · 최대 ${d.peakRms}`,
    `${mark(d.segments > 0)} 3. 말 덩어리: ${d.segments}개 (RMS 50 넘는 말이 0.3초 이상이어야 잡힘)`,
    `${mark(d.model === 'ready', d.model === 'fail')} 4. 음성 모델: ${d.model}${d.model === 'loading' && d.modelStartedAt !== null ? ` ${sec(now - d.modelStartedAt)}째` : ''}${d.modelMs !== null ? ` (${sec(d.modelMs)})` : ''}`,
    `${mark(d.asrOk > 0)} 5. 받아쓰기: 글자 ${d.asrOk}번 · 빈 결과 ${d.asrEmpty}번${d.asrMs !== null ? ` · 최근 ${sec(d.asrMs)}` : ''}`,
  ]
  if (d.error) lines.push(`오류: ${d.error}`)
  return lines.join('\n')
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
    opened(ok: boolean) {
      set({ open: ok ? 'on' : 'fail' })
    },
    audio(bytes: number, rms: number) {
      // 오디오는 초당 수십 번 오므로 숫자만 바꾸고 알림은 화면 쪽 타이머에 맡긴다.
      d = { ...d, chunks: d.chunks + 1, bytes: d.bytes + bytes, lastRms: Math.round(rms), peakRms: Math.max(d.peakRms, Math.round(rms)) }
    },
    segment() {
      set({ segments: d.segments + 1 })
    },
    modelLoading() {
      if (d.model !== 'loading') set({ model: 'loading', modelStartedAt: now(), modelMs: null })
    },
    modelReady() {
      if (d.model === 'ready') return
      set({ model: 'ready', modelMs: d.modelStartedAt !== null ? now() - d.modelStartedAt : null })
    },
    modelFailed(message: string) {
      set({ model: 'fail', error: message })
    },
    asr(ms: number, gotText: boolean) {
      set(gotText ? { asrOk: d.asrOk + 1, asrMs: ms } : { asrEmpty: d.asrEmpty + 1, asrMs: ms })
    },
    error(message: string) {
      set({ error: message })
    },
    stopped() {
      set({ open: 'off' })
    },
  }
}

export type DiagStore = ReturnType<typeof createDiagStore>
