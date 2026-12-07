# ARCHITECTURE

칸 단위 1인칭 DRPG 엔진(HTML/JS)과 첫 테스트 시나리오 `hospital-escape/`의 구조. 작업 전에 이 문서를 기준으로 삼는다.

## 원칙

- 범용 3D 엔진 없이 Canvas 레이캐스팅 + HTML/CSS UI. 빌드 도구·외부 라이브러리 없음.
- 시나리오는 데이터(`maps/*.txt`, `data/scenario.json`)이고 엔진은 그것을 그대로 해석한다. 시나리오별 코드를 엔진에 넣지 않는다.
- 게임 논리(격자 상태)와 화면(카메라 보간·렌더링)을 분리한다. 논리 계층은 DOM 없이 Node에서 돈다.
- 데이터 형식을 바꾸면 `hospital-escape/tools/validate.py`도 같이 고쳐서 계속 통과하게 한다.

## 파일

```
index.html, style.css     화면 뼈대와 스타일 (개발용: 로컬 서버로 연다)
src/
  core.js       네임스페이스 HE, 방향, 설정값(CONFIG), 플레이어 기본값(PLAYER), 시드 난수, 조사(josa)
  map.js        텍스트 맵 해석(Floor), 시나리오 읽기(buildWorld / loadWorld — data/fx.json 전투 연출·data/sfx.json 효과음은 있으면 world.fx·world.sfx)
  rules.js      상태(newState), 조건·플래그 범위·문·막는 오브젝트·구역·조명 (Rules)
  script.js     이벤트 명령 해석기 (runScript), ScriptAbort / GameOver
  combat.js     턴제 전투 (Battle), 보스 고유 규칙 (HE.Behaviors), 회복 아이템, 경험치, 자동 전투(테스트용)
  game.js       진행 컨트롤러 (Game): 입력 → 이동·회전·조사 → step 이벤트 → 구역 → 인카운트, 카메라 보간
  wander.js     떠도는 실루엣 (심볼 인카운트, HE.Wander): 나타남·배회·순찰·추적·충돌·따돌림
  playtest.js   플레이 테스트 기록 (세이브와 별도로 누적, JSON 내보내기)
  ── 여기까지 논리 계층 (Node 테스트에서 그대로 사용) ──
  textures.js   절차적 텍스처 64×64 (바이옴 텍스처 이름과 같은 키, 방 종류별 벽 세트, 빛나는 점 emit)
  decor.js      병원 분위기 장식 (HE.Decor): 방 종류별 벽 고르기, 문 옆 번호판·침대 머리맡 장치·소독기·포스터 면 그림(128×128), 바닥 유도선 길 찾기·바닥 그림
  art.js        몬스터 정면 그림(시나리오 PNG를 읽고, 없으면 임시 그림), 빌보드(간호사·NPC·표본 병·소품 — 그림이 없을 때의 임시 그림 포함)
  scenes.js     계단·엘리베이터 장면 그림 (이벤트 scene, 엘리베이터 메뉴), 회상 컷씬 그림 (flashback 명령 — 시간과 beat로 20fps 다시 그림)
  render.js     레이캐스터 + 와이어프레임, 상자 오브젝트 모델(HE.MODELS), 전투 화면, 디더링
  automap.js    자동 지도
  audio.js      WebAudio 드론(합성)·효과음(data/sfx.json 샘플, 없으면 합성음)·큰 타격 때 드론 누르기(duck)·맞을 때 먹먹함(muffle)·좌우 소리(pan)·낮은 HP 심장 박동
  ui.js         대사창·선택지·전투 명령·토스트·메뉴·타이틀/게임 오버/엔딩 카드
  input.js      키보드·터치 패드
  main.js       부팅 (시나리오 폴더: ?scenario= → window.HE_SCENARIO → hospital-escape)
tests/          node --test 단위·진행 테스트, e2e/ 브라우저 종단 테스트, fixtures/ 테스트용 시나리오
tools/build.js  빌드 (dist/): 단일 HTML <시나리오>.html + 아티팩트 폴더 <시나리오>.artifact/ (파일을 그대로 복사. 효과음은 빼고 sfx.json·없는 fx.json은 빈 {}) + 목록·sha256 <시나리오>.artifact.json
tools/artifact-diff.js  아티팩트 게시 도우미: 새 빌드를 지난 게시 기록(tools/artifact-published.json)과 비교해 바뀐 파일만 고른다
tools/arch/     건축 데이터 → 엔진 시나리오 변환기 (개발 도구, 게임에 들어가지 않음. 아래 "건축 데이터와 변환기")
tools/archgen/  seed 기반 건축물 생성기 (개발 도구. building.original.json 초안을 만든다. 아래 "건축물 생성기"), 위상 침식 패스 corrupt.js
hospital-escape/ 시나리오 (README, 맵, scenario.json, validate.py, render_preview.py)
```

## 흐름

```
입력(input.js) ─▶ UI가 먼저 소비(카드·메뉴·대사창) ─▶ Game.input(action)
Game.perform: move / turn / examine
  move  → Rules.checkMove(d) → 막힘·문 문구 | 잠긴 문 열기 | 이동
        → 카메라 보간(animateTo) → arrive(): step 이벤트 → 데미지 바닥 → 떠도는 것들이 움직임(Wander.tick) → 랜덤 인카운트(랜덤 방식일 때만)
        (가려는 칸에 떠도는 것이 있으면 들어가지 않고 그 자리에서 전투)
  examine → 정면 특수 문이면 문 확인 / 정면 칸의 examine 이벤트 실행 / 서 있는 칸이 계단·엘리베이터면 다시 이용
runScript(명령들) → game.say / choose / battle / teleport / elevator / save / ending
렌더 루프: requestAnimationFrame → Game.update(t)(보간) → Renderer.frame(t)
```

- 이벤트 스크립트가 쓰는 비동기 훅(`say`, `choose`, `battle*`, `fade`, `ending`, `gameOver`)은 UI가 구현한다. 테스트는 같은 이름의 가짜 UI(`tests/helpers.js`의 MockUI)를 붙인다.
- 애니메이션 중 새 입력이 오면 이전 보간을 즉시 끝내고 다음 행동을 예약한다(키 반복은 기다림). 대사창이 뜨면 예약은 버린다.
- 문을 지나갈 때: 문이 열리는 시간(`DOOR_MS`)만큼 기다린 뒤 이동하고, 도착하면 닫는다. 문 상태(`Game.doorFx`)는 화면 연출용이라 저장하지 않는다. 엘리베이터로 도착하면 앞의 문이 열린 채로 기다린다.
- 이벤트에 `scene`이 있으면 그 이벤트가 도는 동안 `Game.scene`이 설정되고, 렌더러는 레이캐스팅 대신 장면 그림(`scenes.js`)을 그린다. 메시지 칸은 1인칭 화면 밖 아래에 늘 있어서(평소에는 어두운 칸에 정면 힌트, 대사가 뜨면 기록지) 장면 그림·전투 화면·탐험 화면을 가리지 않는다. 순간이동하면 지운다.
- 회상 컷씬(`{"flashback": "장면"}` … `{"flashback": false}`)도 `Game.scene`(`{ type: 'flashback', shot, t0, tCut, beat, tBeat, cut, prev }`)이다. 켜는 동안 `Game.say` → `Game.sayMemory`가 대사마다 `beat`를 올리고 머리를 "기억"으로 바꾼다(`ui.say`의 `o.memory` → `.dialog-text.memory`). 들고 날 때와 그림이 바뀌는 줄(`HE.Scenes.cutKey`가 앞 줄과 다름)은 `Game.fadeCut`: 화면 전체를 덮는 DOM 막(`#veil`, `UI.veil` — 캔버스가 아니라 대사창·상태 줄까지)을 `FLASH_FADE_OUT_MS` 동안 내리고, 검은 동안 장면을 바꾸고(컷이 바뀐 줄은 대사도 이때 미리 띄운다), `FLASH_HOLD_MS` 뒤 `FLASH_FADE_IN_MS` 동안 걷는다. 그동안 입력은 받지 않고, 미리 띄운 대사는 `ui.say`의 `o.lockMs`로 막이 다 걷혀야 넘어간다. 기다림은 `Game.pause`(setTimeout — `Game.wait`와 달리 입력으로 건너뛰지 않음, `Game.cutAnim`이 거짓이면 0 — `animate`가 꺼졌거나 컷씬 생략). `UI.veil(on, ms)`은 이미 그 상태면 아무것도 하지 않는다 (같은 프레임에 '바로 덮기' 뒤 '천천히 덮기'가 걸리면 브라우저가 0에서 다시 차오르게 그려 뒤가 비쳤다), `ms` 0이면 스타일을 한 번 계산시킨다. 회상을 켤 때 그 장면 그림이 아직 읽히는 중이면(`HE.Art.flashbackPending`) `fadeCut`의 `hold`로 검은 동안 `HE.Art.flashbackReady`를 기다리고(길어야 `FLASH_ART_WAIT_MS` 8초, 다 읽은 때부터 천천히 당긴다), 그래도 아직이면 `HE.Scenes.flashback`은 임시 그림 대신 검은 화면을 그린다. `HE.Art.load`는 회상 그림을 장면별로 모아(`fbWait`) 제 그림이 다 읽히는 대로 쓰고(다른 그림을 기다리지 않는다), 프롤로그 장면을 맨 먼저 읽는다. 렌더러(`drawFlashback`)는 `HE.Scenes.flashback`이 준 그림에 채도 빼기·차가운 색·가장자리 어둡게·필름 입자, 같은 그림에서 대사가 넘어갈 때만 살짝 흰빛을 입힌다. 끄면 `prev`(계단 장면 등)로 돌아간다. 환자 기록 차트(`chart` 명령)는 `Game.chart` → `UI.chart`(무대 위 `#overlay`의 종이 양식 — 회상 톤의 `.chart` 스타일, 손글씨 `--font-pen`. 글자는 입력 칸이 직접 받고 나머지 키는 `overlayKey`) → `state.profile` {name, sex: M·F·U}, 조건 `{"profile": "sex", "is": …}`, 대사의 `{name}` `{sex}`는 `HE.profileText`가 `Game.say`·`journal` 명령에서 바꾼다. 경보·흰빛 줄은 시나리오 `flashbacks.<장면>.alarm`·`white`를 `Game.flashback`이 장면에 옮기고 `HE.Scenes`의 `fxBeats`가 읽는다 (없으면 `anomaly`만 4·6). 회상 안의 `choice`는 `Game.choose`가 머리 "기억"·`memory` 서체로 띄운다 (수술대 회상의 플레이어 개입). 효과음 `flashback`·`flashback_end`·`monitor`는 엔진 합성음.
- 프롤로그(시나리오 `prologue`)는 `main.js`가 새 게임에서 인트로 전에 `Game.prologue()`로 한 번 돌린다. `busy`를 켜 이동·조사를 막고, `UI.cinema(true)`(`#app.cinema` — 팔찌·상태 줄·패드·키 도움말·대사 머리를 `visibility: hidden`, `handleKey`는 지도·메뉴 키도 삼킨다), 막(`#veil`)을 바로 내리고, 병원 드론을 끈다(`Audio.hush`). 프롤로그는 회상 컷씬 체계를 그대로 쓰되 장면 정의의 `memory: false`(머리 없음·보통 서체, 렌더러는 바랜 차가운 색 대신 조금 눅은 제 색), `auto: true`(`Game.sayMemory`가 `ui.say`에 `o.auto = HE.autoLineMs(text)` — 글자 수로 2.8~7.5초, `UI.say`는 그동안 키·클릭을 삼키고 타이머로 넘긴다. 시험용 배속 `ui.autoScale`), `cuts`(그림이 없을 때 `HE.Scenes.cutKey`가 같은 번호의 줄을 한 컷으로 — 컷 번호가 바뀌는 줄에서만 화면 전체 전환), `dark`(그 줄에서 검게 꺼짐 — `drawFlashback`의 `dark`), `sfx`(줄마다 소리 `{"줄": 이름}` — `HE.Scenes.beatSfx`, 합성음 `tinnitus`·`thud`·`siren`)를 쓴다. 회상을 끄는 `fadeCut`의 검은 동안 시네마 모드를 풀어 인트로가 팔찌와 함께 뜨고, `finally`가 막·시네마·드론·`busy`를 되돌린다. 타이틀은 `UI.titleMode`(`#app.titling` — 무대 위 `#overlay` 바탕을 불투명하게, 팔찌·상태 줄·패드·키 도움말·대사창 숨김)로 뒤의 1인칭 화면이 비치지 않고, `main.js`는 '처음부터'를 고르면 막을 바로(0ms) 내린 뒤 타이틀 모드를 푼다.
- 컷씬 생략 (개발·시험용 비밀 스위치): `Game.skipCuts` — 시작 옵션 `skipCuts`(`main.js`: 주소 `?skip`·`#skip`, 또는 localStorage `HE.DEV_SKIP_KEY` `he-dev-skip` = '1'), `UI.toggleSkipCuts`(키보드 S·K·I·P를 2초 안에 — `UI.secretKey`가 `handleKey` 맨 앞에서 모든 키를 본다, 터치 두 손가락 1.2초 가만히 — `input.js`)가 `Game.setSkipCuts`를 부르고 저장·알림·타이틀 표시(`.dev-skip`)를 바꾼다. 켜면 `Game.prologue`는 바로 돌아오고, `Game.cutAnim`이 거짓이라 막·멈춤이 0, `sayMemory`는 `o.auto = 1`(곧바로 넘김)·줄마다 소리 없음, `artWait`는 기다리지 않는다. 차트·선택지는 그대로. 회상 도중에 켜면 `ui.modal`(대사 모달의 `say`·`done`)을 바로 넘긴다.

## 맵과 경계

- 칸 (x,y) = 문자 (행 2y+1, 열 2x+1). 이웃한 두 칸이 경계 문자 하나를 공유하므로 양방향 판정이 항상 같다. 맵 크기는 층마다 달라도 된다.
- 경계 `#` 벽, `.` 열림, `D` 일반 문, `1`–`9` 특수 문. 칸 `X`는 진입 불가(렌더러는 벽 덩어리로 그림).
- 이벤트·특수 문을 놓는 방법은 두 가지이고 한 층에 섞어 써도 된다 (아래 "좌표 배치").

### 좌표 배치 (이벤트 `at`, 문 `edge`)

맵 글자 방식은 층당 이벤트 51개(영문 대소문자에서 X 제외), 특수 문 9개가 한도다. 큰 층·생성한 건물은 좌표 방식으로 놓는다. 412호는 글자 방식 그대로다.

| | 글자 방식 | 좌표 방식 |
|---|---|---|
| 이벤트 | 맵 칸에 글자 `a`, `events.a` | 맵 칸은 `.`, `events.<이름>.at = [x,y]` 또는 `[[x,y], ...]` |
| 특수 문 | 맵 경계에 숫자 `1`, `doors.1` | 맵 경계는 `D`, `doors.<이름>.edge = [x,y,"E"]` 또는 `[[x,y,"E"], ...]` (이름은 두 글자 이상) |
| 엘리베이터 | 칸 글자 `E` | 이벤트 `"kind": "elevator"` |
| 계단 | 칸 글자 `A`·`B` | 이벤트 `"kind": "stairs"` 또는 `scene.type: "stairs"` |
| 순간이동 | `teleport.at`에 글자 | `teleport.at`에 이벤트 이름 또는 `[x,y]` |
| 엘리베이터 메뉴 | `elevatorMenu: ["3F", ...]` (그 층 `E` 칸, 북쪽을 보고 도착) | `elevatorMenu: [{ "floor": "3F", "at": "elev_east", "dir": "S" }, ...]` |

- 엔진 안에서 이벤트 id(글자 또는 이름)와 문 id(숫자 또는 이름)는 같게 다룬다. `Floor.letter(x,y)`는 그 칸의 이벤트 id, `Floor.edge(x,y,d)`는 맵 문자이거나 `edge`로 놓은 문의 id를 돌려준다. 상태 키(`selfs`·`objects`·`doors`)도 id를 그대로 쓰므로 세이브 형식은 같다.
- `Floor.kind(x,y)`: `'elevator'` | `'stairs'` | null. 렌더러(엘리베이터 바닥·문, 계단 모형, 비상구 문), 지도, 문패, 엘리베이터 도착 시 문 열림이 이것만 본다.
- `Floor.kindInfo(x,y)`: 문패·지도용 이름과 표시 글자. 좌표 방식은 이벤트 `label`(없으면 장면 `label`, 없으면 "엘리베이터"/"비상계단")과 `mark`(지도 칸에 쓰는 1~2글자, 없으면 `E`/`S`).
- 잘못 놓은 좌표는 층을 만들 때 오류다: 맵 밖, `.`이 아닌 칸, 같은 칸에 이벤트 둘, 맵 글자와 `at`을 함께 쓴 이벤트, `D`가 아닌 경계에 놓은 문, 한 글자 이름의 `edge` 문. `validate.py`도 같은 것을 오류로 알린다.
- `teleport`·엘리베이터 메뉴의 목적지는 진입 불가 칸이면 안 된다. `validate.py`가 목적지를 모두 확인한다.
- 예시와 테스트: `tests/fixtures/coord-building/` (크기가 다른 3개 층, 1층 이벤트 66개, 한 층에 엘리베이터 2대, 글자 방식 혼용), `tests/coord.test.js`, `test_validate.py`의 `CoordinateTest`.
- 경계 `G`는 유리(통과 불가). 맵 바깥에 면한 유리는 광선 각도로 고른 먼 풍경(새벽 하늘·건물 윤곽·가로등)과 유리 틀·반사를 그린다. 안쪽 유리는 지금은 불투명한 간유리로 그린다.
- 렌더러가 경계를 그리는 방식: `D`는 문짝(옆 칸이 엘리베이터면 엘리베이터 문, 계단이면 비상구 문), locked = 보안 문 + 표시등(빨강 잠김/초록 열림), powered = 수술실 자동문 + 표시등, shutter = 열리면 투명, blocked = 방화 셔터(계단 옆이면 용접된 문), oneway = 아래가 뚫린 셔터.
- 문 열림: 일반 문·보안 문은 옆으로 미끄러지고, 엘리베이터 문·자동문은 가운데서 갈라진다. 열린 부분은 광선이 지나간다.
- 그림이 없는 색 상자: 오브젝트 `facing`이 있으면 앞면에만 무늬를 그리고 나머지 면은 민판으로 그린다. 앞면이 넓은 쪽이 되도록 상자를 돌린다. (그림이 있는 물건은 그림 입힌 상자 — 아래 렌더링 표)
- 계단 칸(`Floor.kind`가 `stairs`: A·B, `kind: "stairs"`, `scene.type: "stairs"`)은 3D로도 계단으로 보인다: 들어오는 쪽(열린 경계)의 반대편 절반에, 올라가는 계단은 높이가 다른 상자 4단 + 그 위 천장의 검은 구멍, 내려가는 계단은 바닥의 검은 구멍(안쪽으로 갈수록 어두워지는 단과 노란 경고선)으로 그린다. 위·아래가 둘 다 있으면 좌우 반씩 나누고 난간을 두른다(`Renderer.buildStairs`). 카메라가 상자 안에 들어가면 그 상자는 그리지 않는다.
  - 계단 상자는 칸 경계에서 0.012 안쪽으로 들인다. 벽과 같은 면에 있으면 옆 칸에서 벽 너머로 난간·디딤판이 줄무늬처럼 비친다 (Z 파이팅, 플레이 테스트에서 발견).
  - 올라가는 계단이 닿는 앞 벽은 디딤판 폭만큼 맨 위 단 높이부터 천장까지 어두운 계단통 입구로 그리고, 안쪽에 위로 갈수록 흐려지는 디딤판 가장자리를 몇 줄 그어 위층으로 이어지게 보인다 (`hitWell`).

## 조명

- `biomes[바이옴]` 기본값 위에 층 `lighting`(tint, fogDistance, flicker)을 덮어쓴다.
- 정전 구역은 칸 단위로 판정해서 그 칸의 벽·바닥·천장·오브젝트에 `darkZone` 안개를 쓴다. 밝은 쪽에서 보면 어두운 구역이 검게 보인다.
- 깜빡임은 시간 기반 잡음(가끔 깊게 꺼짐). 전투 중에는 배경을 어둡게 깐다.

## 테스트 빌드에서 임시로 정한 것

시나리오 README의 "아직 정하지 않은 것"에 대해, 끝까지 플레이할 수 있게 하려고 임시로 정했다. 전부 바꿀 수 있다.

| 항목 | 임시 결정 | 위치 |
|---|---|---|
| 파티 | 주인공 1명 | `HE.PLAYER` |
| 능력치 | HP 50, 공격 7. 레벨업마다 HP +8·공격 +1이 저절로, 능력치 2점을 직접 고른다 (아래 "능력치"). 경험치 표 `expTable` | `src/core.js` `HE.statFx` |
| 전투 명령 | 공격(근접 무기) / 사격(총, 탄 소모) / 방어(피해 절반) / 관찰(한 턴 써서 상대를 살핌) / 무기 교체 / 아이템 / 도주(60% + 속도·운, 보스전·목이 늘어난 로쿠로쿠비 불가). 보스 규칙이 의례·봉인 같은 명령을 더함 | `src/combat.js` |
| 피해 공식 | 플레이어: (공격력 또는 사격 위력) + 무기 위력 ±2, 급소(10% + 운) 1.5배, 속성 배율(약점 1.5·내성 0.25·악마 갑옷 0.5). 적: atk −1~+2, 8% 빗나감, 회피(속도)·방어·마력(주술 공격만)으로 줄어듦 | `src/combat.js` |
| 보스 전술 | 바포메트는 SOLVE/COAGULA 규칙 (`behavior.type: "solveCoagula"`). 단서 5곳이 규칙을 알려 주거나 의례·봉인을 연다. 일반 몬스터의 `charge`(N턴마다 강공격)도 그대로 쓸 수 있다 | `scenario.json`, `HE.Behaviors` |
| 떠도는 적 | 실루엣(시험, 기본) / 랜덤 인카운트 절반·기본·두 배 / 끔 (설정, 또는 주소 `?enc=symbol` · `?enc=0` · `#enc-half`). 비교 실험용 | `Game.encMode`, `Game.encounterRate` |
| 전투 메시지 | 빠름/보통/느림/누를 때까지 | `HE.logDelay` |
| 4층 세이브 | 격리실 기록 단말기 (회복 없음). 3층·1층은 회복하는 세이브 | `scenario.json` 4F `l` |
| 단서 기록 | `journal` 명령으로 남기고 메뉴 "단서" 탭에서 다시 읽는다. 악마별 도감(접히는 카드, 최근에 단서가 붙은 악마가 위)과 시간순 보기. 새 단서는 "새" 표시와 탭의 붉은 점, 펼쳐 보면 읽은 것으로. 싸워 보기 전의 악마는 이름 대신 `journalTopics.unknown`과 흐린 실루엣. 메뉴의 세이브 관리는 "세이브" 탭 | `src/ui.js` `journalHtml`, `HE.journalTopic` |
| 소지품 | 장비(근접·사격 두 칸 + 바꿔 들 것) / 소모품 / 중요한 것으로 나눈 작은 탭. 다 쓴 열쇠(`items.<id>.doneWhen`)는 "다 쓴 것"으로 접고, 위 팔찌에는 든 무기와 아직 쓸 데가 남은 중요한 것만 | `src/ui.js`, `HE.itemBag`, `Rules.itemDone` |
| 아드레날린 `revive` | 쓰러지는 순간 자동으로 사용해서 HP 전부 회복 | `Battle.tryRevive` |
| 도주 | 고정 전투에서 도망치면 그 이벤트는 끝나지 않은 상태로 남는다(다시 밟으면 재전투) | `script.js` |
| 문에 부딪힘 (`doors.<번호>.bump`) | 닫힌 잠긴·전원·셔터 문에 부딪히거나 조사하면 `lockedText` 뒤에 스크립트 (`when`이 맞을 때). 동료 대사 `door:층:번호`가 먼저. 2F 수술실 돌파 | `Rules.checkMove`(`door`·`bump`), `Game.doorBump` |
| 랜덤 인카운트 | 전투 직후 4걸음은 인카운트 없음. step 이벤트 칸에서는 굴리지 않음. 겹친 구역은 순서대로 굴려 첫 번째로 걸린 것 | `Game.arrive` |
| 떠도는 실루엣 | 아래 "떠도는 실루엣" | `src/wander.js` |
| 데미지 바닥 | HP 1 아래로는 내려가지 않는다 | `Game.floorDamage` |
| 게임 오버 | 마지막 기록에서 다시 / 처음 화면으로 | `UI.gameOver` |
| 처음 안내 (2026-12-07, 사전 공개에서 침대 머리핀을 못 찾고 문에 막히거나, 갓파에게 공격만 하다 죽는 사람이 많아서) | 키보드면 조사 힌트에 키 이름 `[Space]` (물건을 `HE.HINT_KEY_UNTIL`=3개 조사하기 전까지, 터치는 패드에 조사 버튼). 기본(`HE.BASIC_CMDS`)이 아닌 전투 명령(인사·증서·향·의례·봉인 …)은 처음 써 보기 전까지 '새' 표시 (`state.usedCmds`, `choose`의 `fresh`, CSS `.choices li.new`). 시나리오 쪽: 침대를 마주 보고 깨어나고, 격리실 문에 부딪히면 침대 쪽으로 이끄는 말 (`doors.1.bump`), 첫 전투 앞 물웅덩이에서 자동 기록 (`{"save": "auto"}` — 알림만), 갓파 `behavior.stuck` | `UI.hintKey`, `UI.battleCommand`, `script.js` `save` |
| 간호사 동행 | 싸우지는 않고 해설한다: 조사·층 진입·처음 보는 악마·해결 때 한마디(한 번씩), 전투가 끝나면 45%로 HP 6~12 회복. 엔딩 문장도 바뀐다 | `companions`, `Game.companionSay` |
| 층의 적 레벨 | 적 HP·공격이 싸우는 층의 적 레벨(`floors.<층>.enemyLevel`)에 비례 (레벨마다 +15%·+12%). 플레이어 레벨은 따라가지 않는다 — 규칙을 풀어 얻은 경험치로 오른 레벨은 그대로 이득. 노가다로 죽여 올린 레벨은 바포메트 피의 원이 되갚는다 (2026-12-04, 그전에는 플레이어 레벨 비례) | `HE.enemyLevel`, `HE.PLAYER.enemyScale`, `Battle` |
| 종류째 해결 | 규칙을 풀면(증서·몸통 숨기기·공양·암호) 그 종류가 다시 나타나지 않는다. 해결 경험치. 도감에 "해결" 도장 | `Game.resolveSpecies`, `state.resolved` |
| 살생 | 공격으로 쓰러뜨린 수. 보스 HP(피의 원)와 엔딩 문장에 반영. 도감에 "쓰러뜨림" 도장 | `state.kills`, `monsters.baphomet.blood` |
| 공략 힌트 | 전투 중 정답 팝업. 기본 끔 (설정에서 켬, 플레이 기록에 남김) | `Game.hints`, `Battle.tip` |
| 물건 그림 | 서 있는 물건은 모두 그림 입힌 상자(아래), 벽걸이는 칸을 비우고 뒤쪽 벽 면에 붙인 그림(`render: "wall"`). 그림이 없는 것은 색 상자 (지금 시나리오에는 없다). `box`가 없는 `faces`는 예전처럼 내가 선 칸의 중심을 향한 그림 판(빌보드, 앞면 자리로 당겨 세움)으로 그린다 — 지금 시나리오에는 없다 | `Renderer.drawArtBox`, `drawFaceSprite`, `drawWalls`(decals), `Game.wallObjectAhead` |
| 그림 입힌 상자 (`faces.<model>.box`) | 칸에 고정된 상자의 면에 그림을 붙인다. 빌보드와 달리 어느 쪽에서 봐도, 돌거나 걸어도 물건이 돌지 않는다 (벽과 같은 방식 — 카메라가 칸 중심에서 0.3칸 뒤라 제자리에서 돌면 원을 그리며 움직이지만, 상자는 벽과 같이 밀릴 뿐 뒤틀리지 않는다). `drawAABB`가 세로줄마다 상자에 들어가고 나오는 거리를 구하고, 점마다 가까운 것부터: 들어가는 면 그림 → 투명하면 윗면(매트리스·책상 판) → 받침 기둥 판 → 안쪽에서 본 반대편 면 그림(그늘 0.72) → 상자 밑 바닥이면 그늘(0.55, 가장자리 0.1칸은 옅게). 창살 사이로 매트리스가, 다리 사이로 반대편 다리와 그늘진 바닥이 보인다. **긴 물건**(`end` 그림이 있다 — 침대·수술대): 긴 옆면에 옆면 그림, 끝면에 끝면 그림, 매트리스 높이에 윗면 그림. 크기는 `HE.MODELS` w·d·h. 높이는 옆면 그림에서 잰다 (`HE.Art.longBox`: 매트리스 윗면·머리·발치 틀 꼭대기, 끝면 그림 안의 매트리스와 가로 범위). 끝면 그림은 머리판이라 발치 끝면은 매트리스 위만 발치 틀 높이로 줄인다. `faces.core`(수술대)면 매트리스 덩어리 아래는 면이 아니라 상자 가운데를 지나는 두 판(긴 쪽 옆면 그림·짧은 쪽 끝면 그림)에 그려 가운데 기둥 하나로 보인다 (면에 그리면 비스듬히 볼 때 기둥이 네 개). **정면 물건**(`end`가 없다 — 찬장·사물함·서류함·금고·자판기·선반·책상·접수대·카트): 앞면에 정면 그림, 폭은 그림 비율대로(빌보드 때 크기), 깊이는 폭 × `faces.depth`. 옆·뒷면은 `HE.Art.frontBox`가 정면 그림에서 만든다 — 모서리는 정면 그림 좌우 가장자리 띠 그대로(다리·바퀴·틀 기둥이 따라온다), 그 사이는 그 높이가 정면에서 대부분 불투명하면 가장자리 띠 색의 판, 아니면 뚫림(카트 다리 사이). 판 색은 테두리 선 안쪽, 가는 기둥이 떨어져 있으면 그 안쪽 몸체에서 고른다. 윗면은 `top` 그림(책상·카트)이 있으면 그것, 없으면 정면 그림의 윗면 줄 색을 늘인 띠를, 위에서부터 처음으로 꽉 찬 줄 높이에 깐다 (카트는 난간 아래 판). 놓인 방향: `object.orient` → `object.facing` → 없으면 긴 물건은 남(발치), 정면 물건은 `autoFacing`(벽이 아닌 쪽 가운데 맞은편이 벽인 쪽, 같으면 곧게 트인 칸이 많은 쪽). `orient`는 그리는 방향만 정하고 조사 규칙은 그대로 (`facing`은 그쪽에서만 조사되는 규칙을 겸한다). 뒤쪽(머리·등)이 두껍게 그린 벽이면 벽 면에 붙인다. 상자 모양은 물건마다 한 번 정해 둔다 (`artGeometry`, 층이 바뀌면 다시). 2026-11-30에 상자에 그림을 입혔다가 "윗면이 떠 보인다"로 빌보드로 바꿨던 것을, 윗면을 상자 꼭대기가 아니라 매트리스 높이에 두고 투명한 곳으로 안쪽이 보이게 해서 다시 씀 (12-03 침대, 12-03 나머지 물건) | `Renderer.drawArtBox`·`artGeometry`·`autoFacing`·`artSurf`·`artColumn`, `HE.Art.box`·`longBox`·`frontBox` |
| 전투 연출 | 스프라이트 시트(`data/fx.json`, PVFX Foundry CC0 + PixelFX MIT)를 프레임 시간대로, 시트마다 정한 배율(`scale`)로 재생한다. 맞힐 때: 무기별 자국(베기·타격·사격) + 급소·약점 번쩍임·내성 방패 + 적 흔들림·넉백 + 피해 숫자, 등급별 역경직 (아래 "타격감"). 맞을 때: 화면 가운데 할퀸 자국·가장자리 붉은 테두리·흔들림 (방어·주술 강공격은 다르게, 화면 전체를 칠하지 않음). 쓰러뜨림 터짐, 물러남 정화, 의례·봉인 문양, 회복 빛. 적에게 붙는 연출은 그 적 그림의 자리(`slot.geo`)를 따라간다. 시트가 없으면 점으로 그린 연출로 대신한다. 빗나감·회피·흡수 글자 | `Renderer.playFx`·`drawSpriteFx`·`drawBattleFx`·`drawScreenFx`, `UI.battleFx`·`pop`, `Battle.fx` |
| 오토맵 | 지나간 칸만 그리는 지도를 M 키로 켜고 끔. 들어갈 수 없는 오브젝트 칸은 바로 옆을 지나가면 밝힌다. 한 번 밟은 워프 패드(`kind: "warp"` 이벤트) 자리에 보라 동심원 (어디로 가는지는 감춘다). 사람(대화하는 NPC)·물건(조사하면 아이템을 주는 것)은 화면에 보인 적이 있으면(`state.seen`, 렌더러가 안개에 묻히지 않게 그린 오브젝트) 멀리서도 띄우고, 조사한 것(`state.examined`)은 흐리게. 종류는 `HE.mapIconOf` (`object.mapIcon`으로 지정 가능) | `src/automap.js`, `Game.markSeen` |
| 두꺼운 벽 (그림만) | 벽(`#`, 막힌 칸에 닿은 경계)의 면을 칸 안쪽으로 `CONFIG.WALL_HALF`(0.08칸)만큼 당겨 그리고, 벽이 닿는 꼭짓점마다 기둥을 세워 모서리·벽 끝·문틀을 채운다. 문·유리는 경계선 위 그대로라 벽 속에 들어간 문틀이 된다. 이동·충돌·지도는 경계선 그대로 (플레이 테스트: 미궁에서 벽이 종이판처럼 보임) | `Renderer.prepareThickWalls`·`thickHit` (`castAll`) |
| 방 종류별 벽 (`look`) | 칸마다 벽 세트를 고른다: 그 칸의 방 `look` → 층 `look`(복도) → 없으면 바이옴 기본 `wallTextures` (4F는 낡은 타일 그대로). 세트는 `biomes.<b>.looks.<이름>.wallTextures` 4종(기본·얼룩·금·핏자국)과 선택 `variantWeights`. 벽 면은 보는 쪽 칸의 세트를 쓴다 (방 안에서는 방 벽, 복도에서는 복도 벽). 복도는 나무 손잡이·청록 징두리판·걸레받이, 병실은 크림색 벽지, 수술실 청록 타일, 샤워실 흰 타일과 파란 띠, 사무실 회청색, 로비 베이지 돌판·나무 징두리 | `Renderer.prepareDecor`·`wallTex`(`cellSet`), `HE.Decor.lookAt`, `textures.js` `wallSet` |
| 장식 면 (`HE.Decor.plan`) | 벽 면 하나에 그림 하나를 덧그린 128×128 텍스처 (`faceTex`, 그 면의 벽 그림을 늘려 바탕으로). 번호판: 복도·로비에서 본 방 문의 옆 벽(오른쪽 먼저, 문 쪽 끝)에 호실("302")+이름, 호실이 없으면 이름 — 로비 모양 방과 방 안에서 나가는 문에는 안 붙인다. 침대 머리맡: 침대가 놓인 방향의 반대쪽 벽에 조명·산소(초록)·흡인(노랑)·공기(흰)·콘센트·호출 버튼. 소독기·포스터: 복도 모양 칸의 빈 벽에 해시로 9%·8% (포스터 문구 손 위생·정숙·감염 예방·낙상 주의). 벽 그림 이벤트(소화전함 등)가 붙은 면과 물건이 있는 칸은 비운다. 글자는 캔버스 `fillText` (브라우저에서만, Node 테스트는 배치만) | `HE.Decor.plan`·`faceTexture`, `Renderer.prepareDecor`·`wallTex` |
| 비상구 유도등 (빛나는 점) | 비상계단 칸에서 2걸음 이어진 계단실(`stairRoom`)로 들어가는 문은 초록 비상구 표시 문(`hospital_door_exit`, 막혔으면 용접 문). 표시등은 문 위쪽 가운데 문 폭의 3분의 1쯤 (처음 크기는 너무 크다는 플레이 테스트 피드백), 작아도 그림이 뭉개지지 않게 문 그림을 128점으로 키워 그린다 (`textures.js` `up2`). 텍스처의 `emit` 칸(`p.glow`)은 조명·깜빡임을 무시하고 안개도 덜 받아 어두운 구역에서도 빛난다 (전투 중 0.4) | `textures.js` `tex().glow`, `Renderer.drawWalls`(emit), `buildStairs`(`stairRoom`), `edgeTex` |
| 바닥 유도선 (`floors.<id>.guides`) | `{ label, color, from, to }` — 출발(앵커 글자)에서 목적지 칸까지 꺾임에 0.7을 더 무는 다익스트라로 길을 찾아 칸마다 바닥 그림에 색 띠를 굽는다 (`floorKind`). 같은 칸을 지나는 줄은 0.1칸 간격으로 나란히, 6% 칸은 닳아 빠진다. 목적지 방 안과 계단·엘리베이터 칸(`Floor.kind`)은 칠하지 않는다. 막는 물건은 피한다 | `HE.Decor.guidePath`·`guideFloor`, `Renderer.prepareDecor` |
| 계단 다시 이용 | 계단·엘리베이터 칸에 선 채로 조사하면 메뉴가 다시 뜬다 | `Game.examine` |
| 세이브 | 브라우저 localStorage 한 칸. 막혀 있으면 메모리에만 | `HE.makeSaveStore` |

## 능력치 (`HE.STATS`, `HE.statFx`)

레벨업 때 최대 HP +8과 공격력 +1은 저절로 오르고, 능력치 2점을 전투가 끝난 뒤 직접 고른다 (`Game.allocateStats`, 두 줄 격자 선택지). 시작값은 모두 1이고, 효과는 1에서 늘린 점수(k)만큼이다. 임시값.

| 능력치 | 효과 (점수 1당) | 이 시나리오에서 쓰이는 곳 |
|---|---|---|
| 힘 | 공격력 +1 | 모든 공격 |
| 방어 | 받는 피해 −4% (최대 −48%) | 모든 피격 |
| 속도 | 회피 +3% (최대 36%), 선공을 알아채고 피함 +10% (최대 60%), 도주 +5% | 온모라키 선공 |
| 마력 | 주술 공격 피해 −7% (최대 −60%), 의례 HP 소모 −1 | 예고 뒤 강공격(로쿠로쿠비 내리꽂기, 바포메트 SOLVE 강공격, `charge`), 온모라키 선공, 의례 |
| 지혜 | 관찰해도 턴이 지나가지 않음 +12% (최대 60%), 처음 보는 규칙을 전투 시작 때 간파 +6% (최대 48%) | 고유 규칙이 있는 몬스터 전부 |
| 운 | 급소 +4% (10%에서, 최대 40%), 회복약을 하나 더 찾음 +7% (최대 50%, 아드레날린 제외), 도주 +3% | 서랍·선반의 회복약 |

- `hurtPlayer(e, base, text, { special })`: special이면 마력이 줄인다. 회피는 모든 공격에.
- 확률이 0이면 난수를 굴리지 않는다 (시작 능력치에서는 예전과 같은 난수 흐름 → 시드 고정 테스트가 그대로).
- 예전 세이브(능력치 없음)는 힘에 (레벨−1)점을 넣고(공격력이 예전과 같다) 나머지 (레벨−1)점은 다음 전투 뒤에 고른다.
- 플레이 기록에 고른 순서가 남는다 (`stats`).
- 봇으로 처음부터 엔딩까지 30시드씩: 힘만·방어만·속도만·마력만·지혜만·운만·골고루 모두 30/30 완주 (엔딩 HP 56~68%). 인카운트 3배(엔딩 Lv 4.3)에서도 전부 완주, 방어·마력 위주가 가장 여유(74%), 힘만이 가장 빠듯(58%).
- 속도로 행동 순서를 바꾸는 것은 아직 없다 (지금은 늘 플레이어가 먼저, 선공 몬스터만 예외).

## 무기와 속성 (`HE.weapon`, `Battle.strike`)

- 아이템 `kind: "weapon"`: `slot`(`melee` | `gun`), `type`(속성 id), `power`, 총은 `ammo`(탄 아이템 id). `kind: "ammo"`는 탄. 속성 이름은 시나리오의 `damageTypes`.
- `state.equip = { melee, gun }`. 근접 칸이 비면 맨손(타격, 위력 0). 무기를 얻으면 `Game.onGive`가 바로 든다 (근접은 새것으로, 총은 칸이 비었을 때). 메뉴 › 소지품의 "들기", 전투의 "무기 교체"(한 턴)로 바꾼다.
- 피해: `(공격력 | 사격 위력) + 무기 위력 ± 2` → 급소 → 속성 배율 → 고유 규칙 `onHit`(접시 마름 ×2, 늘어난 목 ×2, 불균형 ×2, 굳음 흡수) → 반올림, 최소 1. 사격 위력은 `8 + 속도 점수`.
- 속성 배율(`HE.typeMult`): 몬스터 `weak`에 있으면 1.5, `resist`에 있으면 0.25, 아니면 `armor`(없으면 1. 악마는 0.5). 몬스터 `evadeMelee`는 근접 공격이 빗나갈 확률(온모라키 0.5).
- 메시지: 약점 "약점을 찔렀다!", 내성 "거의 먹히지 않는다…", 악마를 평범하게 처음 치면 "약점을 찾거나, 도망쳐야 한다". 관찰하면 `weakHint`를 덧붙인다.
- 봇(`HE.autoBattleCommand`): 고유 규칙 명령(봉인·향·암호·인사) → 회복 → 예고에는 방어 → 근접·교체·사격 중 기대 피해(`HE.expectedHit`, 규칙의 `expect`가 상태를 반영)가 큰 것. 남은 적을 다 쓰러뜨리는 데 6턴 넘게 걸릴 것 같고 도망칠 수 있으면 도망친다.
- 규칙 훅 `noFlee`는 값이나 함수 (로쿠로쿠비는 목이 늘어난 동안만).

## 타격감 (`CONFIG.HITSTOP_MS`, `Renderer.hitstop`, `Audio.duck`·`muffle`)

맞히고 맞는 순간의 손맛. 수치는 임시값이고 `core.js`의 `CONFIG`, `render.js`의 `KNOCK_MS`, `audio.js` 위쪽의 `DUCK`·`MUFFLE` 표에서 바꾼다.

- 타격 등급 (`UI.battleFx`의 hit): 0 보통(내성 포함) · 1 급소·약점 · 2 마지막 일격 (`Battle.fx('hit')`의 `lethal` — 이 한 방에 HP 0).
- 역경직: 등급마다 `CONFIG.HITSTOP_MS` = 0 / 60 / 120ms. 그동안 적 쪽 시계(`Renderer.btime`)가 멈춰 숨쉬기·흔들림·넉백·녹아 사라짐이 굳고, 적 그림은 하얗게 번쩍인 채로 있다 (멈춤이 없으면 60ms). 타격 자국 스프라이트·화면 흔들림·급소의 화면 전체 흰 번쩍임(60ms)은 실제 시간대로 돈다 — 격투 게임처럼 불꽃은 돌고 몸만 굳는다. 다음 전투 문구는 멈춤이 끝난 뒤에 뜬다 (`UI.holdText`). 화면 흔들림은 등급 1·2 (마지막 일격이 보스면 크게).
- 1인칭 넉백: 맞으면 그림이 작아지고 발이 지평선 쪽으로 올라갔다가(뒤로 밀린 원근) `KNOCK_MS`(300ms)에 걸쳐 돌아온다. 크기 6% (보통) / 10% (급소·약점·마지막 일격) / 2% (내성). 이동 애니메이션을 끄면 넉백도 없다.
- 마지막 일격을 맞은 적은 쓰러짐 연출(kill)이 올 때까지 서 있다가 그때부터 녹아 사라진다 (예전에는 피해 문구 동안 사라졌다가 다시 나타나 녹았다).
- 맞을 때 화면 전체를 칠하지 않는다: 할퀸 자국 + 가장자리 붉은 테두리 (`Renderer.drawScreenFx`). 데미지 바닥도 같은 테두리 (`UI.flash('hurt')`).
- 드론 누르기 (`Audio.duck`): 등급 1·2와 보스를 칠 때 배경 드론 버스(`bg`)를 순간 내렸다가 되돌리고, 타격음은 `Audio.DUCK_LEAD`(25ms) 늦게 내서 빈자리에 떨어지게 한다. short (급소·약점·보스) 0.15배·0.12초 유지·0.5초 복귀, long (마지막 일격) 0.05배·0.22초·0.8초.
- 먹먹함 (`Audio.muffle`): 전체 출력 뒤의 로우패스(`lp`, 평소에는 나이퀴스트까지 열려 소리가 그대로 지나감)를 첫 타격음(30ms)이 지난 뒤 내렸다가 주파수 비율로 고르게 되돌린다. normal 420Hz·0.2초 유지·0.4초 복귀, big (주술 강공격) 260Hz·0.32초·0.6초, light (방어 중·데미지 바닥) 900Hz·0.12초·0.3초. 의례의 대가는 뒤따르는 의례 소리를 가리지 않게 뺀다.

## 위험 신호 (`HE.lowHpLevel`, `HE.relDir`, `Game.threat`)

- 낮은 HP: `HE.lowHpLevel(state)`는 HP 비율이 `HE.LOW_HP[0]`(35%) 아래로 내려가면 0에서 올라 `HE.LOW_HP[1]`(10%)에서 1 (쓰러짐·엔딩은 0). 렌더러는 이 값을 0.5초에 걸쳐 따라가며(`Renderer.drawLowHp`, 후처리 맨 앞) 채도를 최대 85% 빼되 붉은 점(빨강이 초록·파랑보다 70 넘게 큼)은 남기고, 가장자리를 검붉게 물들여 심장 박동에 맞춰 뛰게 한다. 소리는 `UI.update`가 `Audio.setLowHp`로 넘기고, 박동(`HE.heartBpm` 66→120회/분, 크기도 커짐)을 50ms 타이머로 0.2초 앞까지 잡아 둔다. 박동 시각은 `Audio.beats`(performance.now 기준)에 남겨 화면 맥박을 맞추고, 소리가 꺼져 있으면 화면은 같은 빠르기로 혼자 뛴다. 박동 소리는 `data/sfx.json`의 `heartbeat`가 있으면 그것, 없으면 합성(낮은 사인 쿵-쿵 + 둔탁한 노이즈). 심장 박동 버스는 드론 누르기를 받지 않고 먹먹함은 받는다.
- 방향: `HE.relDir(state, x, y)` → 플레이어가 보는 쪽 기준 `fwd`·`right`·`pan`(-1~1)·`side`(front/back/left/right, 앞뒤와 좌우 중 큰 쪽). `Game.threat(kind, x, y)`는 떠도는 것의 신호를 그 방향으로 낸다: alert(알아챔)는 `alert` 효과음, noise(3걸음 안에 있는데 안 보임)는 `step:far`(발소리 샘플을 작게) 두 번. 좌우는 `StereoPannerNode`(0.85배), 등 뒤면 900Hz 로우패스로 먹먹하게 (`Audio.route`). 화면은 `UI.threatCue` → 렌더러 `edge` 연출이 그쪽 가장자리를 `EDGE_MS`(1.1초) 동안 물들인다 — 알아챔 붉게, 소리 푸르게, 등 뒤는 아래·앞은 위.
- 기습(등 뒤에서 부딪힘): 전투 시작 때 화면 아래 가장자리를 진하게 붉힌다 (`UI.battleStart`).

## 시나리오 데이터에 추가한 선택 필드

`validate.py`는 모르는 필드를 무시하므로 그대로 통과한다.

- `intro`: 새 게임을 시작할 때 보여 줄 문구 배열.
- `monsters.<id>.charge`: `{ every, mult, text, releaseText }` — every턴마다 힘을 모으고 다음 턴에 mult배 공격.
- `monsters.<id>.behavior`: 몬스터 고유 규칙. `type`으로 `HE.Behaviors`의 규칙을 고르고, 수치·문구·조건은 전부 데이터에 둔다. 지금은 `plate`(갓파), `solveCoagula`(바포메트), `neck`(로쿠로쿠비), `unmourned`(온모라키), `guard`(경비원) (시나리오 README의 해당 절). `plate`의 `stuck` { `after`, `clue`, `known`, `none` }: 공격이 재생에 묻혀 `after`번째로 아물 때, 아는 만큼 전투 기록에 한 줄 (단서 `knowStates`를 앎 / 관찰·이전 전투로 앎 / 모름) — 전투에 한 번.
- `monsters.<id>.observe`: 관찰했을 때 덧붙일 문구 (일반 몬스터).
- `monsters.<id>.image`, `imageCredit`: 정면 그림(시나리오 폴더 기준 경로의 배경 투명 PNG)과 출처. 부팅 때 `HE.Art.load`가 기다리지 않고 읽어서 보스 크기(192px 높이)로 미리 부드럽게 줄여 둔다 (렌더러가 가까운 점으로 뽑아서 원본 크기로 두면 하프톤이 자글거린다). 읽기 전이나 실패하면 `art.js` 임시 그림. 단일 파일 빌드는 그림을 data URI로 `HE_BUNDLE.images`에 넣는다. 검증기는 파일이 있는지 본다.
- `monsters.<id>.images.<상태>`: 고유 규칙의 상태별 그림. 규칙이 `artState(e)`로 상태 이름을 알려 주고(`plate`: `full`/`dry`, `solveCoagula`: `solve`/`coagula`/`imbalance`), 렌더러는 `HE.Art.monster(id, 상태)`로 그림을 고른다. 그림이 바뀌면 `SWAP_MS`(450ms) 동안 위상이 다른 BAYER 문턱으로 두 그림의 점을 나눠 찍어 섞는다. 값이 배열이면(`flicker`) 그 그림들의 섞는 비율을 시간에 따라 출렁이게 하고 이따금 옆으로 3px 튄다 (바포메트 불균형).
- `sprites.<model>.image`, `worldH`: 복도 빌보드 그림. 렌더러는 빌보드를 붙잡아 두지 않고 매번 `HE.Art.sprite`에서 받는다 (그림이 나중에 읽혀도 바뀌게). 빌보드는 128px 높이로 줄여 둔다.
- 이벤트 명령 `take`, `clearFlag`, `journal`.
- `events.<글자>.scene`: 계단 장면 `{ type: "stairs", label, up, down }`. 값은 상태 문자열이나 `{if, then, else}`.
  - 계단 장면은 꺾인 계단실을 3D로 그린다 (`scenes.js`): 층참에 사람 눈높이로 서서 왼쪽 앞을 비스듬히 보면, 왼쪽에 올라가는 계단과 옆 단면, 가운데 살대 난간, 오른쪽 아래로 내려가는 계단, 머리 위로 되돌아 올라가는 위층 계단의 밑면. 카메라는 회전(yaw)과 화면 앞 잘라내기, 면마다 거리 안개. 내려가기만·올라가기만이면 카메라를 바꾸고, 계단이 없는 쪽은 계단 밑 창고 벽으로 막는다. 눈높이가 1인칭 화면보다 높은 이유: 계단 경사(31도)가 낮은 눈높이에서 층참 모서리를 보는 각도보다 가팔라 내려가는 계단이 모서리 뒤로 숨기 때문. 장면 데이터에 `cam`을 주면 카메라를 바꿀 수 있다.
  - 막힌 상태: `rubble` 계단 가운데 흙더미·콘크리트 덩어리·천장판·철근·부러진 보, `shutter` 두 번째 단 위의 문 높이 셔터(레일·셔터 박스·경고띠), `welded`/`chain` 계단 끝 층참을 막는 벽의 비상문(용접 자국·덧댄 철판 / X자 사슬·자물쇠, 비상구 표시등). 올라가는 쪽이 문으로 막혀 있으면 위층 계단 밑면을 그리지 않는다.
- `monsters.<id>.behavior.<상태>.tip`: 규칙을 알 때(단서·관찰) 전투 시작과 상태가 바뀔 때 띄우는 공략 문구. 문자열이나 `{if, then, else}`. `Battle.tip(e)` → `ui.cluePop` (1인칭 화면 아래쪽 자막 자리, 4초, 같은 문구는 한 번만).
- 관찰로 알게 된 몬스터 종류는 `state.known`에 남아 다음 전투에서도 규칙을 안다 (`Rules.knowsMonster`). 세이브에 들어간다.
- 앞면이 없는 오브젝트를 열면 연 사람 쪽 면을 `state.objectFaces`에 남기고, 렌더러는 그 면에만 열린 구멍을 그린다 (나머지 면은 닫힌 모습).
- `floors.<id>.rooms`: 방 이름·호수 (`rect` 또는 `rects`, `no`, `name`, `note`, 벽 모양 `look`). `Rules.roomAt`(겹치면 작은 방), `Game.doorSign`(바로 앞 경계가 문이고 너머가 다른 방이면 문패, 엘리베이터·비상계단은 저절로), UI `refreshPlate`(1인칭 화면 위쪽 가운데 `#doorplate`, 전투·장면·지도 중에는 숨김). 검증기가 맵 밖·어긋난 겹침을 잡는다.
- `object.facing`: 앞면 방향. 옆·뒤에서 조사하면 아무 반응이 없다 (힌트·문구 없음 — 플레이 테스트 피드백으로 `wrongSideText`는 없앴다).
- 장식 소품: 따로 목록을 두지 않고 좌표 이벤트(`events.<이름>.at`)에 막는 `object`로 놓는다 (지금 63개 — 시나리오 README "장식 소품"). `trigger`·`do`가 없으면 조사 문구 없는 소품: 조사하면 "특별한 것은 없다.", 조사 힌트(`Game.frontInfo`)와 지도 표시(`HE.mapIconOf` → null)가 없다. 크기는 빌보드 `sprites.<model>.worldH`, 상자 `HE.MODELS`, 벽 그림 render.js `WALL`. 검증기 `check_blockers`가 숨지 않는 막는 물건이 층을 끊지 않는지(빼고 봐도 이어져 있던 칸끼리 이어지는지), 조사 문구가 있는 물건의 다가갈 자리(`facing` 포함), 벽 그림의 `facing`과 뒤 벽을 본다.
- 좌표 이벤트 NPC (409 환자·할머니·의사·점원·외래 환자): `approach: true` 빌보드. 그림은 `src/art.js` SPRITES의 임시 절차 그림 (64×128) — `sprites.<model>.image`가 생기면 그것을 쓴다.
- `object.orient`: 그림 입힌 상자가 놓인 방향만 정한다 (긴 물건은 발치, 정면 물건은 앞면 쪽). 조사는 어느 쪽에서나 된다. 둘 다 있으면 `orient`로 그린다. 검증기가 N/E/S/W인지 본다.
- `object.approach`: 대화에 응하는 NPC 빌보드. 조사 이벤트가 도는 동안 `Game.approach`가 켜지고, 렌더러는 빌보드를 칸 가운데서 보는 쪽으로 0.6칸 당겨 그린다 (앞쪽 경계를 살짝 넘어, 발끝이 화면 높이의 86%·키 66% — 메가텐 대화 장면 비율). 플레이어와의 사이가 문이면 문 앞(0.47칸)까지만. 다가오고 물러나는 데 260ms (애니메이션을 끄면 바로). 화면 연출이라 저장하지 않는다.

## 몬스터 고유 규칙 (`HE.Behaviors`)

규칙 하나가 구현할 수 있는 것 (전부 선택):
`init`(전투 시작), `label`(이름 옆 상태 표시), `tip`(공략 팝업 문구), `artState`(상태별 그림), `commands`(이번 턴에 더할 명령), `observe`(관찰 결과), `onHit`(공격받을 때 피해 바꾸기·흡수), `actions`(더한 명령의 실행), `act`(적 차례), `ambush`(첫 명령 전에 먼저 행동), `noFlee`(true면 도주 불가).

다섯 규칙에서 겹치는 것 (규칙은 `behavior({...})`로 만들어 공통 부분을 물려받는다):
- 상태를 단서 플래그(`knowStates`), 관찰, 또는 이전 전투의 관찰(`state.known`)로 알게 되면 이름 옆에 상태를 보여 주고 공략 팝업을 띄운다 → 공통 `known`·`label`·`tip`. 규칙은 `st(e)`(지금 상태의 문구 묶음, 기본 `normal`)만 정하면 된다.
- 관찰은 같은 종류를 전부 알게 하고(`learnAll`), `states`에 적은 상태들의 `observe`를 단서 기록에 남긴다 (공통 `observe`, 바포메트만 따로).
- 보통 공격(8% 빗나감, atk −1~+2)은 `Battle.basicAttack`·`atkRoll` 하나를 쓴다 (고유 규칙 없는 몬스터도).
- 단서 플래그나 아이템으로 새 명령이 열린다 (`requires` 조건, 검증기 교차 참조에 잡히도록 조건 형식으로 쓴다).
- 싸우지 않고 물러나게 하는 명령(향, 암호)은 공통 도우미 `sendAway`: 체력 0 + `pacified`, 경험치 `expMult`(기본 절반).
- 플레이어 쪽 일시 상태는 `Battle.blind`(손전등) 하나. 다음 차례가 끝나면 사라진다.

범용 전투 스크립트 언어는 만들지 않았다. 규칙은 JS 객체, 수치와 문구는 데이터.

## 플레이 테스트 기록 (`playtest.js`)

- 세이브와 따로 이 브라우저에 저장한다. 죽고 불러와도 한 세션으로 누적되고, 타이틀에서 "처음부터"를 누르면 새 세션이다.
- 남기는 것: 층별 머문 시간(탭을 떠나 있는 동안 제외)·걸음·막힘·조사, 전투마다 적·턴·명령·결과·HP, 명령별 사용 횟수, 회복약(전투 중/밖), 단서와 찾은 시각, 게임 오버·불러오기, 엔딩과 그때의 플래그.
- 엔딩·게임 오버 화면과 메뉴 › 세이브 탭에서 요약을 보고 JSON으로 복사한다. claude.ai 안에서는 파일 내려받기가 막혀 있어서 복사를 쓴다.
- 설정(떠도는 적 방식 `encMode`·인카운트 배율, 메시지 속도, 애니메이션)과 화면 크기, 터치 여부가 세션 메타에 남는다.
- 떠도는 실루엣: 부딪힌 횟수(선제·기습), 알아챔, 따돌림(쫓다가 놓침)이 `wander`에, 그 전투에는 `wander: 'player' | 'enemy' | 'front'`가 붙는다.

## 떠도는 실루엣 (`src/wander.js`, 시험 중)

랜덤 인카운트 대신 복도에 흐릿한 형체가 돌아다니고, 닿으면 전투. 리뷰의 "랜덤 인카운트를 없애도 재미있나?"를 시험하려고 만들었다.
조우가 운이 아니라 선택(피한다·기다린다·돌아간다·뒤를 잡는다)이 되게 하는 것이 목적.

- 데이터: `floors.<id>.wanderers` (형식은 hospital-escape/README.md "떠도는 것"). 상태: `state.wanderers[층]` (세이브에 들어간다).
- 처음 들어온 층에서 나타난다 (`spawn` 후보 중 하나를 시드 난수로). 렌더러는 `live(game, fid, false)`로 보기만 한다 (난수를 쓰지 않음).
- 플레이어가 한 걸음 걸을 때마다 `pace`만큼 움직인다 (0.5면 두 걸음에 한 칸). 회전·조사로는 시간이 가지 않는다.
- 배회: 가던 쪽으로 가다가 갈림길에서 고른다 (되돌아가기는 막다른 곳에서만). 순찰(`patrol`): 지점을 차례로 돈다.
- 알아챔: `sense` 걸음 안(벽을 돌아가는 길, `senseWalls`면 곧은 거리), 또는 `sight` — 바라보는 쪽으로 곧게 트인 칸. 알아채면 토스트와 효과음, 눈이 붉게 빛난다.
- 추적: 범위(`area`) 안에서 최단 경로로. 범위 밖으로 달아나면 범위 끝에서 기다린다. `lose`보다 멀어진 채 세 걸음이면 놓친다.
- 충돌: 쫓는 것이 플레이어 칸으로 들어오면 전투. 등 뒤(플레이어가 보는 쪽과 같은 방향)에서 들어오면 기습 — 상대가 한 번씩 먼저 친다.
  플레이어가 떠도는 것의 칸으로 가려 하면 들어가지 않고 그 자리에서 전투. 알아채지 못한 것의 등 뒤로 부딪히면 선제 — 첫 차례에 상대가 움직이지 않는다.
  선제·기습이 있으면 온모라키의 선공은 없다. 알아채지 못한 것은 일부러 플레이어 칸으로 들어오지 않는다.
- 결과: 이기면(향·암호로 물리쳐도) 사라진다. 도망치면 악마는 흩어져 플레이어에게서 먼 나타나는 칸에서 다시 모이고, 사람(`onFlee: 'retreat'`)은 두 칸 물러난다. 어느 쪽이든 10걸음 동안 다시 알아채지 않는다 — 길을 막고 버티며 도주를 무의미하게 만들지 않게.
- 소리: 3걸음 안에 있는데 같은 줄로 트여 있지 않으면 `noise` 문구 (다가올 때 한 번).
- 환영(`phantom`): 싸우지 않는다. 다가가면 문구를 남기고 흩어진다. 인카운트 방식과 상관없이 나온다 (4층 첫 복도의 갓파 그림자 — 첫 전투 전의 복선).
- 그림: 몬스터 정면 그림의 알파만 줄여 흐리게 번진 회색 형체 (`HE.Art.silhouette`). 숨 쉬듯 부풀고 줄마다 흔들리며, 무리면 겹쳐 그린다. 안개는 반만 먹인다 (멀리서도 보여야 피할 수 있으니까). 크기·떠 있는 높이는 `monsters.<id>.silhouette`.
- 봇(테스트)은 떠도는 것이 있는 칸을 돌아갈 길이 있으면 피한다. 60시드 비교 (봇, 서브퀘스트 포함):

| 방식 | 완주 | 전투 | 도주 | 엔딩 레벨 | 엔딩 HP |
|---|---|---|---|---|---|
| 랜덤 인카운트 기본 | 60/60 | 6.1 | 1.1 | 2.5 | 38 |
| 실루엣 (피하는 봇) | 60/60 | 5.4 | 0.7 | 2.8 | 41 |
| 실루엣 (안 피하는 봇) | 60/60 | 6.2 | 1.4 | 3.0 | 43 |
| 끔 (고정 전투만) | 60/60 | 2.0 | 0 | 1.0 | 31 |

  봇은 목표로 곧장 가므로 선제·기습은 거의 나오지 않는다 (사람은 되돌아가거나 기다리므로 더 나올 것).

## 맵 형식에 추가한 것

- 경계 `G`(유리). `validate.py`는 벽처럼 통과 불가로 보고, `render_preview.py`는 파란 선으로 그린다. 앞면이 정해진 오브젝트는 미리보기에 빨간 삼각형으로 표시된다.
- 좌표 배치(`at`, `edge`, `kind`, 좌표 `teleport`, 객체 `elevatorMenu`): 위의 "좌표 배치". `render_preview.py`는 `validate.py`의 `Floor`로 맵을 읽어서 같은 규칙으로 그린다 (좌표 이벤트는 `mark` 또는 이름 앞 두 글자). 층마다 크기가 달라도 두 열로 놓는다.
- `validate.py`는 `facing`이 있는 오브젝트를 앞쪽 이웃 칸에서만 조사할 수 있는 것으로 검사한다. 벽 그림(`render: "wall"`)은 그 칸 안에서 붙은 벽을 마주 볼 때만 조사된다 (`Rules.examineAllowed`·`examineSpots`, `Game.wallObjectAhead`).

## 검증기 (`validate.py`)

- 선택지는 갈래마다 따로 탐색한다. 서로 배타적인 선택의 결과를 하나로 합치지 않는다.
- 스크립트는 명령 순서대로 실행한다. 앞 명령이 켠 플래그를 뒤의 `if`가 본다. `take`·`clearFlag`도 반영한다.
- 플레이어의 현재 위치를 따라간다. 갔다가 돌아올 수 있는 범위(현재 위치와 서로 오갈 수 있는 칸)의 갈래 없는 이벤트는 바로 적용하고, 일방통행 너머·선택지·순간이동은 갈래로 나눈다.
- 전투는 이긴다고 가정한다. 아이템 개수는 9개까지만 센다 (반복 이벤트로 상태가 끝없이 늘어나지 않게).
- 칸 그래프는 통행 상태(맵에 놓인 조건부 문의 열림 여부 + 숨겨진 막는 오브젝트)마다 한 번만 만들고 강연결 요소(서로 오갈 수 있는 칸 묶음)로 압축해 캐시한다 (`Regions`). "갈 수 있는 칸"·"서로 오갈 수 있는 칸"·이벤트를 일으킬 자리가 모두 이 캐시를 쓴다. 상태 객체는 만든 뒤 바꾸지 않으므로 `key()`와 통행 키도 처음 물을 때 계산해 둔다. 결과는 예전 BFS와 같다 (`test_validate.py`의 `RegionsTest`가 모든 칸에서 비교). 412호 2.6초 → 0.25초, 5개 층 32×24(3,840칸, 이벤트 211개) 벤치마크 37초 → 0.7초.
- 찾은 경로는 실제로 가능한 플레이 순서다. 반대로 "도달 불가"는 탐색 순서 탓에 드물게 틀릴 수 있다 (안전한 쪽으로 틀린다).
- `tools/test_validate.py`: 작은 가짜 시나리오로 검증기 자체를 검사한다 (배타적 선택, 순차 실행, take, 몬스터 그림 파일, 좌표 배치).
- 다른 시나리오 폴더도 검사할 수 있다: `python3 hospital-escape/tools/validate.py <폴더>`. 미리보기도 `python3 hospital-escape/tools/render_preview.py <폴더> [출력.png]`.
- 검증기와 봇은 "클리어할 수 있는가"만 확인한다. "처음 하는 사람이 클리어할 수 있는가"는 사람이 해 봐야 안다.

## 건축 데이터와 변환기 (`tools/arch/`)

건물의 정상 구조를 의미 데이터(공간·개구부·수직 코어·입구)로 적고, 엔진 맵과 `scenario.json`은 거기서 내보낸다. 형식은 `docs/building_schema_v1.md`, 배경은 `docs/theCult_procedural_architecture_design.md`(Phase A).

```
<시나리오>/building/building.original.json   건축 원본 (사람이 고친다)
<시나리오>/data/scenario.base.json           시나리오 층: 아이템·이벤트·문 규칙·코어 조건 (사람이 고친다)
   ↓ node tools/arch/export.js <시나리오>     (--check: 쓰지 않고 최신인지만 확인)
<시나리오>/maps/<층>.txt, data/scenario.json, previews/building.svg   (직접 고치지 않는다)
```

- `building.js`: 읽기·검사. 벽은 적지 않고 공간 경계에서 저절로 생긴다. 경계 문자는 `ArchFloor.edgeChar` 하나로 정하고, 입구에서의 연결 검사와 내보내기가 같이 쓴다. 코어 정렬(정차 칸 + 층 origin = 건물 좌표), 건너뛴 층의 샤프트 자리, 도착 방향, 입구가 바깥으로 나 있는지 등을 오류로 잡는다.
- `export-engine.js`: ASCII 기하 + 좌표 배치. 코어 정차 칸마다 계단(바로 위·아래 층) / 엘리베이터(정차 층 전부) 이벤트, 이름 있는 공간은 `rooms`, 시나리오 층의 문 규칙은 개구부 id로 `edge`를 채운다. 같은 입력이면 출력이 바이트 단위로 같다.
- `plan-svg.js`: 건물 좌표 평면도. 모든 층을 같은 틀에 그려서 origin 차이와 코어 정렬이 보인다.
- `export.js`: CLI. 결과를 엔진(`src/core.js`, `src/map.js`)으로 다시 읽어 확인한다. 진행 검사는 `validate.py <시나리오>`.
- 좌표: x 동쪽, y 남쪽(엔진과 같음), 사각형 `{x,y,w,h}`. 엔진 `rooms.rect`의 `[x0,y0,x1,y1]`로는 내보낼 때만 바꾼다.
- 아직 엔진에 없는 것은 근사하고 경고한다: `void`(아트리움) → 진입 불가 칸. 실내 유리는 엔진이 간유리로 그려서 아트리움 너머 아래층은 보이지 않는다.
- 예시와 테스트: `tests/fixtures/arch-clinic/` (B1 12×8 · 1F 10×6 · 2F 6×6, origin이 서로 다름, 계단·엘리베이터·화물 리프트, 아트리움), `tests/arch.test.js`, `test_validate.py`의 `test_arch_clinic_passes`.

## 건축물 생성기 (`tools/archgen/`, archgen-2.1)

> archgen-2.2: 닫힌 방(`access: "closed"`, 관계자 외 출입금지). 문으로만 드나드는 방 중 랜드마크(`keepOpen`)를 빼고 유형별 `closedShare`(병원·학교 45%)만큼, 층마다 이름 있는 방 5개 이상은 열어 둔다. 배치가 끝난 뒤 따로 난수 스트림('closed')을 써서 같은 seed면 배치는 그대로다. `--closed 0`이면 모두 열린다. 플레이 테스트 지적(방을 하나하나 훑는 피로) 반영.
>
> archgen-2.1: 계단실도 엘리베이터처럼 정차 칸 한 칸만 통행 공간이고 뒤는 막힌 샤프트(`<코어>_shaft`, solid). 2에서는 계단 공간이 가운데 블록 깊이 전체라 계단 칸을 지나 뒤 칸으로 들어갈 수 있었다 (플레이 테스트 지적). 배치·난수는 같아서 같은 seed면 계단 뒤 칸만 달라진다.

seed와 건물 유형에서 `building.original.json` 초안을 만든다 (설계 노트 Phase B). 매 플레이마다 다른 맵을 만드는 용도가 아니라, 후보를 뽑아 보고 하나를 골라(채택) 손으로 고친 뒤 고정하는 도구다.

```
node tools/archgen/generate.js --type hospital --seed 412 [--floors 3] [--basements 1] [--length 16] [--min-rooms 2] [--tries 30] [--out generated]
   → generated/hospital-412/  building/building.original.json, maps/, data/scenario.json(골격), previews/building.svg
   (층마다 크기·평면·방·구획·고리·막다른 구역·최장 직선을 표로 출력)
node tools/archgen/generate.js adopt generated/hospital-412 <시나리오 폴더> [--force]
   → 채택본으로 복사 (이미 있으면 --force 없이는 거절 — 손으로 고친 파일을 지키려고)
```

- `generated/`는 커밋하지 않는다 (`.gitignore`). 채택본(`<시나리오>/building/building.original.json`)이 원본이다.
- **게임 구조가 먼저다.** v1(직선 척추 복도에 방이 빗살처럼 매달린 구조)은 현실적이었지만 층마다 고리가 0, 직선 복도가 20칸이라 길을 고를 일이 없고 잠금이 방 하나만 막았다. v2는:
  - 복도가 한 바퀴 돈다: `ring`(병원 — 가운데 코어·지원실 블록 둘레), `court`(학교 — 중정 둘레, 중정은 footprint 밖). 층마다 고리가 있다.
  - 방화문으로 복도를 구획으로 나눈다 (구획 길이 4~9칸 → 직선 시야도 끊긴다). 구획 경계의 북·남 복도 방화문 한 쌍(`gate_<n>n`, `gate_<n>s`)을 잠그면 그 층에서 구획이 끊긴다. 층의 `sections`에 구획과 관문 id가 남아 시나리오가 잠글 수 있다. 1층 로비는 복도와 트여 있어서 그 앞에는 방화문을 두지 않는다.
  - 가운데 방은 양쪽 복도로 문이 나기도 하고(관통), 이웃 방끼리 안쪽 문으로 이어지기도 한다 (구획 경계는 넘지 않는다).
  - 랜드마크: 로비·현관, 데이룸·기계실·교무실 같은 큰 방(`big`), 간호사실·안내 데스크 카운터(`counter`: 복도 쪽이 트인 경계), 중정.
  - 동쪽 계단은 일부 층만 잇기도 한다 (층을 오가는 순서와 층을 건너는 우회로가 생긴다).
- 배치 원리: 복도·코어의 줄(y)을 건물 좌표에 고정해서, 층마다 길이·origin이 달라도(1층 포디움, 지하 확장, 맨 위층 셋백) 코어가 같은 건물 좌표에 서고 복도에 닿는다. 코어 자리는 연결 복도와 사이에 1칸 자투리가 남지 않게 고른다. 남는 1칸은 설비 샤프트(`solid`).
- 방 이름: 띠마다 필수 방과 채움 방. 작은 방(`small`)은 가장 좁은 자리, 큰 방(`big`)은 따로 떼어 낸다 (남는 조각이 1칸이 되지 않는 너비·자리만).
- 합격 기준: `tools/arch/building.js` 검사(오류·경고 없음, 아트리움 void 경고만 허용) + 게임 지표(층마다 고리 ≥ 1, 최장 직선 ≤ `maxRun`(10), 방화문 쌍이 실제로 구획을 끊음). 못 넘으면 seed에서 파생한 값으로 다시 하고(`--tries`), 끝내 실패하면 시도마다 이유를 출력한다. 시도 번호는 `source.attempt`.
- 난수: `rng.js` — `Math.imul`·비트 연산만 쓰는 정수 해시. 단계마다 이름 붙은 스트림(`mass`, `cores`, `floor:<id>`, `names`). 수열은 테스트로 고정한다.
- 지표(층 평균, 유형별 seed 60개): 412호 칸 117 · 구역 13.8 · 고리 1.5 · 막다른 11.5 · 직선 8 / 병원 139 · 15.3 · 3.0 · 10.1 · 8.4 / 학교 178 · 14.2 · 1.5 · 10.6 · 8.7. (v1 병원은 고리 0, 직선 18.8)
- 테스트: `tests/archgen.test.js` (난수 고정, 재현성, 유형별 seed 60개 검사·내보내기·엔진 로드, 게임 구조 기준, 관문이 구획을 끊는지·한쪽만 잠그면 도는지, 랜드마크, 코어 정렬, 외곽·계단 구간 다양성, 작은 방 자리, 설정, 실패 이유, 채택 덮어쓰기 방지, 구획 데이터 검사).

## 게임 구조 지표 (`tools/arch/metrics.js`)

층 하나를 "문으로 나뉜 구역"의 그래프로 보고 잰다: 구역 수, 문 수, **고리**(문 − 구역 + 연결 요소, 0이면 돌아갈 길이 없는 나무 구조), **막다른 구역**(문이 하나뿐), **최장 직선**('.' 경계로만 이어진 가로·세로 최장 칸 수 — 문·벽에서 끊긴다). 건축 데이터(`floorMetrics`)와 엔진 맵(`asciiMetrics`) 양쪽에서 같은 값이 나온다.

```
npm run metrics -- hospital-escape tests/fixtures/arch-clinic    # 시나리오 폴더들의 층별 지표 표
```

## 위상 침식 (`tools/archgen/corrupt.js`, corrupt-1 — Phase D)

정상 건물 위에 침식 오버레이(`building/corruption.overlay.json`)를 얹는다. 형식·검사·지표는 `docs/corruption_overlay_v1.md`. 엔진은 고치지 않는다: 막힌 문은 `doors.<id> = { type: 'blocked' }`, 일방통행은 `{ type: 'oneway', pass }`, 워프 패드는 step 이벤트 + `teleport`로 내보낸다. 맵 기하는 정상과 같다.

```
node tools/archgen/corrupt.js generated/hospital-412 --seed 412      # → generated/hospital-412-corrupt/ (원본 복사 + 오버레이 + 내보내기)
node tools/arch/world.js generated/hospital-412 generated/hospital-412-corrupt   # 정상/침식 비교 지표와 침식 검사
node tools/arch/export.js <폴더> --no-overlay                         # 오버레이를 무시하고 정상 건물로
```

- 연산: 층 꿰매기(구획 관문 봉쇄 — 양쪽 구획에 계단·엘리베이터가 서야 함), 기존 문 일방통행 변환, 같은 층 골방 워프 짝, 편도·층간(떨어지는) 워프, 미궁화(geometric maze — 한 구획의 벽을 다시 세움).
- `--profile strong [--source <층>]`: 근원 층에서 멀어질수록 약해지는 층별 단계(심연 3 → 변성 2 → 오염 1 → 정상 0). 자세한 예산은 `docs/corruption_overlay_v1.md` 6절.
- 검사에 잠금 우회(그 잠금 상태에서 정상으로 못 가던 곳에 침식으로 가게 됨)도 거부 기준으로 들어간다. 후보마다 정상과 비교 검사(모든 조건이 열린 상태의 앵커 손실, 잠금 상태별 새 귀환 불가 칸)를 통과해야 하고, 엔딩이 있으면 `validate.py`도 통과해야 한다. 점수는 우회·단축 걸음.
- `tools/arch/world.js`: 엔진 시나리오 전체를 하나의 이동 그래프로(걷기 + 계단·엘리베이터 + 패드, 도착한 패드에서는 재발동 없음). 검사·비교 지표.
- 테스트: `tests/corrupt.test.js` (형식 오류, 내보내기, 헤드리스 엔진에서 막힌 문·일방통행·워프 동작, 함정·앵커 손실 검출, 재현성, 여러 seed, 픽스처 최신, validate.py), 픽스처 `tests/fixtures/arch-corrupt/{normal,corrupt}` (병원 seed 412 + 잠금·엔딩 시험 시나리오).

## 테스트

```
npm test            # node --test: 맵·문·구역·플래그·세이브·전투·보스 규칙 + 봇으로 처음부터 엔딩까지 (시드 30개) + 좌표 배치 (tests/coord.test.js)
npm run e2e         # Playwright: 실제 페이지를 keydown 이벤트로만 조작해 타이틀부터 엔딩 카드까지 (로컬 서버 자동)
node tests/e2e/playthrough.e2e.js --touch  # 휴대폰 화면에서 조작 패드와 선택지 터치로만
npm run e2e:build   # 같은 테스트를 dist/ 단일 파일 빌드로
npm run e2e:artifact  # 같은 테스트를 아티팩트에 올리는 폴더(dist/hospital-escape.artifact/)로
node tests/e2e/playthrough.e2e.js --anim   # 이동·문 애니메이션을 켠 채로 (약 2분)
npm run validate    # 시나리오 정적 검사·진행 탐색·갇힘 검사 + 검증기 자체 테스트
npm run arch -- <시나리오 폴더>   # 건축 데이터 → maps/·data/scenario.json·previews/building.svg (--check로 최신 확인)
npm run archgen -- --type hospital --seed 412   # 건축물 초안 생성 (generated/)
npm run metrics -- <시나리오 폴더> ...           # 층별 게임 구조 지표 (고리·막다른 구역·최장 직선)
npm run corrupt -- <초안 폴더> --seed 412        # 위상 침식 오버레이 (→ <초안>-corrupt/)
npm run world -- <정상 폴더> <침식 폴더>          # 정상/침식 비교 지표와 침식 검사
```

## 새 시나리오 추가

1. `hospital-escape/`와 같은 구조의 폴더를 만든다 (`data/scenario.json`, `maps/*.txt`).
2. 개발 중에는 `index.html?scenario=폴더이름`, 단일 파일은 `node tools/build.js 폴더이름` (아티팩트 폴더의 index.html에는 `window.HE_SCENARIO`로 폴더 이름이 들어간다).
3. 새 바이옴 텍스처는 `textures.js`에 같은 이름으로 (방 종류별 벽 세트는 `wallSet(T, 이름, 바탕 함수, 시드)`가 `이름`·`_stained`·`_cracked`·`_bloodstain` 4종을 만든다), 새 오브젝트 모양은 `HE.MODELS`에, 새 몬스터 그림은 시나리오 폴더의 배경 투명 PNG를 몬스터 `image`(상태별은 `images`)에, 빌보드 그림은 `sprites`에 적는다 (`art.js`의 임시 그림은 그림이 없을 때만 쓴다). 그림이 둘 다 없으면 대체 그림으로 그린다.
