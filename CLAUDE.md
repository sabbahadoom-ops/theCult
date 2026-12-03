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
  4. `npm run e2e` 와 `node tests/e2e/playthrough.e2e.js --build` (브라우저로 처음부터 엔딩까지)
  5. 화면이 바뀌면 Playwright로 캔버스를 `toDataURL`로 찍어 확인 (요소 스크린샷은 흔들림 CSS를 기다려서 연출이 안 찍힌다)
- 끝나면 커밋·푸시하고 아티팩트를 **같은 주소로** 다시 올린다:
  https://claude.ai/artifact/9TrMpJ9SpoyVArhAJGXvDW — `dist/hospital-escape.artifact.html`을 `url`로 이 주소에 게시 (다른 세션이면 먼저 read)
- 문서(위 세 개)는 기능을 바꿀 때 같이 고친다.

## 규칙
- 엔진은 바닐라 JS, `HE` 네임스페이스, 빌드 도구 없음. 시나리오는 데이터(`hospital-escape/data/*.json`)로.
- 연출·효과음 정의는 시나리오 밖 파일: `data/fx.json`(전투 연출 스프라이트), `data/sfx.json`(효과음). 없어도 엔진은 점으로 그린 연출·합성음으로 돈다.
- 외부 에셋은 CC0(또는 저장소에 넣어도 되는 라이선스)만. 출처는 README와 각 폴더의 LICENSE 파일에.
  - 그림: ChatGPT 생성(사용자 제공), 전투 연출: PVFX Foundry 1.2 (nerijs, CC0) + 할퀴기·의례는 PixelFX (patch-gg, MIT — 코드를 돌려 구움, `tools/prep_pixelfx.py`)
  - 효과음: Lo-Fi Horror SFX (The2000demon), Magic Sound Effects (Qvantor), Action Game SFX Starter (sfxmint) — 모두 CC0
- 받은 팩·압축은 스크래치 폴더에 풀고, 가공 스크립트(`hospital-escape/tools/prep_*.py`)는 `python3 -I`로 경로를 넘겨 돌린다. 팩 원본은 저장소에 넣지 않는다.
- 외부 저장소 코드를 실행하는 일(예: PixelFX 도구)은 사용자에게 먼저 묻는다. (`prep_pixelfx.py`를 다시 돌릴 때도)
- 렌더러: 320×220 레이캐스터. 빌보드는 화면이 아니라 내가 선 칸 중심을 향한 판이고, 물건은 앞면 자리로 당겨 세운다 (`Renderer.drawBillboard`, `drawFaceSprite`).
- 벽은 그림에서만 두껍다: 벽 면을 `CONFIG.WALL_HALF`(0.08칸)만큼 칸 안쪽에 그리고 꼭짓점에 기둥을 세운다 (`Renderer.thickHit`). 이동·충돌·지도는 경계선 그대로.

## 남은 일 (최근 대화에서)
- PixelFX: 실제 전투 화면 비교 끝에 할퀴기(claw-swipe)·의례(hex-sigil)만 바꿨다. 급소(crit-hit)는 비슷해서 보류, 타격(blunt-hit)은 회색 몬스터 위에서 흐려 안 씀. 쓰러짐(dissolve-burn·soul-rise)은 몬스터 그림 모양을 넘겨야 해서 게임 안에서 직접 그리는 연동이 필요 (안 함)
- 배경 반복음: 공포 팩의 형광등 웅웅·낮은 드론을 밝은 층/어두운 구역에 (낮은 HP 심장 박동은 지금 합성음 — 팩 샘플을 쓰려면 `data/sfx.json`에 `heartbeat`)
- 엘리베이터 효과음, 효과음 크기 균형은 사용자가 들어 보고 조정
- 플레이 기록 "파일로 받기"는 아티팩트 화면에서 안 된다 (아티팩트 downloads 기능으로 바꿀지)
- 건축물 생성기·침식(Phase D)을 합쳤다 (charming-wright 계열 → `main`). 생성기 `tools/archgen/generate.js`(archgen-2.2: 계단실 뒤 막힘, 닫힌 방), 침식 `tools/archgen/corrupt.js`(`--profile strong`, 형식 `docs/corruption_overlay_v1.md`), 검사·지표 `tools/arch/world.js`, 정상/침식 비교 픽스처 `tests/fixtures/arch-corrupt/`. 시험 플레이 파일은 픽스처를 저장소 최상위 폴더로 복사해 `node tools/build.js <폴더 이름>`
- 침식 플레이 테스트 피드백 반영 중: 강도·미궁 크기·워프 수·닫힌 방 비율은 사용자가 플레이해 보고 조정 (지금 값은 `corrupt.js`의 `PROFILES`, `types.js`)
- 두꺼운 벽·지도 표시(밟은 워프, 보인 사람·물건)를 넣은 뒤 아티팩트(위 주소)는 아직 다시 올리지 않았다 — 게시하려면 빌드 파일 전체를 읽어야 해서 큰 세션에서는 못 했다
- SMT if 탐색 구조 연구: `research/smtif_nav/` (원작 ROM·셀·전이 데이터는 저장소에 넣지 않는다)
- 타격감 점검 (AI 게임 개발 치트 시트 4장과 대조): 1~5를 넣었다 — 피격 때 화면 전체 빨강 대신 테두리, 피격 먹먹함(로우패스), 큰 타격 때 드론 누르기, 1인칭 넉백, 등급별 역경직 (ARCHITECTURE.md "타격감"). 이어서 6 낮은 HP(채도 빼기·심장 박동 합성)와 7 방향 있는 위협(떠도는 것 소리 좌우·가장자리, 기습은 화면 아래)도 넣었다 ("위험 신호"). PR #2. 막타 보호·동적 난이도는 설계(약점 못 찌르면 도망)와 부딪힐 수 있어 사용자 판단 대기. 역경직 길이·덕킹·먹먹함 세기는 사용자가 해 보고 조정
