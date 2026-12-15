# 눈치코치 — Even Hub 문서 준수 점검

- 점검일: 2026-12-14 · 기준 커밋: main a545743 → 브랜치 `fix/evenhub-compliance-mic-diag`
- 앱: `com.woowa0913.nunchihud` · SDK 0.0.16 · 시뮬레이터 0.9.5 · CLI 0.3.x
- 근거 문서: https://hub.evenrealities.com/docs 의 build·ship·test·reference 페이지(2026-12-14 웹에서 다시 읽음). SDK 정본은 `node_modules/@evenrealities/even_hub_sdk/dist/index.d.ts`
- 표기: **통과** / **고침**(점검 때 미통과 → 이 브랜치에서 고침) / **미통과**(남음) / **오너**(오너 결정·작업 필요) / **해당없음**
- 경로는 `nunchi-hud-rehearsal/` 기준. 검증은 단위 테스트(vitest)와 공식 시뮬레이터에서만 함. **실기기 결과 아님**

## 1. 매니페스트 (app.json)

| 항목 | 결과 | 근거(파일:줄) | 문서 |
|---|---|---|---|
| package_id 역도메인·소문자·하이픈 없음 | 통과 | app.json:2 | /docs/ship/app-submission |
| edition "202601" | 통과 | app.json:3 | /docs/ship/packaging |
| name ≤20자, "Even" 없음 | 통과("눈치코치") | app.json:4 | /docs/ship/app-submission |
| version x.y.z | 통과(1.0.0). 다음 업로드는 더 높은 버전 필요 | app.json:5 | /docs/reference/versioning |
| min_sdk_version = 설치 SDK | 통과(0.0.16) | app.json:6, package.json | /docs/ship/app-submission |
| min_app_version 재현 가능하게 도장 | 고침 — `pack`에 `--sdk-ver 0.0.16` 추가(→ 2.2.10 도장 확인) | package.json:10 | /docs/ship/packaging |
| entrypoint가 빌드 안에 있음 | 통과(`evenhub pack` 검증 통과) | app.json:7 | /docs/ship/packaging |
| permissions 배열·desc 1–300자 | 통과(96자·93자) | app.json:8–17 | /docs/ship/packaging |
| 쓰는 권한만 선언 | 고침 — `phone-microphone` 추가(SDK 폰 마이크 경로가 실제로 씀), `g2-microphone` 유지 | app.json:10,14 · src/asr/sdkMic.ts:99 | /docs/ship/app-submission |
| supported_languages | 통과(ko) | app.json:18 | /docs/ship/packaging |
| network 화이트리스트(전체 origin) | 충족 — `https://g2-nunchi-coach.vercel.app`(중계: AI 해석·받아쓰기 토큰), `https://api.elevenlabs.io`·`wss://api.elevenlabs.io`(받아쓰기). 말소리는 ElevenLabs로, 글자·화자 추정·쉼은 중계를 거쳐 OpenAI로. wss 항목이 심사·실기기에서 받아들여지는지는 실기기 확인 필요 | app.json, src/asr/cloudStt.ts, src/services/relayDecode.ts | /docs/build/networking |
| API 키를 .ehpk에 넣지 않음 | 통과 — 빌드 때 `.env`를 안 읽고 `VITE_LLM_API_KEY`를 빈 값으로 고정 | vite.config.ts:10,39–41 | /docs/ship/packaging |

## 2. 입력·종료·수명 주기

| 항목 | 결과 | 근거 | 문서 |
|---|---|---|---|
| 루트 페이지 두 번 탭 → `shutDownPageContainer(1)` | 고침 — 예전엔 앱에서 뺐음(심사 반려 사유). 지금은 시스템 종료 확인 창 호출 | src/glasses/input.ts:29 · src/main.ts:119–121 | /docs/build/page-lifecycle, /docs/ship/app-submission |
| 앱 자체 종료 UI·모드 0 금지 | 통과 — 둘 다 없음 | src/main.ts:121 | 같음 |
| 종료 확인 뒤 마이크 해제·구독 해제 | 통과(코드) — SYSTEM_EXIT/ABNORMAL_EXIT → cleanup → `mic.dispose()` | src/main.ts:122–128 | /docs/ship/app-submission |
| 이벤트 받는 컨테이너 1개 | 통과 | src/glasses/render.ts:73 | /docs/build/display |
| 0값 생략 처리(sysEvent 있을 때만 CLICK) | 통과 | src/glasses/input.ts:13–21 | /docs/build/device-apis |
| 포그라운드 진입/이탈·IMU를 탭으로 세지 않음 | 통과(테스트 추가) | tests/glassesInput.test.ts | /docs/build/contextual-menu |
| 길게 누르기는 보조 수단, 다른 길 있음 | 고침 — 길게 누르기 = 마이크, 같은 동작을 앱 메뉴에도 둠 | src/glasses/input.ts:11,31 | /docs/build/device-apis |
| 앱 메뉴 항목: 32바이트 이하·ID≠0·자체 종료 항목 없음 | 통과(새로 추가, 테스트) | src/glasses/render.ts:81 · tests/glassesInput.test.ts | /docs/build/contextual-menu |
| 백그라운드 뒤 마이크 복구 | 고침 — 화면 복귀 시 소리가 2초 넘게 끊겼으면 같은 출처로 다시 열기 | src/main.ts:132 · src/asr/sdkMic.ts:146–152 | /docs/build/background-lifecycle |
| 상태 저장·복원(콜드 스타트) | 미통과(경미) — 회사/연애 모드가 재시작 때 기본값으로 돌아감. 대화 내용은 개인정보 원칙상 저장 안 함 | src/hud/controller.ts | /docs/build/background-lifecycle |

## 3. 장치 API (마이크)

| 항목 | 결과 | 근거 | 문서 |
|---|---|---|---|
| 브라우저 getUserMedia·Web Speech에 기대지 않음(Even 앱) | 통과 — Even 앱에선 SDK `audioControl`만 씀. 로컬·Chrome만 웹 음성 | src/asr/route.ts:22–28 | /docs/build/device-apis |
| 안경 마이크는 `createStartUpPageContainer` 뒤에 | 통과 | src/main.ts:102–104 | /docs/build/device-apis |
| 폰 화면 마이크 = SDK `audioControl(true, Phone)` | 고침 — 폰 화면에서 '안경 마이크/폰 마이크' 선택. Even 앱에선 SDK 경로 우선, 실패 시 다른 SDK 출처로 | src/asr/route.ts · src/asr/micController.ts · src/ui.ts | /docs/build/device-apis |
| PCM 16kHz s16le mono 처리 | 통과 | src/asr/segmenter.ts:35–42 | /docs/build/device-apis |
| 사용자가 켰을 때만 듣기 | 통과 | src/asr/micController.ts | /docs/reference/faq |
| 카메라·앨범·위치 | 해당없음 | — | /docs/build/device-apis |

## 4. 디스플레이·디자인

| 항목 | 결과 | 근거 | 문서 |
|---|---|---|---|
| 576×288 안, 컨테이너 ≤8(텍스트 7개) | 통과 — 진단 줄 y252+36=288 | src/glasses/render.ts:15–26 | /docs/build/display |
| containerName ≤16자, 글자 수 제한 | 통과(한 줄 44칸 맞춤) | src/glasses/render.ts · src/asr/diag.ts | /docs/build/display |
| 이모지 없음, 글꼴에 있는 글자만 | 통과 — 진단 줄은 ASCII·한글만 | src/asr/diag.ts | /docs/build/design-guidelines |
| 스토어 아이콘 24×24 1비트·2×2 블록 | 통과(스크립트로 확인: 2색, 외톨이 픽셀 0) | store/icon.png | /docs/build/design-guidelines |
| 스크린샷 = 실제 렌더 | 고침 — 진단 줄이 생겨 시뮬레이터 스크린샷을 새로 찍어 교체 | store/screenshots/ | /docs/ship/app-submission |

## 5. 첫 실행·잠금 상태·개인정보

| 항목 | 결과 | 근거 | 문서 |
|---|---|---|---|
| 첫 실행에 검은 화면·무한 로딩 없음 | 통과(시뮬레이터) — 첫 화면에 조작 안내 | src/hud/controller.ts:121–139 | /docs/ship/app-submission |
| 폰 잠금 상태에서 안경+링만으로 핵심 흐름 | 고침(코드) — 마이크를 폰 버튼 없이 안경 길게 누르기/메뉴로 켬. 실제 5분 잠금 시험은 베타 빌드로만 가능 → 미확인 | src/glasses/input.ts | /docs/test/beta-testing |
| 개인정보처리방침이 모든 권한을 다룸 | 오너 — 초안 작성(store/privacy-policy.md), 게시·포털 등록은 오너 | store/privacy-policy.md | /docs/ship/app-submission |
| 의료·금융 조언 등 금지 콘텐츠 | 통과 — 진단·조종 화법은 PRD 비목표 | docs/PRD-제품화.md | /docs/ship/app-submission |
| 패키지 실용 상한 약 10MB | 통과(가벼운 판) — `npm run pack:lite`로 Whisper 모델·WASM을 빼 약 0.2MB. 오너 결정 2026-12-15(아래 7절) | vite.config.ts NUNCHI_LITE | /docs/reference/faq |

## 6. 실기기 받아쓰기 실패(오너 보고, a545743)에 대한 조치

- 원인은 실기기 로그 없이 확정 못 함(폴드가 USB로 연결돼 있지 않아 logcat 불가)
- 의심 지점과 조치
  - 오디오 출처 필터: 호스트가 `source`를 안 붙이거나 다르게 붙이면 소리를 통째로 버렸음 → 필터 제거(시뮬레이터 0.9.5는 폰 마이크 소리에 source가 없음을 확인) — src/asr/sdkMic.ts:136
  - 모델(60MB)을 다 읽은 뒤에야 마이크를 열었음 → 마이크 먼저 열고 모델은 함께 읽음. 소리 문제와 모델 문제를 따로 볼 수 있음
  - 오류가 폰 화면에만 나왔음 → 안경 맨 아래 진단 줄 + 폰 화면 단계 목록 추가
  - 안경에서 마이크를 켤 방법이 없었음(폰 버튼만) → 길게 누르기·앱 메뉴
  - WebView가 메모리 부족으로 다시 뜨면 흔적이 없었음 → 마지막 진단을 저장해 다음 실행 때 표시
- 진단 표시(안경 맨 아래 한 줄): `안경O 소리738K/0 말1 모델O0.4s 글1/0`
  - `안경O` 마이크 열림(X=실패, ..=여는 중) → `소리` 받은 PCM 양/지금 소리 크기(RMS) → `말` 잘린 말 덩어리 수 → `모델` 로드 결과·걸린 시간(로딩 중이면 `12s..`) → `글` 받아쓴 횟수/빈 결과
  - 실패하면 `X 원인 문장`. 폰 화면에는 1~5단계와 원문 오류를 함께 표시

## 7. 오너 결정

- **2026-12-15 결정: 스토어 업로드는 Whisper를 뺀 가벼운 판(`npm run pack:lite`).** 받아쓰기는 ElevenLabs(실시간 → 중계 일괄)만 쓰고, 둘 다 실패하면 안경에 다시 말해 달라는 안내를 띄운다. Whisper는 개발 서버·시뮬레이터 경로에만 남긴다. 58MB 판은 CLI 업로드가 30초 제한에 걸려 세 번 실패했다.
- (이전 검토) 패키지 58MB(실용 상한 약 10MB)
  - A. 지금대로(base Q5_1 57MB): 인식률 최상, BLE 설치 느림·실패 위험
  - B. tiny Q5_1(약 31MB)로 교체: 크기 절반, 한국어 인식률 하락
  - C. 모델을 첫 실행 때 내려받기(`network` 권한 + 우리 서버 화이트리스트, 캐시): 패키지 약 5MB, 첫 실행에 네트워크 필요·권한·개인정보 문구 추가
  - D. 받아쓰기를 서버 STT로(프록시 서버): 패키지 수 MB, 소리가 밖으로 나감(개인정보 원칙 변경)
  - **추천: 실기기에서 A로 받아쓰기가 실제로 되는지 진단 줄로 먼저 확인 → 되면 C**. 기능 축소(B)·원칙 변경(D)은 되돌리기 어려워 보류
- 탭 = 예시 문장(리허설용) 유지 여부. 실사용이면 탭 = 마이크 켜기/끄기가 자연스러움(문서상 문제는 없음)
- 개인정보처리방침 게시 URL·문의처, 다음 업로드 버전 번호·변경 기록

## 8. 실기기에서 확인할 것(시뮬레이터로는 못 봄)

- 두 번 탭 → 시스템 종료 확인 창이 뜨는지, 확인 후 폰 WebView도 닫히는지, 이어서 Conversate가 재시작 없이 뜨는지(시뮬레이터 0.9.5는 확인 창 대신 빈 화면을 그림)
- 길게 누르기가 앱에 오는지(OS가 가져가면 메뉴로), 메뉴에 "마이크 켜기/끄기"가 보이는지
- 마이크 진단 줄이 어느 단계에서 멈추는지: 열림 → 소리 → 말 덩어리 → 모델 → 글
  - `소리`가 0이면 오디오 이벤트 자체가 안 옴(권한·호스트), RMS가 50 아래면 문턱(segmenter `minRms`) 조정 필요, `모델`이 오래 `..`면 로드·메모리 문제
- 폰 마이크(SDK) 선택 시 권한 창(phone-microphone)과 소리 수신
- 베타 빌드로 폰 잠금 5분 시험, 잠금 해제 뒤 마이크 복구
