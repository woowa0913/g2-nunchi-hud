// 시험 문장을 ElevenLabs 기본 음성으로 만들어 로컬 캐시(git 제외)에 둔다. 이미 있으면 다시 만들지 않는다(재과금 방지).
// 중계 서버의 시험 전용 경로(/api/nunchi-tts, NUNCHI_TTS_TEST=1일 때만 열림)를 부른다. 키·접근 코드는 출력하지 않는다.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ROOT } from './lib'

export const TTS_DIR = join(ROOT, 'scripts', 'g2sim', '.tts-cache')
const RELAY = 'https://g2-nunchi-coach.vercel.app'

function accessCode(): string {
  const line = readFileSync(join(ROOT, '.env'), 'utf8').split('\n').find(l => l.startsWith('NUNCHI_ACCESS_CODE='))
  const code = line?.slice('NUNCHI_ACCESS_CODE='.length).trim()
  if (!code) throw new Error('.env에 NUNCHI_ACCESS_CODE가 없음')
  return code
}

export const ttsPath = (text: string, voice: string) =>
  join(TTS_DIR, `${voice}-${createHash('sha1').update(text).digest('hex').slice(0, 12)}.pcm`)

/** 16kHz mono s16le PCM 파일 경로를 돌려준다(캐시 우선) */
export async function ttsPcm(text: string, voice: 'female' | 'male' = 'female'): Promise<{ path: string; cached: boolean }> {
  mkdirSync(TTS_DIR, { recursive: true })
  const path = ttsPath(text, voice)
  if (existsSync(path)) return { path, cached: true }
  const res = await fetch(`${RELAY}/api/nunchi-tts`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-nunchi-code': accessCode() },
    body: JSON.stringify({ text, voice }),
  })
  if (!res.ok) throw new Error(`TTS 실패 HTTP ${res.status}`)
  const body = (await res.json()) as { audio?: string }
  if (!body.audio) throw new Error('TTS 응답에 소리가 없음')
  writeFileSync(path, Buffer.from(body.audio, 'base64'))
  return { path, cached: false }
}

if (process.argv[1]?.endsWith('tts-cache.ts')) {
  const { DIALOGS } = await import('./coach-loop')
  for (const text of DIALOGS.work.lines) {
    const r = await ttsPcm(text)
    console.log(`${r.cached ? '캐시' : '생성'} ${text}`)
  }
}
