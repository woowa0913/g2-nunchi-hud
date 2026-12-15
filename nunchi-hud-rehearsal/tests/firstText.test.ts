import { describe, expect, it } from 'vitest'
import { firstText } from '../src/asr/firstText'

const later = <T,>(v: T, ms: number) => new Promise<T>(r => setTimeout(() => r(v), ms))

describe('firstText(실시간·일괄 받아쓰기 겹치기)', () => {
  it('먼저 온 글자를 쓴다', async () => {
    expect(await firstText(later('실시간', 30), later('일괄', 5))).toEqual({ text: '일괄', which: 1 })
  })
  it('먼저 온 쪽이 null이면 다른 쪽 글자를 기다린다', async () => {
    expect(await firstText(later(null, 1), later('일괄', 10))).toEqual({ text: '일괄', which: 1 })
  })
  it('빈 글자가 먼저 와도 다른 쪽 글자를 기다리고, 글자가 없을 때만 빈 글자를 쓴다', async () => {
    expect(await firstText(later('실시간', 10), later('', 1))).toEqual({ text: '실시간', which: 0 })
    expect(await firstText(later(null, 10), later('', 1))).toEqual({ text: '', which: 1 })
  })
  it('둘 다 실패하면 null', async () => {
    expect(await firstText(later(null, 1), Promise.reject(new Error('x')))).toBeNull()
  })
})
