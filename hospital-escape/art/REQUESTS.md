# ChatGPT에 부탁한 그림 — 기록

> **새 부탁은 이 파일이 아니라 `requests/<이름>.md`에 한 건씩 따로 만든다.** 이 파일은 지난 부탁과 받은 뒤 처리의 기록이라, 통째로 ChatGPT에 주면 이미 받은 그림까지 다시 그린다.
> 지금 열린 부탁: 없음. 끝난 부탁서는 `requests/done/`으로 옮긴다


> **받음 (2026-12-03)**: 시트 F·G·H·I·J·K·L·M 모두 받아 잘라 넣었다 (놓은 자리는 시나리오 README "장식 소품"·"NPC"). 부탁 목록 밖으로 시트 N(협탁 윗면·정면, 손가락 일곱 개인 표본 병)도 받아 3F 협탁과 4F 표본 병에 썼다. 장바구니 더미(L 6번)는 편의점에 빈 칸이 없어, 협탁 소품(I 6번)은 협탁 위에 올려 그리는 기능이 없어 아직 안 쓴다.
> 들것 윗면·옆면·끝면은 링거 고리 기둥을, 응급 카트 윗면은 좌우 손잡이를 `TRIM`으로 잘랐다.
> 바퀴살·틀 안쪽에 갇힌 회색 바탕은 `INNER_BG`로 지운다 (처음 자를 때 남아 있던 것을 2026-12-03에 고침).

지금 그림(`source/objects-*.png`)과 같은 방식으로 만든다: **시트 한 장에 물건 여러 개, 단색 회색 바탕, 물건끼리 넉넉히 떨어뜨림**.
받은 시트는 이름대로 `art/source/objects-f.png`·`objects-g.png`·`objects-h.png`·`objects-i.png`(3순위)로 두면 `tools/cut_objects.py`가 잘라 `art/obj-<모델>.png`(배경 투명)로 만든다.

- **화풍을 맞추려면 기존 시트를 같이 첨부한다** (`source/objects-a.png`, `source/objects-d.png`). 첨부하지 않으면 화풍이 달라진다.
- **글자는 넣지 않는다.** AI 그림은 한글·숫자가 깨진다. 번호판·포스터·안내 글자는 게임이 직접 쓴다 (`src/decor.js`).
- 잘라 붙이는 순서는 **위 줄부터 왼쪽 → 오른쪽**. 순서가 바뀌면 이름이 엇갈린다.

## 공통 문구 (모든 프롬프트 끝에 붙인다)

```
Match the style of the attached reference sheet exactly: grimy, weathered, semi-realistic painted
illustration of abandoned hospital equipment, muted colors, rust, stains and scratches.
Each object is isolated with wide empty gaps between objects, on one flat uniform light grey
background (#c8c8c8). No floor, no cast shadows on the background, no frames or borders around the
objects. Absolutely no text, letters, numbers, labels or logos anywhere. Even, soft frontal lighting.
```

## 1순위 — 지금 비어 있는 그림 (받으면 엔진 수정 없이 바로 바뀐다)

지금 문서 더미는 색 상자, 표본 병은 임시 그림이다.

### 시트 F — 윗면·정면 쌍 (세로 1024×1536, 3줄 × 2칸)

| 줄 | 왼쪽 | 오른쪽 | 쓰는 곳 |
|---|---|---|---|
| 1 | 문서 더미 윗면 | 문서 더미 정면 | 1F 원무과 (`document_stack`, 지금 색 상자) |
| 2 | 응급 카트 윗면 | 응급 카트 정면 | 장식 소품 (2순위) |
| 3 | 대기 의자 윗면 | 대기 의자 정면 | 장식 소품 (2순위) |

```
A sprite sheet, portrait 1024x1536, 3 rows x 2 columns. In every row the LEFT tile is a strict
top-down view (looking straight down) and the RIGHT tile is a strict orthographic front view
(no perspective) of the same object, same width in both tiles.
Row 1: a knee-high messy pile of old paper files, cardboard folders and loose documents tied with
string, sitting on the floor.
Row 2: a hospital crash cart: red metal cart with five drawers, small caster wheels, a boxy
defibrillator and a small oxygen bottle on top.
Row 3: a row of three connected waiting-room chairs on one metal beam, faded blue vinyl seats,
one seat torn.
```

### 시트 G — 빌보드 (가로 1536×1024, 2줄 × 3칸)

빌보드는 늘 나를 향하는 판이라 정면 한 장이면 된다. 둥글거나 가는 물건에 맞는다.

| 순서 | 물건 | 쓰는 곳 |
|---|---|---|
| 1 | 휠체어 | 복도·로비 (2순위) |
| 2 | 링거대 (수액 백) | 병실·회복실 (2순위) |
| 3 | 산소통 손수레 | 복도 (2순위) |
| 4 | 노란 의료 폐기물통 | 처치실·수술실 앞 (2순위) |
| 5 | 세탁물 카트 | 린넨실·복도 (2순위) |
| 6 | **표본 병** | 4F 표본실 (`specimen_jar`, 지금 임시 그림) — 1순위 |

```
A sprite sheet, landscape 1536x1024, 2 rows x 3 columns, each object standing upright, seen from
the front at standing eye level, slight three-quarter angle only for the wheelchair.
Row 1: an old empty hospital wheelchair; an IV drip stand on a five-wheel base with a hanging fluid
bag and a dangling tube; a green oxygen cylinder strapped to a two-wheel hand trolley.
Row 2: a yellow plastic medical waste bin with a lid and foot pedal; a canvas laundry hamper cart on
wheels overflowing with stained bed sheets; a large glass specimen jar with a metal lid, filled
with murky yellowish formalin, a pale hand-like thing with seven fingers floating inside.
```

## 2순위 — 병원 소품

엔진 추가 없이 좌표 이벤트로 놓는다: `events.<이름>`에 `at: [x, y]`, 막는 `object`, 조사하면 한 줄 문구 (아래 시나리오 README "장식 소품").
복도는 한 칸 폭이라 소품은 방 구석·막다른 곳·로비에 둔다. 검증기가 길을 끊는 소품, 다가갈 자리가 없는 소품을 잡는다.

### 시트 H — 긴 물건 (가로 1536×1024, 1줄 × 3칸, 침대와 같은 방식)

| 순서 | 그림 | 쓰는 곳 |
|---|---|---|
| 1 | 들것 침대 윗면 | 복도 벽가, 응급 쪽 |
| 2 | 들것 침대 옆면 (머리가 왼쪽) | |
| 3 | 들것 침대 머리 쪽 끝면 | |

```
A sprite sheet, landscape 1536x1024, one row of 3 tiles of the same hospital stretcher (gurney):
thin stained mattress, folded-down side rails, caster wheels, an IV hook at the head end.
Tile 1: strict top-down view, head on the left. Tile 2: strict orthographic side view, head on the
left. Tile 3: strict orthographic end view of the head end. Same scale in all three tiles.
```

## 3순위 — 벽 그림 (`render: "wall"`, 벽 면에 붙는다)

### 시트 I — 벽걸이·얇은 물건 (가로 1536×1024, 2줄 × 3칸)

| 순서 | 물건 | 쓰는 곳 |
|---|---|---|
| 1 | X선 판독기 (필름 두 장이 걸린 라이트박스) | 2F 영상의학실 |
| 2 | 멈춘 벽시계 (숫자 없이 눈금만) | 복도·간호사실 |
| 3 | 코르크 게시판 (빈 종이·사진만) | 간호사실·휴게실 |
| 4 | 벽걸이 소화기 | 복도 |
| 5 | 칸막이 커튼 (천장 레일, 반쯤 걷힘) | 병실 침대 옆 — 서 있는 얇은 물건 |
| 6 | 병실 협탁 위 낡은 라디오·꽃병 같은 작은 소품 한 묶음 | 병실 (선택) |

```
A sprite sheet, landscape 1536x1024, 2 rows x 3 columns, every object in strict orthographic front
view (no perspective), as if mounted on a wall.
Row 1: a wall-mounted X-ray film viewer lightbox with two chest X-ray films clipped on, glowing
softly; a round wall clock with only tick marks (no numerals), hands stopped; a cork bulletin board
with blank pinned papers and faded photos (nothing readable).
Row 2: a red fire extinguisher on a wall bracket; a pale green privacy curtain hanging from a
ceiling rail, half drawn, stained, full height from rail to floor; a small cluster of bedside items:
an old portable radio, a cup and a vase of dead flowers.
```

## 4순위 — 방 종류별 소품·NPC (2026-12-03 부탁, 같은 날 받음)

지금은 있는 그림(캐비닛·선반·자판기·책상·사물함·침대)으로 방을 채웠다. 화장실·편의점·약국에 맞는 물건과 새 NPC 그림이 오면 바꾸거나 더 놓는다.
받은 시트는 `art/source/objects-j.png`~`objects-m.png`로 두면 `tools/cut_objects.py`가 자른다 (`SHEETS`에 이름을 넣어 두었다).
대부분 조사 문구 없는 소품(`at` + `object`만)으로 놓는다.

### 시트 J — 화장실·샤워실 (가로 1536×1024, 2줄 × 3칸, 정면)

| 순서 | 물건 | 그리는 방식 | 놓을 곳 |
|---|---|---|---|
| 1 | 화장실 칸 (문이 반쯤 열려 변기가 보임) | 상자 (정면) | 1F 화장실 (0,7)·(1,7) |
| 2 | 벽 세면대 (밑 배관) | 벽 그림 | 1F 화장실 |
| 3 | 소변기 | 벽 그림 | 1F 화장실 |
| 4 | 종이 타월함·손 건조기 | 벽 그림 | 1F 화장실 |
| 5 | 대걸레 꽂힌 걸레 양동이 | 빌보드 | 화장실·복도 구석 |
| 6 | 샤워기와 수도꼭지 | 벽 그림 | 3F 샤워실 |

```
A sprite sheet, landscape 1536x1024, 2 rows x 3 columns, every object in strict orthographic front
view (no perspective).
Row 1: a single toilet stall seen from the front: grimy partition panels, the stall door half open
showing a stained toilet inside; a small wall-mounted porcelain sink with exposed pipes below and a
dripping tap; a cracked wall-mounted urinal.
Row 2: a wall-mounted paper towel dispenser above an old hand dryer; a yellow mop bucket on wheels
with a mop standing in it; a wall shower head with a hose and two taps on a small tiled patch.
```

### 시트 K — 계산대·조제대·사무 책상 (세로 1024×1536, 3줄 × 2칸, 윗면·정면 쌍)

시트 F처럼 왼쪽은 위에서 본 그림, 오른쪽은 정면. 허리 높이 물건이라 윗면이 보인다.

| 줄 | 물건 | 놓을 곳 |
|---|---|---|
| 1 | 편의점 계산대 (낡은 금전등록기·카드 단말기) | 1F 편의점 (4,10) — 점원 앞 |
| 2 | 약국 조제대 (유리 칸막이와 작은 창구) | 1F 약국 (0,4)·(1,4) |
| 3 | 사무 책상 (볼록한 옛날 모니터·키보드·서류) | 1F 원무과, 2F 의국, 3F 간호사실 (지금 실험대 그림) |

```
A sprite sheet, portrait 1024x1536, 3 rows x 2 columns. In every row the LEFT tile is a strict
top-down view (looking straight down) and the RIGHT tile is a strict orthographic front view
(no perspective) of the same object, same width in both tiles.
Row 1: a small convenience store checkout counter with an old cash register and a card terminal on
top, a few gum boxes, scratched laminate front.
Row 2: a hospital pharmacy dispensing counter: waist-high counter with a glass partition on top and
a small arched pass-through window at the bottom of the glass, paper bags and pill trays behind it.
Row 3: an old office desk with a bulky beige CRT monitor, a keyboard, scattered papers and a mug.
```

### 시트 L — 편의점·약국·로비 소품 (가로 1536×1024, 2줄 × 3칸, 정면)

| 순서 | 물건 | 그리는 방식 | 놓을 곳 |
|---|---|---|---|
| 1 | 과자 진열대 | 상자 (정면) | 1F 편의점 |
| 2 | 유리문 음료 냉장고 | 상자 (정면) | 1F 편의점 |
| 3 | 약 진열장 (작은 약 상자·병) | 상자 (정면) | 1F 약국, 3F 약제실 |
| 4 | 번호표 발급기 (빈 화면) | 빌보드 | 1F 접수처·대기실 |
| 5 | 노란 A자 바닥 주의 표지판 (그림만) | 빌보드 | 화장실 앞, 3F 샤워실 |
| 6 | 장바구니 더미 | 빌보드 | 1F 편의점 |

```
A sprite sheet, landscape 1536x1024, 2 rows x 3 columns, each object standing upright in strict
orthographic front view (no perspective).
Row 1: a metal snack display rack with faded chip bags and boxes (blank packaging, no logos); a tall
glass-door drinks cooler, mostly empty, a few bottles, dim inside; a tall pharmacy shelving unit
crowded with small medicine boxes and brown bottles (blank labels).
Row 2: a queue number ticket machine on a short pedestal with a blank dark display and a paper slot;
a yellow plastic A-frame wet floor warning sign with only a slipping-person pictogram (no words);
a stack of red plastic shopping baskets.
```

### 시트 M — NPC (가로 1536×1024, 1줄 × 5칸, 전신 정면)

지금 NPC 다섯은 게임이 그린 임시 그림이다 (`src/art.js` SPRITES). **간호사 그림(`art/nurse.png`)을 같이 첨부**해 화풍과 크기를 맞춘다.
받으면 `sprites.<모델>.image`를 넣는다 (`HE.MODELS`의 높이는 그대로).

| 순서 | 모델 | 사람 | 있는 곳 |
|---|---|---|---|
| 1 | `patient409` | 환자복 남자, 손목 붕대 (409) | 4F 휴게실 |
| 2 | `old_woman` | 보호자 할머니 — 카디건, 긴 치마, 보온병 (환자가 아니다) | 3F 보호자 대기실 |
| 3 | `doctor` | 흰 가운 의사 | 2F 의국 |
| 4 | `clerk` | 편의점 점원 — 조끼 | 1F 편의점 |
| 5 | `outpatient` | 점퍼 입은 외래 환자, 번호표 | 1F 대기실 |

```
A character sprite sheet, landscape 1536x1024, one row of 5 full-body characters standing upright,
facing the viewer, whole body from head to feet visible, same scale (an adult is the same height as
the attached nurse), matching the attached nurse sprite's style exactly.
1: a thin pale man in a faded striped hospital gown, barefoot, a bandage around one wrist, hollow
eyes, leaning slightly.
2: a small elderly Korean woman visiting the hospital: grey permed hair, knitted beige cardigan, long
dark skirt, hugging a steel thermos. She is a visitor, not a patient.
3: a tired middle-aged doctor in a stained white coat, stethoscope, glasses, unshaven.
4: a young convenience store clerk in a green vest over a white shirt, a blank name tag, staring
blankly to the side.
5: a middle-aged man in a padded winter jumper and worn shoes, holding a small paper number ticket.
```

## 회상 컷씬 (2026-12-04 부탁 — `requests/done/flashback-cutscenes.md`)

부탁서는 13컷, STYLE·CAST, 컷마다 대사·화면·프롬프트와 콘티 판 `storyboard/flashback-*.png` 3장.

> **받음 (2026-12-04)**: 10칸 시트 한 장(이송 1~3, 수술 준비 1~4, 이상 반응 1~3)과 이상 반응 컷 1~3 큰 그림(1536×1024) 3장. 원본은 받은 그대로 `source/flashback-sheet.webp`·`source/flashback-anomaly-1~3.webp`, `tools/cut_flashbacks.py`가 잘라 `flashback-<장면>-<컷>.png`(높이 480 이하)로 만든다 — 이상 반응 1~3은 큰 그림을 쓴다. 그림체는 보라·남색 망점 반실사.
> **뿔 받음 (2026-12-05)**: `requests/done/flashback-anomaly-horns.md`로 4장(1536×1024 PNG → `source/flashback-anomaly-4~7.webp`). 부탁은 컷 4·5였으나 넷 다 쓴다 — 뿔이 자라는 순서로 4 등 안에서 휨 → 5 빛의 뿔이 솟음 → 6 뿔이 굳고 전구 둘이 붉은 눈(사람들 실루엣) → 7 등이 염소 얼굴. 컷 6(하얗게 탐)은 받지 않고 엔진이 컷 7을 하얗게 바래게 한다. 수술대 회상은 플레이어의 개입 → 치환 실패로 11줄이 됐다: `image` [1,1,1,2,2,3,4,5,6,7,7], `alarm` 7, `white` 11.
> 수술 준비 칸은 정사각형에 가까워(378×336) 화면에서 위아래가 잘린다 (컷 1의 집도의 머리). 3:2 한 장짜리로 받으면 바꾼다.
> 2026-12-04: 수술 준비 회상에 간호사의 차트 확인(환자 기록 입력)을 넣어 대사가 6줄이 됐다. 2026-12-05: 실제 수술처럼 환자 확인을 먼저 — 순서는 컷 1 → 3(차트) → 3(읽어 줌) → 2(해마 바이패스) → 3(인격 잔존율) → 4 (같은 파일이 이어지면 같은 컷).

받은 뒤 (게임 쪽):
- 자르지 않고 `art/flashback-<장면>-<컷>.png`로 두고 시나리오에 배열로 넣는다 — n번째 대사에 n번째 그림 (모자라면 마지막 것), 한 장을 여러 대사에 쓰려면 같은 이름을 되풀이:
  ```json
  "procedure": { "desc": "…", "image": ["art/flashback-procedure-1.png", "art/flashback-procedure-3.png", "art/flashback-procedure-3.png", "art/flashback-procedure-2.png", "art/flashback-procedure-3.png", "art/flashback-procedure-4.png"] }
  ```
- 다 못 받으면 최소 세트: 이송 컷 1, 수술 준비 컷 1·4 → `[1, 1, 1, 4]`, 이상 반응 컷 1·4·5 → `[1, 1, 1, 4, 5]`. 이상 반응 컷 6은 없어도 엔진이 컷 5를 하얗게 바래게 한다.
- 엔진이 입히는 것 (원본에 없어야 한다): 채도 빼기·차가운 색·필름 입자·가장자리 어둠, 컷이 바뀔 때 흰 번쩍임, 천천히 당겨 들어가기 (가장자리 10%쯤 잘린다), 이상 반응 컷 4부터 붉은 기운과 가로 찢김, 마지막 줄의 흰 끊김.
- 넣은 뒤 `node tools/storyboard.js`로 콘티 판을 다시 뽑아 컷이 대사와 맞는지 본다.

## 프롤로그 5컷 (2026-12-06 부탁 — `requests/done/prologue.md`)

병원에 실려 가기 전의 저녁: 1 지하철 안 / 2 손에 든 휴대폰의 메시지 / 3 해 질 녘 건널목 / 4 어지럼으로 겹쳐 기운 건널목 / 5 쓰러져 옆으로 누운 눈높이. 1인칭, 주인공의 얼굴·성별·나이 단서 없음, 회상과 달리 자연스러운 저녁 색(보라·남색·망점 아님), 글자 없음. 콘티 판 `storyboard/flashback-prologue.png` (컷마다 묶은 대사).

> **받음 (2026-12-06)**: 1536×1024 PNG 5장 → `source/flashback-prologue-1~5.webp` → `art/flashback-prologue-1~5.png` (720×480). 받은 순서는 지하철·휴대폰·건널목·쓰러짐·물결 건널목이라 넷째를 컷 5, 다섯째를 컷 4로. 컷 5는 화면을 기울이지 않은 바닥 눈높이에 쪼그려 손을 뻗는 사람이 들어왔다 (부탁보다 좋아서 그대로).

받은 뒤 (게임 쪽):
- 원본은 `source/flashback-prologue-<컷>.webp`, 게임용은 `art/flashback-prologue-<컷>.png` (`tools/cut_flashbacks.py`의 SINGLES에 더한다)
- 시나리오 `flashbacks.prologue.image`를 대사 순서대로: `[1, 1, 2, 3, 3, 4, 4, 4, 5, 5, 5, 5]` (그러면 `cuts`는 안 쓰인다)
- 엔진이 입히는 것: 조금 눅은 색·입자·가장자리 어둠, 천천히 당겨 들어가기, 사이렌 줄의 암전 — 원본에 없어야 한다
- 넣은 뒤 `node tools/storyboard.js`로 콘티 판을 다시 뽑아 컷이 대사와 맞는지 본다

## 부탁하지 않아도 되는 것

- **벽·바닥·천장 타일**: 64점으로 줄여 이어 붙이는 그림이라 AI 그림은 이음매가 보인다. 지금 절차적 그림(방 종류별 벽 6종)이 더 맞는다.
- **번호판·포스터·안내 표지·비상구 유도등**: 글자가 들어가거나 빛나야 해서 게임이 그린다.
- **문** (병실 문·수술실 양문·엘리베이터): 바꿀 수는 있지만 열림 애니메이션과 표시등 자리를 다시 맞춰야 해서 나중에.
