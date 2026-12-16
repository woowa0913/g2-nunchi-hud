# 눈치코치 (Nunchi Coach)

[![눈치코치 1분 광고 v5](https://img.youtube.com/vi/4iOoPAiREns/maxresdefault.jpg)](https://youtu.be/4iOoPAiREns)

▶ [1분 광고 v5 보기](https://youtu.be/4iOoPAiREns)

## 모드별 영상 (각 20초)

| 연애 모드 | 육아 모드 | 회사 모드 |
|---|---|---|
| [![연애 모드: 안경 화면에 '칭찬을 기다리는 중'과 추천 답 3개](docs/media/nunchi-coach-ad_v4_love-thumb.jpg)](https://youtu.be/cdd9HGy-kx0) | [![육아 모드: 아이 말에 공감하는 추천 답 3개](docs/media/nunchi-coach-ad_v4_parent-thumb.jpg)](https://youtu.be/3x4Oz3vsRNk) | [![회사 모드: 팀장 요청에 답 3개와 이유](docs/media/nunchi-coach-ad_v4_work-thumb.jpg)](https://youtu.be/aKyBPY4of0E) |
| ▶ [YouTube에서 보기](https://youtu.be/cdd9HGy-kx0) | ▶ [YouTube에서 보기](https://youtu.be/3x4Oz3vsRNk) | ▶ [YouTube에서 보기](https://youtu.be/aKyBPY4of0E) |

- 등장인물은 AI로 생성한 가상 인물입니다. 육아·회사 모드의 안경 화면 대화는 앱의 실제 대화 예시이고, 요약 숫자는 예시입니다.
- 이전 영상 파일: [광고 v3 + 모드별 v4(mp4, 약 1분 45초)](docs/media/nunchi-coach-ads_v3-v4.mp4) — v3 3막 안경 문구는 개발 중인 목표 문구입니다.

## 공통 메뉴에서 모드별 작업 시작하기

실행 앱은 `nunchi-hud-rehearsal/`입니다. 이 폴더에서 `npm ci` 후 `npm run dev`로 시작합니다. 최초 실행 시 음성 모델을 내려받습니다. 다른 터미널에서 같은 폴더의 `npm run simulate`를 실행합니다.

| 담당 | 수정할 파일 | 진입 방식 |
| --- | --- | --- |
| 회사 | `src/modes/work.ts`, `src/hud/workCoach.ts` | 바로 진입 → 시작 질문 2개(상대·자리, 건너뛰기 가능) |
| 연애 | `src/modes/love.ts` | 썸·연인, 소개팅, 오래된 연인 중 선택 후 진입 |
| 육아 | `src/modes/parenting.ts` | 바로 진입. 전용 해석은 연결 전 |

- 각자 자기 파일에서 `children: [{ key, label, decode }]`를 추가하면 하위 메뉴가 생깁니다. 생략하거나 빈 배열을 두면 바로 진입합니다. key는 같은 메뉴 안에서 고유하게 정하세요.
- 그룹 또는 하위 항목에 `decode`를 연결합니다. 하위 항목이 우선합니다. 인자와 결과는 `src/hud/controller.ts`의 `ControllerDeps['decode']`를 따릅니다. 회사는 하위 메뉴 없이 `ask`(시작 질문)를 씁니다. 아래 '회사 모드'를 보세요.
- 하위 항목에 `mode`를 적으면 그 항목은 상위 그룹 대신 해당 해석 모드의 프롬프트·룰·예시로 들어갑니다. 연애의 소개팅이 이렇게 `BLIND_DATE`를, 오래된 연인(1년 넘게 사귄 사이)이 `COUPLE`을 씁니다.
- 위아래로 이동하고 탭으로 선택합니다. 두 번 탭하면 직전 단계로 돌아가며 최상위에서는 종료 확인이 뜹니다. 마이크는 대화에 들어갈 때 켜집니다. 기존 회사·연애 음성 데모는 웹 화면의 체크박스를 켠 뒤 진입합니다.
- `npm test`와 `npm run build`로 확인합니다.

### 회사 모드(상대·자리·답변 유형)

- **시작 질문 2개**: 회사에 들어가면 마이크를 켠 채 "상대는?"(상사·동료·후배·고객·건너뛰기), "어떤 자리?"(회의·1on1·보고·협상·잡담·건너뛰기)를 묻습니다. 위/아래로 고르고 탭. 답하지 않고 대화가 시작되면(말이 들어오면) 남은 질문은 건너뜁니다.
- **상대·자리 판단**: 고르지 않은 칸은 다듬는 단계(full) 응답의 `partner`·`place` 필드로 정합니다(별도 왕복 없음). 정해지기 전에는 매 턴 묻고(2턴 안, 못 하면 4턴 안. 그동안은 무난한 중립 답), 정해진 뒤에는 2턴마다 다시 묻습니다. AI는 근거가 분명할 때(`*_sure`), 또는 모르는 칸에 같은 짐작이 두 번 연속일 때 채택하고, 착용자가 고른 값은 AI가 2번 연속 분명히 다르게 볼 때만 바꿉니다.
- **답변 유형**: 일잘러(결론·일정·담당), 경청(맞장구·되묻기·요약), **관계 다지기**(노고 인정·감사·부드러운 완충). 확정 전에는 추천 1·2·3번이 이 순서로 하나씩 나오고, 착용자가 실제로 말한 답(추천 일치, 또는 추천과 유사도 0.35 이상인 내 말)의 유형을 세어 3번째 답에서 가장 많이 고른 유형으로 확정합니다(동률이면 가장 최근). 확정 뒤에는 3개 모두 그 유형으로 결만 다르게 냅니다. 상대·자리를 모르는 동안은 답 3개의 격식도 서로 다르게 해 착용자의 선택이 판단 근거가 됩니다.
- **안경 표시**: 제목과 상태 사이 가운데에 작게 `상사 · 회의 · 일잘러`(확정 전 `유형 1/3`).
- **대화 기록 화면**: 회사만 육아 전용 화면처럼 여러 줄 대화 기록을 아래 정렬로 쌓습니다(`src/glasses/chatCanvas.ts`). 상대는 왼쪽, 나는 오른쪽 말풍선(테두리 ink 180·2px), 같은 사람이 이어 말하면 한 말풍선, 긴 말은 뒤쪽 두 줄만 남깁니다. 들어가는 만큼(보통 3턴) 보이고 추천 1·2·3과 이유는 그 아래에 그대로. 다른 모드 화면은 그리기 호출까지 예전과 같습니다(`tests/conversationPixels.test.ts`). 시안: `test/simulator/work-chat.html`.
- **기억**: 회사는 앞 대화 7턴(새 턴이 오면 가장 오래된 1턴을 버림), 다른 모드는 6턴 그대로. 상대 요청·마감·약속은 다듬는 단계가 `memo`(40자)로 요약하고 다음 요청의 `ctx.notes`로 들고 갑니다.
- 다른 모드는 `ctx`를 보내지 않고, 서버 프롬프트도 예전과 글자까지 같습니다(`server/test/work.test.js`가 기준 사본과 비교).
- 텍스트 평가: `npx tsx scripts/work-eval.ts [--url <중계>]` → `e2e-shots/work-eval/`. 시뮬레이터 전후 비교(같은 캐시 음성): `npx tsx scripts/g2sim/work-sim.ts --ref <ref> --label <이름> [--ask 상사,회의] [--pick 1,1,0]`. 공유 시뮬레이터를 쓰지 않고 따로 띄운 공식 시뮬레이터(`--automation-port`)에 붙이려면 `G2SIM_RAW=1 G2SIM_API=http://127.0.0.1:<포트>`

- 아이디어: **박상우 · 추연경** (BOLD 2026 해커톤 공동 아이데이션)
- 원본: `BOLD2026-nunchi-hud-PC.zip`(2026-12-14 받음)을 풀어 그대로 옮김. `__MACOSX/`, `.DS_Store`, `node_modules/`, `dist/`, 예행연습 폴더 안의 `.git/`은 제외
- 제품화 기준: [docs/PRD-제품화.md](docs/PRD-제품화.md) — AI 키를 `.ehpk`에 넣지 않고 중계 서버 방식으로 간다

![시뮬레이터 안경 화면: 회사 모드 완곡한 거절](nunchi-hud-rehearsal/store/screenshots/1-tap.png)

## Even Hub 상태

- 패키지 `com.woowa0913.nunchihud`, 버전 1.3.2, 채널 **beta**(비공개). 공개 심사는 제출하지 않음
- 폰에 설치: 초대 메일의 베타 테스터 초대를 수락 → Even 앱에서 눈치코치 베타 빌드 설치

## 폴더 구조

```
00-SETUP.md              해커톤 전날 PC 점검표
사용법.md                 해커톤 진행·시연 방법 (쉬운 설명)
docs/PRD-제품화.md        Even Hub 실제 앱으로 만드는 PRD 초안
nunchi-hud/              해커톤 당일 시작 폴더(무인 랄프 루프용 지시문)
  PRD.md                 해커톤 PRD
  01-RALPH-PROMPT.md     당일 시작 프롬프트 (참고 자료)
  02-CONDITIONS.md       막혔을 때 분기·폴백 결정표
  tasks.json             T1~T6 작업 목록
  reference/             12/13 예행연습 기준본 사본(비교용, nunchi-hud-rehearsal과 같은 코드)
nunchi-hud-rehearsal/    ★ 실제로 돌아가는 G2 앱 (Vite + TypeScript + @evenrealities/even_hub_sdk 0.0.16)
  app.json               Even Hub 매니페스트 (com.woowa0913.nunchihud, 1.0.0)
  src/main.ts            앱 시작, 안경 연결, R1 입력 연결
  src/glasses/           안경 6개 텍스트 컨테이너 렌더링(render.ts), 입력 → 동작(input.ts), 조작 안내 문구(help.ts)
  src/services/nuanceEngine.ts  뉘앙스 해석 엔진(룰 폴백 + 선택적 LLM)
  src/hud/controller.ts  상태·데모 발화·모드 전환
  src/ui.ts              폰(WebView) 화면: 미리보기, 텍스트 입력, 마이크
  src/asr/               마이크 경로 선택(route.ts·micController.ts), G2 안경 마이크 + 폰 안 Whisper 받아쓰기(g2Mic.ts·segmenter.ts·localWhisper.ts·whisper.worker.ts), 웹 음성(browserSpeech.ts)
  public/voice/          Whisper 모델(npm run model로 받음, git 제외)과 라이선스
  src/capture/           평가용 대화 기록(개발 서버 전용, 배포 빌드에는 없음)
  replay/                기록한 대화 다시 보기 화면(개발 서버 전용)
  tests/                 엔진·마이크 분할·경로·입력 단위 테스트 (vitest)
  test/simulator/        공식 시뮬레이터 G2 마이크 시험 페이지(제품 빌드 제외)
  store/                 24×24 아이콘(make_icon.py), 스토어 문구, 시뮬레이터 스크린샷
  e2e-shots-rehearsal-1213/  12/13 예행연습 때 찍은 원본 스크린샷(git 제외)
```

## 실행 방법

```bash
cd nunchi-hud-rehearsal
npm ci
npm run model            # Whisper base Q5_1(60MB, MIT)을 public/voice/에 받고 SHA-256 확인. G2 마이크 받아쓰기에 필요
                         # (npm run dev·build 앞에서도 자동 실행. 모델이 없으면 개발 서버는 /voice/*.bin에 404, 빌드는 실패)
npm test                 # 단위 테스트
npm run dev              # http://localhost:5173 (브라우저 미리보기)
npm run simulate         # 다른 터미널: 공식 evenhub-simulator로 안경 화면
npm run e2e              # 시뮬레이터 자동 검증 16개(룰 폴백, 길게 누르기·앱 메뉴·두 번 탭 종료 포함) + e2e-shots/에 안경 스크린샷. E2E_LLM=1이면 .env의 LLM 사용
npm run e2e:g2sim        # G2 Simulator(0.7.0+) 로컬 모드 자동 검증 12단계: 모드 선택 화면·대화 중 밀기 무시·두 번 탭 왕복, 모델 실패 진단,
                         # 안경·폰 마이크 Whisper(가상 장치 PCM), 시스템 메뉴·백그라운드 복귀, 화자 구분(같은 PCM을 작게/크게),
                         # 데모 음성(/__g2sim/say, 맥 출력 음소거), 두 번 탭 종료. -- --mac-say 면 맥 마이크도. 증거: e2e-shots/g2sim/
npm run corpus -- --engine rules --judge off
                         # 모드별 점수표(시뮬레이터·음성 없음): 품질 지수·지연·AI 응답률·화자 정확도. 결과는 e2e-shots/corpus/
                         # --engine rules(룰) | gateway(개발 게이트웨이) | relay(중계), --judge on이면 .env의 JUDGE_* 모델이 채점, --mode 소개팅처럼 한 모드만
```

- 새 해석 모드는 `tests/corpus/dialogues.ts`의 `CORPUS`에 대화(문장마다 정답 숨은 뜻, 말 그대로면 `null`)나 평가하지 않는 이유를 적으면 점수표에 들어갑니다.
  장면·말투는 엔진의 `PROMPT_PROFILE`을 그대로 쓰고, 메뉴 항목에 `decode`가 있으면 그 해석기로 따로 평가합니다
- G2 Simulator 런처(`~/orca/projects/g2-simulator`, 0.7.0 이상)에서는 앱 목록의 **눈치코치**를 고르고 실행.
  런처가 캐시에 `public/voice`를 복사하고 `npm run model`로 확인한다(apps.json `copyFromWorktree`·`prepare`)
- 폰은 모델을 받은 뒤 형식(HTML 아님)·크기 59,707,625B·SHA-256을 확인하고 쓴다. 실패하면 진단에 원인이 그대로 나오고,
  실패한 받아쓰기 워커는 버리고 다음 시도에 새로 만든다. SDK 오디오 이벤트 로그(PCM 원음)는 `src/bridgePrivacy.ts`가 막는다
- 안경 조작(1.2.0):
  - **모드 선택 화면**(시작·두 번 탭으로 돌아옴): **위/아래 밀기** = 회사 · 연애 · 회사(데모) · 연애(데모) 고르기, **탭** = 시작, **두 번 탭** = 시스템 종료 확인 창(`shutDownPageContainer(1)`, 심사 필수).
  - **대화 화면**: 들어가면 **마이크가 자동으로 켜짐**(폰이 백그라운드에서 돌아와도 다시 켬). **탭** = 예시 문장(지금 모드 안에서만), **길게 누르기** 또는 **탭 후 길게(앱 메뉴)** = 마이크 끄기/켜기,
    **두 번 탭** = 대화 끝내기. 위/아래 밀기는 대화 중에 아무것도 바꾸지 않습니다(새 대화는 폰 화면 [새 대화]).
  - **요약 화면**: 대화를 끝낼 때마다 상대 말 수, 말한 추천 수, 답이 뜨기까지 걸린 시간(중앙값)을 보여 줍니다. **탭**이나 **두 번 탭** = 모드 선택으로.
    답이 뜨기 전에 다음 말로 넘어간 문장도 상대 말로 셉니다. 상대 말이 없으면 그 까닭을 적습니다. 세기만 하고 대화 글자는 쓰지도 보내지도 않습니다.
  - **데모 모드**: 맥 스피커가 대본 대화를 읽고(상대 = `Yuna (Premium)`, 나 = `Minsu (Enhanced)`, 모드마다 대본 2개), 안경 마이크가 그걸 받아써 해석합니다.
    나 차례에는 안경에 뜬 추천 답 중 가장 좋은 것을 읽어 '선택함' 표시까지 보여 줍니다. 앱 → 개발 서버(`/__g2sim/say`, G2 Simulator가 띄운 서버) → 맥 `say` 경로라
    G2 Simulator 실기기 모드(같은 맥, adb reverse)에서만 동작하고, 연결이 없으면 안경에 "맥 G2 Simulator 연결 필요"가 뜹니다. 데모에서는 화자를 추천 답 일치로만 가립니다.
  폰 화면 버튼도 같은 이름과 안경 조작을 함께 적어 둡니다.
- 안경 맨 아래 줄은 **마이크 진단**입니다(아래 '마이크' 참고). Even Hub 문서 점검표는 [docs/evenhub-compliance.md](docs/evenhub-compliance.md).
- 폰 화면 입력창 = 직접 문장 해석, [마이크 듣기 시작] = 아래 '마이크' 참고
- 실기기 테스트: `npx evenhub qr --url http://<맥 IP>:5173`

### 실제 대화 기록·다시 보기 (개발 서버 전용)

`npm run dev`로 연 폰 화면에서 "이 대화를 평가용으로 기록(개발용)"을 켜면 그 대화 하나만 기록합니다. 대화가 끝나면 꺼집니다. 상대에게 먼저 알리고 켜세요.

- 남기는 것: 들은 글자, 화자 판정과 근거, 음량·쉼, 빠른 답과 최종 답이 온 시간·뜬 시간, 말한 추천. 소리는 남기지 않습니다
- 맥의 `captures/`(git 제외)에 저장하고, 같은 맥의 `http://localhost:5173/replay/`에서 보고 지웁니다. 같은 와이파이의 다른 기기는 글자를 읽을 수 없습니다
  (G2 Simulator로 띄우면 시뮬레이터 캐시 안의 `captures/`에 따로 저장됩니다)
- 다시 보기에서 "눈치 점수 매기기"를 누르면 `.env`의 `JUDGE_*` 심판 모델이 문장별로 채점합니다. 누를 때마다 보낼 곳을 알리고,
  확인하면 상대가 한 말·앞 대화·앱의 답이 글자 그대로 그곳으로 나갑니다. 심판은 문장마다 여섯 항목까지 0~100점으로 매기고, 눈치 점수는 그 평균입니다. 60점보다 낮은 항목은 지적으로 남습니다
- "눈치 점수도 실시간으로"를 켜면 기록도 함께 켜지고, 앱이 답한 문장마다 그 말·앞 대화·앱의 답이 같은 심판 모델로 나갑니다.
  안경 위쪽에 첫 문장부터 `눈치 82`처럼 뜨고 문장마다 바뀌며, 대화를 끝내면 요약 화면 맨 앞에 나옵니다. 모든 모드를 채점합니다.
  안경에 뜨지 않은 답도 채점하지만, AI가 내 말로 본 문장의 뜨지 않은 답은 앞 문장에 대한 답이라 뺍니다.
  착용자가 아니라 앱의 해석과 추천을 채점한 점수입니다. 폰은 문장마다 점수만 받습니다
- "심판 지적 확인"에서 지적마다 맞음·틀림을 누르면 심판을 얼마나 믿을지 알 수 있습니다. 심판이 놓친 잘못은 여기에 나오지 않습니다
- "모드별 흐름"은 눈치 점수, 첫 답까지 걸린 시간, 말한 추천, AI 응답 없음이 주마다 어떻게 달라지는지 모드별로 보여 줍니다.
  한 주의 문장을 모두 모아 계산하고 데모 대화는 뺍니다. 문장이 적은 주는 속이 빈 점으로 표시합니다
- `http://localhost:5173/replay/?sample`은 지어낸 예시 대화로 같은 화면을 보여 줍니다. 저장하거나 보내지 않고, 실제 기록과 섞이지 않습니다.
  화면에 새 상태를 더하면 `replay/sampleConversations.ts`에도 예시를 더합니다. 주별 예시의 문장은 `replay/sampleExchanges.ts`에 있습니다
- 실제 대화에는 정답이 없어 눈치 점수는 `npm run corpus`의 품질 지수와 비교하지 않습니다
- `.env`의 `LLM_*` 게이트웨이를 켜면 개발 서버가 맥에서만 열려 폰으로는 기록할 수 없습니다
- 기록한 대화는 저장소나 시험에 넣지 않습니다. 문제를 찾으면 지어낸 문장을 `tests/corpus/dialogues.ts`에 적습니다

### 마이크 (키 없음)

[마이크 듣기 시작](폰) 또는 안경 길게 누르기·앱 메뉴로 켜고 끕니다. Even 앱에서는 폰 화면에서 **안경 마이크 / 폰 마이크**를 고릅니다.

| 환경 | 경로 |
|---|---|
| Even 앱(실기기, QR 개발 서버·베타 설치), 공식 evenhub-simulator | **SDK 마이크**(`audioControl(true, Glasses)` 기본, 폰 마이크 선택 시 `audioControl(true, Phone)`, PCM 16kHz) → 말소리 구간만 **ElevenLabs Scribe 실시간**(중계가 준 1회용 토큰으로 앱이 직접 연결)으로 보내고, 0.5초 쉬면 확정 → 해석. 실시간 확정이 1.2초 안에 안 오면 중계 경유 일괄 받아쓰기를 같이 띄우고, 둘 다 실패하면 **폰 안 Whisper base Q5_1(WASM)**(0.8초 쉼) |
| G2 Simulator 로컬(맥북) 모드 | 기본 **맥 마이크**(G2 Simulator가 넣은 SFSpeechRecognizer 대용, 폰 화면 출처 '맥 마이크(시뮬레이터)'). 출처를 **안경/폰 마이크**로 바꾸면 실기기와 같은 SDK → ElevenLabs(→ Whisper) 경로(공식 시뮬레이터 마이크 입력, 가상 장치 BlackHole로 PCM 주입 가능) |
| 일반 Chrome | 웹 음성(Web Speech API) |

- Even 앱 WebView는 웹 마이크(`getUserMedia`·Web Speech) 권한을 주지 않습니다. 그래서 실기기에서 예전 코드는 "마이크 권한이 거부됐어요"로 멈췄습니다.
- 마이크를 못 열면 다른 SDK 출처(안경↔폰)를 한 번 더 시도하고, 둘 다 안 되면 경로별 이유를 버튼 옆과 안경 진단 줄에 보여 줍니다. Even 앱 안에서는 웹 음성으로 넘어가지 않습니다.
- 마이크를 먼저 열고 모델(60MB)은 그동안 읽습니다. 처음 한 번 몇 초 걸립니다.
- **진단 줄**(안경 맨 아래): `안경O 소리738K/0 말1(-39나) 모델O0.4s 글1/0` = 마이크 열림 → 받은 소리 양/지금 RMS → 말 덩어리 수(마지막 덩어리 dBFS·화자 판정) → 모델 로드(로딩 중이면 `12s..`) → 받아쓴 횟수/빈 결과. 실패하면 `X 원인`. 폰 화면에는 1~5단계 목록과 원문 오류가 나오고, 앱이 마이크를 켠 채 다시 시작되면 지난 진단을 보여 줍니다. 원음은 메모리에서만 쓰고 지우며 파일·네트워크로 보내지 않습니다.
- 공식 시뮬레이터 + 가상 마이크로 시험하기:
  ```bash
  LLM_API_URL= npx vite --port 5184 --strictPort
  npx evenhub-simulator "http://localhost:5184/test/simulator/mic.html" --aid "coreaudio:BlackHole2ch_UID" --automation-port 9912
  # 폰 마이크(SDK) 경로: mic.html?source=phone
  say -v Yuna -a "BlackHole 2ch" "아, 네. 한번 생각해 볼게요."
  ```

### 화자 구분 (나 / 상대)

마이크에는 착용자 자신의 말도 들어옵니다. 들은 말마다 화자를 정합니다(설계: [docs/speaker-separation-plan.md](docs/speaker-separation-plan.md)).
1. 직전 추천 3개 중 하나와 비슷하면(글자 2-gram, 받아쓰기 띄어쓰기·"1번↔한번" 흡수) **내 말** → 그 줄 앞에 `>`, 가장 밝게. 새 해석 안 함
2. 안경·폰 SDK 마이크 덩어리 음량(정규화 전 dBFS): 문턱 이상 **나**, 이하 **상대**, 사이 **애매**. 문턱은 폰 화면 "화자 구분 음량 문턱"에서 바꾸고 이 폰에 저장(기본 나 ≥ -32, 상대 ≤ -40 — 실기기 값 아님)
3. AI가 대화 흐름·쉼·보여 준 추천으로 보정. 음량과 AI가 나↔상대로 엇갈리면 애매
- 상대 → 새 해석·추천 / 나 → 대화 줄에 `나:`로 기록만 / 애매 → `?:`, "누가 말했는지 애매해요", 추천 그대로
- 맥 마이크·웹 음성·직접 입력은 음량이 없어 추천 일치가 아니면 예전처럼 상대 말로 봅니다

### AI 해석 연결

- **실기기·배포본**: 눈치코치 전용 중계(`https://g2-nunchi-coach.vercel.app`, 이 저장소 `server/`, Vercel 프로젝트 g2-nunchi-coach, main 푸시마다 자동 배포)가
  OpenAI와 ElevenLabs를 대신 부릅니다. 키(`OPENAI_API_KEY`, `ELEVENLABS_API_KEY`)는 서버 환경변수에만 있고, 앱에는 `.env`의 `NUNCHI_ACCESS_CODE`(비공개 베타 접근 코드)만 빌드 때 구워집니다.
  해석은 **2단계**: 빠른 답(gpt-5.4-mini)을 먼저 띄우고 다듬은 답(gpt-4.1, 답마다 이유)으로 바꿉니다. 모든 모드(회사·썸·소개팅·오래된 연인·육아)를 같은 길로 봅니다.
  서버 한도 분당 120·하루 1,500회, 발화 내용은 로그에 남기지 않습니다. 둘 다 실패하거나 12초가 넘으면 룰 답을 "AI 응답 없음"과 함께 보여 줍니다.
- **로컬 개발**: 같은 `NUNCHI_ACCESS_CODE`가 있으면 개발 서버도 중계를 씁니다(실기기와 같은 경로). 없으면 사내 게이트웨이(`LLM_*`, Vite 프록시 `/llm`, 사내망 전용, 받아쓰기는 Whisper) → 그것도 없으면 룰 폴백.
- 중계 서버 실행·환경변수: `server/.env.example`, `cd server && npm test`(단위), `node dev.js`(로컬 8790).
- `.env`는 커밋하지 않습니다. 접근 코드가 구워진 `.ehpk`도 커밋하지 않습니다.

## Even Hub 배포

```bash
cd nunchi-hud-rehearsal
npm run pack:lite                                # Whisper 뺀 가벼운 판 + nunchi-hud-lite.ehpk (스토어 업로드용, 약 0.2MB)
npx evenhub upload nunchi-hud-lite.ehpk -m "변경점" # 버전 올린 뒤
npx evenhub promote <version> --to beta
```

- **배포 빌드(`vite build`)에는 LLM 키가 들어가지 않습니다.** `VITE_*` 키는 빈 값으로 고정되고, `NUNCHI_ACCESS_CODE`(중계 접근 코드)만 구워집니다. 배포본은 중계 AI로 해석하고 실패하면 룰 폴백.
- 권한: `g2-microphone`, `phone-microphone`(마이크 듣기를 켰을 때만), `network`(화이트리스트 `https://g2-nunchi-coach.vercel.app`, `https://api.elevenlabs.io`, `wss://api.elevenlabs.io`). 말소리는 받아쓰기를 위해 ElevenLabs로, 받아쓴 글자는 해석을 위해 OpenAI로 갑니다. 개인정보처리방침: https://g2-nunchi-coach.vercel.app/privacy (요약 `nunchi-hud-rehearsal/store/privacy-policy.md`).
- 스토어 업로드는 `npm run pack:lite`(오너 결정 2026-12-15): `NUNCHI_LITE=1`이면 `src/asr/localWhisper.ts`를 `noWhisper.ts`로 바꿔 끼우고 `public/`(음성 모델)을 빼서 패키지가 약 0.2MB입니다. 대신 ElevenLabs 실시간·일괄 받아쓰기가 둘 다 실패하면 폰 안 받아쓰기 없이 안경에 "받아쓰기 연결이 안 돼요 · 다시 말해 주세요"를 띄웁니다.
- `npm run pack`(Whisper 포함, 약 58MB)은 개발·비교용으로 남깁니다. 개발 서버·G2 Simulator는 그대로 Whisper 폴백을 씁니다. 두 판 모두 `--sdk-ver 0.0.16`으로 min_app_version(2.2.10)을 도장합니다.

## 한계

- 받아쓰기·추천은 G2 Simulator(가상 마이크, ElevenLabs·맥 합성 음성)에서만 측정: 같은 10문장 기준 말끝→받아쓰기 p50 0.9초, 말끝→첫 추천 p50 2.7초·p90 3.0초(2026-12-15). 실제 G2 음량·폰 네트워크·인식률은 실기기 확인 필요
- 말 덩어리 문턱(`src/asr/segmenter.ts`의 `minRms` 등)은 시뮬레이터 음량 기준. 실기기에서 잘 안 잡히면 이 값을 조정
- 배포본은 중계 2단계 AI로 해석하고, 실패·지연(12초)되면 룰 폴백("AI 응답 없음"). 중계 응답은 빠른 답 1.3~3초, 다듬은 답 1.7~4.7초(시뮬레이터 측정)
- ElevenLabs 무보관 설정은 엔터프라이즈 전용이라 꺼져 있습니다(`ELEVENLABS_ZERO_RETENTION=1`로 켤 수 있음)
- 실기기(a545743)에서 안경 마이크 받아쓰기가 HUD에 안 뜬다는 보고. 원인 미확정 → 진단 줄로 다음 실기기 시험에서 멈춘 단계 확인
- 두 번 탭 종료 확인 창·길게 누르기·앱 메뉴·폰 마이크·모드 선택 화면·데모는 시뮬레이터로만 확인(시뮬레이터 0.9.5는 종료 확인 창 대신 빈 화면)
- 화자 구분 음량 문턱은 시뮬레이터 값이 근거가 아님(시뮬레이터는 넣은 소리를 약 31dB 줄임). 실기기 진단 줄 dB를 보고 폰 화면에서 다시 맞춰야 함

### 공용 대화 화면

`src/hud/conversation.ts`에서 최근 두 발화와 제안을 화면에 맞춥니다. `src/glasses/conversationCanvas.ts`는 렌즈와 웹 양쪽에서 같은 화면을 그립니다. 모드별 해석 결과의 `suggestion`에 아래 형태 중 하나를 넣으면 됩니다.

```ts
{ kind: 'message', reason: '놀이를 멈추기 아쉬운 마음을 알아주세요.', text: '뭉치랑 더 놀고 싶었구나.' }
{ kind: 'choices', items: ['먼저 고를래?', '같이 해 볼까?'], reasons: ['직접 고를 기회', '부담을 덜어 주기'], preferred: 0 }
```

`reasons`는 각 선택지에 붙일 짧은 이유를 `items` 순서대로 받습니다. 개별 이유가 있으면 공통 설명인 `reason`은 숨깁니다. 공간이 부족하면 답변을 우선 표시합니다. `reason`, `reasons`, `preferred`는 생략할 수 있습니다. 기존 결과는 `intent`와 `replies`를 사용합니다. 추천 문장을 읽었는지 확인할 때도 화면에 표시한 후보 문장을 사용합니다. 괄호 안의 이유는 비교하지 않습니다. 위아래 밀기는 3개 단위로 페이지를 이동합니다. 모드가 바뀌지 않습니다.

개발 서버의 `/test/simulator/conversation.html`에서 마이크 없이 예시를 확인합니다. 탭으로 장면을 전환하고 여러 선택지에서 아래로 밀면 다음 페이지가 나옵니다.

긴 조언은 `{ kind: 'message', text: '...' }` 하나로 전달합니다. 어절 단위로 자동 줄바꿈하며 직접 넣은 줄바꿈도 유지합니다. 576×288 화면에서 설명이 없으면 최대 4줄, 별도 설명이 있으면 최대 3줄입니다. 초과분은 말줄임표로 표시합니다. 시안 페이지의 ‘긴 조언’에서 예시를 볼 수 있습니다.
