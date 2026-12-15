# 눈치코치 발표 시연

저장소 루트에서 Node 22.12 이상으로 실행합니다.

    cd nunchi-hud-rehearsal
    npm ci
    npm ci --prefix parenting
    npm run demo:stage

http://127.0.0.1:5198 에서 1~6으로 회사, 연애, 육아 장면을 선택합니다. 다른 터미널에서 같은 폴더로 이동해 npm run demo:lens 를 실행하면 G2 시뮬레이터에도 같은 화면이 뜹니다. 소리는 재생 탭 하나에서만 켜세요. 무음 테스트는 /?mute 로 엽니다.

- 실시간은 .env.local의 NUNCHI_ACCESS_CODE로 팀 중계를 사용합니다. 이 Mac의 키체인을 쓰려면 NUNCHI_PARENT_LOCAL=1 npm run demo:stage 로 실행합니다. 합성 WAV를 재생하면서 ElevenLabs로 전사하고, 상대의 발화로 AI 조언을 새로 만듭니다. 합성 음성의 좌우 역할은 녹음의 시간표를 사용합니다. 실제 마이크 화자 인식 시험은 별도입니다.
- 별도 주소 http://127.0.0.1:5198/?replay 에서만 다시보기를 제공합니다. 다시보기는 같은 음성과 미리 저장한 자막, AI 결과를 사용합니다. 육아 다시보기 조언은 시연용으로 작성했습니다. 기본 시연 화면에는 다시보기 선택지가 없습니다.
- 육아 5·6번은 Jev로 판단 후 필요한 경우 AI 조언을 요청합니다. 실물 마이크는 기존 [육아 모드 안내](../parenting/README.md)를 따릅니다.
- 발표 화면에는 poster.jpg (3780 × 1620)를 전체 화면으로 띄우거나 work.jpg, parent.jpg, love.jpg 순서로 배치합니다.
