# 화자 구분(나 / 상대) 구현 계획

상태: 계획만(구현은 별도 지시). 오너 확정 설계(2026-12-15): 아래 세 신호를 함께 쓴다.

## 지금

- 화자 구분이 없다. 마이크로 받아쓴 확정 문장은 모두 "상대 말"로 보고 해석·추천을 새로 만든다(`src/asr/micController.ts` → `controller.submit`).
- 그래서 착용자가 추천 답을 소리 내어 말하면 그 말도 상대 말로 해석해 추천이 바뀐다.

## 설계: 세 신호

1. **추천 답 일치(텍스트)**: 들린 문장이 직전 추천 3개 중 하나와 비슷하면 내 말로 보고, 안경에 그 줄을 "선택함"으로 표시한다. 새 해석은 하지 않는다.
2. **음량(PCM)**: 안경 마이크 PCM 덩어리의 음량으로 착용자/상대를 1차 구분한다. 입과 안경 다리 마이크는 약 5~10cm, 상대는 약 1m라 거리만으로는 착용자 쪽이 약 20dB 크다(거리 반비례). 단, 안경 펌웨어의 자동 이득(AGC)·빔포밍이 이 차이를 줄이는지는 실기기 PCM으로만 알 수 있다.
3. **LLM 보정**: 최근 대화 흐름(앞 문장과 잠정 화자), 문장 사이 쉼 길이를 넣어 `speaker: me | other | unsure`를 받는다. 상대면 새 추천, 나면 기록만, 애매하면 추천하지 않는다.

결정 순서: (1)이 맞으면 나로 확정 → 아니면 (2)의 잠정 화자 → LLM이 있으면 (3)으로 보정, 없으면 (2)가 애매할 때 추천 안 함.

## 바꿀 파일

| 파일 | 할 일 |
|---|---|
| `src/hud/speaker.ts` (새, 순수 함수) | `matchReply(text, replies)`: 한글 정규화(공백·문장부호·숫자 표기 "1번↔한번") 뒤 글자 2-gram Dice 유사도, 문턱 0.6(코퍼스로 조정). `classifyByLevel(stats, calib)`: 덩어리 dBFS로 me/other/unsure. `decideSpeaker(...)`: 위 결정 순서 |
| `src/asr/segmenter.ts`, `src/asr/sdkMic.ts` | 덩어리마다 정규화(`normalizeGain`) **전** RMS·최대값(dBFS)과 앞 덩어리와의 쉼(ms)을 계산해 `onFinal(text, meta)`로 넘긴다. 원음은 지금처럼 버린다(숫자만) |
| `src/asr/micController.ts` | `submit(text, meta)`로 바꿔 넘긴다. 웹·맥 받아쓰기 경로는 PCM이 없어 `meta` 없음 → (1)+(3)만 |
| `src/hud/controller.ts` | `submit`에서 `decideSpeaker` → me면 대화 기록에 `나:`로 넣고 선택한 추천 줄 표시, other면 지금처럼 해석, unsure면 기록만 하고 "누가 말했는지 애매해요" 알림 |
| `src/services/nuanceEngine.ts` | LLM 프롬프트에 화자 붙은 최근 대화·쉼을 넣고 응답 JSON에 `speaker` 추가. 룰 폴백은 speaker를 정하지 않음 |
| `src/glasses/render.ts`, `src/ui.ts` | 선택한 추천 줄 표시(예: 앞에 `>`), 진단 줄에 마지막 덩어리 dB와 판정(`나/상대/?`) |
| `src/asr/diag.ts` | 덩어리별 dBFS·판정 횟수(실기기 보정용 숫자) |
| `tests/speaker.test.ts`, `tests/corpus/dialogues.ts` | 대화 코퍼스 문장에 `speaker: 'me' | 'other'`를 달고, 추천 답을 소리 내어 읽은 변형(받아쓰기 오류 포함)을 넣어 텍스트로 검증 |

## 시험 방법

- **텍스트(주 검증)**: `tests/corpus/dialogues.ts`에 화자 표시를 단 대화를 넣고 `decideSpeaker`·컨트롤러를 바로 돌린다(`npm test`, `npm run corpus`). 음량은 가짜 `meta`로 준다.
- **시뮬레이터(경로만)**: G2 Simulator 0.7.0의 가상 마이크(BlackHole)로 같은 문장 PCM을 두 음량으로 넣는다.
  - 상대: `ffmpeg -i s.pcm -af volume=-20dB` 로 작게 → 해석·추천이 나와야 함
  - 나: 직전 추천 1번 문장을 크게(0dB) → "선택함" 표시, 새 추천 없음
  - `npm run e2e:g2sim`에 두 단계 추가. 시뮬레이터 PCM은 합성음이라 문턱 값 자체의 근거는 아님
- **실기기(보정)**: 진단 줄의 dB를 보고 착용자가 3문장, 1m 앞 상대가 3문장 읽어 문턱을 정한다(아래 동작 목록). AGC 때문에 차이가 6dB 미만이면 (2)는 끄고 (1)+(3)만 쓴다.

## 실기기에서 LLM을 쓰려면: 키 중계 서버 필요

- 지금 배포본(.ehpk)은 키가 없어 **룰 폴백만** 쓴다(빌드에서 `VITE_*` 키를 비우고 개발 서버 프록시 `/llm`도 없음). 그래서 (3)은 실기기에서 동작하지 않는다.
- 키를 `.ehpk`에 넣을 수 없으므로(PRD 원칙) 실기기 LLM은 **중계 서버**가 필요하다: 앱 → 우리 서버(키 보관, 앱 인증·속도 제한) → LLM. `app.json`에 `network` 권한(서버 호스트만 화이트리스트)과 개인정보 문구(받아쓴 글자가 서버로 감, 소리는 아님)를 추가해야 한다.
- 중계 서버 전에는 (1)+(2)만으로 동작하고, 애매하면 추천하지 않는다.
