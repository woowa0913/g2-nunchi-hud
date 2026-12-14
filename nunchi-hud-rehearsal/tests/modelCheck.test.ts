import { createHash, randomBytes } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { MODEL_BYTES, MODEL_SHA256, checkModelBytes, checkModelResponse, fetchVerifiedModel } from '../src/asr/modelCheck'
import { sha256Js } from '../src/asr/sha256'

const MODEL = new URL('../public/voice/ggml-base-q5_1.bin', import.meta.url)
const html = new TextEncoder().encode('<!doctype html><html><head><title>눈치 HUD</title></head></html>')

describe('음성 모델 검증', () => {
  it('순수 JS SHA-256이 node crypto와 같다(블록 경계 길이 포함)', () => {
    for (const n of [0, 1, 55, 56, 63, 64, 65, 119, 120, 1000, 70_001]) {
      const buf = randomBytes(n)
      expect(sha256Js(new Uint8Array(buf))).toBe(createHash('sha256').update(buf).digest('hex'))
    }
  })

  it('SPA 대체 응답(HTTP 200 text/html)은 모델로 받지 않고 원인을 말한다', () => {
    expect(() => checkModelResponse(200, 'text/html; charset=utf-8', 611)).toThrow(/웹페이지\(HTML\)/)
    expect(() => checkModelResponse(404, 'text/plain', 10)).toThrow(/npm run model/)
    expect(() => checkModelResponse(200, 'application/octet-stream', 1234)).toThrow(/크기가 달라요/)
    expect(() => checkModelResponse(200, 'application/octet-stream', MODEL_BYTES)).not.toThrow()
    // 앱 패키지 호스트가 형식을 안 붙이거나 크기를 안 줘도 통과하고 바이트 검사로 넘긴다
    expect(() => checkModelResponse(200, null, null)).not.toThrow()
  })

  it('형식 헤더가 없어도 HTML 바이트·잘린 파일·다른 파일을 거른다', async () => {
    await expect(checkModelBytes(html)).rejects.toThrow(/웹페이지\(HTML\)/)
    await expect(checkModelBytes(new Uint8Array(1000))).rejects.toThrow(/크기가 달라요/)
    const fake = new Uint8Array(MODEL_BYTES)
    await expect(checkModelBytes(fake)).rejects.toThrow(/ggml/)
    fake.set([0x6c, 0x6d, 0x67, 0x67])
    await expect(checkModelBytes(fake, async () => 'ab'.repeat(32))).rejects.toThrow(/손상/)
  })

  it('fetchVerifiedModel: HTML 응답은 명확한 오류, 네트워크 오류도 구분', async () => {
    const htmlFetch = (async () => new Response(html, { headers: { 'content-type': 'text/html' } })) as typeof fetch
    await expect(fetchVerifiedModel('http://x/voice/m.bin', htmlFetch)).rejects.toThrow(/웹페이지\(HTML\)/)
    const down = (async () => { throw new TypeError('Failed to fetch') }) as typeof fetch
    await expect(fetchVerifiedModel('http://x/voice/m.bin', down)).rejects.toThrow(/네트워크/)
  })

  it.skipIf(!existsSync(MODEL))('저장소의 실제 모델(npm run model)은 통과한다', async () => {
    const bytes = new Uint8Array(readFileSync(MODEL))
    const ok = (async () => new Response(bytes, { headers: { 'content-type': 'application/octet-stream' } })) as typeof fetch
    const got = await fetchVerifiedModel('http://x/voice/m.bin', ok)
    expect(got.length).toBe(MODEL_BYTES)
    expect(createHash('sha256').update(got).digest('hex')).toBe(MODEL_SHA256)
  })
})
