// 마이크 진단을 안경 맨 아래 줄과 폰 화면에 그린다.
import { hudDiagLine, phoneDiagText, type DiagStore } from './diag'

/** renderGlasses = 안경 진단 줄(없으면 무시), setPhone = 폰 진단 칸 */
export function startDiagPainter(diag: DiagStore, renderGlasses: (line: string) => void, setDiag: (text: string) => void) {
  // 진단은 오디오마다 바뀌므로 1초에 한 번만 그린다(안경 BLE 큐를 막지 않게).
  // WebView가 모델을 읽다 메모리 부족으로 죽으면 페이지가 새로 뜬다. 그래서 마지막 진단을 남겨 두고 다음 실행 때 보여 준다.
  const LAST_DIAG_KEY = 'nunchi.lastMicDiag'
  let lastDiag = ''
  try {
    lastDiag = localStorage.getItem(LAST_DIAG_KEY) ?? ''
  } catch {
    // 저장소를 못 쓰는 환경이면 지난 진단 없이 시작한다
  }
  function paintDiag() {
    const d = diag.value
    renderGlasses(hudDiagLine(d))
    const idle = d.open === 'off' && !d.error && !d.modelError && d.chunks === 0
    if (idle) {
      if (lastDiag) setDiag(`지난 실행의 마지막 진단(마이크를 켠 채 앱이 다시 시작됨):\n${lastDiag}`)
      return
    }
    const text = phoneDiagText(d)
    setDiag(text)
    try {
      // 웹 음성(브라우저·G2 Simulator 맥 마이크)은 모델을 읽지 않아 페이지가 죽을 일이 없으므로 남기지 않는다.
      const webSpeech = d.source === 'web' || d.source === 'mac'
      if (webSpeech || (d.open === 'off' && !d.error && !d.modelError)) localStorage.removeItem(LAST_DIAG_KEY) // 정상으로 끔
      else localStorage.setItem(LAST_DIAG_KEY, text)
    } catch {
      // 무시: 진단 보조 기능
    }
  }
  setInterval(paintDiag, 1000)
  diag.subscribe(() => queueMicrotask(paintDiag))
}
