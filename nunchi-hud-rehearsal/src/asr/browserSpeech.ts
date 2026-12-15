// 브라우저 내장 음성 인식(Web Speech API)으로 노트북 마이크의 말을 글자로 바꾼다.
// API 키가 필요 없지만 Chrome 계열 브라우저에서만 되고, 인식은 브라우저 제공사의 서버를 거친다.
// 시뮬레이터 웹뷰나 실제 안경(G2 마이크)에서는 동작하지 않을 수 있다. 그 경우는 src/asr/stt.ts 몫이다.

export interface BrowserSpeechHandlers {
  /** 아직 확정되지 않은, 말하는 도중의 글자 */
  onInterim: (text: string) => void
  /** 한 문장이 확정됐을 때 */
  onFinal: (text: string) => void
  onState: (listening: boolean) => void
  onError: (message: string) => void
}

interface RecognitionResult {
  isFinal: boolean
  0: { transcript: string }
}
interface RecognitionEvent {
  resultIndex: number
  results: ArrayLike<RecognitionResult>
}
interface Recognition {
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult: ((e: RecognitionEvent) => void) | null
  onerror: ((e: { error: string }) => void) | null
  onend: (() => void) | null
  start(): void
  stop(): void
  abort(): void
}

const ERROR_TEXT: Record<string, string> = {
  'not-allowed': '마이크 권한이 거부됐어요',
  'service-not-allowed': '이 브라우저는 음성 인식을 막고 있어요',
  'audio-capture': '마이크를 찾을 수 없어요',
  network: '음성 인식 서버에 연결할 수 없어요',
  'language-not-supported': '이 언어는 지원하지 않아요',
}

function getCtor(): (new () => Recognition) | null {
  const w = globalThis as unknown as Record<string, unknown>
  return ((w.SpeechRecognition ?? w.webkitSpeechRecognition) as new () => Recognition) ?? null
}

export function createBrowserSpeech(handlers: BrowserSpeechHandlers) {
  const Ctor = getCtor()
  let rec: Recognition | null = null
  let wanted = false
  let lang = 'ko-KR'

  function open() {
    if (!Ctor) return
    const r = new Ctor()
    r.lang = lang
    r.continuous = true
    r.interimResults = true
    r.onresult = e => {
      let interim = ''
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const result = e.results[i]
        const text = result[0].transcript.trim()
        if (!text) continue
        if (result.isFinal) handlers.onFinal(text)
        else interim += (interim ? ' ' : '') + text
      }
      if (interim) handlers.onInterim(interim)
    }
    r.onerror = e => {
      if (e.error === 'no-speech' || e.error === 'aborted') return // 조용하면 나는 정상 신호
      wanted = false
      handlers.onError(ERROR_TEXT[e.error] ?? `음성 인식 오류: ${e.error}`)
    }
    r.onend = () => {
      if (rec !== r) return
      rec = null
      // Chrome은 잠시 조용하면 스스로 끝낸다. 듣는 중이면 다시 연다.
      if (wanted) {
        setTimeout(() => {
          if (wanted && !rec) open()
        }, 250)
      } else {
        handlers.onState(false)
      }
    }
    rec = r
    try {
      r.start()
      handlers.onState(true)
    } catch (err) {
      rec = null
      wanted = false
      handlers.onError(`음성 인식을 시작할 수 없어요: ${(err as Error)?.message ?? err}`)
      handlers.onState(false)
    }
  }

  return {
    supported: Ctor !== null,
    get listening() {
      return wanted
    },
    start(nextLang: string) {
      if (!Ctor || wanted) return
      lang = nextLang
      wanted = true
      open()
    },
    stop() {
      wanted = false
      rec?.stop()
      if (!rec) handlers.onState(false)
    },
    /** 하던 말을 버린다. 듣는 중이면 onend에서 다시 열린다 */
    forget() {
      rec?.abort()
    },
    /** 모드가 바뀌면 인식 언어도 바꾼다. 듣는 중이면 새 언어로 다시 연다. */
    setLang(nextLang: string) {
      if (nextLang === lang) return
      lang = nextLang
      if (wanted && rec) rec.abort() // onend에서 새 언어로 다시 열린다
    },
  }
}
