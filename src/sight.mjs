// What there is to see in a source, measured once and kept: for every quarter of a second how bright it is and
// how bright its brightest places are, how sharp, how much the camera trembles, how much moves, and a very small copy of the picture to compare others
// with. It is about the source as it was filmed, and of a photo as it was edited.
import { readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { readJsonFile, settle } from './cache.mjs';
import { UserError } from './errors.mjs';
import { readFrames } from './ff.mjs';
import { ensureSource, proxyFile } from './ingest.mjs';

// Raise the version when anything is measured in another way.
const VERSION = 3;
const EVERY = 0.25;
// The measures of a moment, in the order they are kept in. After them comes its small copy: the brightness and
// two numbers for the colour of so many places.
const KEYS = ['light', 'high', 'black', 'burnt', 'focus', 'dx', 'dy', 'grow', 'shake', 'change'];
export const [ACROSS, DOWN] = [16, 9];
const PRINT = ACROSS * DOWN * 3;

// ---- one picture

// How sharp it is, from 0 to 1, whatever it shows: how steep its edges are for their height. The best of them
// count, because behind what is in focus much may be soft; and the direction in which it is worse, because a
// picture that moved is soft in one only. NaN: there are no edges to tell it by.
const [LEAST, HALF] = [24, 4];
function steep(y, w, h, d) {
  const hist = new Uint32Array(101);
  // Every fourth line tells as much as all of them.
  const every = Math.min(w, h) >= 270 ? 4 : 1;
  const [down, right] = d === 1 ? [every, 1] : [1, every];
  let n = 0;
  for (let r = HALF; r < h - HALF; r += down) {
    for (let i = r * w + HALF, end = (r + 1) * w - HALF; i < end; i += right) {
      const v = y[i];
      const g = Math.abs(y[i + d] - y[i - d]);
      // Only the steepest place of an edge.
      if (g < LEAST / HALF || g < Math.abs(y[i + 2 * d] - v) || g < Math.abs(v - y[i - 2 * d])) continue;
      let [lo, hi] = [v, v];
      for (let k = i - HALF * d, last = i + HALF * d; k <= last; k += d) { const u = y[k]; if (u < lo) lo = u; else if (u > hi) hi = u; }
      if (hi - lo < LEAST) continue;
      hist[Math.round((100 * g) / (hi - lo))]++;
      n++;
    }
  }
  if (n * every < (w * h) / 2000) return NaN;
  let rest = 0.9 * n;
  return hist.findIndex((x) => (rest -= x) <= 0) / 100;
}
function focusOf(y, w, h) {
  const [a, b] = [steep(y, w, h, 1), steep(y, w, h, w)];
  return Number.isNaN(a) ? b : Number.isNaN(b) ? a : Math.min(a, b);
}

// A picture in Y, U and V. Some of its points are enough for what is not about sharpness.
function lookAt(yuv, w, h) {
  const print = new Uint8Array(PRINT);
  const cells = (from, cw, ch, part, skip) => {
    const [total, count] = [new Uint32Array(ACROSS * DOWN), new Uint32Array(ACROSS * DOWN)];
    const cell = Uint8Array.from({ length: cw }, (_, x) => Math.floor((x * ACROSS) / cw));
    for (let y = skip >> 1; y < ch; y += skip) {
      const [row, o] = [Math.floor((y * DOWN) / ch) * ACROSS, from + y * cw];
      for (let x = 0; x < cw; x += 2) { const c = row + cell[x]; total[c] += yuv[o + x]; count[c]++; }
    }
    for (let c = 0; c < total.length; c++) print[c * 3 + part] = Math.round(total[c] / Math.max(1, count[c]));
  };
  const [cw, ch] = [w >> 1, h >> 1];
  // Small pictures have no lines to spare.
  const skip = h >= 270 ? 4 : 1;
  cells(0, w, h, 0, skip);
  cells(w * h, cw, ch, 1, Math.ceil(skip / 2));
  cells(w * h + cw * ch, cw, ch, 2, Math.ceil(skip / 2));
  const hist = new Uint32Array(256);
  for (let y = skip >> 1; y < h; y += skip) for (let i = y * w, end = i + w; i < end; i += 2) hist[yuv[i]]++;
  const share = (a, b) => hist.subarray(a, b).reduce((s, x) => s + x, 0) / n;
  const n = hist.reduce((s, x) => s + x, 0);
  const lit = (v) => Math.max(0, Math.min(1, (v - 16) / 219));
  let above = 0.01 * n;
  return {
    light: lit(hist.reduce((s, x, v) => s + x * v, 0) / n), high: lit(255 - hist.toReversed().findIndex((x) => (above -= x) <= 0)),
    black: share(0, 24), burnt: share(231, 256), focus: focusOf(yuv, w, h), print,
  };
}

// So dark a place is black, or almost.
const DIM = 20;

// From 0 to 1: how much two small copies, "cols" places wide, show the same thing. How bright they are and how strong does
// not count, nor do the black bars beside a picture that does not fill its frame. The second may be a part of a wider one:
// the place "from" of that and what lies right of it and below, "wide" places in a row.
export function alike(a, b, cols = ACROSS, from = 0, wide = cols) {
  const rows = a.length / 3 / cols;
  const lit = (r, c) => a[(r * cols + c) * 3] >= DIM || b[(from + r * wide + c) * 3] >= DIM;
  const isColumn = (c) => { for (let r = 0; r < rows; r++) if (lit(r, c)) return false; return true; };
  const isRow = (r) => { for (let c = 0; c < cols; c++) if (lit(r, c)) return false; return true; };
  let [left, right, top, bottom] = [0, cols, 0, rows];
  while (left < right && isColumn(left)) left++;
  if (left === right) return 1;
  while (isColumn(right - 1)) right--;
  while (isRow(top)) top++;
  while (isRow(bottom - 1)) bottom--;
  // The places next to a bar are half bar themselves.
  if (right - left > 3) { if (left > 0) left++; if (right < cols) right--; }
  if (bottom - top > 3) { if (top > 0) top++; if (bottom < rows) bottom--; }
  let [x, y, xy, xx, yy, far] = [0, 0, 0, 0, 0, 0];
  // Written out plainly: of a long film thousands are compared.
  for (let r = top; r < bottom; r++) for (let i = (r * cols + left) * 3, k = (from + r * wide + left) * 3, end = (r * cols + right) * 3; i < end; i += 3, k += 3) {
    const u = a[i];
    const v = b[k];
    x += u; y += v; xy += u * v; xx += u * u; yy += v * v;
    far += Math.abs(a[i + 1] - b[k + 1]) + Math.abs(a[i + 2] - b[k + 2]);
  }
  const n = (right - left) * (bottom - top);
  // Two flat pictures are as alike as their colours are.
  const flat = 4 * n;
  const like = (flat + xy - (x * y) / n) / Math.sqrt((flat + xx - (x * x) / n) * (flat + yy - (y * y) / n));
  return Math.max(0, like) * Math.max(0, 1 - far / (2 * n) / 40);
}

// ---- the way of the camera

// Solves a few equations, each a row with what it comes to at its end.
function solved(m) {
  const n = m.length;
  for (let c = 0; c < n; c++) for (let r = 0; r < n; r++) if (r !== c) { const k = m[r][c] / m[c][c]; for (let j = c; j <= n; j++) m[r][j] -= k * m[c][j]; }
  return m.map((row, r) => row[n] / row[r]);
}

// How far one look at the picture may be from the next, in points of the small grey copy.
const REACH = 14;

// Tells how the camera moved from the copy before to this one: how far the middle of the picture went across and
// down, how much everything grew, and how far it was turned. The copy is cut into tiles, and what the largest
// number of them agree on is what the camera did; the others show things that move by themselves.
function walker(w, h) {
  const [tx, ty] = w >= h ? [4, 3] : [3, 4];
  const [tw, th] = [Math.floor(w / tx), Math.floor(h / ty)];
  const tiles = Array.from({ length: tx * ty }, (_, i) => (Math.floor(i / tx) * th) * w + (i % tx) * tw);
  // Where their middles are, from the middle of the picture.
  const middles = tiles.map((_, i) => [((i % tx) + 0.5) * tw - w / 2, (Math.floor(i / tx) + 0.5) * th - h / 2]);
  // Each tile as the means of its columns and of its rows.
  const linesOf = (g) => tiles.map((from) => {
    const [cols, rows] = [new Float32Array(tw), new Float32Array(th)];
    for (let r = 0; r < th; r++) for (let c = 0, i = from + r * w; c < tw; c++, i++) { cols[c] += g[i] / th; rows[r] += g[i] / tw; }
    return [cols, rows];
  });
  // The shift at which two lines fit best, to a fraction of a point. NaN: they do not fit; null: there is nothing
  // in them to hold on to.
  function shift(a, b) {
    const n = a.length;
    let slope = 0;
    for (let i = 1; i < n; i++) slope += Math.abs(a[i] - a[i - 1]);
    if (slope < 0.6 * (n - 1)) return null;
    const reach = Math.min(REACH, Math.floor(n / 3));
    const costs = [];
    for (let d = -reach; d <= reach; d++) {
      const [from, to] = [Math.max(0, -d), Math.min(n, n - d)];
      let [m, s] = [0, 0];
      for (let i = from; i < to; i++) m += b[i + d] - a[i];
      m /= to - from; // it may have got lighter
      for (let i = from; i < to; i++) s += Math.abs(b[i + d] - a[i] - m);
      costs.push(s / (to - from));
    }
    const at = costs.reduce((best, c, k) => (c < costs[best] ? k : best), 0);
    const usual = costs.reduce((s, c) => s + c, 0) / costs.length;
    if (at === 0 || at === 2 * reach || costs[at] > 0.6 * usual) return NaN;
    const [l, r] = [costs[at - 1], costs[at + 1]];
    return at - reach + (l === r ? 0 : (l - r) / (2 * (Math.max(l, r) - costs[at])));
  }
  // Two numbers of each tile, how far it went across and down, each as a factor for the four that are looked for.
  const rows = middles.map(([x, y]) => [[1, 0, x, -y], [0, 1, y, x]]);
  const miss = (move, [i, a, v]) => { const f = rows[i][a]; return Math.abs(f[0] * move[0] + f[1] * move[1] + f[2] * move[2] + f[3] * move[3] - v); };
  const [NEAR, FEW] = [0.6, 0.4];
  function agreed(across, down) {
    const told = [across, down].flatMap((list, a) => list.flatMap((v, i) => (v === null ? [] : [[i, a, v]])));
    if (!told.length) return [0, 0, 0, 0];
    const sure = told.filter(([, , v]) => !Number.isNaN(v));
    const support = (move) => sure.reduce((s, t) => s + Math.max(0, 1 - miss(move, t) / NEAR), 0);
    let [best, most] = [null, 0];
    const attempt = (move, less) => { const s = support(move) - less; if (s > most) [best, most] = [move, s]; };
    const whole = middles.map((_, i) => i).filter((i) => across[i] !== null && down[i] !== null && !Number.isNaN(across[i] + down[i]));
    const mean = (list) => list.reduce((s, v) => s + v, 0) / list.length;
    attempt([0, 1].map((a) => { const l = sure.filter((t) => t[1] === a); return l.length ? mean(l.map((t) => t[2])) : 0; }).concat(0, 0), 0);
    for (const i of whole) attempt([across[i], down[i], 0, 0], 0);
    // Growing and turning, as two of them would have it.
    for (const i of whole) for (const j of whole) {
      if (j <= i) continue;
      const [x, y] = [middles[j][0] - middles[i][0], middles[j][1] - middles[i][1]];
      const [u, v] = [across[j] - across[i], down[j] - down[i]];
      const [grow, turn] = [(u * x + v * y) / (x * x + y * y), (v * x - u * y) / (x * x + y * y)];
      attempt([across[i] - grow * middles[i][0] + turn * middles[i][1], down[i] - turn * middles[i][0] - grow * middles[i][1], grow, turn], 1);
    }
    if (!best) return null;
    // All who agree have a say in how far it was exactly.
    for (let again = 0; again < 3; again++) best = fit(sure.filter((t) => miss(best, t) < NEAR)) ?? best;
    return sure.filter((t) => miss(best, t) < NEAR).length < FEW * told.length ? null : best;
  }
  // The move that comes closest to all of them. Growing and turning need more than a hint.
  function fit(list) {
    if (!list.length) return null;
    const m = Array.from({ length: 4 }, (_, r) => Array.from({ length: 5 }, (_, c) => (r === c ? (r < 2 ? 1e-6 : 100) : 0)));
    for (const [i, a, v] of list) { const f = rows[i][a]; for (let r = 0; r < 4; r++) { for (let c = 0; c < 4; c++) m[r][c] += f[r] * f[c]; m[r][4] += f[r] * v; } }
    return solved(m);
  }
  let last = null;
  return (g) => {
    const [before, now] = [last, linesOf(g)];
    last = now;
    return before && agreed(...[0, 1].map((k) => now.map((l, i) => shift(before[i][k], l[k]))));
  };
}

// The share of a picture that shows something else than an earlier one, apart from how the camera moved between
// them: places where nothing nearby looked like that before. Thin lines do not count; they are the edges of
// things that were shifted by less than a point.
function changed(old, now, w, h, [sx, sy, grow, turn]) {
  const light = now.reduce((s, v, i) => s + v - old[i], 0) / now.length;
  const [cols, rows] = [w >> 1, h >> 1];
  const count = (ix, iy) => {
    const mask = new Uint8Array(cols * rows);
    let [k, s] = [0, 0];
    for (let r = 1; r < rows - 1; r++) for (let c = 1; c < cols - 1; c++) {
      const [x, y] = [2 * c - w / 2, 2 * r - h / 2];
      const [u, v] = [Math.round(2 * c + sx + ix + grow * x - turn * y), Math.round(2 * r + sy + iy + turn * x + grow * y)];
      if (u < 0 || v < 0 || u >= w || v >= h) continue;
      const lit = now[v * w + u] - light;
      let [lo, hi] = [255, 0];
      for (let row = (2 * r - 1) * w; row <= (2 * r + 1) * w; row += w) for (let i = row + 2 * c - 1, end = i + 2; i <= end; i++) { const o = old[i]; if (o < lo) lo = o; if (o > hi) hi = o; }
      k++;
      if (lit < lo - 8 || lit > hi + 8) mask[r * cols + c] = 1;
    }
    for (let i = cols; i < mask.length - cols; i++) if (mask[i] && mask[i - 1] + mask[i + 1] + mask[i - cols - 1] + mask[i - cols] + mask[i - cols + 1] + mask[i + cols - 1] + mask[i + cols] + mask[i + cols + 1] > 3) s++;
    return k ? s / k : 1;
  };
  const plain = count(0, 0);
  return plain < 0.002 ? plain : Math.min(plain, count(-1, 0), count(1, 0), count(0, -1), count(0, 1));
}

// How far a way is, at each of its steps, from the calm curve through half a second before and after. A curve,
// because a camera that is turned on purpose begins and ends softly.
export function tremble(path, half) {
  return path.map((v, i) => {
    const m = [[1e-9, 0, 0, 0], [0, 1e-9, 0, 0], [0, 0, 1e-9, 0]];
    for (let j = Math.max(0, i - half); j <= Math.min(path.length - 1, i + half); j++) {
      const [d, weight] = [(j - i) / half, 1 - Math.abs(j - i) / (half + 1)];
      const f = [1, d, d * d];
      for (let r = 0; r < 3; r++) { for (let c = 0; c < 3; c++) m[r][c] += weight * f[r] * f[c]; m[r][3] += weight * f[r] * path[j]; }
    }
    return v - solved(m)[0];
  });
}

// Looks a second that tell of the camera; a hand trembles up to six times a second. Fewer of them than SOME in a row
// tell nothing of that. A camera that goes FAST, in percent of the longer side from one look to the next, may well
// have gone so far at the next that nothing is found again.
const [LOOKS, SOME, FAST] = [12, 5, 3];

// What the camera did and what moved in each of these moments, which are those from number "first" on.
async function wayOf({ cwd, file, meta: { fps, frames, scenes, proxy }, first }, moments, tell) {
  const by = Math.max(1, Math.floor(fps / LOOKS));
  const rate = fps / by;
  const k = Math.sqrt((160 * 90) / (proxy.w * proxy.h));
  const [w, h] = [proxy.w, proxy.h].map((v) => Math.max(12, Math.round(v * k)));
  const end = first + moments.length;
  // What frames before and after tell belongs to the last of all moments, too.
  const momentOf = (i) => { const m = Math.floor(i / rate / EVERY + 1e-6); return m >= end && frames - i * by < 2 * fps * EVERY ? end - 1 : m; };
  // The first look at every scene.
  const cuts = new Set(scenes.map((t) => Math.ceil(Math.round(t * fps) / by)));
  // A second before and after is looked at as well: every moment is seen together with what is around it.
  const [a, b] = [Math.max(0, Math.floor((first * EVERY - 1) * rate)), Math.ceil((end * EVERY + 1) * rate)];

  const next = walker(w, h);
  const steps = [];
  const change = new Map();
  // The picture a moment began with, and how far the camera has gone since.
  let begun = null;
  let before = null;
  const settleMoment = (g) => { if (begun && g !== begun.g) change.set(begun.m, changed(begun.g, g, w, h, begun.gone)); };
  await readFrames(['-bsf:v', `noise=drop='mod(n,${by})+lt(n,${a * by})+gte(n,${b * by})'`, '-i', file, '-vf', `scale=${w}:${h}:flags=area,format=gray`, '-fps_mode', 'passthrough'], { cwd, size: w * h, what: 'measuring the camera', each: (frame) => {
    const [i, g] = [a + steps.length, Uint8Array.from(frame)];
    const step = next(g);
    const cut = cuts.has(i);
    steps.push(cut ? null : step);
    if (begun && step) begun.gone = begun.gone.map((v, axis) => v + step[axis]);
    if (!begun || cut || momentOf(i) > begun.m) { settleMoment(cut ? before : g); begun = { g, m: momentOf(i), gone: [0, 0, 0, 0] }; }
    before = g;
    tell?.(Math.min(1, steps.length / (b - a)));
  } });
  settleMoment(before);

  const [longer, half] = [Math.max(w, h) / 100, Math.max(2, Math.round(rate / 2))];
  // Where the thread was lost because the camera was swung about, it went on about as fast as before and after that.
  // How much moved by itself in the meantime nobody can tell.
  const isFast = (s) => !!s && Math.hypot(s[0], s[1]) >= FAST * longer;
  const isLost = (i) => i < steps.length && !steps[i] && !cuts.has(a + i);
  for (let i = 1; i < steps.length; i++) {
    if (!isLost(i)) continue;
    let j = i + 1;
    while (isLost(j)) j++;
    const [p, q] = [steps[i - 1], steps[j]];
    if (j - i <= rate / 4 && (isFast(p) || isFast(q))) {
      for (let l = i; l < j; l++) {
        steps[l] = (p ?? q).map((v, axis) => v + (((q ?? p)[axis] - v) * (l - i + 1)) / (j - i + 1));
        // A moment is over at the first look of the next one.
        for (const look of [a + l - 1, a + l]) change.set(momentOf(look), 0);
      }
    }
    i = j;
  }
  moments.forEach((m, k) => { m.change = change.get(first + k) ?? 0; });

  // Every scene has a way of its own, and so has what comes after the thread was lost.
  const most = moments.map(() => 0);
  for (let from = 0; from < steps.length;) {
    let to = from + 1;
    while (to < steps.length && steps[to]) to++;
    // The picture goes to the left when the camera turns to the right. When it grows or is turned, a third of the
    // longer side is what its points move by on the average.
    const way = [[0], [0], [0], [0]];
    for (let i = from + 1; i < to; i++) steps[i].forEach((v, axis) => way[axis].push(way[axis].at(-1) + (axis < 2 ? -v / longer : 33 * v)));
    const off = way.map((path) => tremble(path, half));
    const looks = way[0].map((_, j) => ({ j, m: momentOf(a + from + j), t: (a + from + j + 0.5) / rate }));
    for (let m = Math.max(first, looks[0].m); m <= Math.min(end - 1, looks.at(-1).m); m++) {
      const own = looks.filter((l) => l.m === m);
      if (own.length <= most[m - first]) continue;
      most[m - first] = own.length;
      // Half a second around a moment tells more than the moment itself.
      const near = looks.filter((l) => Math.abs(l.t - (m + 0.5) * EVERY) <= 1.5 * EVERY);
      const gone = way.map((path) => path[own.at(-1).j] - path[Math.max(0, own[0].j - 1)]);
      Object.assign(moments[m - first], {
        dx: gone[0], dy: gone[1], grow: (gone[2] * 100) / 33,
        shake: to - from < SOME ? NaN : Math.sqrt(near.reduce((s, { j }) => s + off.reduce((q, o) => q + o[j] ** 2, 0), 0) / near.length),
      });
    }
    from = to;
  }
}

// The moments from number "first" up to "end" of a source.
async function look({ cwd, file, meta, first, end }, tell) {
  const { w, h } = meta.proxy;
  const [still, quarter] = [meta.kind === 'image' || meta.frames < 2, meta.fps * EVERY];
  const moments = [];
  // The frame in the middle of every quarter of a second; the others are left out before anything is made of them.
  const middle = `(n+${quarter / 2})`;
  const pick = meta.kind !== 'image' && meta.frames > quarter ? ['-bsf:v', `noise=drop='gte(mod(${middle},${quarter}),1)+lt(${middle},${(first + 1) * quarter})+gte(${middle},${(end + 1) * quarter})'`] : [];
  await readFrames([...pick, '-i', file, '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', '-fps_mode', 'passthrough', '-frames:v', String(end - first)], { cwd, size: (w * h * 3) / 2, what: 'measuring the picture', each: (yuv) => {
    moments.push({ ...lookAt(yuv, w, h), dx: 0, dy: 0, grow: 0, shake: 0, change: 0 });
    tell?.((0.6 * moments.length) / (end - first));
  } });
  if (!still) await wayOf({ cwd, file, meta, first }, moments, tell && ((x) => tell(0.6 + 0.4 * x)));
  return moments;
}

if (!isMainThread && workerData?.job === 'sight') {
  try { parentPort.postMessage({ moments: await look(workerData, (done) => parentPort.postMessage({ done })) }); }
  // An error loses its kind on the way.
  catch (e) { parentPort.postMessage({ failed: e.message, known: e instanceof UserError }); }
}

// Moments that are worth another core.
const SHARE = 160;

// All moments of a source. A long one is shared out among several cores.
export async function measure(p, id, meta, { progress, cores } = {}) {
  const n = meta.kind === 'image' ? 1 : Math.max(1, Math.floor(meta.frames / (meta.fps * EVERY) + 1e-6));
  const many = cores ?? Math.max(1, Math.min(4, Math.floor(availableParallelism() / 2), Math.floor(n / SHARE)));
  const job = { cwd: p.cache, file: proxyFile(p, id), meta: { kind: meta.kind, fps: meta.fps, frames: meta.frames, scenes: meta.scenes, proxy: meta.proxy } };
  if (many < 2) return look({ ...job, first: 0, end: n }, progress);
  const edges = Array.from({ length: many + 1 }, (_, i) => Math.round((n * i) / many));
  const done = edges.map(() => 0);
  const workers = [];
  const parts = Promise.all(edges.slice(1).map((end, i) => new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { ...job, job: 'sight', first: edges[i], end } });
    workers.push(worker);
    worker.on('message', ({ moments, failed, known, done: part }) => {
      if (moments) resolve(moments);
      else if (failed !== undefined) reject(known ? new UserError(failed) : new Error(failed));
      else { done[i] = part; progress?.(done.reduce((a, b) => a + b, 0) / many); }
    });
    worker.on('error', reject);
    worker.on('exit', () => reject(new Error('measuring the picture stopped')));
  })));
  try { return (await parts).flat(); } finally { for (const worker of workers) worker.terminate(); }
}

// The measures of a source as lists with a number for each of its n moments, every so many seconds, and
// print(k), the small copy of one. null for a sound. progress is told how much is done, from 0 to 1.
export async function sightOf(p, name, { progress } = {}) {
  const { of, speed = 1 } = p.sources[name];
  const id = of ?? name;
  const meta = await ensureSource(p, id);
  if (!meta.proxy) return null;
  const [facts, data] = ['sight.json', 'sight.bin'].map((f) => p.at('src', id, f));
  const known = readJsonFile(facts);
  let all = null;
  if (known?.version === VERSION && known.sig === meta.sig && known.fps === meta.fps) try { all = readFileSync(data); } catch { /* measured again */ }
  const size = KEYS.length * 4 + PRINT;
  if (!all || all.length !== known.n * size) {
    const moments = await measure(p, id, meta, { progress });
    const n = moments.length;
    all = Buffer.alloc(n * size);
    KEYS.forEach((key, k) => moments.forEach((m, i) => all.writeFloatLE(m[key], (k * n + i) * 4)));
    moments.forEach((m, i) => all.set(m.print, n * KEYS.length * 4 + i * PRINT));
    for (const [file, content] of [[data, all], [facts, JSON.stringify({ version: VERSION, sig: meta.sig, fps: meta.fps, n })]]) {
      const tmp = `${file}.${process.pid}.tmp`;
      writeFileSync(tmp, content);
      settle(tmp, file);
    }
  }
  const n = all.length / size;
  const numbers = new Float32Array(all.buffer.slice(all.byteOffset, all.byteOffset + n * KEYS.length * 4));
  const prints = all.subarray(n * KEYS.length * 4);
  return { every: EVERY / speed, n, ...Object.fromEntries(KEYS.map((key, k) => [key, numbers.subarray(k * n, (k + 1) * n)])), print: (i) => prints.subarray(i * PRINT, (i + 1) * PRINT) };
}
