# 설치와 실행

## 인터넷에 올리기 (GitHub Pages)

1. GitHub에서 **공개(Public)** 저장소를 만들고 이 폴더의 파일을 올립니다.
2. 저장소의 Settings → Pages → "Deploy from a branch" → Branch `main`, 폴더 `/ (root)` → Save.
3. 1~2분 뒤 `https://<계정>.github.io/<저장소>/` 로 열립니다. 이 저장소의 주소는 https://dynamicflow9.github.io/munchi/ 입니다.

게임에 필요한 것은 `index.html` 한 파일뿐입니다. 나머지는 고칠 때 쓰는 원본과 테스트입니다.

## 내 컴퓨터에서 열어 보기

```bash
python3 -m http.server 8000
# 브라우저에서 http://localhost:8000 열기
```

## 고친 뒤 다시 합치기

```bash
python3 build.py          # src/ 조각 → index.html
```

## 테스트

Node.js 22 이상이 필요합니다.

```bash
npm test                  # 규칙 + 스테이지 20개 자동 플레이 + 소리 + 기울이기 (158개)
npm run test:built        # 합쳐진 index.html 안의 코드로 같은 테스트
```

파일별로 따로 돌릴 수도 있습니다.

| 파일 | 내용 |
|---|---|
| `tests/core.test.js` | 기본 규칙, 1~5스테이지 |
| `tests/world2.test.js` | 문지기 퍼즐(눈·노래·추리·저울), 6~10스테이지 |
| `tests/world3.test.js` | 상자·아이템·어둠, 11~15스테이지 |
| `tests/world4.test.js` | 구슬 미로판·그림자·흩어진 단서, 16~20스테이지 |
| `tests/sound.test.js` | 악보, 효과음 표, 켜고 끄기 |
| `tests/tilt.test.js` | 폰 기울이기 입력 |

스테이지마다 한 기기 방식과 두 기기 방식(지연 50ms, 200ms)으로 끝까지 깨는지 자동 플레이로 확인합니다.

연결 통로 테스트는 로컬 중계 서버가 필요합니다.

```bash
npm install               # aedes, ws (테스트용)
npm run broker            # 터미널 1: 로컬 MQTT 중계 서버(웹소켓 1884)
npm run test:relay        # 터미널 2
```

아래는 Playwright가 있을 때만 돌릴 수 있는 선택 사항입니다.

| 파일 | 내용 |
|---|---|
| `tests/browser-check.js` | 브라우저 두 개가 방 코드로 만나 1스테이지를 깨는지 |
| `tests/browser-world.js` | 6스테이지 이후 화면·메뉴·기울이기·엔딩, 새 장치가 짝꿍 기기에 전해지는지 |
| `tests/shots.js` | 스테이지 화면 캡처(세로·가로) |
| `tests/sound-check.js` | 소리 크기 측정 |

```bash
python3 -m http.server 8765 &      # 게임 페이지
npm run broker &                    # 로컬 중계 서버
node tests/browser-world.js out "" ws://127.0.0.1:1884 http://127.0.0.1:8765/index.html
```
