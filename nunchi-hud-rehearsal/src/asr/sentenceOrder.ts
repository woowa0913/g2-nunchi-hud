// 받아쓰기는 문장마다 걸리는 시간이 달라 나중 문장이 먼저 올 수 있다. 말한 순서대로 내보낸다.

interface Place {
  deliver?: () => void
}

/** 앞 문장을 waitMs까지 기다린다. 그래도 안 오면 앞 문장을 버리고 새 문장을 내보낸다(대화는 최신 말이 중요) */
export function createSentenceOrder(waitMs: number) {
  let line: Place[] = []

  function release() {
    while (line[0]?.deliver) line.shift()!.deliver!()
  }

  return {
    /** 말이 끝났을 때 자리를 맡는다. 돌려준 함수에 내보낼 일을 넘기면 차례가 왔을 때 부른다 */
    reserve(): (deliver: () => void) => void {
      const place: Place = {}
      line.push(place)
      return deliver => {
        place.deliver = deliver
        release()
        if (!line.includes(place)) return
        setTimeout(() => {
          if (!line.includes(place)) return
          const at = line.indexOf(place)
          line = line.filter((other, i) => i >= at || other.deliver)
          release()
        }, waitMs)
      }
    },
    /** 맡아 둔 자리를 모두 버린다. 늦게 온 문장도 내보내지 않는다 */
    clear() {
      line = []
    },
  }
}
