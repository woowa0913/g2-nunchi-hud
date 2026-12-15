// 캔버스 그리기 호출을 순서대로 기록한다. 실제 픽셀 대신 호출 목록이 같으면 화면도 같다.
export function recorder() {
  const calls: unknown[] = []
  let font = '20px x'
  const state: Record<string, unknown> = {}
  const size = () => Number(/(\d+)px/.exec(font)?.[1] ?? 20)
  const ctx = new Proxy({} as Record<string | symbol, unknown>, {
    get(_, key) {
      if (key === 'measureText') return (t: string) => {
        let w = 0
        for (const c of t) w += c.charCodeAt(0) < 128 ? 0.5 : 1
        return { width: Math.round(w * size() * 100) / 100 }
      }
      if (key === 'font') return font
      if (typeof key === 'string' && key in state) return state[key]
      return (...args: unknown[]) => { calls.push([key, ...args]) }
    },
    set(_, key, value) {
      if (key === 'font') font = value
      else state[key as string] = value
      calls.push(['set', key, value])
      return true
    },
  })
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls }
}
