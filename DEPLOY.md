# PolyCorner: Railway에 올리기

지금 https://polycorner-production.up.railway.app 에서 돌고 있고, GitHub의 `main`에 올리면 자동으로 다시 배포됩니다. 처음부터 다시 만들 때는 아래 순서로 합니다.

## 1. 서버 올리기

1. Railway에 가입하고 새 프로젝트를 만듭니다.
2. 이 폴더를 올립니다. GitHub 저장소를 연결하거나, Railway CLI를 설치해 이 폴더에서 `railway up`을 실행합니다.
3. 서비스 설정에서 아래 값을 넣습니다.

| 설정 | 값 |
|---|---|
| Healthcheck Path | `/health` |
| Replicas | 1 (대전이 메모리에만 있어서 2개 이상이면 친구 방을 못 찾습니다) |
| Public Networking | 도메인 생성 (받은 주소가 다르면 아래 주소도 그것으로 바꾸세요) |

Node 버전과 시작 명령은 `package.json`에서 자동으로 읽고, `PORT`는 Railway가 넣어 줍니다. 직접 넣을 필요가 없습니다.

4. `https://polycorner-production.up.railway.app`을 창 두 개로 열고 빠른 매칭을 해 봅니다.

## 2. 다른 사이트에 올릴 때

1. Railway Variables의 `ORIGINS`에 게임이 실행되는 주소를 쉼표로 이어 넣습니다. 없는 주소에서는 온라인 대전이 거부됩니다. 지금 값: `*.crazygames.com,https://html-classic.itch.zone,https://html.itch.zone`
2. 서버 주소를 넣어 업로드용 파일을 만듭니다. 결과는 `dist/index.html`(CrazyGames)과 `dist/itch/index.html`(itch.io)입니다.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File build.ps1 -Server wss://polycorner-production.up.railway.app
```

CrazyGames용 파일에는 SDK가 들어 있어서 초대 링크, 친구 목록에서 참가하기, 친구와 바로 하기가 연결됩니다. SDK를 못 불러와도 게임은 켜지고, 그때는 초대 코드로 친구와 할 수 있습니다.

CrazyGames의 소리 끄기 설정, 사용자 이름, 진행 저장(Data Module), 게임 시작과 멈춤 알림도 연결돼 있습니다. 광고는 아직 없습니다.

## 알아둘 것

- 화면 코드를 고치면 `build.ps1`을 실행한 뒤 올려야 합니다. 서버는 완성된 `game.html`을 보여 줍니다.
- 새로 올리면 진행 중인 대전은 끝나고, 화면에 안내가 나옵니다.
- 무료 요금제는 5~10분 조용하면 서버가 잠듭니다. 공개 중에는 Hobby(월 $5)를 유지하세요.
- Usage Limits의 상한(최소 $10)에 닿으면 서버가 멈춥니다.
- `railway.json`은 2027년 1월 1일에 지원이 끝나서 일부러 만들지 않았습니다.
