#!/usr/bin/env node
// 빌드: index.html + style.css + src/*.js + 시나리오 데이터
//   node tools/build.js [시나리오 폴더]     (기본 hospital-escape)
// 결과
//   dist/<시나리오>.html            더블클릭해서 바로 열 수 있는 완전한 HTML 하나 (서버 불필요, 그림·효과음은 data URI)
//   dist/<시나리오>.artifact/       claude.ai Artifact 게시용 폴더 — 저장소와 같은 경로로 파일을 그대로 복사한다
//   dist/<시나리오>.artifact.json   그 폴더의 파일 목록과 sha256 (tools/artifact-diff.js가 지난 게시본과 비교한다)
// Artifact는 여러 파일로 올린다: 게시할 파일은 전부 읽어야 하는데, 그림을 base64로 묶은 HTML 하나는 너무 커서 못 읽는다.
// 파일을 나눠 두면 다음 게시 때 바뀐 파일만 읽고 올리면 된다.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const scenario = (process.argv[2] || 'hospital-escape').replace(/[^\w-]/g, '');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');

const sc = JSON.parse(read(`${scenario}/data/scenario.json`));
// 전투 연출 스프라이트 정의 (없어도 된다)
const fxPath = path.join(ROOT, scenario, 'data', 'fx.json');
const fx = fs.existsSync(fxPath) ? JSON.parse(fs.readFileSync(fxPath, 'utf8')) : {};
// 효과음 정의 (없어도 된다 — 합성음)
const sfxPath = path.join(ROOT, scenario, 'data', 'sfx.json');
const sfx = fs.existsSync(sfxPath) ? JSON.parse(fs.readFileSync(sfxPath, 'utf8')) : {};
const maps = {};
for (const f of Object.values(sc.floors)) maps[f.map] = read(`${scenario}/${f.map}`);
// 그림(몬스터 기본·상태별, 빌보드, 물건, 전투 연출)은 data URI로 넣는다 (서버 없이 열어도, Artifact에서도 보이게)
const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };
const artPaths = [];
for (const m of Object.values(sc.monsters || {})) {
  if (m.image) artPaths.push(m.image);
  for (const v of Object.values(m.images || {})) artPaths.push(...[].concat(v));   // 배열이면 여러 장
}
for (const sp of Object.values(sc.sprites || {})) if (sp.image) artPaths.push(sp.image);
for (const f of Object.values(sc.faces || {})) for (const k of ['image', 'open', 'end', 'top']) if (f[k]) artPaths.push(f[k]);   // 물건 그림 (앞면·연 모습·끝면·윗면)
for (const d of Object.values(fx)) if (d && d.image) artPaths.push(d.image);   // 전투 연출 시트
for (const f of Object.values(sc.flashbacks || {})) if (f && f.image) artPaths.push(...[].concat(f.image));   // 회상 컷씬 그림 (배열이면 대사마다)
const images = {};
for (const p of artPaths) {
  if (images[p]) continue;
  const mime = MIME[path.extname(p).toLowerCase()];
  if (!mime) throw new Error(`그림 형식을 모른다: ${p}`);
  images[p] = `data:${mime};base64,` + fs.readFileSync(path.join(ROOT, scenario, p)).toString('base64');
}
// 효과음도 data URI로 (audio.js가 바이트로 풀어 디코드한다)
const sounds = {};
for (const d of Object.values(sfx)) for (const p of (d && d.files) || []) {
  if (sounds[p]) continue;
  if (path.extname(p).toLowerCase() !== '.mp3') throw new Error(`효과음 형식을 모른다: ${p}`);
  sounds[p] = 'data:audio/mpeg;base64,' + fs.readFileSync(path.join(ROOT, scenario, p)).toString('base64');
}
const bundle = `window.HE_BUNDLE = ${JSON.stringify({ scenario: sc, maps, images, fx, sfx, sounds }).replace(/</g, '\\u003c')};`;

let html = read('index.html');
html = html.replace('<link rel="stylesheet" href="style.css">', () => `<style>\n${read('style.css')}</style>`);
let first = true;
html = html.replace(/<script src="(src\/[\w-]+\.js)"><\/script>\n?/g, (m, src) => {
  const js = read(src);
  if (/<\/script/i.test(js)) throw new Error(`${src}에 </script 문자열이 있다`);
  const pre = first ? `<script>\n${bundle}\n</script>\n` : '';
  first = false;
  return `${pre}<script>\n/* ${src} */\n${js}</script>\n`;
});
if (/<script src=|href="style\.css"/.test(html)) throw new Error('인라인되지 않은 파일이 남았다');

fs.mkdirSync(path.join(ROOT, 'dist'), { recursive: true });
const full = path.join(ROOT, 'dist', `${scenario}.html`);
fs.writeFileSync(full, html);

// Artifact용 폴더. 효과음(sfx.json, mp3)은 넣지 않는다 — 소리 파일은 읽어 볼 수 없어 게시할 수 없다. 엔진은 합성음으로 돈다.
const artDir = path.join(ROOT, 'dist', `${scenario}.artifact`);
fs.rmSync(artDir, { recursive: true, force: true });
fs.rmSync(path.join(ROOT, 'dist', `${scenario}.artifact.html`), { force: true });   // 예전 단일 파일 게시본
const pub = ['index.html', 'style.css'];
for (const m of read('index.html').matchAll(/<script src="(src\/[\w-]+\.js)"><\/script>/g)) pub.push(m[1]);
pub.push(`${scenario}/data/scenario.json`);
if (fs.existsSync(fxPath)) pub.push(`${scenario}/data/fx.json`);
for (const p of Object.keys(maps)) pub.push(`${scenario}/${p}`);
for (const p of Object.keys(images)) pub.push(`${scenario}/${p}`);
const manifest = { scenario, files: {} };
for (const rel of pub) {
  if (manifest.files[rel]) continue;
  let buf = fs.readFileSync(path.join(ROOT, rel));
  // 기본이 아닌 시나리오: 주소에 ?scenario=를 붙일 수 없으니 index.html에 이름을 적어 둔다 (main.js가 읽는다)
  if (rel === 'index.html' && scenario !== 'hospital-escape') {
    buf = Buffer.from(buf.toString('utf8').replace('<script src="src/core.js">', `<script>window.HE_SCENARIO = ${JSON.stringify(scenario)};</script>\n<script src="src/core.js">`));
  }
  const out = path.join(artDir, rel);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, buf);
  manifest.files[rel] = { bytes: buf.length, sha256: crypto.createHash('sha256').update(buf).digest('hex') };
}
// 빈 정의 파일: 효과음(언제나)과 없는 전투 연출. 없으면 엔진이 찾다가 404를 남긴다 (빈 것도 없는 것과 같다 — 합성음, 점 연출)
for (const k of ['fx', 'sfx']) {
  const rel = `${scenario}/data/${k}.json`;
  if (manifest.files[rel]) continue;
  const buf = Buffer.from('{}\n');
  fs.mkdirSync(path.dirname(path.join(artDir, rel)), { recursive: true });
  fs.writeFileSync(path.join(artDir, rel), buf);
  manifest.files[rel] = { bytes: buf.length, sha256: crypto.createHash('sha256').update(buf).digest('hex') };
  pub.push(rel);
}
const manPath = path.join(ROOT, 'dist', `${scenario}.artifact.json`);
fs.writeFileSync(manPath, JSON.stringify(manifest, null, 2) + '\n');

const kb = n => (n / 1024).toFixed(0) + 'KB';
const pubBytes = Object.values(manifest.files).reduce((a, f) => a + f.bytes, 0);
console.log(`✓ ${path.relative(ROOT, full)} (${kb(fs.statSync(full).size)})`);
console.log(`✓ ${path.relative(ROOT, artDir)}/ (파일 ${pub.length}개, ${kb(pubBytes)}) — 지난 게시본과 비교: node tools/artifact-diff.js${scenario === 'hospital-escape' ? '' : ' ' + scenario}`);
