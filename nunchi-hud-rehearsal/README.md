# 눈치 HUD (G2 앱)

실행·배포·마이크·조작 설명은 저장소 맨 위 [README](../README.md)에 있습니다.

- `src/main.ts` 앱 시작·안경 연결·입력 연결
- `src/glasses/` 안경 렌더링(`render.ts`), 입력 → 동작(`input.ts`: 탭·위로·아래로 밀기, 두 번 탭은 시스템 몫), 조작 안내(`help.ts`)
- `src/asr/` 마이크: 경로 선택(`route.ts`, `micController.ts`), G2 안경 마이크 + 폰 안 Whisper(`g2Mic.ts`, `segmenter.ts`, `localWhisper.ts`, `whisper.worker.ts`), 웹 음성(`browserSpeech.ts`)
- `src/hud/controller.ts` 상태·예시 문장·모드·새 대화
- `src/services/nuanceEngine.ts` 뉘앙스 해석(룰 + 선택적 LLM)
- `public/voice/` Whisper base Q5_1 모델(`npm run model`, git 제외)과 라이선스
- `test/simulator/mic.html` 공식 시뮬레이터 G2 마이크 시험 페이지(제품 빌드 제외)
