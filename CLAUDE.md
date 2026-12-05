# theCult — Claude 작업 메모

새 세션은 이 파일부터 읽는다. 게임 설계·엔진 구조는 문서에 있다:
- `README.md` — 실행, 조작, 구현된 것, 테스트 방법
- `ARCHITECTURE.md` — 모듈 구조, 임시 규칙, 렌더링·전투·떠도는 적 사양
- `hospital-escape/README.md` — 시나리오(412호 병원 탈출) 설계, scenario.json 사양, 그림·연출·효과음 만드는 법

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
- 외부 에셋은 CC0(또는 저장소에 넣어도 되는 라이선스)만. 출처는 README와 각 폴더의 LICENSE 파일에.
  - 그림: ChatGPT 생성(사용자 제공), 전투 연출: PVFX Foundry 1.2 (nerijs, CC0) + 할퀴기·의례는 PixelFX (patch-gg, MIT — 코드를 돌려 구움, `tools/prep_pixelfx.py`)
  - 효과음: Lo-Fi Horror SFX (The2000demon), Magic Sound Effects (Qvantor), Action Game SFX Starter (sfxmint) — 모두 CC0
- 받은 팩·압축은 스크래치 폴더에 풀고, 가공 스크립트(`hospital-escape/tools/prep_*.py`)는 `python3 -I`로 경로를 넘겨 돌린다. 팩 원본은 저장소에 넣지 않는다.
- 외부 저장소 코드를 실행하는 일(예: PixelFX 도구)은 사용자에게 먼저 묻는다. (`prep_pixelfx.py`를 다시 돌릴 때도)
- 렌더러: 320×220 레이캐스터. 빌보드는 화면이 아니라 내가 선 칸 중심을 향한 판이고, 물건은 앞면 자리로 당겨 세운다 (`Renderer.drawBillboard`, `drawFaceSprite`). 서 있는 물건은 모두 칸에 고정된 그림 입힌 상자 (`faces.<model>.box`, `Renderer.drawArtBox`·`artColumn`, `HE.Art.box`) — 긴 물건(침대·수술대)은 옆면·끝면·윗면 그림, 정면 물건은 정면 그림 하나로 옆·뒷면을 만든다. 그리는 방향만 바꾸려면 `object.orient` (`facing`은 조사 방향도 막는다).
- 벽은 그림에서만 두껍다: 벽 면을 `CONFIG.WALL_HALF`(0.08칸)만큼 칸 안쪽에 그리고 꼭짓점에 기둥을 세운다 (`Renderer.thickHit`). 이동·충돌·지도는 경계선 그대로.

## GitHub Actions·저장 공간 원칙 (2026-12-05~, 모든 저장소 공통)

계정 `sabbahadoom-ops`는 GitHub Free다. 비공개 저장소의 Actions Artifact는 GitHub Packages와 합쳐 **계정 전체에서 월 0.5GB**까지 무료이고, 저장량은 매시간 GB-시간으로 쌓인다 — 3.5GB를 하루 두면 그것만으로 월 한도의 약 1/4을 쓴다. 이미 쌓인 양은 Artifact를 지워도 줄지 않는다(지운 뒤부터 덜 쌓일 뿐). 실행 시간도 월 2,000분이고 macOS는 10배, Windows는 2배로 센다. Billing 예산은 모두 $0 + Usage blocked라 한도를 넘으면 과금 대신 막힌다. **예산을 올리거나 차단을 풀지 않는다.**

1. 불필요한 Artifact를 올리지 않는다. 푸시·PR마다 설치 파일이나 빌드 결과를 올리지 않는다.
2. 일시적인 테스트 Artifact는 `retention-days: 1`.
3. 테스트가 통과하면 스크린샷·영상·trace를 남기지 않는다 (Playwright는 `--trace off`, 영상·스크린샷은 실패 때만).
4. 실패했을 때만(`if: failure()`) 디버깅에 필요한 최소 자료를 올린다.
5. 같은 커밋이 두 번 돌지 않게 한다 — push와 pull_request 트리거가 겹치는 브랜치를 빼고, `concurrency` + `cancel-in-progress`.
6. 문서·비코드 변경에는 빌드가 돌지 않게 `paths-ignore`(또는 paths-filter)를 건다.
7. 테스트는 로컬이나 Claude Code 환경에서 먼저 돌린다. CI는 확인용이다.
8. 캐시는 빌드 시간을 실제로 줄일 때만 쓴다 (Actions 캐시는 저장소당 10GB로 Artifact 한도와 따로 센다).
9. 정식 배포 파일은 태그 → GitHub Release로 낸다 (Release 첨부 파일은 Actions 저장 한도에 안 들어간다). CI Artifact는 확인용 임시 파일이다.
10. 저장 비용을 이유로 테스트·검증을 줄이지 않는다 — 줄이는 것은 업로드와 보관 기간이지 검사가 아니다.

워크플로를 새로 만들거나 고칠 때 위를 지키고, Artifact가 생기는 변경이면 크기 × 보관 시간을 셈해 본다.

### 이 저장소
- 공개 저장소다. GitHub 문서상 무료 사용량(분·Artifact 저장)은 비공개 저장소에 대한 것이고, 공개 저장소의 표준 러너 사용은 무료다 (확정은 Billing의 저장소별 사용량에서).
- 워크플로 파일이 없다. 도는 것은 GitHub Pages 자동 배포(`pages build and deployment`, `main` 푸시마다, `github-pages` Artifact 약 54MB·1일 보관)뿐이고, 작업 브랜치 푸시는 아무것도 돌리지 않는다.
- 단위·봇·e2e 테스트는 Claude Code 환경에서 돌린다(위 "바꾼 뒤 확인 순서"). CI 워크플로가 필요해지면 위 원칙대로 만들고, 저장소가 비공개로 바뀌면 바로 한도에 들어간다는 것을 기억한다.

## 남은 일 (최근 대화에서)
- GitHub Actions 저장 공간 (2026-12-05): 계정 경고(0.45/0.5GB)의 원인으로 보이는 비공개 저장소의 설치 파일 Artifact 21개(3.48GB, 90일 보관)를 지웠다(쌓인 양은 약 0.455GB에서 멈춤). 위 "GitHub Actions·저장 공간 원칙"을 저장소마다 CLAUDE.md에 넣어 PR로 올렸다. 병합과 Billing의 저장소별 사용량 확인은 사용자가 한다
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
