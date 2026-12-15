// Even SDK 마이크(audioControl) → 말 덩어리 자르기 → 폰 안 Whisper 받아쓰기. 키·서버·웹 마이크 권한이 필요 없다.
// Even 앱 WebView는 웹 마이크(getUserMedia·Web Speech)를 주지 않으므로 실기기에서는 이 경로를 쓴다.
// 소리 출처: 안경 4마이크(AudioInputSource.Glasses, 시작 페이지를 만든 뒤에만) 또는 폰 마이크(AudioInputSource.Phone).
// 형식은 둘 다 PCM 16kHz s16le mono. 권한은 g2-microphone / phone-microphone.
import { AudioInputSource, type EvenAppBridge, type EvenHubEvent } from '@evenrealities/even_hub_sdk'
import { glassesRoles } from './glassesRole'
import { toDbfs, type SpeechMeta } from '../hud/speaker'
import type { CloudStt } from './cloudStt'
import type { DiagStore } from './diag'
import type { LocalWhisper } from './localWhisper'
import { createSentenceOrder } from './sentenceOrder'
import { cleanTranscript, createSegmenter, frameRms, normalizeGain, pcmBytesToInt16 } from './segmenter'

export interface MicHandlers {
  onInterim: (text: string, who?: SpeechMeta['glassesRole']) => void
  /** meta = 덩어리 음량·쉼(화자 구분용). 웹 음성 경로에는 없다 */
  onFinal: (text: string, meta?: SpeechMeta) => void
  onState: (listening: boolean, note?: string) => void
  /** 마이크를 열지 못함 → 다른 경로를 시도해도 된다 */
  onError: (message: string) => void
  /** 음성 모델 실패처럼 경로를 바꿔도 소용없는 오류 */
  onFatal: (message: string) => void
}

const OPEN_TIMEOUT_MS = 6000
/** 클라우드 받아쓰기가 실패하고 폰 안 받아쓰기도 없을 때(가벼운 배포판) 안경에 띄우는 말 */
export const STT_DOWN_HINT = '받아쓰기 연결이 안 돼요 · 다시 말해 주세요'
/** 클라우드 받아쓰기일 때 문장 끝으로 보는 쉼. Whisper(800ms)보다 짧게 */
export const CLOUD_END_SILENCE_MS = 500
/** 앞 문장의 받아쓰기를 기다려 주는 시간 */
export const ORDER_WAIT_MS = 1500
const LABEL: Record<AudioInputSource, string> = {
  [AudioInputSource.Glasses]: 'G2 안경 마이크',
  [AudioInputSource.Phone]: '폰 마이크',
}

function withTimeout<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([p, new Promise<T>(resolve => setTimeout(() => resolve(fallback), ms))])
}

type OpenResult = boolean | 'timeout' | 'throw'
/** audioControl(true) 반환값을 그대로 남긴다(false와 응답 없음·예외를 구분하려고) */
async function openMic(bridge: Pick<EvenAppBridge, 'audioControl'>, source: AudioInputSource): Promise<OpenResult> {
  try {
    const r = await withTimeout<boolean | 'timeout'>(bridge.audioControl(true, source), OPEN_TIMEOUT_MS, 'timeout')
    return r === 'timeout' ? r : r === true
  } catch (err) {
    console.warn('[mic] audioControl 오류:', err instanceof Error ? err.message : String(err))
    return 'throw'
  }
}

export function createSdkMic(
  bridge: Pick<EvenAppBridge, 'audioControl'>,
  source: AudioInputSource,
  whisper: LocalWhisper,
  handlers: MicHandlers,
  diag: DiagStore,
  /** ElevenLabs 받아쓰기(릴레이 접근 코드가 있을 때). 없거나 실패하면 폰 안 Whisper */
  cloud?: CloudStt,
  stream?: { start():void; stop():void; push(pcm:Int16Array, role?:string):void },
) {
  const label = LABEL[source]
  let listening = false
  let whisperStarted = false
  let gotAudio = false
  let lastAudioAt = 0
  let silentTimer: ReturnType<typeof setTimeout> | undefined

  const order = createSentenceOrder(ORDER_WAIT_MS)
  type InTurn = ReturnType<typeof order.reserve>

  function useWhisper(inTurn: InTurn, pcm: Int16Array, t0: number, sec: string, meta: SpeechMeta, path: string) {
    if (whisper.available === false) {
      // 가벼운 배포판: 클라우드가 둘 다 실패하면 받아쓸 길이 없다. 조용히 지우지 않고 다시 말해 달라고 알린다
      console.warn(`[mic] 받아쓰기 실패(${path}): 클라우드 실패, 폰 안 받아쓰기 없음 · 말 ${sec}초`)
      diag.asr(Math.round(performance.now() - t0), false)
      return inTurn(() => handlers.onInterim(STT_DOWN_HINT))
    }
    if (!whisperStarted) loadModel()
    void whisper.transcribe(normalizeGain(pcm)).then(raw => deliver(inTurn, raw, t0, sec, meta, path))
  }

  function deliver(inTurn: InTurn, raw: string, t0: number, sec: string, meta: SpeechMeta, path: string) {
    const ms = Math.round(performance.now() - t0)
    // 실기기 속도 확인용(원문은 남기지 않음)
    console.info(`[mic] 받아쓰기(${path}) ${ms}ms · 말 ${sec}초 · ${meta.dbfs}dBFS · 쉼 ${meta.gapMs ?? '-'}ms · ${raw ? '글자 있음' : '빈 결과'}`)
    const text = cleanTranscript(raw)
    diag.asr(ms, Boolean(text))
    inTurn(() => {
      if (text) handlers.onFinal(text, meta)
      else if (whisper.busy === 0) handlers.onInterim('')
    })
  }

  const roles = glassesRoles()
  const segmenter = createSegmenter(
    (pcm, stats) => {
      const meta: SpeechMeta = { dbfs: toDbfs(stats.voicedRms), peakDbfs: toDbfs(stats.peak), gapMs: stats.gapMs }
      const who = roles.recent(pcm.length)
      if (who) meta.glassesRole = who
      diag.segment(meta.dbfs)
      handlers.onInterim('(받아쓰는 중…)')
      const inTurn = order.reserve()
      const t0 = performance.now()
      const sec = (pcm.length / 16000).toFixed(1)
      if (!cloud) return useWhisper(inTurn, pcm, t0, sec, meta, 'whisper')
      void cloud.finish(normalizeGain(pcm)).then(text => {
        if (text === null) useWhisper(inTurn, pcm, t0, sec, meta, 'whisper 폴백')
        else deliver(inTurn, text, t0, sec, meta, cloud.lastPath ?? 'cloud')
      })
    },
    () => {
      handlers.onInterim('(듣는 중…)')
      cloud?.begin()
    },
    // 클라우드는 말하는 동안 이미 듣고 있어 쉼을 짧게 잡아도 된다(말 끝 → 확정이 그만큼 빨라진다)
    cloud ? { endSilenceMs: CLOUD_END_SILENCE_MS } : {},
    cloud ? { onFrame: f => cloud.push(f), onDiscard: () => cloud.discard() } : {},
  )

  async function close() {
    clearTimeout(silentTimer)
    try {
      await withTimeout(bridge.audioControl(false), 3000, false)
    } catch (err) {
      console.warn('[mic] 마이크 닫기 실패:', err)
    }
  }

  function loadModel() {
    whisperStarted = true
    diag.modelLoading()
    whisper.warmUp().then(
      () => {
        diag.modelReady()
        if (listening && !cloud) handlers.onState(true, `${label}로 듣는 중… 말이 끝나면 받아씁니다`)
      },
      async (err: unknown) => {
        const last = err instanceof Error ? err.message : '음성 모델을 불러오지 못했어요'
        // 재시도 실패는 앞 실패의 결과일 수 있어 최초 원인을 앞에 둔다.
        const first = whisper.firstFailure
        const why = first && first !== last ? `${first} (재시도 ${whisper.failures}회: ${last})` : last
        diag.modelFailed(why)
        const d = diag.value
        console.warn(`[mic] 모델 실패로 마이크 닫음 · 마이크=${d.open} 소리 ${d.chunks}번 ${d.bytes}B 최대 RMS ${d.peakRms}`)
        whisperStarted = false // 다음 폴백 때 다시 시도
        if (listening && !cloud) {
          await stop('model')
          handlers.onFatal(why)
        }
      },
    )
  }

  async function stop(by: 'user' | 'model' = 'user') {
    if (!listening) return
    listening = false
    stream?.stop()
    segmenter.flush()
    await close()
    cloud?.close()
    diag.stopped(by)
    handlers.onState(false, '')
  }

  return {
    source,
    get listening() {
      return listening
    },
    /** 성공하면 null, 실패하면 화면에 보여 줄 이유 */
    async start(): Promise<string | null> {
      if (listening) return null
      diag.begin(source === AudioInputSource.Phone ? 'phone' : 'glasses')
      handlers.onState(false, `${label} 여는 중…`)
      // 마이크를 먼저 연다. 모델(60MB)은 그동안 읽는다. 그래야 소리가 오는지와 모델 문제를 따로 볼 수 있다.
      const result = await openMic(bridge, source)
      const ok = result === true
      console.info(`[mic] audioControl(true, ${label}) → ${String(result)}`)
      diag.opened(ok, result)
      if (!ok) {
        await close()
        const why = `${label}를 열지 못했어요 (안경 연결·앱 마이크 권한 확인)`
        diag.error(why)
        return why
      }
      listening = true
      gotAudio = false
      roles.reset()
      segmenter.reset()
      if (stream) {
        stream.start()
        handlers.onState(true, label + '로 듣는 중')
      } else if (cloud) {
        // 클라우드 받아쓰기: Whisper(60MB)는 클라우드가 실패할 때만 읽는다
        cloud.onPartial = text => handlers.onInterim(text, roles.recent())
        cloud.warm()
        handlers.onState(true, `${label}로 듣는 중… 말이 끝나면 받아씁니다`)
      } else {
        handlers.onState(true, `${label}로 듣는 중… 음성 모델 준비 중(처음 한 번, 60MB)`)
        loadModel()
      }
      // 열렸다고 했는데 소리가 전혀 안 오면 알려 준다.
      silentTimer = setTimeout(() => {
        if (listening && !gotAudio) {
          diag.error(`${label} 소리가 들어오지 않아요`)
          handlers.onState(true, `${label} 소리가 들어오지 않아요 (연결·권한 확인)`)
        }
      }, 4000)
      return null
    },
    stop,
    /** 대화가 바뀔 때: 하던 말과 아직 받아쓰는 말을 버린다. 듣기는 그대로 둔다 */
    forget() {
      if (listening && stream) stream.start()
      roles.reset()
      segmenter.reset()
      order.clear()
    },
    /** onEvenHubEvent에서 받은 이벤트를 그대로 넘긴다 */
    receive(event: EvenHubEvent) {
      const audio = event.audioEvent
      if (!listening || !audio?.audioPcm?.length) return
      // 출처(source)로 거르지 않는다. 한 번에 한 출처만 열고, 시뮬레이터 0.9.5는 폰 마이크 소리에도 source를 붙이지 않아
      // SDK가 기본값(glasses)으로 채운다. 실기기 호스트도 그럴 수 있어 거르면 소리를 통째로 버리게 된다.
      if (!gotAudio && diag.value.error) diag.error('') // 늦게라도 소리가 오면 '안 들어와요'를 지운다
      const pcm = pcmBytesToInt16(audio.audioPcm)
      const rms = frameRms(pcm)
      const src = audio.source ?? null
      if (!gotAudio) console.info(`[mic] 첫 소리: 출처=${src ?? '없음'} ${audio.audioPcm.length}B RMS ${Math.round(rms)}`) // 집계값만
      gotAudio = true
      lastAudioAt = Date.now()
      diag.audio(audio.audioPcm.length, rms, src)
      if (stream) return stream.push(pcm, source === AudioInputSource.Glasses ? audio.speakerRole : undefined)
      if (source === AudioInputSource.Glasses) roles.push(pcm.length, audio.speakerRole, rms)
      segmenter.push(pcm)
    },
    /** 백그라운드에서 돌아왔을 때 소리가 끊겼으면 같은 출처로 다시 연다(Background & Lifecycle 문서 권고). */
    async recover() {
      if (!listening || Date.now() - lastAudioAt < 2000) return
      diag.error('')
      const result = await openMic(bridge, source)
      console.info(`[mic] 복귀 후 audioControl(true, ${label}) → ${String(result)}`)
      if (result !== true) diag.error(`${label}를 다시 열지 못했어요`)
    },
    dispose() {
      stream?.stop()
      listening = false
      cloud?.close()
      void close()
    },
  }
}

export type SdkMic = ReturnType<typeof createSdkMic>
