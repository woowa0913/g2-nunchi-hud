// G2 안경 마이크 → 말 덩어리 자르기 → 폰 안 Whisper 받아쓰기. 키·서버·폰 웹 마이크 권한이 필요 없다.
// Even 앱 WebView는 웹 마이크(getUserMedia·Web Speech)를 주지 않으므로 실기기에서는 이 경로를 쓴다.
import { AudioInputSource, type EvenAppBridge, type EvenHubEvent } from '@evenrealities/even_hub_sdk'
import { cleanTranscript, createSegmenter, normalizeGain, pcmBytesToInt16 } from './segmenter'
import { createLocalWhisper } from './localWhisper'

export interface MicHandlers {
  onInterim: (text: string) => void
  onFinal: (text: string) => void
  onState: (listening: boolean, note?: string) => void
  onError: (message: string) => void
}

const OPEN_TIMEOUT_MS = 6000

function withTimeout<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([p, new Promise<T>(resolve => setTimeout(() => resolve(fallback), ms))])
}

export function createG2Mic(bridge: Pick<EvenAppBridge, 'audioControl'>, handlers: MicHandlers) {
  const whisper = createLocalWhisper()
  let listening = false
  let gotAudio = false
  let silentTimer: ReturnType<typeof setTimeout> | undefined

  const segmenter = createSegmenter(
    pcm => {
      handlers.onInterim('(받아쓰는 중…)')
      const t0 = performance.now()
      const sec = (pcm.length / 16000).toFixed(1)
      void whisper.transcribe(normalizeGain(pcm)).then(raw => {
        // 실기기 속도 확인용(원문은 남기지 않음)
        console.info(`[g2mic] 받아쓰기 ${Math.round(performance.now() - t0)}ms · 말 ${sec}초 · ${raw ? '글자 있음' : '빈 결과'}`)
        const text = cleanTranscript(raw)
        if (text) handlers.onFinal(text)
        else if (whisper.busy === 0) handlers.onInterim('')
      })
    },
    () => handlers.onInterim('(듣는 중…)'),
  )

  async function close() {
    clearTimeout(silentTimer)
    try {
      await withTimeout(bridge.audioControl(false), 3000, false)
    } catch (err) {
      console.warn('[g2mic] 마이크 닫기 실패:', err)
    }
  }

  return {
    get listening() {
      return listening
    },
    /** 성공하면 null, 실패하면 화면에 보여 줄 이유 */
    async start(): Promise<string | null> {
      if (listening) return null
      handlers.onState(false, '음성 모델 불러오는 중… (처음 한 번, 60MB)')
      try {
        await whisper.warmUp()
      } catch (err) {
        return err instanceof Error ? err.message : '음성 모델을 불러오지 못했어요'
      }
      let ok = false
      try {
        ok = await withTimeout(bridge.audioControl(true, AudioInputSource.Glasses), OPEN_TIMEOUT_MS, false)
      } catch (err) {
        console.warn('[g2mic] audioControl 오류:', err)
      }
      if (!ok) {
        await close()
        return 'G2 안경 마이크를 열지 못했어요 (안경 연결·앱 마이크 권한 확인)'
      }
      listening = true
      gotAudio = false
      segmenter.reset()
      handlers.onState(true, 'G2 안경 마이크로 듣는 중… 말이 끝나면 받아씁니다')
      // 열렸다고 했는데 소리가 전혀 안 오면 알려 준다.
      silentTimer = setTimeout(() => {
        if (listening && !gotAudio) handlers.onState(true, 'G2 마이크 소리가 들어오지 않아요 (안경 연결 확인)')
      }, 4000)
      return null
    },
    async stop() {
      if (!listening) return
      listening = false
      segmenter.flush()
      await close()
      handlers.onState(false, '')
    },
    /** onEvenHubEvent에서 받은 이벤트를 그대로 넘긴다 */
    receive(event: EvenHubEvent) {
      const audio = event.audioEvent
      if (!listening || !audio?.audioPcm?.length) return
      if (audio.source && audio.source !== AudioInputSource.Glasses) return
      gotAudio = true
      segmenter.push(pcmBytesToInt16(audio.audioPcm))
    },
    dispose() {
      listening = false
      void close()
      whisper.dispose()
    },
  }
}

export type G2Mic = ReturnType<typeof createG2Mic>
