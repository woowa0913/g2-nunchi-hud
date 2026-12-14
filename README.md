# 눈치 HUD (Nunchi HUD)

Even Realities G2 안경용 앱. 대면 대화에서 상대가 방금 한 말의 숨은 뜻(돌려 말하기·반어법·속마음)을 읽어
576×288 HUD에 4단(상대 말 → 신호·감정 → 숨은 뜻 → 바로 말할 수 있는 답 3개와 예상 호감도)으로 보여 줍니다.
회사 모드와 연애 모드가 있고, 더블 탭으로 바꿉니다.

- 아이디어: **박상우 · 추연경** (BOLD 2026 해커톤 공동 아이데이션)
- 원본: `BOLD2026-nunchi-hud-PC.zip`(2026-12-14 받음)을 풀어 그대로 옮김. `__MACOSX/`, `.DS_Store`, `node_modules/`, `dist/`, 예행연습 폴더 안의 `.git/`은 제외
- 제품화 기준: [docs/PRD-제품화.md](docs/PRD-제품화.md) — AI 키를 `.ehpk`에 넣지 않고 중계 서버 방식으로 간다

![시뮬레이터 안경 화면: 회사 모드 완곡한 거절](nunchi-hud-rehearsal/store/screenshots/1-tap.png)

## Even Hub 상태

- 패키지 `com.woowa0913.nunchihud`, 버전 1.0.0, 채널 **beta**(비공개). 공개 심사는 제출하지 않음
- 폰에 설치: 초대 메일의 베타 테스터 초대를 수락 → Even 앱에서 눈치 HUD 베타 빌드 설치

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
  src/main.ts            안경 6개 텍스트 컨테이너 렌더링, R1 탭·더블 탭 처리
  src/services/nuanceEngine.ts  뉘앙스 해석 엔진(룰 폴백 + 선택적 LLM)
  src/hud/controller.ts  상태·데모 발화·모드 전환
  src/ui.ts              폰(WebView) 화면: 미리보기, 텍스트 입력, 마이크
  src/asr/               브라우저 음성 인식(Chrome), G2 마이크 STT는 미구현 스텁
  tests/                 엔진 단위 테스트 (vitest)
  store/                 24×24 아이콘(make_icon.py), 스토어 문구, 시뮬레이터 스크린샷
  e2e-shots-rehearsal-1213/  12/13 예행연습 때 찍은 원본 스크린샷(git 제외)
```

## 실행 방법

```bash
cd nunchi-hud-rehearsal
npm ci
npm test                 # 엔진 단위 테스트
npm run dev              # http://localhost:5173 (브라우저 미리보기)
npm run simulate         # 다른 터미널: 공식 evenhub-simulator로 안경 화면
npm run e2e              # 시뮬레이터 자동 검증 11개 + e2e-shots/에 안경 스크린샷
```

- G2 Simulator 런처(`~/orca/projects/g2-simulator`)에서는 앱 목록의 **눈치 HUD**를 고르고 실행
- 조작: 탭 = 데모 발화 4종 순환, 더블 탭 = 회사 ↔ 연애 모드 전환, 폰 화면 입력창 = 직접 문장 해석
- 실기기 테스트: `npx evenhub qr --url http://<맥 IP>:5173`

### AI(LLM) 연결 — 로컬 개발 전용

`.env.example`을 `.env`로 복사하고 값을 채우면 `npm run dev`에서만 Vite 프록시(`/llm`)가 키를 붙여 LLM을 부릅니다.
값이 없으면 룰 폴백으로 동작합니다. `npm run llm:check`로 연결을 점검합니다.
`.env`는 커밋하지 않습니다.

## Even Hub 배포

```bash
cd nunchi-hud-rehearsal
npm run pack                                     # 빌드 + nunchi-hud.ehpk
npx evenhub upload nunchi-hud.ehpk -m "변경점"     # 버전 올린 뒤
npx evenhub promote <version> --to beta
```

- **배포 빌드(`vite build`)에는 LLM·STT 설정이 들어가지 않습니다.** `vite.config.ts`가 빌드 때 `.env`를 읽지 않고 `VITE_*` 키를 빈 값으로 고정합니다. 그래서 배포본은 네트워크 권한 없이 룰 폴백으로만 동작합니다.
- 권한: 없음(`permissions: []`). G2 마이크 STT가 아직 스텁이라 마이크 권한을 빼 두었습니다. STT·중계 서버를 붙일 때 `g2-microphone`, `network`(실제 호스트만 화이트리스트)를 추가합니다.

## 한계

- G2 마이크 받아쓰기 미구현(`src/asr/stt.ts` 스텁). 안경에서는 탭 데모와 폰 화면 텍스트 입력으로 씁니다
- 배포본은 룰 기반 해석만 함(미리 준비한 패턴 밖의 말은 "신호 불명확")
- 실기기(G2)에서 확인하지 않음. 시뮬레이터로만 확인
