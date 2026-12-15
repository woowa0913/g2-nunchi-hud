/// <reference types="vite/client" />
// 받아쓰기 워커 클라이언트. 덩어리를 하나씩 순서대로 넘기고, 밀리면 오래된 덩어리를 버린다(대화는 최신 말이 중요).
import api from '@fugood/node-whisper-wasm/index.js?url'
import js from '@fugood/node-whisper-wasm/wasm/whisper-node.js?url'
import wasm from '@fugood/node-whisper-wasm/wasm/whisper-node.wasm?url'

// public/voice/에 둔다(npm run model). 앱 base 기준이라 어느 페이지에서 불러도 같은 파일을 읽는다.
const MODEL_PATH = `${import.meta.env.BASE_URL}voice/ggml-base-q5_1.bin`
const LOAD_TIMEOUT_MS = 90_000
const RUN_TIMEOUT_MS = 60_000
const MAX_QUEUE = 2

const defaultWorker = () => new Worker(new URL('./whisper.worker.ts', import.meta.url), { type: 'module' })

export interface LocalWhisper {
  /** false면 폰 안 받아쓰기가 없는 가벼운 배포판(noWhisper.ts) */
  readonly available?: false
  /** 모델을 미리 읽는다. 실패하면 이유 문장으로 reject */
  warmUp(): Promise<void>
  /** 받아쓴 글자. 실패하거나 버려지면 빈 문자열 */
  transcribe(pcm: Int16Array): Promise<string>
  /** 처리 대기 중인 덩어리 수(진행 중 포함) */
  readonly busy: number
  /** 이 실행에서 처음 실패한 이유(재시도해도 지우지 않는다: 뒤 오류는 앞 실패의 결과일 수 있어서) */
  readonly firstFailure: string | null
  /** 모델 로딩 실패 횟수 */
  readonly failures: number
  dispose(): void
}

export function createLocalWhisper(makeWorker: () => Worker = defaultWorker, loadTimeoutMs = LOAD_TIMEOUT_MS): LocalWhisper {
  let worker: Worker | null = null
  let warm: Promise<void> | null = null
  let nextId = 0
  const waiting = new Map<number, (text: string) => void>()
  const queue: Array<{ pcm: Int16Array; done: (t: string) => void }> = []
  let running = false
  let firstFailure: string | null = null
  let failures = 0

  const local = (p: string) => new URL(p, location.href).href

  function ensureWorker(): Worker {
    if (worker) return worker
    const w = makeWorker()
    w.onmessage = ({ data }) => {
      if (data?.type === 'text') {
        if (data.error) console.warn('[whisper] 받아쓰기 실패:', data.error)
        waiting.get(data.id)?.(typeof data.text === 'string' ? data.text : '')
        waiting.delete(data.id)
      }
    }
    worker = w
    return w
  }

  /** 실패·시간 초과한 워커는 버린다. 다음 warmUp은 새 워커로 시작한다(실패한 런타임 재사용 금지). */
  function discardWorker(w: Worker) {
    if (worker !== w) return
    w.terminate()
    worker = null
    for (const done of waiting.values()) done('')
    waiting.clear()
  }

  function warmUp(): Promise<void> {
    warm ??= new Promise<void>((resolve, reject) => {
      const w = ensureWorker()
      const timer = setTimeout(() => fail('음성 모델을 불러오는 데 너무 오래 걸려요'), loadTimeoutMs)
      let settled = false
      function fail(msg: string) {
        if (settled) return
        settled = true
        clearTimeout(timer)
        w.removeEventListener('message', onMsg)
        failures++
        firstFailure ??= msg
        console.warn(`[whisper] 모델 로딩 실패 ${failures}회: ${msg}${firstFailure !== msg ? ` (최초 원인: ${firstFailure})` : ''}`)
        discardWorker(w)
        warm = null
        reject(new Error(msg))
      }
      function onMsg({ data }: MessageEvent) {
        if (data?.type === 'ready') {
          if (settled) return
          settled = true
          clearTimeout(timer)
          w.removeEventListener('message', onMsg)
          console.info('[whisper] 모델 준비 완료')
          resolve()
        } else if (data?.type === 'error') {
          // 실기기 진단용으로 원인 문장을 붙인다(파일 없음·HTML·손상·WASM 실패를 구분하려고).
          fail(`음성 모델을 불러오지 못했어요: ${String(data.message ?? '').slice(0, 160)}`)
        }
      }
      w.addEventListener('message', onMsg)
      w.onerror = e => {
        e.preventDefault?.()
        if (settled) {
          // 준비된 뒤에 워커가 죽음(메모리 부족 등) → 버리고 다음 덩어리 때 새로 읽는다
          console.warn('[whisper] 워커 오류, 다시 시작:', e.message)
          if (worker === w) warm = null
          discardWorker(w)
          return
        }
        fail(`이 기기에서 음성 받아쓰기(WebAssembly)를 시작하지 못했어요${e.message ? `: ${e.message.slice(0, 120)}` : ''}`)
      }
      w.postMessage({ type: 'init', api: local(api), js: local(js), wasm: local(wasm), model: local(MODEL_PATH) })
    })
    return warm
  }

  async function pump() {
    if (running) return
    running = true
    try {
      for (let job = queue.shift(); job; job = queue.shift()) {
        // 마이크는 모델보다 먼저 열린다. 모델이 다 읽힐 때까지 기다리고, 읽기에 실패했으면 빈 결과로 넘긴다.
        try {
          if (!warm) throw new Error('model not loading')
          await warm
        } catch {
          job.done('')
          continue
        }
        const w = ensureWorker()
        const id = ++nextId
        const text = await new Promise<string>(resolve => {
          const timer = setTimeout(() => {
            waiting.delete(id)
            resolve('')
          }, RUN_TIMEOUT_MS)
          waiting.set(id, t => {
            clearTimeout(timer)
            resolve(t)
          })
          w.postMessage({ type: 'run', id, pcm: job!.pcm }, [job!.pcm.buffer])
        })
        job.done(text)
      }
    } finally {
      running = false
    }
  }

  return {
    warmUp,
    transcribe(pcm) {
      return new Promise(done => {
        queue.push({ pcm, done })
        while (queue.length > MAX_QUEUE) queue.shift()!.done('')
        void pump()
      })
    },
    get busy() {
      return queue.length + (running ? 1 : 0)
    },
    get firstFailure() {
      return firstFailure
    },
    get failures() {
      return failures
    },
    dispose() {
      worker?.terminate()
      worker = null
      warm = null
      for (const job of queue.splice(0)) job.done('')
      for (const done of waiting.values()) done('')
      waiting.clear()
    },
  }
}
