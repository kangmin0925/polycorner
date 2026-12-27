# PolyCorner

15×15 보드에서 둘이 겨루는 웹 보드게임입니다. 내 블록끼리는 꼭짓점으로만 이을 수 있고, 덮은 칸과 노란 칸 점수가 높은 쪽이 이깁니다. 봇 10명, 친구 초대, 빠른 매칭이 있습니다.

- 게임 서버: https://polycorner-production.up.railway.app
- itch.io: https://lestonia.itch.io/polycorner
- CrazyGames: 2027년 1월 10일 이후 제출 예정

## 이 PC에서 실행하기

Node.js 26이 필요합니다.

```powershell
npm install
npm start
```

http://localhost:8787 을 엽니다. 서버 테스트는 `npm test`입니다.

## 고친 뒤 올리기

1. `src/`를 고치고 빌드합니다.

   ```powershell
   powershell.exe -NoProfile -ExecutionPolicy Bypass -File build.ps1 -Server wss://polycorner-production.up.railway.app
   ```

2. 커밋해서 `main`에 올립니다. Railway 서버는 자동으로 바뀌고, 진행 중인 대전은 끊깁니다.
3. itch.io와 CrazyGames는 자동으로 바뀌지 않습니다. 아래 파일을 직접 다시 올립니다.

| 파일 | 쓰는 곳 |
|---|---|
| `game.html` | Railway 서버가 보여 주는 화면 (커밋해야 함) |
| `dist/itch/index.html` | itch.io 업로드 |
| `dist/index.html` | CrazyGames 업로드 (SDK 포함) |

`dist/`는 GitHub에 올라가지 않습니다. 없으면 1번으로 다시 만듭니다.

## 폴더

- `src/`: 화면과 규칙. 규칙과 봇은 `engine.js`, 진행은 `game.js`, 문구는 `text.js`, 테마는 `art.js`
- `server/`: 매칭과 대전 서버. 규칙은 `src/engine.js`를 같이 씁니다
- `store/`: 표지, 영상, 소개 글. itch.io는 `itch.md`, CrazyGames는 `listing.md`

서버 설정과 새 플랫폼 주소 추가(`ORIGINS`)는 [DEPLOY.md](DEPLOY.md)에 있습니다.
