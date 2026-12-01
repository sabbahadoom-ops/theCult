#!/usr/bin/env node
// prep_pixelfx.py가 부르는 도우미: PixelFX 효과 하나를 프레임마다 그려 세로로 이은 PNG 한 장으로 쓰고,
// 프레임 정보를 JSON 한 줄로 표준 출력에 낸다.
//   node pixelfx_frames.mjs <PixelFX 폴더> <효과 id> <fps> <margin> <options JSON> <출력.png>
// 프레임은 PixelFX의 투명 시트와 같다 (색 위에 빛을 더해 알파로 합친 것, 효과만 — 서 있는 인형은 빼고).
// PixelFX 저장소의 코드를 실행한다 (tools/lib/fxlib.mjs·src/). 외부 코드이므로 돌리기 전에 읽어 볼 것.
import { pathToFileURL } from "node:url";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const [root, id, fps, margin, opts, out] = process.argv.slice(2);
if (!out) {
  console.error("usage: node pixelfx_frames.mjs <pixelfx> <id> <fps> <margin> <options JSON> <out.png>");
  process.exit(1);
}
const lib = await import(pathToFileURL(join(root, "tools", "lib", "fxlib.mjs")).href);
const { encodePNG } = await import(pathToFileURL(join(root, "tools", "lib", "png.mjs")).href);

const fx = await lib.loadEffect(id);
const r = lib.renderFrames(fx, { fps: +fps, bg: "none", actor: false, margin: +margin, options: JSON.parse(opts) });
const strip = new Uint8ClampedArray(r.w * r.h * r.n * 4);
r.frames.forEach((f, k) => strip.set(f.clear, k * r.w * r.h * 4));
writeFileSync(out, encodePNG(r.w, r.h * r.n, strip));
// origin: 효과의 로컬 원점이 프레임 안에서 놓인 자리 (margin만큼 밀림)
console.log(JSON.stringify({ w: r.w, h: r.h, n: r.n, origin: [fx.meta.origin[0] + r.margin, fx.meta.origin[1] + r.margin], t: r.frames.map((f) => f.t) }));
