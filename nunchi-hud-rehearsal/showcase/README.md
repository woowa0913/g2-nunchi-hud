# 눈치코치 발표 시연

저장소 루트에서 Node 22.12 이상으로 실행합니다.

    cd nunchi-hud-rehearsal
    npm ci
    npm ci --prefix parenting
    npm run demo:stage

http://127.0.0.1:5198 에서 1~6으로 회사, 연애, 육아 장면을 선택합니다. 다른 터미널에서 같은 폴더로 이동해 npm run demo:lens 를 실행하면 G2 시뮬레이터에도 같은 화면이 뜹니다. 소리는 재생 탭 하나에서만 켜세요. 무음 테스트는 /?mute 로 엽니다.

- 실시간은 .env.local의 NUNCHI_ACCESS_CODE로 팀 중계를 사용합니다. 이 Mac의 키체인을 쓰려면 NUNCHI_PARENT_LOCAL=1 npm run demo:stage 로 실행합니다. 합성 WAV를 재생하면서 ElevenLabs로 전사하고, 상대의 발화로 AI 조언을 새로 만듭니다. 합성 음성의 좌우 역할은 녹음의 시간표를 사용합니다. 실제 마이크 화자 인식 시험은 별도입니다.
- 별도 주소 http://127.0.0.1:5198/?replay 에서만 다시보기를 제공합니다. 다시보기는 같은 음성과 미리 저장한 자막·추천을 사용합니다. 기본 시연 화면에는 다시보기 선택지가 없습니다.
- 다시보기 1~4(회사·연애)는 매 턴 상대 말 → G2에 추천 1·2·3 → 내가 그중 하나를 그대로 말하는 흐름입니다. 고른 번호는 말하기 직전부터 ✓로 강조되고 상태 줄에 "N번 답 말하는 중"이 뜹니다. 1번뿐 아니라 2·3번을 고르는 턴도 들어 있습니다. 대사와 추천(모드별 톤: 회사는 업무·경청·관계형)은 시연용으로 작성해 [scripts.json](scripts.json)에 두었고, 육아 5·6번 조언도 시연용으로 작성했습니다.
- 대사나 추천을 고치면 `node showcase/synthesize.mjs [장면 번호]`로 음성(ElevenLabs, 키는 NUNCHI_ELEVENLABS_API_KEY 또는 키체인)과 neural/N.json을 다시 만듭니다. 대사가 그대로면 음성은 다시 만들지 않고 자막·추천만 갱신합니다. 같은 음성을 실시간 시연도 씁니다.
- 육아 5·6번은 Jev로 판단 후 필요한 경우 AI 조언을 요청합니다. 실물 마이크는 기존 [육아 모드 안내](../parenting/README.md)를 따릅니다.
- 발표 화면에는 poster.jpg (3780 × 1620)를 전체 화면으로 띄우거나 work.jpg, parent.jpg, love.jpg 순서로 배치합니다.
- 다른 포트로 띄우려면 `DEMO_PORT=5199 npm run demo:stage` 처럼 실행합니다.
