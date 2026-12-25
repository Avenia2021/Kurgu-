// Draws areas: a copy of the picture there gets its settings and is laid over the picture through a
// mask, which moves along if the area follows something.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { grown, meanwhile, rowsOf } from './area.mjs';
import { prune, settle } from './cache.mjs';
import { effects, strongest } from './effects.mjs';
import { recolour, tinted } from './grading.mjs';
import { evenly } from './picture.mjs';
import { hash } from './plan.mjs';

const VERSION = 1;
const [SIDE, EDGE, ROOM] = [512, 6 / 512, 50e6];
const num = (v) => String(Number(v.toFixed(5)));
const evenUp = (v) => 2 * Math.ceil(v / 2 - 1e-6);

function maskPicture({ shape, soft, outside }) {
  const all = grown(soft);
  const data = Buffer.alloc(SIDE * SIDE);
  for (let j = 0; j < SIDE; j++) for (let i = 0; i < SIDE; i++) {
    const [u, v] = [i, j].map((k) => Math.abs((2 * k + 1) / SIDE - 1) * all);
    const r = shape === 'box' ? Math.max(u, v) : Math.hypot(u, v);
    // Even a hard edge that is round goes over a few pixels, or it would have steps.
    const x = Math.max(0, Math.min(1, all - 1 > EDGE ? (all - r) / (all - 1) : shape === 'box' ? all - r + 1 : (1 - r) / EDGE + 0.5));
    const seen = x * x * (3 - 2 * x);
    data[j * SIDE + i] = Math.round(255 * (outside ? 1 - seen : seen));
  }
  return Buffer.concat([Buffer.from(`P5\n${SIDE} ${SIDE}\n255\n`), data]);
}

// Makes ready what the filters read, and names it in the areas. Their tables belong to writeTables.
export function writeMasks(p, areas) {
  for (const a of areas) {
    a.mask = `mask/${hash([VERSION, a.shape, a.soft, !!a.outside])}.pgm`;
    if (!existsSync(p.at(a.mask))) {
      mkdirSync(p.at('mask'), { recursive: true });
      const tmp = p.at(`${a.mask}.${process.pid}.tmp`);
      writeFileSync(tmp, maskPicture(a));
      settle(tmp, p.at(a.mask));
      prune(p.at('mask'), ROOM, areas.flatMap((x) => x.mask ?? []));
    }
  }
}

// A value along the way as an expression over the frame: straight from point to point, and still
// before the first and behind the last.
function along(path, i, from) {
  const point = (k) => num(path[k][i]);
  const line = (k) => { const [a, b] = [path[k], path[k + 1]]; return `(${num(a[i])}+${num((b[i] - a[i]) / (b[0] - a[0]))}*(n-${num(a[0] - from)}))`; };
  const part = (lo, hi) => {
    if (hi - lo === 1) return line(lo);
    const mid = (lo + hi) >> 1;
    return `if(lt(n,${num(path[mid][0] - from)}),${part(lo, mid)},${part(mid, hi)})`;
  };
  const last = path.length - 1;
  return last ? `if(lt(n,${num(path[0][0] - from)}),${point(0)},if(gte(n,${num(path[last][0] - from)}),${point(last)},${part(0, last)}))` : point(0);
}

// Makes a picture lighter or darker, redder, greener or bluer by so many of 255 steps.
function added([r, g, b], fine) {
  if (!r && !g && !b) return '';
  if (fine) return `lutrgb=${Object.entries({ r, g, b }).map(([c, v]) => `${c}='clip(val+${257 * v},0,65535)'`).join(':')}`;
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return `lutyuv=${Object.entries({ y: (y * 219) / 255, u: ((b - y) / 1.8556) * (224 / 255), v: ((r - y) / 1.5748) * (224 / 255) }).map(([c, v]) => `${c}='clip(val+${num(v)},0,255)'`).join(':')}`;
}

// A mask is drawn no larger than this; a place that is larger gets one that is stretched.
const LARGEST = 2048;

// The filters for areas on a picture of W by H that shows n frames, the first of them being "from" in
// their count. fine is for photos, which come and go with red, green and blue.
export function drawAreas(areas, { W, H, from = 0, n = Infinity, tag, fine = false }) {
  let count = 0;
  const one = (a) => {
    const [copy, done, ground, mask, seen, top] = ['c', 'd', 'g', 'm', 's', 't'].map((x) => `[${tag}a${count}${x}]`);
    count++;
    const [x, y, w, h] = a.place;
    const moves = a.path?.length > 1;
    const [cx, cy, k] = a.path ? [1, 2, 3].map((i) => along(a.path, i, from)) : [x, y, 1].map(num);
    const most = a.path ? Math.max(...a.path.map((q) => q[3])) : 1;
    // How large the mask is, and the part of the picture that is worked on, which never leaves it.
    const [mw, mh] = [w * W, h * H].map((v) => v * grown(a.soft));
    const [bw, bh] = a.outside ? [W, H] : [Math.min(W, evenUp(mw * most) + 4), Math.min(H, evenUp(mh * most) + 4)];
    const start = (c, whole, part) => (part === whole ? '0' : `2*floor(clip((${c})*${whole}-${part / 2},0,${whole - part})/2)`);
    const [left, up] = [start(cx, W, bw), start(cy, H, bh)];
    // What covers a spot is taken from beside it, and farther off as the spot grows.
    const [ox, oy] = (a.heal?.by ?? [0, 0]).map((v, i) => (a.path ? `+${num(v * [W, H][i])}*(${k})` : `+${num(v * [W, H][i])}`));
    const beside = (edge, shift, whole, part) => (a.heal && part !== whole ? `2*floor(clip(${edge}${shift},0,${whole - part})/2)` : edge);
    const near = a.outside ? 0 : Math.min(w * W, h * H) * most;
    const colours = fine ? recolour(a.tone, { clear: false, exact: true }) : tinted(a.tone);
    const block = a.pixels ? Math.max(2, Math.min(1024, 2 * Math.round((strongest(W, near, 0.03) * a.pixels) / 200))) : 0;
    const work = [
      `crop=${bw}:${bh}:'${beside(left, ox, W, bw)}':'${beside(up, oy, H, bh)}'`, ...(fine ? ['format=gbrp16le'] : []), a.heal ? added(a.heal.add, fine) : '', colours, effects(a.tone, { W: bw, H: bh, wide: W, near }, `${tag}a${count}`, { fine }),
      ...(block ? [`${fine ? 'format=gbrp,' : ''}pixelize=w=${block}:h=${block}`] : []), `format=${fine ? 'gbrap' : 'yuva420p'}`,
    ].filter(Boolean).join(',');
    const less = Math.max(1, (Math.max(mw, mh) * most) / LARGEST);
    const [gw, gh] = less > 1 ? [bw, bh].map((v) => Math.max(2, Math.floor(v / less))) : [bw, bh];
    const [fx, fy] = [gw / bw, gh / bh];
    const sized = moves ? `loop=loop=-1:size=1,${evenly(a.fps)},scale=w='max(2,${num(mw * fx)}*(${k}))':h='max(2,${num(mh * fy)}*(${k}))':flags=bilinear:eval=frame` : `scale=${Math.max(2, Math.round(mw * fx * Number(k)))}:${Math.max(2, Math.round(mh * fy * Number(k)))}:flags=bilinear`;
    // Where the middle is in the part of the picture.
    const [mx, my] = [[cx, W, left, fx], [cy, H, up, fy]].map(([c, whole, edge, f]) => (f === 1 ? `(${c})*${whole}-${edge}` : `((${c})*${whole}-${edge})*${num(f)}`));
    return {
      copy, top, left, up,
      // The mask has to come out of its scaling as overlay takes it: a conversion that ffmpeg puts in between
      // brings every frame back to the size of the first.
      lines: [
        `${copy}${work}${done}`,
        `color=color=${a.outside ? 'white' : 'black'}:size=${gw}x${gh}:rate=${a.fps ?? 25},format=gbrp${ground}`,
        `movie=${a.mask},${sized},format=gbrap${mask}`,
        `${ground}${mask}overlay=x='${mx}-w/2':y='${my}-h/2':format=gbrp,extractplanes=g${less > 1 ? `,scale=${bw}:${bh}:flags=bilinear` : ''}${moves ? '' : ',trim=end_frame=1'}${seen}`,
        `${done}${seen}alphamerge${moves ? '=shortest=1' : ''}${top}`,
      ],
    };
  };
  const now = areas.map((a) => (a.path ? { ...a, path: meanwhile(a.path, from, n) } : a));
  return rowsOf(now).map((row, r) => {
    const parts = row.map(one);
    const under = (i) => `[${tag}r${r}b${i}]`;
    return [
      `format=${fine ? 'gbrp' : 'yuv420p'},split=${parts.length + 1}${under(0)}${parts.map((q) => q.copy).join('')}`,
      ...parts.flatMap((q) => q.lines),
      ...parts.map((q, i) => `${under(i)}${q.top}overlay=x='${q.left}':y='${q.up}':format=${fine ? 'gbrp' : 'yuv420'}${i + 1 < parts.length ? under(i + 1) : ''}`),
    ].join(';');
  }).join(',');
}

// The same on a picture with see-through parts. These are put aside meanwhile, so they stay as they are.
export function drawAreasClear(areas, size) {
  const [whole, seen, solid, done] = ['w', 's', 'o', 'd'].map((x) => `[${size.tag}${x}]`);
  return `format=gbrap,split${whole}${solid};${whole}alphaextract${seen};${solid}${drawAreas(areas, { ...size, fine: true })}${done};${done}${seen}alphamerge`;
}
