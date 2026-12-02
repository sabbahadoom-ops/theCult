# 건축 데이터 스키마 v1

- 작성일: 2026-11-30
- 관련: `docs/theCult_procedural_architecture_design.md`(설계 노트 v0.2) Phase A, `ARCHITECTURE.md`("좌표 배치", "건축 데이터와 변환기")
- 도구: `tools/arch/` (Node, 외부 라이브러리 없음)

건물의 **정상 구조(원본)**를 담는 형식이다. 엔진 맵(ASCII)과 `scenario.json`은 이 데이터에서 **내보내는 결과물**이고 직접 고치지 않는다. 침식(Phase D)은 이 원본 위에 덧씌우는 별도 파일로 다룬다.

## 1. 파일 배치

```text
<시나리오 폴더>/
  building/building.original.json   건축 원본 (사람이 쓰거나, 생성기 초안을 채택해 고친 것)
  building/corruption.overlay.json  (선택) 침식 오버레이 — 원본 위에 얹는 위상 변경 (docs/corruption_overlay_v1.md)
  data/scenario.base.json           시나리오 층: 제목·아이템·몬스터·이벤트·문 규칙 등 (사람이 씀)
  ── 아래는 node tools/arch/export.js <시나리오 폴더> 가 만든다. 직접 고치지 않는다 ──
  data/scenario.json                엔진이 읽는 시나리오 (base + 건물에서 나온 방·계단·엘리베이터·문 위치)
  maps/<층 id>.txt                  엔진 맵 (ASCII 기하)
  previews/building.svg             건물 좌표 평면도 (층별, 원점 정렬)
```

건물이나 시나리오 층을 고치면 `export.js`를 다시 돌린다. 생성기(Phase B)는 `building.original.json` 초안만 만들고, 채택 후에는 이 파일을 사람이 고친다.

## 2. 좌표와 단위

- 평면 **x = 동쪽(+), y = 남쪽(+)**, 높이 **z = 위(+)**. 엔진의 방향(`N = (0,-1)`)과 같다.
- 칸 좌표는 정수. 층 안의 좌표는 **층 로컬**, 층 `origin`을 더하면 **건물 좌표**.
- `elevation`·`height`는 미터. 칸 크기는 `units.cellMeters`(기록용, 엔진은 쓰지 않음).
- 사각형은 언제나 `{ "x", "y", "w", "h" }` (왼쪽 위 칸 + 너비·높이, 칸 단위). 엔진의 `rooms.rect` 형식 `[x0,y0,x1,y1]`(양 끝 포함)으로는 내보낼 때만 바꾼다.
- 경계는 `{ "x", "y", "dir" }` = 칸 (x,y)의 `dir`쪽 경계. `len`을 주면 그 벽을 따라 늘어난다 (`dir`이 N·S면 +x 방향, E·W면 +y 방향).

## 3. 최상위

```json
{
  "schemaVersion": 1,
  "id": "clinic_001",
  "name": "새벽 의원",
  "buildingType": "clinic",
  "source": { "by": "hand" },
  "units": { "cellMeters": 2 },
  "floors": [ ... ],
  "cores": [ ... ],
  "entrances": [ ... ]
}
```

- `source`: 출처. 손으로 쓰면 `{ "by": "hand" }`, 생성기 초안이면 `{ "by": "archgen", "version": "archgen-1", "type": "hospital", "seed": 412, "attempt": 0, "options": {} }` (같은 version·type·seed·options면 같은 건물이 나온다).
- id 규칙: 층 id는 `[A-Za-z0-9_-]+`(엔진 층 id·맵 파일 이름이 된다). 공간·개구부·코어·입구 id는 두 글자 이상 `[A-Za-z0-9_-]+`.

## 4. 층 `floors[]`

```json
{
  "id": "1F",
  "name": "1층 로비·외래",
  "elevation": 0,
  "height": 4,
  "origin": { "x": 1, "y": 1 },
  "size": { "w": 10, "h": 6 },
  "footprint": { "rects": [{ "x": 0, "y": 0, "w": 10, "h": 6 }], "voids": [] },
  "spaces": [ ... ],
  "openings": [ ... ],
  "sections": [ ... ]
}
```

- `id`는 엔진 층 id로 그대로 쓰인다 (화면 상단·지도·엘리베이터 메뉴에 보인다). `name`은 엔진 층 제목.
- `plan`(선택, 기록용): 평면 유형. 생성기(archgen-2)는 `ring`(중앙 코어 순환 복도), `court`(중정 순환 복도)를 적는다.
- 층마다 `origin`·`size`·`elevation`이 달라도 된다. 층 순서는 이 배열 순서 그대로 `scenario.json`에 나간다.
- `footprint`: 이 층의 바닥 영역 = `rects`의 합집합 − `voids`. 생략하면 `size` 전체.
  - `voids`는 건물 안이지만 바닥이 없는 칸(아트리움, 아래층이 보이는 공동). 엔진에는 진입 불가 칸으로 근사하고 경고를 낸다.
  - footprint 밖은 건물 바깥이다. 엔진에는 진입 불가 칸으로 나간다 (경고 없음).

### 4.1 공간 `spaces[]`

```json
{ "id": "lobby", "type": "room", "name": "로비", "no": "101", "use": "lobby", "rects": [{ "x": 2, "y": 3, "w": 6, "h": 3 }], "note": "" }
```

| `type` | 통행 | 엔진 |
|---|---|---|
| `room` | 가능 | 칸 `.` |
| `corridor` | 가능 | 칸 `.` |
| `stairs` | 가능 | 칸 `.` (정차 칸에 계단 이벤트). 계단 공간은 정차 칸 한 칸만 — 그 뒤는 `solid`로 막는다 (계단실 너머로 걸어 들어가지 못하게, 검사에서 경고) |
| `elevator` | 가능 | 칸 `.` (정차 칸에 엘리베이터 이벤트) |
| `solid` | 불가 | 칸 `X` (기둥, 설비 샤프트, 벽 덩어리) |

- 한 칸은 최대 한 공간에 속한다 (겹치면 오류). 공간은 footprint 안에 있어야 한다.
- footprint 안인데 어느 공간에도 속하지 않은 칸은 진입 불가로 내보내고 경고한다.
- **벽은 적지 않는다.** 서로 다른 공간 사이, 공간과 바깥·`solid`·`void` 사이에는 저절로 벽이 생긴다. 같은 공간 안의 경계는 열려 있다. 여러 사각형을 하나의 공간으로 묶으면 그 사이도 열린다.
- `name`이 있는 통행 가능 공간은 엔진 `rooms`(문패)로 나간다. 복도처럼 문패가 필요 없으면 `name`을 비운다. `no`·`note`도 함께 나간다.
- `use`는 용도 꼬리표(lobby, ward, office …). 지금은 기록용이고 생성기·침식 규칙이 쓴다.
- `access`(선택): `"open"`(기본) | `"closed"`. 닫힌 방(관계자 외 출입금지) — 방과 문패는 있지만 문이 열리지 않는다. 내보낼 때 그 방에 닿는 문을 `doors.closed_<공간 id> = { type: "blocked" }`로, 문패 `note`를 "관계자 외 출입금지"로 낸다. 시나리오 층이 같은 id(`closed_<공간 id>`)로 규칙(예: 열쇠로 여는 `locked`)을 주면 그쪽이 이긴다. room만 되고, 트인 경계(open)가 있으면 오류.

### 4.2 개구부 `openings[]`

```json
{ "id": "door_main", "type": "door", "edge": { "x": 4, "y": 5, "dir": "S" }, "len": 2 }
```

| `type` | 엔진 경계 | 놓을 수 있는 곳 |
|---|---|---|
| `door` | `D` | 통행 공간 ↔ 다른 통행 공간, 통행 공간 ↔ 바깥 |
| `open` | `.` | 통행 공간 ↔ 다른 통행 공간 (벽 없이 트인 경계), 통행 공간 ↔ 바깥 |
| `window` | `G` | 통행 공간 ↔ 바깥·`void`(창), 통행 공간 ↔ 통행 공간(실내 유리) |

- 한쪽이라도 통행 공간이어야 하고, 반대쪽이 `solid`면 오류다. 문·트인 경계는 `void`로 낼 수 없다. 같은 공간 안의 문은 경고.
- 한 경계에 개구부는 하나. `len`으로 여러 칸에 걸친 문·창·트인 벽을 한 번에 적는다.
- 개구부 `id`는 선택이지만, 시나리오 층에서 문 규칙(잠김·셔터 등)을 붙이거나 입구로 쓰려면 필요하다.
- 바깥으로 난 문은 엔진에서 지나갈 수 없다 (맵 밖). 건물을 나가는 것은 이벤트로 처리한다.

### 4.3 구획 `sections[]` (선택)

```json
{ "id": "sec_2", "name": "동쪽 병동", "rects": [{ "x": 7, "y": 0, "w": 6, "h": 9 }], "gates": ["gate_1n", "gate_1s"] }
```

- 방화문 등으로 나뉜 층의 영역. `gates`는 이 구획을 다른 구획과 잇는 문 개구부 id들이다.
- 시나리오는 관문 id로 문 규칙을 붙여 구획을 잠근다 (`floors.<층>.doors.gate_1n` …). 생성기는 이웃한 두 구획 사이의 관문(북·남 복도 방화문 한 쌍)을 모두 잠그면 그 층에서 실제로 끊기는지 확인하고 내보낸다. 다른 층을 거쳐 돌아갈 수 있는지는 계단 배치에 달렸다 (진행 검사는 `validate.py`).
- 검사: id 형식·중복, rects가 층 안, 관문이 그 층의 `door` 개구부인지. 엔진으로는 내보내지 않는다 (평면도에서 관문은 빨간 문).

## 5. 수직 코어 `cores[]`

```json
{
  "id": "stairs_w", "type": "stairs", "name": "서쪽 계단",
  "at": { "x": 4, "y": 2 },
  "stops": [
    { "floor": "B1", "cell": { "x": 4, "y": 2 } },
    { "floor": "1F", "cell": { "x": 3, "y": 1 }, "arriveDir": "S" },
    { "floor": "2F", "cell": { "x": 1, "y": 1 } }
  ]
}
```

- `type`: `stairs` | `elevator`. `at`은 건물 좌표의 코어 위치.
- 정차 `stops`는 2개 이상, 층마다 하나. `cell`(층 로컬)은 같은 `type`의 공간 안이어야 한다.
- **정렬:** `cell + 층 origin`이 `at`과 같아야 한다 (같은 수직 샤프트). 엇갈린 계단처럼 일부러 어긋나면 `"aligned": false`.
- **건너뛴 층:** 정렬된 코어가 첫 정차와 마지막 정차 사이의 층에 서지 않으면, 그 층의 같은 자리에 방·복도가 있으면 오류다 (샤프트가 지나가는 자리). `solid`이거나 같은 종류의 코어 공간이어야 한다.
- `arriveDir`: 그 층에 도착했을 때 바라볼 방향. 생략하면 정차 칸의 경계 중 다른 통행 공간으로 이어진 문·트인 경계가 하나뿐일 때 그쪽을 본다. 둘 이상이거나 없으면 적어야 한다.
- 두 코어가 같은 칸에 설 수 없다.

내보내기:
- 계단: 정차 칸마다 이벤트(id = 코어 id, `kind: "stairs"`, 장면 `stairs`). 바로 위·아래 정차 층으로 가는 선택지.
- 엘리베이터: 정차 칸마다 이벤트(id = 코어 id, `kind: "elevator"`). 메뉴는 정차 층 전부(높은 층부터), 각 층의 같은 코어 칸에 `arriveDir`로 도착.
- 이벤트 `label` = 코어 `name`. 엘리베이터 `mark`는 코어에 `"mark"`를 주면 그것(지도 칸 글자, 1~2자).

## 6. 입구 `entrances[]`

```json
{ "id": "main", "name": "정문", "floor": "1F", "opening": "door_main" }
```

- 그 층의 `door` 또는 `open` 개구부이고, 한쪽이 바깥이어야 한다.
- 시작 위치의 기준이 되고(아래 7절), 이후 월드맵 출입구 id로 쓴다.
- 검사기는 입구들에서 문·트인 경계·코어를 따라 갈 수 없는 공간을 경고한다 (잠금은 무시한 정적 연결).

## 7. 시나리오 층 `data/scenario.base.json`

`scenario.json`과 같은 형식에서 건물에서 나오는 것만 뺀 것이다.

```json
{
  "title": "...", "version": "...", "intro": [],
  "start": { "entrance": "main" },
  "defaultBiome": "hospital",
  "biomes": {}, "damageTypes": {}, "items": {}, "monsters": {}, "sprites": {}, "encounterTables": {}, "flags": {},
  "cores": { "elev": { "requires": { "flag": "power_on" }, "lockedText": "전원이 들어오지 않는다." } },
  "floors": {
    "1F": {
      "title": "(생략하면 건물 층 name)", "biome": "hospital", "lighting": {}, "zones": [],
      "doors": { "door_records": { "type": "locked", "requires": { "item": "records_key" }, "lockedText": "..." } },
      "events": { "desk": { "trigger": "examine", "at": [1, 0], "object": { ... }, "do": [ ... ] } }
    }
  }
}
```

- 최상위의 다른 키(`title`, `items`, `monsters` …)는 그대로 `scenario.json`에 복사된다.
- `start`: `{ "entrance": "<입구 id>" }`(입구 안쪽 칸에서 건물 안을 보고 시작) 또는 엔진 형식 `{ floor, x, y, dir }`. 생략하면 첫 입구.
- `cores.<코어 id>`: `requires`(조건)와 `lockedText`. 조건이 거짓이면 계단·엘리베이터 이벤트가 `lockedText`만 보여 준다.
- `floors.<층 id>.doors.<개구부 id>`: 엔진 문 규칙(`type`, `requires`, `lockedText` …). 위치(`edge`)는 건물의 개구부에서 채운다. 그 개구부는 `door`여야 한다.
- `floors.<층 id>.events`: 엔진 이벤트 그대로 (`at`은 층 로컬 좌표). 코어 id와 같은 이벤트 id는 쓸 수 없다.
- 층의 `biome`을 생략하면 `defaultBiome`(없으면 `"hospital"`).
- base 파일이 없으면 시작 위치·방·계단·엘리베이터만 있는 골격을 내보낸다 (엔진에서 열 수 있다).

## 8. 내보내기 규칙 요약 (`tools/arch/export-engine.js`)

| 건물 | 엔진 |
|---|---|
| 통행 공간 칸 | `.` |
| `solid`·`void`·바깥·공간 없는 칸 | `X` (`void`·공간 없는 칸은 경고) |
| 같은 공간 안의 경계 | `.` |
| 다른 공간·바깥·불가 칸과의 경계 | `#` |
| 개구부 `door` / `open` / `window` | `D` / `.` / `G` |
| 이름 있는 공간 | `rooms` (`rect` 또는 `rects`, `[x0,y0,x1,y1]`) |
| 코어 정차 | 좌표 이벤트 (`at`, `kind`, `label`, `mark`) |
| 시나리오 문 규칙 | `doors.<id>.edge` = 개구부의 경계들 |

- 층고·`elevation`·`units`는 엔진 맵에 쓰이지 않는다 (평면도·외관용).
- 같은 입력이면 출력이 바이트 단위로 같다 (난수 없음, 순서 고정).
- `export.js`는 쓴 결과를 엔진(`src/core.js`, `src/map.js`)으로 다시 읽어서 확인한다. 진행 검사는 `python3 hospital-escape/tools/validate.py <시나리오 폴더>`.

## 9. 검사 목록 (`tools/arch/building.js`)

오류(내보내지 않음):
- `schemaVersion`이 1이 아님, id 형식·중복, 사각형 형식, 층 크기 밖
- 공간 겹침, footprint 밖의 공간, 알 수 없는 `type`
- (경고) 계단·엘리베이터 공간에 정차 칸 말고 다닐 수 있는 칸이 있음 — 계단실 너머로 들어갈 수 있다
- 개구부: 경계가 층 밖, 한 경계에 둘, 통행 공간이 없는 쪽, `solid`로 난 개구부, `void`로 난 문
- 코어: 정차 2개 미만, 같은 층 두 번, 없는 층, 정차 칸이 같은 종류 공간이 아님, 정렬 어긋남, 건너뛴 층의 샤프트 자리에 방, 도착 방향을 정할 수 없음, 두 코어가 같은 칸
- 입구: 없는 층·개구부, 바깥으로 나 있지 않음

경고(내보내지만 알림):
- 공간 없는 footprint 칸, `void` 칸(진입 불가로 근사), 같은 공간 안의 문, 입구에서 갈 수 없는 공간
