// 로컬 시뮬레이터 시험 전용 엔트리(제품 빌드에 들어가지 않음).
// 공식 시뮬레이터는 폰 화면 버튼을 자동으로 누를 수 없어서, 앱이 뜬 뒤 [마이크 듣기]를 대신 누른다.
// 실행: npm run sim:mic (scripts/sim-mic.ts)
async function main() {
  if (!['127.0.0.1', 'localhost'].includes(location.hostname)) throw new Error('loopback simulator only')
  await import('../../src/main')
  document.querySelector<HTMLButtonElement>('#btn-mic')!.click()
  const note = document.querySelector('#mic-note')!
  new MutationObserver(() => console.log('NUNCHI_MIC ' + note.textContent)).observe(note, { childList: true, characterData: true, subtree: true })
  console.log('NUNCHI_MIC ' + note.textContent)
}
void main()
