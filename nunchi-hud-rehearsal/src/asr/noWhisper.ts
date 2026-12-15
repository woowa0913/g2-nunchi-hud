// 가벼운 배포판(NUNCHI_LITE=1)용: 폰 안 Whisper(모델 60MB) 없이 클라우드 받아쓰기만 쓴다.
// vite.config.ts가 './localWhisper'를 이 파일로 바꿔 끼워 wasm·모델이 패키지에 들어가지 않는다.
// 클라우드(실시간·일괄)가 둘 다 실패하면 sdkMic이 available=false를 보고 안내 문구를 띄운다.
import type { LocalWhisper } from './localWhisper'

export const NO_LOCAL_STT = '이 판에는 폰 안 받아쓰기가 없어요'

export function createLocalWhisper(): LocalWhisper {
  return {
    available: false,
    warmUp: () => Promise.reject(new Error(NO_LOCAL_STT)),
    transcribe: () => Promise.resolve(''),
    busy: 0,
    firstFailure: NO_LOCAL_STT,
    failures: 0,
    dispose() {},
  }
}
