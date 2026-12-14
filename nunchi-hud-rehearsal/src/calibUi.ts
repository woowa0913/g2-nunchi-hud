// 화자 구분 음량 문턱 설정(폰 화면). 실기기 안경 마이크 음량을 아직 모르므로,
// 진단 줄의 dB(나/상대가 각각 말했을 때)를 보고 오너가 여기서 문턱을 맞춘다. 값은 이 폰 WebView에만 저장한다.
import { DEFAULT_CALIB, type LevelCalib } from './hud/speaker'

const KEY = 'nunchi.levelCalib'

function valid(c: unknown): c is LevelCalib {
  const v = c as LevelCalib
  return Boolean(v) && Number.isFinite(v.meAtLeast) && Number.isFinite(v.otherAtMost) && v.otherAtMost <= v.meAtLeast && v.meAtLeast <= 0
}

export function loadCalib(): LevelCalib {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    if (valid(saved)) return saved
  } catch {
    // 저장소를 못 쓰면 기본값
  }
  return { ...DEFAULT_CALIB }
}

/** 진단 칸 아래에 문턱 입력 두 개를 붙인다. 바뀔 때마다 저장하고 onChange로 알린다 */
export function mountCalib(after: Element, onChange: (c: LevelCalib) => void) {
  let calib = loadCalib()
  const box = document.createElement('details')
  box.className = 'calib'
  box.innerHTML = `
    <summary>화자 구분 음량 문턱 (dBFS)</summary>
    <label>나(착용자) ≥ <input id="calib-me" type="text" inputmode="numeric" size="4" /></label>
    <label>상대 ≤ <input id="calib-other" type="text" inputmode="numeric" size="4" /></label>
    <small>진단 칸 "마지막 ○dBFS"를 보고 맞춥니다. 사이 값은 '애매'로 보고 추천을 바꾸지 않습니다.</small>
    <div id="calib-msg" class="calib-msg"></div>`
  after.insertAdjacentElement('afterend', box)
  const me = box.querySelector<HTMLInputElement>('#calib-me')!
  const other = box.querySelector<HTMLInputElement>('#calib-other')!
  const msg = box.querySelector<HTMLDivElement>('#calib-msg')!
  me.value = String(calib.meAtLeast)
  other.value = String(calib.otherAtMost)
  for (const input of [me, other]) {
    input.addEventListener('focus', () => input.select()) // 탭하면 통째로 바꿔 쓰게
    input.addEventListener('input', () => {
      const next = { meAtLeast: Number(me.value), otherAtMost: Number(other.value) }
      if (!valid(next)) {
        msg.textContent = '숫자를 확인해 주세요 (0 이하, 상대 ≤ 나)'
        return
      }
      calib = next
      try {
        localStorage.setItem(KEY, JSON.stringify(calib))
      } catch {
        // 저장 못 해도 이번 실행에는 적용
      }
      msg.textContent = `적용됨: 나 ≥ ${calib.meAtLeast}, 상대 ≤ ${calib.otherAtMost}`
      console.log('NUNCHI_CALIB ' + JSON.stringify(calib))
      onChange(calib)
    })
  }
}
