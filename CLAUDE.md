# theCult — Claude 작업 메모

새 세션은 이 파일부터 읽는다. 게임 설계·엔진 구조는 문서에 있다:
- `README.md` — 실행, 조작, 구현된 것, 테스트 방법
- `ARCHITECTURE.md` — 모듈 구조, 임시 규칙, 렌더링·전투·떠도는 적 사양
- `hospital-escape/README.md` — 시나리오(412호 병원 탈출) 설계, scenario.json 사양, 그림·연출·효과음 만드는 법
- `docs/narrative_design_v0.1.md` — 세계관·주인공·프롤로그(ADMISSION) 내러티브 초안 (사용자가 ChatGPT와 정리, 2026-12-04). 지금 게임과 어긋나는 곳·정할 것은 `docs/narrative_design_v0.1_source_check.md`

## 대화
- 한국어로 답한다.
- 설명은 짧게, 결과(무엇을 바꿨고 무엇을 확인했는지) 위주로.

## 작업 흐름
- 브랜치: 기본 브랜치는 `main`. 작업은 `main`에서 새 브랜치를 따서 하고(세션이 정해 준 브랜치가 있으면 그것), 끝나면 PR로 `main`에 합친다. 예전 작업 브랜치 `claude/funny-hypatia-434nes`(PR #1)는 2026-12-02에 `main`으로 합쳐졌다.
- 바꾼 뒤 확인 순서:
  1. `npm test` (단위 + 봇 플레이스루)
  2. `npm run validate` (시나리오 검증기 + 검증기 테스트)
  3. `node tools/build.js` (dist/ 단일 파일)
  4. `npm run e2e`, `node tests/e2e/playthrough.e2e.js --build`, `node tests/e2e/playthrough.e2e.js --artifact` (브라우저로 처음부터 엔딩까지 — 개발 폴더, 단일 파일, 아티팩트 폴더)
  5. 화면이 바뀌면 Playwright로 캔버스를 `toDataURL`로 찍어 확인 (요소 스크린샷은 흔들림 CSS를 기다려서 연출이 안 찍힌다)
- 테스터 링크: GitHub Pages https://sabbahadoom-ops.github.io/theCult/ — 원본은 `main` 브랜치 (2026-12-04에 예전 `claude/funny-hypatia-434nes`에서 바꿈). 로그인 없이 열리고 효과음 샘플·플레이 기록 파일 받기가 된다. `main`에 합쳐야 갱신된다. 세션 네트워크 허용 목록에 `sabbahadoom-ops.github.io`가 있어 curl·Playwright로 확인할 수 있다
- 끝나면 커밋·푸시하고 아티팩트를 **같은 주소로** 다시 올린다: https://claude.ai/artifact/9TrMpJ9SpoyVArhAJGXvDW (slug `4488dda4-b9ca-4d29-a31d-1146f7d306c9`)
  - 아티팩트는 여러 파일이다. `node tools/build.js`가 `dist/hospital-escape.artifact/`(index.html, style.css, src/*.js, 시나리오 데이터·지도·그림 — 파일 120개)를 만든다. 효과음은 빠진다(소리 파일은 읽을 수 없어 게시 불가 → 합성음).
  - 게시할 파일은 통째로 읽어야 한다. 바뀐 파일만 올려서 읽을 양을 줄인다:
    1. `get_artifact`의 version이 `tools/artifact-published.json`의 version과 같은지 본다 (다르면 `list_files` 결과를 파일로 저장해 `--live`로 비교)
    2. `node tools/artifact-diff.js` → 바뀐·새·지울 파일과 `publish_files`에 넘길 목록이 나온다
    3. 나온 파일을 읽고, `list_files`를 부른 뒤 `publish_files`(slug, base_version, files, 지울 게 있으면 remove — mode는 기본 patch)
    4. `node tools/artifact-diff.js --mark <새 version>` → `tools/artifact-published.json`을 커밋
  - 예전의 단일 파일 게시본(`*.artifact.html`)은 없앴다 — 그림을 base64로 묶어 2.5MB라 읽을 수 없어서 게시가 막혔다.
- 문서(위 세 개)는 기능을 바꿀 때 같이 고친다.

## 규칙
- 엔진은 바닐라 JS, `HE` 네임스페이스, 빌드 도구 없음. 시나리오는 데이터(`hospital-escape/data/*.json`)로.
- 연출·효과음 정의는 시나리오 밖 파일: `data/fx.json`(전투 연출 스프라이트), `data/sfx.json`(효과음). 없어도 엔진은 점으로 그린 연출·합성음으로 돈다.
- 그림 부탁서(사용자가 ChatGPT에 통째로 준다)는 한 건씩 `hospital-escape/art/requests/<이름>.md`로 따로 만든다 — 그 부탁에 필요한 것만, ChatGPT에게 하는 말로. `art/REQUESTS.md`는 지난 부탁·받은 뒤 처리 기록이라 주면 이미 받은 그림까지 다시 그린다
- 외부 에셋은 CC0(또는 저장소에 넣어도 되는 라이선스)만. 출처는 README와 각 폴더의 LICENSE 파일에.
  - 그림: ChatGPT 생성(사용자 제공), 전투 연출: PVFX Foundry 1.2 (nerijs, CC0) + 할퀴기·의례는 PixelFX (patch-gg, MIT — 코드를 돌려 구움, `tools/prep_pixelfx.py`)
  - 효과음: Lo-Fi Horror SFX (The2000demon), Magic Sound Effects (Qvantor), Action Game SFX Starter (sfxmint) — 모두 CC0
- 받은 팩·압축은 스크래치 폴더에 풀고, 가공 스크립트(`hospital-escape/tools/prep_*.py`)는 `python3 -I`로 경로를 넘겨 돌린다. 팩 원본은 저장소에 넣지 않는다.
- 외부 저장소 코드를 실행하는 일(예: PixelFX 도구)은 사용자에게 먼저 묻는다. (`prep_pixelfx.py`를 다시 돌릴 때도)
- 렌더러: 320×220 레이캐스터. 빌보드는 화면이 아니라 내가 선 칸 중심을 향한 판이고, 물건은 앞면 자리로 당겨 세운다 (`Renderer.drawBillboard`, `drawFaceSprite`). 서 있는 물건은 모두 칸에 고정된 그림 입힌 상자 (`faces.<model>.box`, `Renderer.drawArtBox`·`artColumn`, `HE.Art.box`) — 긴 물건(침대·수술대)은 옆면·끝면·윗면 그림, 정면 물건은 정면 그림 하나로 옆·뒷면을 만든다. 그리는 방향만 바꾸려면 `object.orient` (`facing`은 조사 방향도 막는다).
- 벽은 그림에서만 두껍다: 벽 면을 `CONFIG.WALL_HALF`(0.08칸)만큼 칸 안쪽에 그리고 꼭짓점에 기둥을 세운다 (`Renderer.thickHit`). 이동·충돌·지도는 경계선 그대로.

## 남은 일 (최근 대화에서)
- 처음 안내 (2026-12-07, 사전 공개 피드백 "단서 없이 갓파에게 들이박아 죽음, 침대에서 핀을 못 찾고 문에 막힘"): 시작 방향 북쪽(침대 정면), 조사 힌트에 `[Space]`(키보드, 물건 3개 조사 전까지 `HE.HINT_KEY_UNTIL`), 격리실 문 `doors.1.bump`(두 단계로 침대 쪽), 물웅덩이 속생각 한 줄 + 자동 기록(`{"save": "auto"}`), 갓파 `behavior.stuck`(두 번째 재생 때 아는 만큼 한 줄), 특별 전투 명령 '새' 표시(`state.usedCmds`). 문구·자동 기록 자리는 사용자가 다음 사전 공개 결과를 보고 조정. 검토만 하고 안 한 것: 죽은 뒤 프롤로그 건너뛰기, 이동 키 따로 알리기(화면 아래 키 안내 줄이 이미 있음). 테스터 기록 JSON(기록 복사)에 전투 명령·막힘 횟수가 남으니 받으면 볼 것
- PixelFX: 실제 전투 화면 비교 끝에 할퀴기(claw-swipe)·의례(hex-sigil)만 바꿨다. 급소(crit-hit)는 비슷해서 보류, 타격(blunt-hit)은 회색 몬스터 위에서 흐려 안 씀. 쓰러짐(dissolve-burn·soul-rise)은 몬스터 그림 모양을 넘겨야 해서 게임 안에서 직접 그리는 연동이 필요 (안 함)
- 배경 반복음: 공포 팩의 형광등 웅웅·낮은 드론을 밝은 층/어두운 구역에 (낮은 HP 심장 박동은 지금 합성음 — 팩 샘플을 쓰려면 `data/sfx.json`에 `heartbeat`)
- 엘리베이터 효과음, 효과음 크기 균형은 사용자가 들어 보고 조정
- 플레이 기록 "파일로 받기"는 아티팩트 화면에서 안 된다 (아티팩트 downloads 기능으로 바꿀지)
- 건축물 생성기·침식(Phase D)을 합쳤다 (charming-wright 계열 → `main`). 생성기 `tools/archgen/generate.js`(archgen-2.2: 계단실 뒤 막힘, 닫힌 방), 침식 `tools/archgen/corrupt.js`(`--profile strong`, 형식 `docs/corruption_overlay_v1.md`), 검사·지표 `tools/arch/world.js`, 정상/침식 비교 픽스처 `tests/fixtures/arch-corrupt/`. 시험 플레이 파일은 픽스처를 저장소 최상위 폴더로 복사해 `node tools/build.js <폴더 이름>`
- 침식 플레이 테스트 피드백 반영 중: 강도·미궁 크기·워프 수·닫힌 방 비율은 사용자가 플레이해 보고 조정 (지금 값은 `corrupt.js`의 `PROFILES`, `types.js`)
- 아티팩트는 2026-12-03에 여러 파일로 다시 올렸다 (두꺼운 벽·지도 표시·타격감·위험 신호까지 들어간 상태). 효과음 샘플은 아티팩트에서 빠져 합성음 — 샘플을 넣으려면 소리 파일을 게시할 방법이 필요하다
- 물건 상자 (2026-12-03): 서 있는 물건을 모두 그림 입힌 상자로 바꿨다. 깊이(`faces.<model>.depth`)·놓인 방향(`object.orient`, 없으면 벽을 등지고 방 안쪽으로 저절로)·윗면 그림은 사용자가 보고 조정. 문서 더미(`document_stack`)도 시트 F 그림 상자로 바꿨다, 표본 병(시트 G 그림)·간호사는 빌보드
- SMT if 탐색 구조 연구: `research/smtif_nav/` (원작 ROM·셀·전이 데이터는 저장소에 넣지 않는다)
- 타격감 점검 (AI 게임 개발 치트 시트 4장과 대조): 1~5를 넣었다 — 피격 때 화면 전체 빨강 대신 테두리, 피격 먹먹함(로우패스), 큰 타격 때 드론 누르기, 1인칭 넉백, 등급별 역경직 (ARCHITECTURE.md "타격감"). 이어서 6 낮은 HP(채도 빼기·심장 박동 합성)와 7 방향 있는 위협(떠도는 것 소리 좌우·가장자리, 기습은 화면 아래)도 넣었다 ("위험 신호"). PR #2. 막타 보호·동적 난이도는 설계(약점 못 찌르면 도망)와 부딪힐 수 있어 사용자 판단 대기. 역경직 길이·덕킹·먹먹함 세기는 사용자가 해 보고 조정
- 병원 분위기 (2026-12-03): 방 종류별 벽(`biomes.hospital.looks`, 방·층의 `look`), 문 옆 번호판·침대 머리맡 장치·손 소독기·포스터·비상구 유도등(`src/decor.js`, 빛나는 점 `tex.emit`), 바닥 유도선(`floors.<id>.guides`). 유도선 색·목적지, 소독기·포스터 빈도(`decor.js`의 `h<9`·`h<17`), 방마다 고른 look은 사용자가 보고 조정. 소품 (2026-12-03): ChatGPT 시트 F·G·H·I(`art/source/objects-f`~`i.png`, 요청 목록 `hospital-escape/art/REQUESTS.md`)를 잘라 24개를 좌표 이벤트(`at`)로 놓았다 — 1F 대기 의자 4·휠체어·게시판·시계, 2F 들것·폐기물통·응급 카트·링거대·X선 판독기·소화기, 3F 306호 커튼+침대(로쿠로쿠비 해결 전후 문구)·링거대·세탁물 카트·대기 의자·휠체어·간호사실 게시판·시계, 4F 폐기물통·산소통·링거대 (목록은 시나리오 README "장식 소품"). 크기(`sprites.<model>.worldH`, `HE.MODELS`, render.js `WALL`)와 자리·문구는 사용자가 보고 조정. 협탁 소품(`obj-bedside_items.png`)은 올려놓을 협탁 그림이 없어 보류. 검증기 `check_blockers`가 길 끊김을 본다
- 소품·NPC 정리 (2026-12-03): 벽걸이(`render: "wall"`)는 그 칸에 들어가 벽을 마주 봐야 조사된다 (`Rules.examineAllowed`·`examineSpots`, `Game.wallObjectAhead`, 검증기는 `facing`·뒤 벽까지 본다). 소품은 대부분 조사 문구 없이(`at`+`object`만 — "특별한 것은 없다", 힌트·지도 표시 없음) 두고 5개만 문구. 있는 그림으로 방마다 소품을 채워 63개 (시나리오 README "장식 소품"). NPC 다섯 추가 (4F 409 환자·3F 보호자 할머니·2F 의사·1F 점원·외래 환자, "NPC (좌표 이벤트)") — 그림은 `src/art.js` SPRITES 임시 그림. 화장실·편의점·약국 소품(시트 J·K·L)과 NPC 그림(시트 M)은 `art/REQUESTS.md`로 부탁 → 받으면 `cut_objects.py`(SHEETS에 이름 있음)로 자르고 `faces`·`sprites`·`HE.MODELS`를 넣어 놓는다 (놓을 자리는 REQUESTS 표). 3F 자판기 앞을 막던 보호자 대기실 의자는 뺐다. NPC 대사·자리, 소품 자리는 사용자가 보고 조정
- 시트 J~N 넣음 (2026-12-03): 화장실·편의점·약국·사무 소품(J·K·L), NPC 그림(M), 협탁·일곱 손가락 표본 병(N, 부탁 밖)을 잘라(`INNER_BG`에 j·l·n) 넣었다. 새 모델은 `HE.MODELS`(toilet_stall·pos_counter·pharmacy_counter·office_desk·snack_rack·drink_cooler·medicine_shelf·nightstand)·`WALL`(wall_sink·urinal·hand_dryer·shower_head)·빌보드(mop_bucket·ticket_machine·wet_floor_sign). 책상 4개(4F 실험실 `c` 빼고)는 사무 책상, 약국·약제실 선반은 약 진열장, 3F 협탁 `j`·`n`은 협탁 그림. 새 소품 15개 — 1F 화장실·편의점·약국·접수처·로비, 3F 샤워실·린넨실·301호 (시나리오 README "장식 소품"). 장바구니(`obj-basket_stack.png`)는 자리가 없어, 협탁 소품은 올려 그리는 기능이 없어 안 씀. 크기·자리는 사용자가 보고 조정
- 4차 리뷰(ChatGPT 가상 평가 76점) 반영 (2026-12-04): ① 2층 수술실은 공양 또는 돌파 — 문에 부딪힐 때 스크립트(`doors.<번호>.bump`, 동료 대사 `door:층:번호`), 돌파는 온모라키 셋 전투 → `surgery_forced` (해결 아님, 살생 누적). 리뷰의 세 번째 길 "봉쇄"는 사용자가 뺐다 ② 적 강함은 층의 적 레벨(`floors.<층>.enemyLevel`: 4F 1·3F 2·2F 2·1F 4)을 따르고 플레이어 레벨은 안 따른다 ③ 4층 실험실 문 앞 물웅덩이에서 갓파 수칙 1·2번(`know_kappa_plate`), 증서 모르고 쓰러뜨리면 종이 단서(`kappa_paper`). 돌파 전투 셋·층 적 레벨 값은 사용자가 해 보고 조정. 봇 측정 스크립트는 저장소 밖(대화 스크래치)이라 다시 재려면 `tests/playthrough.test.js`의 `surgery: 'force'`와 `HE.autoBattleCommand(b, { noResolve: true })`로
- 내러티브 결정 반영 (2026-12-04): `docs/narrative_design_v0.1.md`(ChatGPT 초안)를 게임과 대조하고 사용자 결정을 `docs/narrative_design_v0.1_source_check.md` 0장에 적었다 — 번호 불일치는 그대로(흐릿한 기억, 맥거핀), 임상 용어는 조직의 의료 의식 안에서만, 바포메트 본체 하나·아바타 여럿(412는 플레이어가 끼어든 만큼 아바타가 밀려남), 능력치 6개 유지. 게임에는 인트로 셋째 줄(이름·과거 모름), 수술 기억 회상 셋(3층 도착 `4F:A` / 2F 발전기 레버 `2F:l` / 수술대 `2F:n`, 단서 주제 `memory` "되찾은 기억"), 공통 결말 끝 복선 한 줄을 넣었다 (시나리오 README "되찾는 기억"). 회상 문구·계기는 사용자가 해 보고 조정. 프롤로그는 아직 없음
- 회상 컷씬 (2026-12-04, 사용자 요청 "대사만이 아니라 컷씬 화면으로"): 명령 `{"flashback": "장면"}` … `{"flashback": false}` (`Game.flashback`, `Game.scene.type === 'flashback'`), 장면 정의 `flashbacks.<장면>` (`desc`, 선택 `image` — 배열이면 대사마다), 그림은 `src/scenes.js` 회상 컷씬(gurney·procedure·anomaly 임시 그림, 20fps), 바랜 색·입자·흰빛은 `Renderer.drawFlashback`. 회상 속 대사는 머리 "기억"·흐린 서체(`.dialog-text.memory`), 줄마다 `beat`가 올라 장면이 바뀐다. 검증기 `check_flashbacks`, e2e가 세 장면을 확인한다. 그림: 부탁서 `art/requests/done/flashback-cutscenes.md`(13컷)로 사용자가 ChatGPT에서 그려 2026-12-04에 10컷을 받았다 (보라·남색 망점 반실사; 원본 `art/source/flashback-*.webp` → `hospital-escape/tools/cut_flashbacks.py` → `art/flashback-<장면>-<컷>.png`, 시나리오 `image` 배열). 뿔 4컷은 2026-12-05에 받아 이상 반응 컷 4~7로 넣음 (`art/requests/done/flashback-anomaly-horns.md`). **수술대 회상 = 플레이어의 개입으로 수술 실패** (2026-12-05, 사용자: "그게 제일 중요해"): 인격 치환 개시 → 회상 속 단 하나의 선택지 "손가락을 움직인다"(개입 — 이름은 사용자 확정 2026-12-05) → 운동 반응 → 동조율 급락·"이식체가 자리를 잡지 못합니다" → "치환 실패— 이식체가 밀려납니다" → 하얗게, 나온 뒤 "수술은 실패했다…" "…정말 나였을까." 경보·흰빛 줄은 시나리오 `flashbacks.<장면>.alarm`·`white`, 회상 속 선택지는 머리 "기억"(`Game.choose`). 문구는 사용자가 해 보고 조정. 수술 준비 칸은 정사각형에 가까워 위아래가 잘린다 (3:2 한 장짜리면 바꿀 것). 확인 판 `node tools/storyboard.js` → `art/storyboard/`. 전환 (2026-12-04, 사용자 요청 "더 무겁게, 화면 전체 페이드아웃-페이드인"): 들고 날 때·그림이 바뀌는 줄에서 화면 전체 검은 막(`#veil`, `Game.fadeCut`, `HE.FLASH_FADE_OUT_MS`·`HOLD`·`FADE_IN`), 건너뛸 수 없음 — 길이는 사용자가 보고 조정
- 환자 기록 차트 (2026-12-04, 사용자 요청 "회상 중 간호사가 차트 확인하며 이름·성별 등 입력"): `{"chart": "patient"}` (`Game.chart` → `UI.chart` → `state.profile` {name, sex} — 나이는 받지 않음, 사용자 결정 2026-12-05), 대사·단서의 `{name}` `{sex}` (`HE.profileText`), 2F 수술 준비 회상(`2F:l`)의 클립보드 컷. 수술 순서 (2026-12-05, 사용자 요청): 환자 확인(차트) → 해마 바이패스 → 인격 잔존율 → 검체 — 시나리오 `image` [1,3,3,2,3,4]. 메뉴 › 상태에 표시, 검증기 `check_profile`. 능력치 배분은 안 넣음(레벨업 점수와 겹침). 성별은 쓴다, 남·여·미상 셋(`sex` M·F·U, 고르지 않으면 U, 조건 `{"profile": "sex", "is": …}`, 사용자 결정 2026-12-05). 쓰는 곳은 차트 뒤에 만나는 1층만: 화장실 거울(`1F:b`)·바포메트 대사(`1F:r` — 남·여는 반쪽짜리 그릇, 미상은 빈 그릇). 문구는 사용자가 보고 조정. 회상 다시 볼 때 줄이기·건너뛰기는 안 함(사용자 결정). "이름이 있는데 왜 412"(사용자 질문): 수술 전 이름 → 해마 바이패스로 잊음 → 조직이 명단의 이름을 지우고 번호로만 관리. 조건 `{"profile": "name"}`으로 4F 환자 명단(`4F:h`, 펜 자국 아래 이름)·2F 회상 뒤 명단 떠올림(`saw_patient_list`)·봉인 결말 이름 한 줄 (시나리오 README "환자 기록")
- 프롤로그 (2026-12-06, 사용자: "이벤트 화면으로, 직접 조작이 시작되는 것 자체가 플레이어의 개입이니 그런 거 없이"): 새 게임에서 인트로 전에 시나리오 `prologue`(`Game.prologue`, `main.js`) — 일상 → 쓰러짐까지 12줄·5컷 (지하철, 휴대폰 "내일 일곱 시. 잊지 마.", 해 질 녘 건널목, 이명·어지럼, 쓰러짐·먼 사이렌). 회상 체계 그대로 + 장면 정의 `memory: false`(머리·흐린 서체·바랜 색 없음)·`auto: true`(저절로 넘어감, 키·터치 삼킴, 건너뛰기 없음 — `HE.autoLineMs`, 시험 배속 `ui.autoScale`)·`cuts`(그림 없을 때 컷 묶음)·`dark`·`sfx`(합성음 `tinnitus`·`thud`·`siren`). 그동안 `UI.cinema`로 팔찌·상태 줄·패드 숨김, 병원 드론 끔(`Audio.hush`). 이름·성별 없음(차트 전). 검증기 `check_prologue`(flashback·text·sfx만, auto 회상 안에서만, `{name}` `{sex}` 금지). 그림: 부탁서 `art/requests/done/prologue.md`(5컷)로 2026-12-06에 받아 넣음 (`art/source/flashback-prologue-*.webp` → `cut_flashbacks.py` → `art/flashback-prologue-<컷>.png`, `image` 배열 `[1,1,2,3,3,4,4,4,5,5,5,5]`; 받은 순서의 넷째가 컷 5, 다섯째가 컷 4), 콘티 `art/storyboard/flashback-prologue.png`. 그림이 없을 때만 임시 화면(`scenes.js` `shotPrologue`). 대사·컷·줄 시간·소리는 사용자가 보고 조정. 피드백 반영 (2026-12-06): 타이틀이 불투명(`UI.titleMode`, 시작을 누르면 막부터 0ms로 — `UI.veil`은 같은 상태면 그대로), 회상 그림은 장면별로 읽히는 대로·프롤로그 먼저(`HE.Art.flashbackPending`·`flashbackReady`, 열 때 검은 화면에서 기다림, 임시 그림 대신 검정). 개발용 컷씬 생략 `Game.skipCuts` — S·K·I·P / 두 손가락 1.2초 / `?skip`·`#skip`, localStorage `he-dev-skip` (README "플레이 테스트 하는 법")
