# ChatGPT에 부탁할 그림 (병원 소품)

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

## 회상 컷씬 콘티 (가로 1536×1024, 컷마다 한 장)

지금 수술 기억 세 장면은 엔진이 그린 임시 장면이다 (시나리오 README "회상 컷씬"). 컷마다 그림을 받으면 그대로 바뀐다.
**구도 참고 그림**: `art/storyboard/flashback-gurney.png`·`flashback-procedure.png`·`flashback-anomaly.png` — 지금 엔진이 컷마다 그리는 화면을 대사와 함께 붙인 판. ChatGPT에 같이 올리고 "구도만 참고, 그림체는 STYLE대로, 글자는 따라 그리지 말 것"이라고 하면 된다 (임시 화면의 손목 띠 "412" 같은 글자는 빼야 한다). 그림을 넣은 뒤에는 `node tools/storyboard.js`로 다시 뽑아 컷이 대사와 맞는지 본다.

### 만드는 순서 (ChatGPT)

1. 한 대화에서 아래 **STYLE**을 먼저 보낸다. 수술실 두 장면은 **CAST**도 같이 (인물 넷의 자리·생김새를 고정해 컷마다 같은 사람이 나오게).
2. 장면마다 컷 1을 먼저 받고, 그다음 컷은 "앞 그림과 같은 장면에서 ~만 바꿔" 식으로 이어서 부탁한다 — 구도·인물·빛이 이어진다.
3. 받은 그림은 자르지 않고 `art/flashback-<장면>-<컷>.png`로 두고, 시나리오에 배열로 넣는다:
   ```json
   "procedure": { "desc": "…", "image": ["art/flashback-procedure-1.png", "art/flashback-procedure-2.png", "art/flashback-procedure-3.png", "art/flashback-procedure-4.png"] }
   ```
   n번째 대사에 n번째 그림이 뜬다 (모자라면 마지막 것). 한 장을 여러 대사에 쓰려면 같은 이름을 되풀이한다.
4. 컷을 줄이려면 **최소 세트**만: 이송 1장(컷 1), 수술 준비 2장(컷 1·4 → `[1, 1, 1, 4]`), 이상 반응 3장(컷 1·4·5 → `[1, 1, 1, 4, 5]`).

엔진이 그 위에 입히는 것 — **원본에 미리 넣지 않는다**: 채도 빼기·차가운 색·필름 입자·가장자리 어둠, 컷이 바뀔 때 흰 번쩍임, 천천히 당겨 들어가기(가장자리 10%쯤은 잘린다), 이상 반응 컷 4부터 붉은 기운과 가로로 찢기는 화면, 마지막 줄에서 하얗게 끊김.

### STYLE (모든 컷 앞에)

```
Cutscene frames for a horror game, a patient's half-remembered memory of an operation.
Semi-realistic painted illustration, natural but muted colors, soft light, dreamlike and slightly
blurred at the edges, cold hospital atmosphere. Horror without gore: no blood, no open wounds.
First-person point of view of a patient lying on their back, looking straight up; the patient's
face is never shown. Landscape 3:2 (1536x1024). Keep the important subject inside the central 80%
of the frame. Absolutely no text, letters, numbers or logos anywhere (wristbands, monitors and
papers are blank). Do not add film grain, vignette or desaturation; the game adds those.
```

### CAST (수술 준비·이상 반응 앞에)

```
The same four people appear in every operating-room frame, always in the same places around the
lamp, wearing dark charcoal surgical gowns, caps and masks (only their eyes show):
(A) head surgeon at the top, older, grey eyebrows, thin metal-rimmed glasses;
(B) assistant at the upper left, young, wide dark eyes;
(C) anesthetist at the right, next to an ECG monitor;
(D) nurse at the lower right, narrow calm eyes.
The round surgical lamp has a faint ring of small hand-painted symbols around its rim, like a ritual
circle. This is a secret organization's operation dressed up as surgery.
```

### 1. 이송 `gurney` — 4층에서 비상계단 A로 처음 내려갈 때 (대사 3줄)

들것에 실려 오던 밤. 형광등이 지나가는 리듬과, 손목에 번호가 감기는 순간.

| 컷 | 대사 | 화면 |
|---|---|---|
| 1 | 덜컹거리는 바퀴. 누운 채로 올려다본 천장에 형광등이 하나씩 지나간다. | 들것에 누워 머리 쪽으로 밀려가며 올려다본 밤 복도 천장. 소실점은 화면 위쪽 가운데, 형광등 줄이 위에서 아래로 흘러 지나간다 (움직임 번짐). 오른쪽 위에 흔들리는 링거 팩, 오른쪽 가장자리에 들것을 미는 사람의 어두운 실루엣 |
| 2 | "응급 입원, 신원 미확인." | 같은 천장. 왼쪽 위에서 수술 모자·마스크를 쓴 간호사(D)가 몸을 숙여 들여다본다. 형광등을 등져 얼굴은 그늘, 눈만 보인다. 화면 1/3쯤 차게 크게 |
| 3 | "번호부터 붙여." 손목에 차가운 띠가 감긴다. | 화면 아래쪽에 내 손목(환자복 소매)이 들어오고, 장갑 낀 두 손이 흰 플라스틱 띠를 감는다. 띠에 글자 없음. 뒤 천장과 사람은 흐리게 |

```
1: A patient being wheeled head-first on a gurney down a dim night-time hospital corridor, looking
   straight up. Ceiling panels in strong perspective with the vanishing point near the top centre,
   a row of fluorescent tube lights streaming past overhead with motion blur. An IV bag swaying at
   the upper right, the dark silhouette of an orderly pushing the gurney at the right edge.
2: Same frame. A nurse in a surgical cap and mask leans in from the upper left and looks down at
   the viewer, large in the frame, backlit by the fluorescent lights so the face is in shadow and
   only the eyes catch the light.
3: Same corridor, now out of focus. At the bottom of the frame the patient's own wrist in a
   hospital-gown sleeve; two gloved hands wrap a blank white plastic wristband around it.
```

### 2. 수술 준비 `procedure` — 2층 발전기 레버를 올렸을 때 (대사 4줄)

기계음이 같아서 떠오른다. 사무적이고 차가운 의식.

| 컷 | 대사 | 화면 |
|---|---|---|
| 1 | 같은 소리. 눈부신 등 아래로 마스크를 쓴 얼굴들이 내려다본다. | 수술대에서 올려다본 둥근 수술등(가운데 위, 눈부심). 둘레에 넷(A·B·C·D)이 고리처럼 내려다본다. 오른쪽 C 옆에 심전도 모니터(초록 선). 등 테두리에 손으로 그린 작은 기호들 |
| 2 | "해마 바이패스 완료." | 집도의(A)가 가까이 숙인다. 장갑 낀 손에 가는 금속 기구, 끝이 화면 위쪽(내 머리 쪽)을 향한다. 피·상처는 보이지 않는다 |
| 3 | "인격 잔존율, 허용 범위 이내." | 넷이 고개를 돌려 모니터 쪽을 본다. B는 클립보드를 읽는다. 내게는 관심 없는 사무적인 순간 |
| 4 | "B형 검체 준비됐습니다." | 간호사(D)의 장갑 낀 손이 화면 가운데 위로 작은 유리 검체 용기를 들어 보인다. 안에 검고 희미하게 빛나는 덩어리. 뒤로 수술등이 후광처럼 |

```
1: The patient lies on an operating table looking straight up into a round multi-bulb surgical lamp
   at the top centre, blinding white glare. The four figures A, B, C, D lean in around the lamp in
   a ring, backlit, looking down at the viewer. An ECG monitor with a green trace beside C.
2: Same frame. The head surgeon (A) leans closer, a gloved hand holding a thin steel instrument
   that points up toward the top of the frame (toward the patient's head). No blood.
3: Same frame. All four turn their heads toward the monitor; the assistant (B) reads from a
   clipboard. Detached, routine.
4: Same frame. The nurse (D) holds up a small glass specimen jar in the centre of the frame, a dark
   organic mass inside glowing faintly; the surgical lamp behind it like a halo.
```

### 3. 이상 반응 `anomaly` — 2층 수술대를 처음 조사할 때 (대사 6줄)

수술 준비와 같은 자리, 같은 사람들. 내 손이 저절로 움직이고 등불이 뿔로 번진다. 412가 무엇이 되었는지의 첫 복선.

| 컷 | 대사 | 화면 |
|---|---|---|
| 1 | "이식체 반응 확인." | 수술 준비 컷 1과 같은 구도. 화면 아래 가장자리에 쇠사슬로 묶인 내 손 (의료용 구속구가 아니라 쇠사슬) |
| 2 | "…운동 반응이 있습니다." | 묶인 손가락이 움찔 오므라들고 사슬이 팽팽해진다. B가 그 손을 내려다본다 |
| 3 | "자발적 반응입니까?" | 넷이 서로를 본다. 눈이 커지고 B는 몸을 뒤로 뺀다 |
| 4 | "아직 활성화하지 않았는데요." | 경보. 붉은 빛이 방을 덮고, 수술등 빛이 위로 휘어 뿔 모양으로 번지기 시작한다. 넷이 물러선다 |
| 5 | "원인을 확인할 수 없습니다." | 등불이 다 자란 굽은 염소 뿔 둘이 되고, 전구 둘이 붉은 눈처럼 빛난다 — 등 자체가 염소 얼굴처럼. 사람들은 실루엣만 |
| 6 | …그 뒤는 하얗게 비어 있다. | (선택) 빛이 터져 모든 것이 하얗게 탄다, 윤곽만 희미하게. 안 그려도 엔진이 컷 5를 하얗게 바래게 한다 |

```
1: The same operating-room view as before (lamp at the top centre, A, B, C, D around it). At the
   bottom edge of the frame the patient's hand, bound to the table with a heavy iron chain instead
   of medical restraints.
2: Same frame. The chained fingers curl and twitch, the chain pulled taut; the assistant (B) looks
   down at the hand.
3: Same frame. The four exchange glances, eyes wide; B recoils, leaning away.
4: Same frame. A red alarm light floods the room; the lamp's glare starts to bend upward into the
   shape of two curved horns; the four step back.
5: Same frame. The lamp light has become two fully grown curved goat horns, two bulbs glow red like
   eyes, so the lamp itself looks like a goat's face; the people are only dark silhouettes.
6 (optional): The light flares and burns everything to white; only faint outlines remain.
```

## 부탁하지 않아도 되는 것

- **벽·바닥·천장 타일**: 64점으로 줄여 이어 붙이는 그림이라 AI 그림은 이음매가 보인다. 지금 절차적 그림(방 종류별 벽 6종)이 더 맞는다.
- **번호판·포스터·안내 표지·비상구 유도등**: 글자가 들어가거나 빛나야 해서 게임이 그린다.
- **문** (병실 문·수술실 양문·엘리베이터): 바꿀 수는 있지만 열림 애니메이션과 표시등 자리를 다시 맞춰야 해서 나중에.
