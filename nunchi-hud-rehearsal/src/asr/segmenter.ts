// G2 마이크 PCM(16kHz, mono, s16le)을 말 한 덩어리씩 자른다.
// Whisper는 스트리밍이 아니라서, 말이 잠깐 끊기면 그때까지를 한 문장으로 보고 받아쓰기에 넘긴다.
// 문턱값은 G2 실기기 음량을 아직 모르므로 소음 바닥을 따라가는 적응형으로 둔다(실기기 확인 후 조정).

export const RATE = 16000
const FRAME = RATE / 10 // 100ms
export const SEGMENT_DEFAULTS = {
  /** 이 RMS 아래는 항상 조용함으로 본다. 시뮬레이터(BlackHole) 합성 음성이 RMS 60~200이라 낮게 둔다 */
  minRms: 50,
  /** 소음 바닥의 몇 배를 넘어야 말로 보는가 */
  floorRatio: 2.5,
  /** 이만큼 조용하면 한 문장으로 끊는다 */
  endSilenceMs: 800,
  /** 말이 이보다 길면 강제로 끊는다(받아쓰기 지연을 줄이려고) */
  maxSegmentMs: 12000,
  /** 말소리 프레임이 이보다 적으면 잡음으로 버린다 */
  minVoicedMs: 300,
  /** 말 시작 직전 소리를 이만큼 붙인다(첫 음절이 잘리지 않게) */
  prerollMs: 300,
}
export type SegmentOptions = typeof SEGMENT_DEFAULTS

export interface Segmenter {
  push(chunk: Int16Array): void
  /** 듣기를 멈출 때 진행 중인 말을 마지막 덩어리로 내보낸다 */
  flush(): void
  /** 진행 중인 말을 버리고 처음부터 듣는다 */
  reset(): void
}

export function frameRms(samples: Int16Array, from = 0, to = samples.length): number {
  let sum = 0
  for (let i = from; i < to; i++) sum += samples[i] * samples[i]
  return to > from ? Math.sqrt(sum / (to - from)) : 0
}

/** s16le 바이트를 Int16Array로 바꾼다. 홀수 길이면 마지막 바이트를 버린다. */
export function pcmBytesToInt16(bytes: Uint8Array): Int16Array {
  const count = bytes.length >> 1
  const out = new Int16Array(count)
  const view = new DataView(bytes.buffer, bytes.byteOffset, count * 2)
  for (let i = 0; i < count; i++) out[i] = view.getInt16(i * 2, true)
  return out
}

/** 덩어리 하나의 음량·쉼(화자 구분용 숫자). 정규화 전 원래 크기다 */
export interface SegmentStats {
  /** 말소리 프레임만의 RMS(진폭) */
  voicedRms: number
  /** 덩어리 최대 진폭 */
  peak: number
  /** 앞 덩어리의 말 끝에서 이 덩어리의 말 시작까지(ms, 오디오 길이 기준). 첫 덩어리면 null */
  gapMs: number | null
}

/** 스트리밍 받아쓰기용: 말 덩어리에 들어간 프레임을 바로 넘기고, 잡음으로 버린 덩어리를 알린다 */
export interface SegmentHooks {
  onFrame?: (frame: Int16Array) => void
  onDiscard?: () => void
}

export function createSegmenter(
  onSegment: (pcm: Int16Array, stats: SegmentStats) => void,
  onSpeechStart: () => void = () => {},
  options: Partial<SegmentOptions> = {},
  hooks: SegmentHooks = {},
): Segmenter {
  const o = { ...SEGMENT_DEFAULTS, ...options }
  const prerollFrames = Math.round(o.prerollMs / 100)
  const endFrames = Math.round(o.endSilenceMs / 100)
  const maxFrames = Math.round(o.maxSegmentMs / 100)
  const minVoiced = Math.round(o.minVoicedMs / 100)

  let pending = new Int16Array(0) // 100ms가 안 찬 나머지
  let preroll: Int16Array[] = []
  let frames: Int16Array[] = []
  let voiced = 0
  let silence = 0
  let floor = o.minRms / o.floorRatio
  let inSpeech = false
  let voicedSq = 0 // 말소리 프레임 RMS² 합
  let peak = 0
  let idleFrames: number | null = null // 앞 덩어리 말 끝 이후 조용한 프레임 수(첫 덩어리 전엔 null)
  let gapMs: number | null = null

  function emit() {
    const keep = voiced >= minVoiced
    const total = frames.reduce((n, f) => n + f.length, 0)
    const pcm = new Int16Array(total)
    let at = 0
    for (const f of frames) {
      pcm.set(f, at)
      at += f.length
    }
    const stats: SegmentStats = { voicedRms: voiced ? Math.sqrt(voicedSq / voiced) : 0, peak, gapMs }
    if (keep) idleFrames = silence // 다음 덩어리의 쉼은 이 덩어리 끝의 조용한 구간부터 센다
    frames = []
    voiced = 0
    voicedSq = 0
    peak = 0
    silence = 0
    inSpeech = false
    if (keep) onSegment(pcm, stats)
    else hooks.onDiscard?.()
  }

  function frame(f: Int16Array) {
    const rms = frameRms(f)
    const loud = rms > Math.max(o.minRms, floor * o.floorRatio)
    // 소음 바닥: 더 조용하면 바로 내려가고, 시끄러우면 아주 천천히(10초에 63%) 올라간다.
    // 그래서 말소리는 바닥을 거의 못 올리고, 계속되는 잡음(에어컨 등)은 몇 초 뒤 말로 보지 않게 된다.
    floor = rms < floor ? rms : floor + (rms - floor) * 0.01
    if (!inSpeech) {
      if (!loud) {
        if (idleFrames !== null) idleFrames++
        preroll.push(f)
        if (preroll.length > prerollFrames) preroll.shift()
        return
      }
      inSpeech = true
      gapMs = idleFrames === null ? null : idleFrames * 100
      frames = preroll
      preroll = []
      onSpeechStart()
      for (const p of frames) hooks.onFrame?.(p)
    }
    frames.push(f)
    hooks.onFrame?.(f)
    if (loud) {
      voiced++
      voicedSq += rms * rms
      for (let i = 0; i < f.length; i++) peak = Math.max(peak, Math.abs(f[i]))
      silence = 0
    } else silence++
    if (silence >= endFrames || frames.length >= maxFrames) emit()
  }

  return {
    push(chunk) {
      let buf = chunk
      if (pending.length) {
        buf = new Int16Array(pending.length + chunk.length)
        buf.set(pending)
        buf.set(chunk, pending.length)
      }
      let i = 0
      for (; i + FRAME <= buf.length; i += FRAME) frame(buf.slice(i, i + FRAME))
      pending = buf.slice(i)
    },
    flush() {
      if (inSpeech) emit()
      pending = new Int16Array(0)
      preroll = []
    },
    reset() {
      if (inSpeech) hooks.onDiscard?.()
      frames = []
      preroll = []
      pending = new Int16Array(0)
      voiced = 0
      voicedSq = 0
      peak = 0
      silence = 0
      inSpeech = false
      idleFrames = null
    },
  }
}

/** 작은 소리를 Whisper가 듣기 좋은 크기로 키운다(최대 20배, 원본은 그대로 둔다). */
export function normalizeGain(pcm: Int16Array, targetPeak = 16000, maxGain = 20): Int16Array {
  let peak = 0
  for (const v of pcm) peak = Math.max(peak, Math.abs(v))
  if (!peak) return pcm.slice()
  const gain = Math.min(maxGain, targetPeak / peak)
  if (gain <= 1) return pcm.slice()
  return Int16Array.from(pcm, v => Math.max(-32768, Math.min(32767, Math.round(v * gain))))
}

// Whisper가 조용하거나 알아듣지 못할 때 자주 지어내는 문구(유튜브 자막 관용구). 이런 결과는 버린다.
const HALLUCINATIONS = [
  /시청해\s*주셔서\s*감사합니다/,
  /구독(과|\s*와)?\s*좋아요/,
  /다음\s*영상에서\s*만나요/,
  /MBC\s*뉴스/,
  /자막\s*(제공|제작)/,
]

/** 받아쓰기 결과를 다듬는다. 지어낸 문구·괄호 효과음·빈 결과는 빈 문자열로. */
export function cleanTranscript(text: string): string {
  const t = text
    .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ') // [음악], (웃음) 같은 효과음 표기
    .replace(/\s+/g, ' ')
    .trim()
  if (!t || !/[가-힣A-Za-z0-9]/.test(t)) return ''
  if (HALLUCINATIONS.some(re => re.test(t))) return ''
  return t
}
