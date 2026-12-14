# BOLD 2026 (2026-12-15) PC 사전 세팅 체크리스트

목표: 행사 당일 Claude Code 랄프 루프가 질문·승인 대기로 멈추지 않고 끝까지 돌게 만드는 것.
아래는 **12/14(월)까지** PC에서 한 번씩 실제로 실행해서 확인한다. 확인 안 된 항목은 당일에 처음 시도하지 않는다.

## 1. 기본 환경
- [ ] Node 22.13+ 또는 24+ (`node --version`) — 예행연습은 Node 24에서 빌드·테스트 통과 확인됨
- [ ] Claude Code 실행 가능, 로그인 완료
- [ ] git 설치, 프로젝트 폴더에서 `git init` 가능

## 2. 스킬팩 (Claude Code 안에서)
- [ ] `/plugin marketplace add even-realities/everything-evenhub`
- [ ] `/plugin install everything-evenhub@everything-evenhub`
- [ ] 설치 후 Claude Code 재시작해서 스킬이 보이는지 확인

## 3. 프로젝트 폴더 (당일 시작 폴더)
폴더에 아래 파일만 넣고 시작한다. 코드가 미리 있으면 랄프 루프가 기존 코드에 끌려간다.
- [ ] `PRD.md` (든든이가 조건 맞춰 고친 버전)
- [ ] `tasks.json` (T1–T6, 전부 done=false)
- [ ] `01-RALPH-PROMPT.md` (시작 프롬프트)
- [ ] `02-CONDITIONS.md` (분기·폴백 결정표)
- [ ] `.env` — LLM 키가 있을 때만. 없으면 넣지 않는다 (룰 폴백이 기본 시연 경로)
- [ ] `reference/` — 12/13 PC 예행연습 기준본(코드·테스트·스크린샷). T6에서 당일 완성본과 비교하는 용도로만 쓴다. 이 폴더 말고는 코드를 넣지 않는다

## 4. 네트워크·설치 사전 확인 (당일 와이파이 리스크 제거)
- [ ] `npm install -g @evenrealities/evenhub-cli @evenrealities/evenhub-simulator` 미리 설치
- [ ] 공식 템플릿 클론이 되는지 확인: `npx degit even-realities/evenhub-templates/asr test-app`
- [ ] test-app에서 `npm install && npm run build` 통과 확인 후 폴더 삭제
- [ ] 시뮬레이터 실행 확인: `npm run dev` 후 `npx evenhub-simulator http://localhost:5173`
      (든든이 컴퓨터에서는 GUI 라이브러리 문제로 실행 불가였음 — PC에서 꼭 확인)

## 5. 당일 운영 조건
- 행사: 2026-12-15(화) 08:30 체크인 – 18:30 종료, 강남 GS타워 25층 keeeet
- G2 실기기 없음 → 시연 기본은 시뮬레이터 화면. 현장 대여·공유 가능하면 그때만 QR 전환
- 시작 시각과 무인 종료 시각은 행사 안내에 맞춰 정하고, `01-RALPH-PROMPT.md`의 빈칸에 적어 넣는다
- 맥북 전원 연결, 잠자기 방지: 시스템 설정 → 배터리 → 옵션에서 전원 어댑터 사용 시 자동 잠자기 방지 켜기, 또는 터미널에서 `caffeinate -dimsu` 실행해두기. 화면 잠금 끄기 (무인 실행 중 멈춤 방지)
