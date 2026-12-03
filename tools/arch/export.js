#!/usr/bin/env node
// 건축 데이터 → 엔진 시나리오 내보내기.
//
//   node tools/arch/export.js <시나리오 폴더>           building/building.original.json (+ data/scenario.base.json)을 읽어
//                                                     maps/<층>.txt, data/scenario.json, previews/building.svg를 쓴다
//   node tools/arch/export.js <시나리오 폴더> --check   쓰지 않고, 지금 파일이 최신인지만 확인 (다르면 종료 코드 1)
//   node tools/arch/export.js <시나리오 폴더> --no-overlay   building/corruption.overlay.json이 있어도 정상 건물로 내보낸다
//
// building/corruption.overlay.json(침식 오버레이)이 있으면 그 위상 변경(막힌 문·일방통행·워프)을 얹어 내보내고,
// 정상 건물과 비교해 앵커 도달·귀환 경로를 검사한다 (tools/arch/world.js). 원본 building.original.json은 읽기만 한다.
//
// 쓴 결과는 엔진(src/core.js, src/map.js)으로 다시 읽어서 확인한다. 진행 검사는
//   python3 hospital-escape/tools/validate.py <시나리오 폴더>
'use strict';

const fs = require('fs');
const path = require('path');
const { loadBuilding } = require('./building');
const { exportEngine } = require('./export-engine');
const { loadOverlay } = require('./overlay');
const { planSvg } = require('./plan-svg');

const ROOT = path.resolve(__dirname, '..', '..');

function loadEngine() {
  for (const f of ['core', 'map']) require(path.join(ROOT, 'src', f + '.js'));
  return globalThis.HE;
}

// 폴더를 읽어 내보낼 파일 목록을 만든다. 쓰지는 않는다.
//   { files: { 상대경로: 내용 }, model, overlay, errors, warnings }
//   opts.noOverlay: 오버레이가 있어도 무시
function buildFolder(dir, opts = {}) {
  const readJson = (p, optional) => {
    const full = path.join(dir, p);
    if (!fs.existsSync(full)) { if (optional) return null; throw new Error(`${p}가 없다`); }
    return JSON.parse(fs.readFileSync(full, 'utf8'));
  };
  const model = loadBuilding(readJson('building/building.original.json'));
  const base = readJson('data/scenario.base.json', true);
  const ovData = opts.noOverlay ? null : readJson('building/corruption.overlay.json', true);
  const overlay = ovData ? loadOverlay(model, ovData) : null;
  const res = exportEngine(model, base, overlay);
  if (res.errors.length) return { files: {}, model, overlay, errors: res.errors, warnings: res.warnings };
  const files = {};
  for (const [p, text] of Object.entries(res.maps)) files[p] = text;
  files['data/scenario.json'] = JSON.stringify(res.scenario, null, 2) + '\n';
  files['previews/building.svg'] = planSvg(model, overlay);
  // 엔진으로 다시 읽기 (좌표 배치 오류는 여기서 에러)
  const errors = [];
  try {
    const HE = loadEngine();
    HE.buildWorld(res.scenario, res.maps);
  } catch (e) {
    errors.push('엔진이 결과를 읽지 못했다: ' + e.message);
  }
  // 침식 검사: 정상 건물과 비교해 새로 못 가게 된 앵커, 새로 생긴 귀환 불가 칸
  if (overlay && !errors.length) {
    const { compareTopology } = require('./world');
    const normal = exportEngine(model, base);
    const cmp = compareTopology(normal, res);
    for (const p of cmp.problems) errors.push('침식 검사: ' + p);
    for (const d of cmp.dependencies) res.warnings.push('침식 검사: ' + d);
  }
  return { files, model, overlay, errors, warnings: res.warnings };
}

// 이번에 만들지 않은 maps/*.txt (지운 층의 맵이 남아 있는지)
function staleMaps(dir, files) {
  const mdir = path.join(dir, 'maps');
  if (!fs.existsSync(mdir)) return [];
  return fs.readdirSync(mdir).filter(f => f.endsWith('.txt') && !files[`maps/${f}`]).map(f => `maps/${f}`);
}

// 내보낸 파일들을 폴더에 쓴다 (없는 하위 폴더는 만든다)
function writeFiles(dir, files) {
  for (const [p, text] of Object.entries(files)) {
    const full = path.join(dir, p);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, text);
  }
}

function main(argv) {
  const args = argv.filter(a => !a.startsWith('--'));
  const check = argv.includes('--check');
  if (!args.length) { console.error('사용법: node tools/arch/export.js <시나리오 폴더> [--check]'); return 2; }
  const dir = path.resolve(args[0]);
  const { files, model, errors, warnings } = buildFolder(dir, { noOverlay: argv.includes('--no-overlay') });
  for (const w of warnings) console.log('  ! ' + w);
  if (errors.length) { for (const e of errors) console.error('  ✗ ' + e); return 1; }
  const stale = staleMaps(dir, files);
  for (const s of stale) console.log(`  ! ${s}: 건물에 없는 층의 맵이 남아 있다`);
  if (check) {
    const diff = Object.entries(files).filter(([p, text]) => {
      const full = path.join(dir, p);
      return !fs.existsSync(full) || fs.readFileSync(full, 'utf8') !== text;
    }).map(([p]) => p);
    if (diff.length) { console.error('  ✗ 최신이 아니다: ' + diff.join(', ') + '  → node tools/arch/export.js ' + args[0]); return 1; }
    console.log('  ✓ 내보낸 파일이 최신이다');
    return 0;
  }
  writeFiles(dir, files);
  const fl = model.floors.map(f => `${f.id} ${f.w}×${f.h}`).join(', ');
  console.log(`  ✓ ${model.data.id}: ${fl} → ${Object.keys(files).length}개 파일`);
  return 0;
}

if (require.main === module) process.exit(main(process.argv.slice(2)));

module.exports = { buildFolder, writeFiles, main };
