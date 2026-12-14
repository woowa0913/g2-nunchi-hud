// 음성 모델 파일 검증. 모델이 없으면 개발 서버·런처가 index.html(SPA 대체 응답, HTTP 200)을 돌려주는데,
// 그걸 모델로 넘기면 whisper가 "Failed to initialize whisper context"만 남겨 원인을 알 수 없었다(2026-12-14 실기기).
// 그래서 받기 전후에 응답 형식·크기·첫 바이트·SHA-256을 보고 사람이 읽을 이유를 낸다.
import { sha256Hex } from './sha256'

// scripts/fetch-model.mjs와 같은 값. 모델을 바꾸면 둘 다 바꾼다.
export const MODEL_FILE = 'ggml-base-q5_1.bin'
export const MODEL_BYTES = 59_707_625
export const MODEL_SHA256 = '422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898'
const GGML_MAGIC = [0x6c, 0x6d, 0x67, 0x67] // 'lmgg' = 0x67676d6c little-endian

export class ModelFileError extends Error {}

/** 응답 머리만 보고 거른다. contentLength는 헤더가 없으면 null */
export function checkModelResponse(status: number, contentType: string | null, contentLength: number | null): void {
  if (status === 404) throw new ModelFileError('음성 모델 파일이 앱에 없어요(HTTP 404). 개발자: npm run model')
  if (status < 200 || status >= 300) throw new ModelFileError(`음성 모델을 받지 못했어요(HTTP ${status})`)
  const type = (contentType ?? '').toLowerCase()
  if (type.includes('text/html')) {
    throw new ModelFileError('음성 모델 대신 웹페이지(HTML)가 왔어요 — 모델 파일이 서버에 없음. 개발자: npm run model')
  }
  if (type.startsWith('text/') || type.includes('json')) {
    throw new ModelFileError(`음성 모델 형식이 아니에요(${type.split(';')[0]})`)
  }
  if (contentLength !== null && contentLength !== MODEL_BYTES) {
    throw new ModelFileError(`음성 모델 크기가 달라요(${contentLength}B, 정상 ${MODEL_BYTES}B)`)
  }
}

/** 받은 바이트 전체를 본다. 크기·첫 바이트로 먼저 거르고 마지막에 SHA-256 */
export async function checkModelBytes(bytes: Uint8Array, hash = sha256Hex): Promise<void> {
  const head = String.fromCharCode(...bytes.subarray(0, 64)).trimStart().toLowerCase()
  if (head.startsWith('<')) {
    throw new ModelFileError('음성 모델 대신 웹페이지(HTML)가 왔어요 — 모델 파일이 서버에 없음. 개발자: npm run model')
  }
  if (bytes.length !== MODEL_BYTES) {
    throw new ModelFileError(`음성 모델 크기가 달라요(${bytes.length}B, 정상 ${MODEL_BYTES}B) — 받다 끊겼거나 다른 파일`)
  }
  if (!GGML_MAGIC.every((b, i) => bytes[i] === b)) throw new ModelFileError('음성 모델 파일 형식(ggml)이 아니에요')
  const got = await hash(bytes)
  if (got !== MODEL_SHA256) throw new ModelFileError(`음성 모델 파일이 손상됐어요(SHA-256 ${got.slice(0, 12)}…)`)
}

/** 모델을 받아 검증한 바이트를 돌려준다. fetchFn은 시험용 */
export async function fetchVerifiedModel(url: string, fetchFn: typeof fetch = fetch): Promise<Uint8Array> {
  let res: Response
  try {
    res = await fetchFn(url, { cache: 'no-store' })
  } catch (err) {
    throw new ModelFileError(`음성 모델을 받지 못했어요(네트워크: ${err instanceof Error ? err.message : String(err)})`)
  }
  // 압축해서 보냈으면 content-length는 압축 크기라 비교하지 않는다.
  const len = res.headers.get('content-encoding') ? null : res.headers.get('content-length')
  checkModelResponse(res.status, res.headers.get('content-type'), len ? Number(len) : null)
  const bytes = new Uint8Array(await res.arrayBuffer())
  await checkModelBytes(bytes)
  return bytes
}
