import { describe, it, expect, vi, afterEach } from 'vitest'
import { createSession } from './session'
import { instant, route, threshold } from './coach'
import { cases } from './cases'

describe('육아 전용 세션',()=>{
  it('정지 중에는 발화를 받지 않고 이어 들어도 옛 응답을 버린다',()=>{
    const session=createSession()
    expect(session.turn()).toBeUndefined()
    session.start()
    const first=session.turn()!
    session.pause()
    expect(session.turn()).toBeUndefined()
    session.start()
    expect(first.aborted).toBe(true)
    expect(session.turn()!.aborted).toBe(false)
  })
  it('다음 발화가 앞선 요청을 취소한다',()=>{
    const session=createSession()
    session.start()
    const first=session.turn()!
    const next=session.turn()!
    expect(first.aborted).toBe(true)
    expect(next.aborted).toBe(false)
  })
  it('분류가 맞을 때 각 문구와 침묵 규칙을 검사한다',()=>{
    for(const [text,expected,need,ban,previous] of cases.PARENT){
      const result=instant({mode:'PARENT',text,previous:previous?[previous]:[]},expected)
      if(expected==='quiet')expect(result).toBe('')
      else{
        expect(result).toMatch(need!)
        if(ban)expect(result).not.toMatch(ban)
        expect(result.length).toBeLessThanOrEqual(100)
      }
    }
  })
  afterEach(()=>vi.unstubAllGlobals())
  it('Jev가 모르는 선택지를 반환하면 조언을 만들지 않는다', async()=>{
    vi.stubEnv('NUNCHI_JEV_API_KEY','test')
    vi.stubGlobal('fetch',async()=>Response.json({answers:{coach:{choice:'bogus',probabilities:{bogus:threshold}}}}))
    try{
      await expect(route({mode:'PARENT',text:'안녕',previous:[]},new AbortController().signal)).rejects.toThrow('invalid Jev')
    }finally{vi.unstubAllEnvs()}
  })
})
