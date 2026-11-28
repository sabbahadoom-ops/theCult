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
  map.js        텍스트 맵 해석(Floor), 시나리오 읽기(buildWorld / loadWorld)
  rules.js      상태(newState), 조건·플래그 범위·문·막는 오브젝트·구역·조명 (Rules)
  script.js     이벤트 명령 해석기 (runScript), ScriptAbort / GameOver
  combat.js     턴제 전투 (Battle), 보스 고유 규칙 (HE.Behaviors), 회복 아이템, 경험치, 자동 전투(테스트용)
  game.js       진행 컨트롤러 (Game): 입력 → 이동·회전·조사 → step 이벤트 → 구역 → 인카운트, 카메라 보간
  playtest.js   플레이 테스트 기록 (세이브와 별도로 누적, JSON 내보내기)
  ── 여기까지 논리 계층 (Node 테스트에서 그대로 사용) ──
  textures.js   절차적 텍스처 64×64 (바이옴 텍스처 이름과 같은 키)
  art.js        몬스터 정면 그림(시나리오 PNG를 읽고, 없으면 임시 그림), 빌보드(간호사·표본 병)
  scenes.js     계단·엘리베이터 장면 그림 (이벤트 scene, 엘리베이터 메뉴)
  render.js     레이캐스터 + 와이어프레임, 상자 오브젝트 모델(HE.MODELS), 전투 화면, 디더링
  automap.js    자동 지도
  audio.js      WebAudio 합성 드론·효과음
  ui.js         대사창·선택지·전투 명령·토스트·메뉴·타이틀/게임 오버/엔딩 카드
  input.js      키보드·터치 패드
  main.js       부팅
tests/          node --test 단위·진행 테스트, e2e/ 브라우저 종단 테스트
tools/build.js  단일 HTML 빌드 (dist/)
hospital-escape/ 시나리오 (README, 맵, scenario.json, validate.py, render_preview.py)
```

## 흐름

```
입력(input.js) ─▶ UI가 먼저 소비(카드·메뉴·대사창) ─▶ Game.input(action)
Game.perform: move / turn / examine
  move  → Rules.checkMove(d) → 막힘·문 문구 | 잠긴 문 열기 | 이동
        → 카메라 보간(animateTo) → arrive(): step 이벤트 → 데미지 바닥 → 랜덤 인카운트
  examine → 정면 특수 문이면 문 확인 / 정면 칸의 examine 이벤트 실행 / 서 있는 칸이 계단·엘리베이터면 다시 이용
runScript(명령들) → game.say / choose / battle / teleport / elevator / save / ending
렌더 루프: requestAnimationFrame → Game.update(t)(보간) → Renderer.frame(t)
```

- 이벤트 스크립트가 쓰는 비동기 훅(`say`, `choose`, `battle*`, `fade`, `ending`, `gameOver`)은 UI가 구현한다. 테스트는 같은 이름의 가짜 UI(`tests/helpers.js`의 MockUI)를 붙인다.
- 애니메이션 중 새 입력이 오면 이전 보간을 즉시 끝내고 다음 행동을 예약한다(키 반복은 기다림). 대사창이 뜨면 예약은 버린다.
- 문을 지나갈 때: 문이 열리는 시간(`DOOR_MS`)만큼 기다린 뒤 이동하고, 도착하면 닫는다. 문 상태(`Game.doorFx`)는 화면 연출용이라 저장하지 않는다. 엘리베이터로 도착하면 앞의 문이 열린 채로 기다린다.
- 이벤트에 `scene`이 있으면 그 이벤트가 도는 동안 `Game.scene`이 설정되고, 렌더러는 레이캐스팅 대신 장면 그림(`scenes.js`)을 그린다. 메시지 칸은 1인칭 화면 밖 아래에 늘 있어서(평소에는 어두운 칸에 정면 힌트, 대사가 뜨면 기록지) 장면 그림·전투 화면·탐험 화면을 가리지 않는다. 순간이동하면 지운다.

## 맵과 경계

- 칸 (x,y) = 문자 (행 2y+1, 열 2x+1). 이웃한 두 칸이 경계 문자 하나를 공유하므로 양방향 판정이 항상 같다.
- 경계 `#` 벽, `.` 열림, `D` 일반 문, `1`–`9` 특수 문. 칸 `X`는 진입 불가(렌더러는 벽 덩어리로 그림).
- 경계 `G`는 유리(통과 불가). 맵 바깥에 면한 유리는 광선 각도로 고른 먼 풍경(새벽 하늘·건물 윤곽·가로등)과 유리 틀·반사를 그린다. 안쪽 유리는 지금은 불투명한 간유리로 그린다.
- 렌더러가 경계를 그리는 방식: `D`는 문짝(옆 칸이 E면 엘리베이터 문, A/B면 비상구 문), locked = 보안 문 + 표시등(빨강 잠김/초록 열림), powered = 수술실 자동문 + 표시등, shutter = 열리면 투명, blocked = 방화 셔터(계단 옆이면 용접된 문), oneway = 아래가 뚫린 셔터.
- 문 열림: 일반 문·보안 문은 옆으로 미끄러지고, 엘리베이터 문·자동문은 가운데서 갈라진다. 열린 부분은 광선이 지나간다.
- 오브젝트 `facing`이 있으면 앞면에만 무늬를 그리고 나머지 면은 민판으로 그린다. 앞면이 넓은 쪽이 되도록 상자를 돌린다.
- 계단 칸(A·B 또는 `scene.type: "stairs"`)은 3D로도 계단으로 보인다: 들어오는 쪽(열린 경계)의 반대편 절반에, 올라가는 계단은 높이가 다른 상자 4단 + 그 위 천장의 검은 구멍, 내려가는 계단은 바닥의 검은 구멍(안쪽으로 갈수록 어두워지는 단과 노란 경고선)으로 그린다. 위·아래가 둘 다 있으면 좌우 반씩 나누고 난간을 두른다(`Renderer.buildStairs`). 카메라가 상자 안에 들어가면 그 상자는 그리지 않는다.

## 조명

- `biomes[바이옴]` 기본값 위에 층 `lighting`(tint, fogDistance, flicker)을 덮어쓴다.
- 정전 구역은 칸 단위로 판정해서 그 칸의 벽·바닥·천장·오브젝트에 `darkZone` 안개를 쓴다. 밝은 쪽에서 보면 어두운 구역이 검게 보인다.
- 깜빡임은 시간 기반 잡음(가끔 깊게 꺼짐). 전투 중에는 배경을 어둡게 깐다.

## 테스트 빌드에서 임시로 정한 것

시나리오 README의 "아직 정하지 않은 것"에 대해, 끝까지 플레이할 수 있게 하려고 임시로 정했다. 전부 바꿀 수 있다.

| 항목 | 임시 결정 | 위치 |
|---|---|---|
| 파티 | 주인공 1명 | `HE.PLAYER` |
| 능력치 | HP 50, 공격 7. 레벨업마다 HP +8, 공격 +2. 경험치 표 `expTable` | `src/core.js` |
| 전투 명령 | 공격 / 방어(피해 절반) / 관찰(한 턴 써서 상대를 살핌) / 아이템 / 도주(60%, 보스전 불가). 보스 규칙이 의례·봉인 같은 명령을 더함 | `src/combat.js` |
| 피해 공식 | 플레이어: 공격력 ±2, 10% 급소 1.5배. 적: atk −1~+2, 8% 빗나감 | `src/combat.js` |
| 보스 전술 | 바포메트는 SOLVE/COAGULA 규칙 (`behavior.type: "solveCoagula"`). 단서 5곳이 규칙을 알려 주거나 의례·봉인을 연다. 일반 몬스터의 `charge`(N턴마다 강공격)도 그대로 쓸 수 있다 | `scenario.json`, `HE.Behaviors` |
| 랜덤 인카운트 | 배율 끔/절반/기본/두 배 (설정, 또는 주소 `?enc=0` · `#enc-half`). 비교 실험용 | `Game.encounterRate` |
| 전투 메시지 | 빠름/보통/느림/누를 때까지 | `HE.logDelay` |
| 4층 세이브 | 격리실 기록 단말기 (회복 없음). 3층·1층은 회복하는 세이브 | `scenario.json` 4F `l` |
| 단서 기록 | `journal` 명령으로 남기고 메뉴 "단서" 탭에서 다시 읽는다. 메뉴의 세이브 관리는 "세이브" 탭 | `src/ui.js` |
| 아드레날린 `revive` | 쓰러지는 순간 자동으로 사용해서 HP 전부 회복 | `Battle.tryRevive` |
| 도주 | 고정 전투에서 도망치면 그 이벤트는 끝나지 않은 상태로 남는다(다시 밟으면 재전투) | `script.js` |
| 랜덤 인카운트 | 전투 직후 4걸음은 인카운트 없음. step 이벤트 칸에서는 굴리지 않음. 겹친 구역은 순서대로 굴려 첫 번째로 걸린 것 | `Game.arrive` |
| 데미지 바닥 | HP 1 아래로는 내려가지 않는다 | `Game.floorDamage` |
| 게임 오버 | 마지막 기록에서 다시 / 처음 화면으로 | `UI.gameOver` |
| 간호사 동행 | 엔딩 문장만 바뀜(파티원 아님) | 시나리오 그대로 |
| 오토맵 | 지나간 칸만 그리는 지도를 M 키로 켜고 끔. 들어갈 수 없는 오브젝트 칸은 바로 옆을 지나가면 밝힌다 | `src/automap.js` |
| 계단 다시 이용 | 계단·엘리베이터 칸에 선 채로 조사하면 메뉴가 다시 뜬다 | `Game.examine` |
| 세이브 | 브라우저 localStorage 한 칸. 막혀 있으면 메모리에만 | `HE.makeSaveStore` |

## 시나리오 데이터에 추가한 선택 필드

`validate.py`는 모르는 필드를 무시하므로 그대로 통과한다.

- `intro`: 새 게임을 시작할 때 보여 줄 문구 배열.
- `monsters.<id>.charge`: `{ every, mult, text, releaseText }` — every턴마다 힘을 모으고 다음 턴에 mult배 공격.
- `monsters.<id>.behavior`: 몬스터 고유 규칙. `type`으로 `HE.Behaviors`의 규칙을 고르고, 수치·문구·조건은 전부 데이터에 둔다. 지금은 `plate`(갓파)와 `solveCoagula`(바포메트) (시나리오 README의 해당 절).
- `monsters.<id>.observe`: 관찰했을 때 덧붙일 문구 (일반 몬스터).
- `monsters.<id>.image`, `imageCredit`: 정면 그림(시나리오 폴더 기준 경로의 배경 투명 PNG)과 출처. 부팅 때 `HE.Art.load`가 기다리지 않고 읽어서 보스 크기(192px 높이)로 미리 부드럽게 줄여 둔다 (렌더러가 가까운 점으로 뽑아서 원본 크기로 두면 하프톤이 자글거린다). 읽기 전이나 실패하면 `art.js` 임시 그림. 단일 파일 빌드는 그림을 data URI로 `HE_BUNDLE.images`에 넣는다. 검증기는 파일이 있는지 본다.
- `monsters.<id>.images.<상태>`: 고유 규칙의 상태별 그림. 규칙이 `artState(e)`로 상태 이름을 알려 주고(`plate`: `full`/`dry`, `solveCoagula`: `solve`/`coagula`/`imbalance`), 렌더러는 `HE.Art.monster(id, 상태)`로 그림을 고른다. 그림이 바뀌면 `SWAP_MS`(450ms) 동안 위상이 다른 BAYER 문턱으로 두 그림의 점을 나눠 찍어 섞는다.
- `sprites.<model>.image`, `worldH`: 복도 빌보드 그림. 렌더러는 빌보드를 붙잡아 두지 않고 매번 `HE.Art.sprite`에서 받는다 (그림이 나중에 읽혀도 바뀌게). 빌보드는 128px 높이로 줄여 둔다.
- 이벤트 명령 `take`, `clearFlag`, `journal`.
- `events.<글자>.scene`: 계단 장면 `{ type: "stairs", label, up, down }`. 값은 상태 문자열이나 `{if, then, else}`.
- `object.facing`, `object.wrongSideText`: 앞면 방향과 다른 쪽에서 조사했을 때의 문구.
- `object.approach`: 대화에 응하는 NPC 빌보드. 조사 이벤트가 도는 동안 `Game.approach`가 켜지고, 렌더러는 빌보드를 칸 가운데서 보는 쪽으로 0.6칸 당겨 그린다 (앞쪽 경계를 살짝 넘어, 발끝이 화면 높이의 86%·키 66% — 메가텐 대화 장면 비율). 플레이어와의 사이가 문이면 문 앞(0.47칸)까지만. 다가오고 물러나는 데 260ms (애니메이션을 끄면 바로). 화면 연출이라 저장하지 않는다.

## 몬스터 고유 규칙 (`HE.Behaviors`)

규칙 하나가 구현할 수 있는 것 (전부 선택):
`init`(전투 시작), `label`(이름 옆 상태 표시), `commands`(이번 턴에 더할 명령), `observe`(관찰 결과), `onHit`(공격받을 때 피해 바꾸기·흡수), `actions`(더한 명령의 실행), `act`(적 차례).

두 규칙(`plate`, `solveCoagula`)을 만들어 보니 겹치는 것은 이 정도다.
- 상태를 단서 플래그(`knowStates`) 또는 관찰로 알게 되면 이름 옆에 상태를 보여 준다.
- 단서 플래그나 아이템, 또는 관찰로 새 명령이 열린다.
- 관찰 내용이 단서 기록에 남는다.

범용 전투 스크립트 언어는 만들지 않았다. 세 번째 규칙을 만들 때 위 셋을 공통 도우미로 뺄지 판단한다.

## 플레이 테스트 기록 (`playtest.js`)

- 세이브와 따로 이 브라우저에 저장한다. 죽고 불러와도 한 세션으로 누적되고, 타이틀에서 "처음부터"를 누르면 새 세션이다.
- 남기는 것: 층별 머문 시간(탭을 떠나 있는 동안 제외)·걸음·막힘·조사, 전투마다 적·턴·명령·결과·HP, 명령별 사용 횟수, 회복약(전투 중/밖), 단서와 찾은 시각, 게임 오버·불러오기, 엔딩과 그때의 플래그.
- 엔딩·게임 오버 화면과 메뉴 › 세이브 탭에서 요약을 보고 JSON으로 복사한다. claude.ai 안에서는 파일 내려받기가 막혀 있어서 복사를 쓴다.
- 설정(인카운트 배율, 메시지 속도, 애니메이션)과 화면 크기, 터치 여부가 세션 메타에 남는다.

## 맵 형식에 추가한 것

- 경계 `G`(유리). `validate.py`는 벽처럼 통과 불가로 보고, `render_preview.py`는 파란 선으로 그린다. 앞면이 정해진 오브젝트는 미리보기에 빨간 삼각형으로 표시된다.
- `validate.py`는 `facing`이 있는 오브젝트를 앞쪽 이웃 칸에서만 조사할 수 있는 것으로 검사한다.

## 검증기 (`validate.py`)

- 선택지는 갈래마다 따로 탐색한다. 서로 배타적인 선택의 결과를 하나로 합치지 않는다.
- 스크립트는 명령 순서대로 실행한다. 앞 명령이 켠 플래그를 뒤의 `if`가 본다. `take`·`clearFlag`도 반영한다.
- 플레이어의 현재 위치를 따라간다. 갔다가 돌아올 수 있는 범위(현재 위치와 서로 오갈 수 있는 칸)의 갈래 없는 이벤트는 바로 적용하고, 일방통행 너머·선택지·순간이동은 갈래로 나눈다.
- 전투는 이긴다고 가정한다. 아이템 개수는 9개까지만 센다 (반복 이벤트로 상태가 끝없이 늘어나지 않게).
- 찾은 경로는 실제로 가능한 플레이 순서다. 반대로 "도달 불가"는 탐색 순서 탓에 드물게 틀릴 수 있다 (안전한 쪽으로 틀린다).
- `tools/test_validate.py`: 작은 가짜 시나리오로 검증기 자체를 검사한다 (배타적 선택, 순차 실행, take, 몬스터 그림 파일).
- 검증기와 봇은 "클리어할 수 있는가"만 확인한다. "처음 하는 사람이 클리어할 수 있는가"는 사람이 해 봐야 안다.

## 테스트

```
npm test            # node --test: 맵·문·구역·플래그·세이브·전투·보스 규칙 + 봇으로 처음부터 엔딩까지 (시드 30개)
npm run e2e         # Playwright: 실제 페이지를 keydown 이벤트로만 조작해 타이틀부터 엔딩 카드까지 (로컬 서버 자동)
node tests/e2e/playthrough.e2e.js --touch  # 휴대폰 화면에서 조작 패드와 선택지 터치로만
npm run e2e:build   # 같은 테스트를 dist/ 단일 파일 빌드로
node tests/e2e/playthrough.e2e.js --anim   # 이동·문 애니메이션을 켠 채로 (약 2분)
npm run validate    # 시나리오 정적 검사·진행 탐색·갇힘 검사 + 검증기 자체 테스트
```

## 새 시나리오 추가

1. `hospital-escape/`와 같은 구조의 폴더를 만든다 (`data/scenario.json`, `maps/*.txt`).
2. 개발 중에는 `index.html?scenario=폴더이름`, 단일 파일은 `node tools/build.js 폴더이름`.
3. 새 바이옴 텍스처는 `textures.js`에 같은 이름으로, 새 오브젝트 모양은 `HE.MODELS`에, 새 몬스터 그림은 시나리오 폴더의 배경 투명 PNG를 몬스터 `image`(상태별은 `images`)에, 빌보드 그림은 `sprites`에 적는다 (`art.js`의 임시 그림은 그림이 없을 때만 쓴다). 그림이 둘 다 없으면 대체 그림으로 그린다.
