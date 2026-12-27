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
node --test tests/core.test.js                          # 규칙 + 스테이지 자동 플레이
CORE_FROM_HTML=index.html node --test tests/core.test.js   # 합쳐진 파일 안의 코드로 같은 테스트
node --test tests/sound.test.js                         # 소리: 악보, 효과음 표, 켜고 끄기
```

연결 통로 테스트는 로컬 중계 서버가 필요합니다.

```bash
npm install               # aedes, ws (테스트용)
npm run broker            # 터미널 1: 로컬 MQTT 중계 서버(웹소켓 1884)
npm run test:relay        # 터미널 2
```

`tests/browser-check.js`(두 기기 연결)와 `tests/sound-check.js`(소리 크기 측정)는 Playwright와 Chrome이 있을 때만 돌릴 수 있는 선택 사항입니다.
