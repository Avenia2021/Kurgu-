// What is around a small picture that lies over the clips: round corners, a border and a shadow. Each is drawn here once, dot by
// dot, and kept as a file: a mask that cuts the corners off, and what lies under the picture.
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { settle } from './cache.mjs';
import { hexOf } from './colors.mjs';
import { ffmpeg } from './ff.mjs';
import { hash } from './plan.mjs';

const VERSION = 1; // raise when they are drawn in another way
const clamp = (v) => Math.max(0, Math.min(1, v));

// How far a dot lies from a box with round corners, less than nothing within it.
const toBox = (x, y, w, h, r) => (px, py) => {
  const [dx, dy] = [Math.abs(px - x - w / 2) - w / 2 + r, Math.abs(py - y - h / 2) - h / 2 + r];
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - r;
};
const radius = ({ round = 0 }, { w, h }) => (round / 100) * Math.min(w, h);

export function drawMask(o, { w, h }) {
  const data = new Uint8Array(w * h);
  const far = toBox(0, 0, w, h, radius(o, { w, h }));
  const full = 255 * ((o.opacity ?? 100) / 100);
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++) data[i++] = Math.round(full * clamp(0.5 - far(x + 0.5, y + 0.5)));
  return data;
}

// side: the shorter side of the frame. Gives red, green, blue and how much is seen, and how much further it reaches than the picture.
export function drawUnder(o, { w, h }, side) {
  const [thick, colour] = (o.border ?? '0:white').split(':');
  const edge = (thick / 100) * side;
  const dark = 0.7 * ((o.shadow ?? 0) / 100);
  const soft = 0.045 * side; // how far the shadow reaches
  const down = 0.3 * soft;
  const more = 2 * Math.ceil((edge + (dark ? soft + down : 0) + 1) / 2);
  const [W, H] = [w + 2 * more, h + 2 * more];
  const r = radius(o, { w, h }) + (o.round ? edge : 0);
  const ring = toBox(more - edge, more - edge, w + 2 * edge, h + 2 * edge, r);
  const shade = toBox(more - edge, more - edge + down, w + 2 * edge, h + 2 * edge, r);
  const rgb = hexOf(colour).match(/../g).map((x) => parseInt(x, 16));
  const share = (o.opacity ?? 100) / 100;
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0, i = 0; y < H; y++) {
    for (let x = 0; x < W; x++, i += 4) {
      const ink = edge ? clamp(0.5 - ring(x + 0.5, y + 0.5)) : 0;
      const u = dark ? clamp(0.5 - shade(x + 0.5, y + 0.5) / (2 * soft)) : 0;
      const seen = ink + (1 - ink) * dark * u * u * (3 - 2 * u);
      if (!seen) continue;
      for (let k = 0; k < 3; k++) data[i + k] = (rgb[k] * ink) / seen;
      data[i + 3] = 255 * seen * share;
    }
  }
  return { data, w: W, h: H, more };
}

let runs = 0;
async function kept(p, name, draw, format, size) {
  const file = `over/${name}.png`;
  if (existsSync(p.at(file))) return file;
  mkdirSync(p.at('over'), { recursive: true });
  const part = `${file}.${process.pid}.${++runs}`;
  try {
    const data = draw();
    writeFileSync(p.at(`${part}.pcm`), Buffer.from(data.buffer, data.byteOffset, data.byteLength));
    await ffmpeg(['-f', 'rawvideo', '-pix_fmt', format, '-s', size, '-i', `${part}.pcm`, '-frames:v', '1', `${part}.tmp.png`], { cwd: p.cache, what: 'drawing what is around a picture' });
    settle(p.at(`${part}.tmp.png`), p.at(file));
  } finally { for (const f of ['.pcm', '.tmp.png']) rmSync(p.at(`${part}${f}`), { force: true }); }
  return file;
}
// { mask, under: { file, x, y, w, h } } for a picture at such a place; what it does not have is left out.
export async function rimOf(p, o, at, { W, H }) {
  const { w, h } = at;
  const own = { opacity: o.opacity, round: o.round };
  const mask = o.round ? await kept(p, `${hash([VERSION, 'mask', w, h, own])}m`, () => drawMask(o, { w, h }), 'gray', `${w}x${h}`) : null;
  if (!o.border && !o.shadow) return { mask };
  const side = Math.min(W, H);
  let drawn = null;
  const draw = () => (drawn ??= drawUnder(o, { w, h }, side));
  const { more } = drawUnder({ ...o }, { w: 0, h: 0 }, side);
  const size = { w: w + 2 * more, h: h + 2 * more };
  const file = await kept(p, `${hash([VERSION, 'under', w, h, side, own, o.border, o.shadow])}u`, () => draw().data, 'rgba', `${size.w}x${size.h}`);
  return { mask, under: { file, x: at.x - more, y: at.y - more, ...size } };
}
