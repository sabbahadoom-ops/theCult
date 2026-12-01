#!/usr/bin/env node
// 단일 파일 빌드: index.html + style.css + src/*.js + 시나리오 데이터를 HTML 하나로 묶는다.
//   node tools/build.js [시나리오 폴더]     (기본 hospital-escape)
// 결과
//   dist/<시나리오>.html            더블클릭해서 바로 열 수 있는 완전한 HTML (서버 불필요)
//   dist/<시나리오>.artifact.html   doctype/html/head/body 태그를 뺀 본문 (claude.ai Artifact 게시용)
const fs = require('fs');
const path = require('path');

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
for (const f of Object.values(sc.faces || {})) for (const k of ['image', 'open', 'end']) if (f[k]) artPaths.push(f[k]);   // 물건 그림 (앞면·연 모습·끝면)
for (const d of Object.values(fx)) if (d && d.image) artPaths.push(d.image);   // 전투 연출 시트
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

// Artifact용: 게시할 때 문서 뼈대(doctype, html, head, body, charset·viewport meta)가 자동으로 붙는다
const art = html
  .replace(/<!doctype html>\s*/i, '')
  .replace(/<html[^>]*>\s*/i, '')
  .replace(/<\/html>\s*/i, '')
  .replace(/<head>\s*/i, '')
  .replace(/<\/head>\s*/i, '')
  .replace(/<body>\s*/i, '')
  .replace(/<\/body>\s*/i, '')
  .replace(/<meta charset="utf-8">\s*/i, '')
  .replace(/<meta name="viewport"[^>]*>\s*/i, '');
const artPath = path.join(ROOT, 'dist', `${scenario}.artifact.html`);
fs.writeFileSync(artPath, art);

const kb = p => (fs.statSync(p).size / 1024).toFixed(0) + 'KB';
console.log(`✓ ${path.relative(ROOT, full)} (${kb(full)})`);
console.log(`✓ ${path.relative(ROOT, artPath)} (${kb(artPath)})`);
