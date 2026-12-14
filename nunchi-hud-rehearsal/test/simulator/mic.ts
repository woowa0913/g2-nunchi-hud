// 로컬 시뮬레이터 시험 전용 엔트리(제품 빌드에 들어가지 않음).
// 공식 시뮬레이터는 폰 화면 버튼을 자동으로 누를 수 없어서, 앱이 뜬 뒤 [마이크 듣기]를 대신 누른다.
// 실행: README '공식 시뮬레이터 + 가상 마이크로 시험하기' (?source=phone 이면 폰 마이크)
async function main() {
  if (!['127.0.0.1', 'localhost'].includes(location.hostname)) throw new Error('loopback simulator only')
  await import('../../src/main')
  // ?source=phone 이면 SDK 폰 마이크(AudioInputSource.Phone) 경로를 시험한다.
  if (new URLSearchParams(location.search).get('source') === 'phone') {
    const radio = document.querySelector<HTMLInputElement>('#mic-source input[value="phone"]')!
    radio.checked = true
    radio.dispatchEvent(new Event('change', { bubbles: true }))
  }
  document.querySelector<HTMLButtonElement>('#btn-mic')!.click()
  const note = document.querySelector('#mic-note')!
  new MutationObserver(() => console.log('NUNCHI_MIC ' + note.textContent)).observe(note, { childList: true, characterData: true, subtree: true })
  console.log('NUNCHI_MIC ' + note.textContent)
}
void main()
