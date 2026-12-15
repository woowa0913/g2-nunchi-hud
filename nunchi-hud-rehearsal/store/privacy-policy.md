# 눈치코치 개인정보 처리방침

> 게시본: https://g2-nunchi-coach.vercel.app/privacy (서버 `server/public/privacy.html`, 한국어·영어). 이 파일은 같은 내용의 요약이다.
> 심사 기준: "Privacy policy covers every permission the app requests" (https://hub.evenrealities.com/docs/ship/app-submission).
> app.json 권한 세 개(g2-microphone, phone-microphone, network)를 모두 다룬다.

## 1. 앱이 쓰는 권한
| 권한 | 언제 쓰나 | 무엇을 하나 |
|---|---|---|
| G2 안경 마이크(g2-microphone) | 대화 화면에서 마이크가 켜져 있을 때만 | 대화 소리를 받아 글자로 받아씁니다 |
| 폰 마이크(phone-microphone) | 폰 화면에서 '폰 마이크'를 골랐을 때만 | 위와 같음 |
| 네트워크(network) | 받아쓰기·해석할 때 | `https://g2-nunchi-coach.vercel.app`(눈치코치 중계), `https://api.elevenlabs.io`·`wss://api.elevenlabs.io`(받아쓰기)만 허용 |

## 2. 소리와 글자는 어디로 가나
- **받아쓰기(ElevenLabs)**: 말소리가 있는 구간의 소리(16kHz)를 ElevenLabs Scribe로 보내 글자로 받습니다. 앱은 중계 서버에서 1회용 토큰(15분)만 받아 ElevenLabs에 직접 연결하며, 키는 앱에 없습니다. 실시간 연결이 안 되면 같은 소리를 중계 서버를 거쳐 ElevenLabs 일괄 받아쓰기로 보내고, 그것도 안 되면 받아쓰지 않고 안경에 다시 말해 달라고 안내합니다(스토어 배포판에는 폰 안 음성 모델이 없습니다). ElevenLabs의 무보관(zero retention) 설정은 엔터프라이즈 전용이라 켜져 있지 않으며, 보관·처리는 ElevenLabs 정책을 따릅니다.
- **말뜻 해석(OpenAI)**: 받아쓴 **글자**(현재 문장과 앞 대화 몇 문장), 화자 추정값, 문장 사이 쉼, 직전에 보여 준 추천 답을 중계 서버로 보내고, 서버가 OpenAI API에 넘겨 속뜻과 추천 답을 받아 돌려줍니다. 소리는 OpenAI로 보내지 않습니다.
- 중계 서버(Vercel 서울 리전)는 소리·글자를 저장하거나 로그에 남기지 않습니다. 남는 것은 요청 횟수 카운터(Upstash Redis, 이틀)뿐입니다.
- AI에 연결할 수 없으면 폰 안 규칙으로 답하고 화면에 "AI 응답 없음"을 표시합니다.
- 받아쓴 문장과 해석 결과는 앱이 켜져 있는 동안 화면에만 보이고, 앱을 끄거나 '새 대화'를 하면 사라집니다.

## 3. 기기에 남는 것
- 마이크 진단 숫자(소리 크기·횟수·걸린 시간·오류 문장)만 폰 WebView 저장소에 남깁니다. 소리·문장은 남기지 않으며, 마이크를 정상으로 끄면 지웁니다.

## 4. 처리 위탁(제3자)
- ElevenLabs(받아쓰기), OpenAI(말뜻 해석), Vercel(중계 서버), Upstash(요청 횟수). 광고·분석 도구는 쓰지 않습니다.

## 5. 문의
- 게시본(https://g2-nunchi-coach.vercel.app/privacy)의 문의처
