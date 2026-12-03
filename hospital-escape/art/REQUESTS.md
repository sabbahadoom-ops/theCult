# ChatGPT에 부탁할 그림 (병원 소품)

> **받음 (2026-12-03)**: 시트 F·G·H·I 모두 받아 잘라 넣었다 (놓은 자리는 시나리오 README "장식 소품"). 협탁 소품(시트 I 6번)만 올려놓을 협탁이 없어 보류.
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

## 부탁하지 않아도 되는 것

- **벽·바닥·천장 타일**: 64점으로 줄여 이어 붙이는 그림이라 AI 그림은 이음매가 보인다. 지금 절차적 그림(방 종류별 벽 6종)이 더 맞는다.
- **번호판·포스터·안내 표지·비상구 유도등**: 글자가 들어가거나 빛나야 해서 게임이 그린다.
- **문** (병실 문·수술실 양문·엘리베이터): 바꿀 수는 있지만 열림 애니메이션과 표시등 자리를 다시 맞춰야 해서 나중에.
