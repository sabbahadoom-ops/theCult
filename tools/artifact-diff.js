#!/usr/bin/env node
// Artifact 게시 도우미: 새 빌드(dist/<시나리오>.artifact.json)를 지난 게시 기록(tools/artifact-published.json)과 비교한다.
//   node tools/artifact-diff.js [시나리오]                       바뀐·새·지울 파일과 publish_files에 넘길 목록
//   node tools/artifact-diff.js [시나리오] --live <파일>         기록 대신 list_files 결과(JSON)와 비교
//   node tools/artifact-diff.js [시나리오] --mark <버전> [--slug <slug>]   게시가 끝난 뒤 기록을 새 빌드로 바꾼다 (커밋할 것)
// 먼저 node tools/build.js 로 빌드한다. 게시할 파일은 통째로 읽은 뒤 올린다 (바뀐 파일만 읽으면 된다).
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const REC = path.join(__dirname, 'artifact-published.json');
const args = process.argv.slice(2);
const opt = k => { const i = args.indexOf(k); if (i < 0) return null; const v = args[i + 1]; args.splice(i, 2); return v; };
const live = opt('--live'), mark = opt('--mark'), slugArg = opt('--slug');
const scenario = (args[0] || 'hospital-escape').replace(/[^\w-]/g, '');

const manPath = path.join(ROOT, 'dist', `${scenario}.artifact.json`);
if (!fs.existsSync(manPath)) { console.error(`${path.relative(ROOT, manPath)}이 없다 — 먼저 node tools/build.js${scenario === 'hospital-escape' ? '' : ' ' + scenario}`); process.exit(1); }
const now = JSON.parse(fs.readFileSync(manPath, 'utf8')).files;
const rec = fs.existsSync(REC) ? JSON.parse(fs.readFileSync(REC, 'utf8')) : {};
const prev = rec[scenario] || null;

if (mark) {
  const slug = slugArg || (prev && prev.slug);
  if (!slug) { console.error('처음 기록하는 시나리오다 — --slug <slug>를 같이 준다'); process.exit(1); }
  rec[scenario] = { slug, version: mark, publishedAt: new Date().toISOString().slice(0, 10), files: now };
  fs.writeFileSync(REC, JSON.stringify(rec, null, 2) + '\n');
  console.log(`✓ ${path.relative(ROOT, REC)}: ${scenario} → ${slug} 버전 ${mark} (파일 ${Object.keys(now).length}개)`);
  process.exit(0);
}

// 비교 대상: list_files 결과(배열이거나 files 배열을 가진 객체, 항목마다 path·sha256) 또는 지난 게시 기록
let old = {};
if (live) {
  const j = JSON.parse(fs.readFileSync(live, 'utf8'));
  for (const f of Array.isArray(j) ? j : j.files || []) old[f.path.replace(/^\//, '')] = { sha256: f.sha256 };
  console.log(`비교 대상: list_files 결과 ${live} (파일 ${Object.keys(old).length}개)`);
} else if (prev) {
  old = prev.files;
  console.log(`비교 대상: 지난 게시 기록 — ${prev.slug} 버전 ${prev.version} (${prev.publishedAt}, 파일 ${Object.keys(old).length}개)`);
  console.log('  get_artifact의 version이 이 버전과 다르면 다른 곳에서 게시한 것이다 — list_files 결과를 --live로 넘겨 다시 비교한다');
} else {
  console.log(`비교 대상 없음: ${scenario}의 게시 기록이 없다 — 전부 새 파일 (처음이면 publish_files를 slug 없이, 다시 쓰는 거면 mode "replace")`);
}

const changed = [], added = [], removed = [];
for (const [p, f] of Object.entries(now)) {
  if (!old[p]) added.push(p);
  else if (old[p].sha256 !== f.sha256) changed.push(p);
}
for (const p of Object.keys(old)) if (!now[p]) removed.push(p);

const kb = n => (n / 1024).toFixed(1) + 'KB';
const show = (title, list, withSize) => {
  console.log(`${title} ${list.length}개`);
  for (const p of list) console.log(`  ${p}${withSize ? ` (${kb(now[p].bytes)})` : ''}`);
};
show('바뀐 파일', changed, true);
show('새 파일', added, true);
show('지울 파일', removed, false);
const send = changed.concat(added);
if (!send.length && !removed.length) { console.log('게시본과 같다 — 올릴 것 없음'); process.exit(0); }
const toRead = send.reduce((a, p) => a + now[p].bytes, 0);
console.log(`\n읽고 올릴 파일: ${send.length}개, ${kb(toRead)} — 각 파일을 통째로 읽은 뒤 게시한다`);
const dir = path.join(ROOT, 'dist', `${scenario}.artifact`);
console.log('publish_files files:');
console.log(JSON.stringify(send.map(p => ({ as: p, path: path.join(dir, p) }))));
if (removed.length) { console.log('publish_files remove:'); console.log(JSON.stringify(removed)); }
