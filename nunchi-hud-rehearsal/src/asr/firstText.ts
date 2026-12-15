/** 두 받아쓰기 중 먼저 온 글자(null 아님)를 쓴다. 둘 다 null이면 null. which: 0 = 첫째, 1 = 둘째 */
export function firstText(a: Promise<string | null>, b: Promise<string | null>): Promise<{ text: string; which: 0 | 1 } | null> {
  return new Promise(resolve => {
    let left = 2
    const take = (text: string | null, which: 0 | 1) => {
      if (left <= 0) return
      if (text !== null) {
        left = 0
        return resolve({ text, which })
      }
      if (--left === 0) resolve(null)
    }
    void a.then(t => take(t, 0), () => take(null, 0))
    void b.then(t => take(t, 1), () => take(null, 1))
  })
}
