# theCult — Claude 작업 메모

새 세션은 이 파일부터 읽는다. 게임 설계·엔진 구조는 문서에 있다:
- `README.md` — 실행, 조작, 구현된 것, 테스트 방법
- `ARCHITECTURE.md` — 모듈 구조, 임시 규칙, 렌더링·전투·떠도는 적 사양
- `hospital-escape/README.md` — 시나리오(412호 병원 탈출) 설계, scenario.json 사양, 그림·연출·효과음 만드는 법

## 대화
- 한국어로 답한다.
- 설명은 짧게, 결과(무엇을 바꿨고 무엇을 확인했는지) 위주로.

## 작업 흐름
- 브랜치: `claude/funny-hypatia-434nes` (PR #1). 여기서 커밋·푸시한다.
- 바꾼 뒤 확인 순서:
  1. `npm test` (단위 + 봇 플레이스루)
  2. `npm run validate` (시나리오 검증기 + 검증기 테스트)
  3. `node tools/build.js` (dist/ 단일 파일)
  4. `npm run e2e` 와 `node tests/e2e/playthrough.e2e.js --build` (브라우저로 처음부터 엔딩까지). 화면 방식을 바꿨으면 `--view=strip`으로도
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
- 화면 방식 3가지 (`HE.VIEWS`): 레이캐스팅 / 조립식 SFC (`src/strip.js` 슬롯 표 + `Renderer.composeStrip`, 광선 없이 벽 띠를 먼 곳부터 덮어씀) / 와이어프레임. 벽 그리기를 바꾸면 조립식도 같이 맞추고 `tests/strip.test.js`(조립식 = castAll)로 확인한다.

## 남은 일 (최근 대화에서)
- PixelFX: 실제 전투 화면 비교 끝에 할퀴기(claw-swipe)·의례(hex-sigil)만 바꿨다. 급소(crit-hit)는 비슷해서 보류, 타격(blunt-hit)은 회색 몬스터 위에서 흐려 안 씀. 쓰러짐(dissolve-burn·soul-rise)은 몬스터 그림 모양을 넘겨야 해서 게임 안에서 직접 그리는 연동이 필요 (안 함)
- 배경 반복음: 공포 팩의 형광등 웅웅·심장 박동·낮은 드론을 밝은 층/어두운 구역/낮은 HP에
- 엘리베이터 효과음, 효과음 크기 균형은 사용자가 들어 보고 조정
- 플레이 기록 "파일로 받기"는 아티팩트 화면에서 안 된다 (아티팩트 downloads 기능으로 바꿀지)
- 새 시나리오(공간 바꾸기)는 다른 브랜치에서 진행 중
