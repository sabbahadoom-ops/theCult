# theCult — 초저주파 DRPG (HTML/JS)

칸 단위 1인칭 오컬트 조사형 던전 RPG의 HTML/JS 엔진과, 첫 테스트 시나리오 **412호 — 병원 탈출**.
3D 엔진 없이 Canvas 레이캐스팅으로 그리고, `hospital-escape/maps/*.txt`와 `hospital-escape/data/scenario.json`을 그대로 읽어 동작한다.

## 실행

로컬 서버로 연다 (브라우저가 `file://`에서는 시나리오 파일을 읽지 못한다).

```
python3 -m http.server 8000
# → http://localhost:8000
```

서버 없이 파일 하나로 열고 싶으면 빌드한다.

```
node tools/build.js          # dist/hospital-escape.html 생성 → 더블클릭
```

## 조작

| 키 | 동작 |
|---|---|
| W / ↑, S / ↓ | 앞으로, 뒤로 |
| A / ←, D / → | 왼쪽·오른쪽으로 90도 돌기 |
| Q, E | 옆걸음 |
| Space / Enter | 조사, 대사 넘기기, 선택 |
| 숫자 키 | 선택지 고르기 |
| M | 자동 지도 |
| Esc | 메뉴 (소지품·상태·설정·기록) |

터치 기기에서는 화면 아래 조작 패드가 나온다.

## 구현된 것

- 얇은 내벽·외벽·진입 불가 칸을 함께 쓰는 맵, 이동·회전 보간(끌 수 있음), 레이캐스팅/와이어프레임 전환, 디더링
- 문 5종(잠김·전원·셔터·막힘·일방통행), 조사·step 이벤트, 플래그 3종(전역·맵별·이벤트 자기 상태)
- 이벤트 명령 전부(text, if, choice, give, setFlag, setSelf, setObjectState, battle, heal, save, teleport, elevatorMenu, ending)
- 계단·엘리베이터 층 이동(계단 장면·엘리베이터 장면), 정전 다크존 → 발전기 → 조명 변화, 데미지 바닥, 랜덤 인카운트 구역
- 문 열림 애니메이션(미닫이·가운데 갈라짐), 정문 통유리와 바깥 풍경, 앞면에서만 조사되는 오브젝트
- 턴제 전투(임시 사양)와 관찰 명령, 조사 결과에 따라 공략이 달라지는 보스(바포메트 SOLVE/COAGULA: 의례·봉인)
- 첫 전투 갓파의 접시 규칙(인사), 단서 기록(메뉴 "단서" 탭), 세이브/불러오기, 자동 지도, 합성 사운드, 엔딩 분기 문장
- 플레이 테스트용: 랜덤 인카운트 배율, 전투 메시지 속도, 플레이 기록과 JSON 복사
- 몬스터 정면 그림과 간호사 빌보드: ChatGPT로 생성한 그림(사용자 제공). 갓파(접시 마름)와 바포메트(SOLVE·COAGULA·불균형)는 상태가 바뀌면 그림도 바뀐다
- 오브젝트는 색 상자(쌓기)·임시 그림(빌보드)·바닥 그림으로 대신한다

임시로 정한 전투·게임 오버 규칙과 모듈 구조는 [ARCHITECTURE.md](ARCHITECTURE.md), 시나리오 설계는 [hospital-escape/README.md](hospital-escape/README.md).

## 플레이 테스트 하는 법

1. 테스트할 사람에게 링크만 준다. 설명은 하지 않는다.
   - 랜덤 인카운트를 끈 버전: GitHub Pages면 `…/theCult/?enc=0`, claude.ai 링크면 끝에 `#enc-0` (`#enc-half`, `#enc-2`도 있음)
2. 엔딩이나 게임 오버 화면에서 **기록 복사 (JSON)** 를 눌러 결과를 받는다. 메뉴 › 세이브 탭에서도 볼 수 있다.
3. 기록은 그 사람 브라우저에만 남는다. 새로 하려면 타이틀에서 "처음부터".

## 테스트

```
npm test             # 단위 테스트 + 봇이 엔진을 조작해 처음부터 엔딩까지 (Node 18+)
npm run validate     # 시나리오 검증기와 검증기 자체 테스트 (Python 3)
npm run e2e          # 브라우저 종단 테스트, 실제 키 입력 (Playwright와 Chromium 필요). --touch로 휴대폰 터치
```
