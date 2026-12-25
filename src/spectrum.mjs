// Takes a sound apart into its frequencies: as a picture for who cannot hear it, and to find a hum and the places
// where it was recorded too loud. Files are 48 kHz, 16-bit, stereo, after "skip" bytes of something else.
import { closeSync, fstatSync, openSync, readSync } from 'node:fs';
import { FRAME_BYTES, RATE, samplesOf } from './audio.mjs';
import { fft, SIZE } from './denoise.mjs';

export const [LOW, HIGH] = [60, 12000];
// How far down from the top of a picture so many hertz are.
export const heightOf = (hz, H) => Math.round(H * (1 - Math.log(hz / LOW) / Math.log(HIGH / LOW)));

const hann = (n) => Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / n));
const db = (x) => 10 * Math.log10(x + 1e-12);
const quantile = (list, q) => [...list].sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(q * list.length))];

function reading(file, work) {
  const fd = openSync(file, 'r');
  try { return work(fd); } finally { closeSync(fd); }
}
// Reads n frames of a file from any one on. Before its beginning and after its end there is silence.
function reader(fd, skip) {
  const total = Math.floor((fstatSync(fd).size - skip) / FRAME_BYTES);
  let buf = Buffer.alloc(0);
  return {
    total,
    read(first, n) {
      if (buf.length < n * FRAME_BYTES) buf = Buffer.alloc(n * FRAME_BYTES);
      const [from, to] = [Math.max(0, first), Math.min(total, first + n)];
      const s = samplesOf(buf, n * FRAME_BYTES);
      if (from > first || to < first + n) s.fill(0);
      if (to > from) readSync(fd, buf, (from - first) * FRAME_BYTES, (to - from) * FRAME_BYTES, skip + from * FRAME_BYTES);
      return s;
    },
  };
}

// The left side goes into a transform as one part of a complex number and the right one as the other: one does both,
// and two sides that are each other's opposite do not cancel out. The power of both in a frequency is what lies at k
// and at as far from the end. 1 is a tone on both sides that is as loud as can be.
const [re, im, evenRe, evenIm, low, high] = Array.from({ length: 6 }, () => new Float64Array(SIZE));

// ---- the picture

const LONG = 2 * SIZE;
const WIDE = hann(LONG);
const [COS, SIN] = [Math.cos, (x) => -Math.sin(x)].map((f) => Float64Array.from({ length: SIZE }, (_, k) => f((2 * Math.PI * k) / LONG)));
// The power of SIZE frequencies, RATE / LONG hertz apart, in LONG frames: every other one by itself, then both together.
function strengths(s, power) {
  for (const odd of [0, 1]) {
    for (let i = 0; i < SIZE; i++) {
      const w = WIDE[2 * i + odd];
      re[i] = s[4 * i + 2 * odd] * w;
      im[i] = s[4 * i + 2 * odd + 1] * w;
    }
    fft(re, im);
    if (!odd) { evenRe.set(re); evenIm.set(im); }
  }
  for (let k = 0; k < SIZE; k++) {
    const [x, y] = [re[k] * COS[k] - im[k] * SIN[k], re[k] * SIN[k] + im[k] * COS[k]];
    low[k] = (evenRe[k] + x) ** 2 + (evenIm[k] + y) ** 2;
    high[k] = (evenRe[k] - x) ** 2 + (evenIm[k] - y) ** 2;
  }
  const one = 4 * (LONG / 4) ** 2 * 32768 ** 2;
  power[0] = low[0] / one;
  for (let k = 1; k < SIZE; k++) power[k] = (low[k] + high[SIZE - k]) / one;
}

// From quiet to loud: black, violet, red, yellow, white.
const SCALE = [[0, 0, 0], [30, 12, 70], [95, 20, 110], [170, 45, 85], [230, 95, 40], [250, 175, 30], [255, 255, 200]];
const SHADES = Uint8Array.from({ length: 256 * 3 }, (_, i) => {
  const at = ((Math.floor(i / 3) / 255) * (SCALE.length - 1));
  const k = Math.min(SCALE.length - 2, Math.floor(at));
  return Math.round(SCALE[k][i % 3] + (SCALE[k + 1][i % 3] - SCALE[k][i % 3]) * (at - k));
});
// So many dB below the loudest are still seen; a sound that is quiet all along is not made to look loud.
const [RANGE, QUIET] = [65, -45];

// A picture W wide and H high, as red, green and blue: time to the right, high ones at the top, loud ones bright.
export const spectrum = (file, { W, H, skip = 0 }) => reading(file, (fd) => {
  const { total, read } = reader(fd, skip);
  const wide = RATE / LONG;
  // The frequencies a row stands for. Low down they lie closer than can be told apart.
  const rows = Array.from({ length: H }, (_, y) => [y + 1, y].map((v) => (LOW * (HIGH / LOW) ** (1 - v / H)) / wide));
  const power = new Float64Array(SIZE);
  const image = new Float32Array(W * H);
  // As many windows as cover a column, but not more than four.
  const each = Math.max(1, Math.min(4, Math.round(total / W / (LONG * 0.75))));
  let top = QUIET;
  for (let x = 0; x < W; x++) {
    const sum = new Float64Array(H);
    for (let i = 0; i < each; i++) {
      strengths(read(Math.round(((x + (i + 0.5) / each) / W) * total - LONG / 2), LONG), power);
      rows.forEach(([lo, hi], y) => {
        if (hi - lo < 1) { const m = (lo + hi) / 2; const k = Math.floor(m); sum[y] += power[k] + (power[k + 1] - power[k]) * (m - k); return; }
        let most = 0;
        for (let k = Math.round(lo); k < Math.max(Math.round(hi), Math.round(lo) + 1); k++) most = Math.max(most, power[k]);
        sum[y] += most;
      });
    }
    for (let y = 0; y < H; y++) { const v = db(sum[y] / each); image[y * W + x] = v; if (v > top) top = v; }
  }
  const out = Buffer.alloc(W * H * 3);
  image.forEach((v, i) => { const s = 3 * Math.round(255 * Math.max(0, Math.min(1, 1 + (v - top) / RANGE))); out[i * 3] = SHADES[s]; out[i * 3 + 1] = SHADES[s + 1]; out[i * 3 + 2] = SHADES[s + 2]; });
  return out;
});

// ---- what hums

// What comes out of the wall hums at 50 or 60 Hz and its multiples, never at anything else, and always equally loud.
// A window of 0.7 seconds tells frequencies 1.5 Hz apart. For that every 16 samples become one, after what is
// too high for it was taken out: it would come back as something low.
const BY = 16;
const SPAN = SIZE * BY;
const SHAPE = hann(SIZE);
const PASS = Float64Array.from({ length: 4 * BY }, (_, i) => { const x = (2 * Math.PI * (i + 0.5)) / (4 * BY); return 0.42 - 0.5 * Math.cos(x) + 0.08 * Math.cos(2 * x); });
const PASSED = PASS.reduce((n, v) => n + v, 0);
const STEP = RATE / BY / SIZE;
const TOP = Math.ceil(330 / STEP);
const LINES = [50, 100, 150, 200, 250, 60, 120, 180, 240, 300];
const PART = SIZE / 4;
const PARTS = hann(PART);
const WAVES = LINES.map((hz) => [Math.cos, Math.sin].map((f) => Float64Array.from({ length: PART }, (_, i) => PARTS[i] * f((2 * Math.PI * hz * i * BY) / RATE))));
const [left, right] = [new Float64Array(SIZE), new Float64Array(SIZE)];
// By how many dB a line changes from one quarter of a look to the others.
function beatOf([cos, sin]) {
  const parts = [0, 1, 2, 3].map((k) => {
    let [a, b, c, d] = [0, 0, 0, 0];
    for (let i = 0, j = k * PART; i < PART; i++, j++) { a += left[j] * cos[i]; b += left[j] * sin[i]; c += right[j] * cos[i]; d += right[j] * sin[i]; }
    return a * a + b * b + c * c + d * d;
  });
  return 10 * Math.log10((Math.max(...parts) + 1) / (Math.min(...parts) + 1));
}
// The lowest frequencies around a moment, in dB, and how much the lines of a hum change in it.
function lows({ read }, middle) {
  const s = read(Math.round(middle * RATE) - SPAN / 2 - 2 * BY, SPAN + 4 * BY);
  for (let i = 0; i < SIZE; i++) {
    let [l, r] = [0, 0];
    for (let j = 0, k = 2 * (i * BY + BY / 2); j < PASS.length; j++, k += 2) { l += PASS[j] * s[k]; r += PASS[j] * s[k + 1]; }
    [left[i], right[i]] = [l, r];
    re[i] = l * SHAPE[i];
    im[i] = r * SHAPE[i];
  }
  fft(re, im);
  const one = 4 * (SIZE / 4) ** 2 * (32768 * PASSED) ** 2;
  return { beats: WAVES.map(beatOf), dbs: Float64Array.from({ length: TOP }, (_, k) => { const m = (SIZE - k) % SIZE; return db((re[k] ** 2 + im[k] ** 2 + re[m] ** 2 + im[m] ** 2) / one); }) };
}

// How many looks at most, and how far it has to stand out from what lies beside it, in dB. What lies further than HEARD
// below the loud parts nobody hears. LASTS: seconds. A short piece is judged by what lies around it.
const [MOST, STANDS, HEARD, LASTS, ENOUGH] = [1200, 10, 45, 2.5, 6];
// What one multiple needs so that it is enough by itself, and what each of two needs: in how many of the looks it stands
// out, how far it may be from what the wall gives, in hertz for each multiple (the notes of music are further away), and
// by how many dB it may change within a look (a drum does by more).
const [ALONE, TOGETHER] = [{ seen: 0.4, off: 0.12, beats: 4 }, { seen: 0.1, off: 0.3, beats: 9 }];

// One multiple in all looks: where it is there without a break, how far it stands out there, and whether that is enough by
// itself. A voice may cover it for a while, but wherever that is silent it has to be heard again.
function lineOf(looks, hz, n, loud) {
  const k = Math.round((hz * n) / STEP);
  const place = LINES.indexOf(hz * n);
  const beside = Array.from({ length: Math.floor(15 / STEP) }, (_, i) => i + 1).filter((i) => i * STEP > 5).flatMap((i) => [k - i, k + i]);
  const own = looks.map(({ dbs }) => Math.max(dbs[k - 1], dbs[k], dbs[k + 1]));
  const out = looks.map(({ dbs }, i) => own[i] - quantile(beside.map((j) => dbs[j]), 0.5));
  const on = out.map((v, i) => v >= STANDS && own[i] >= loud - HEARD);
  if (on.filter(Boolean).length < 3) return [];
  const usual = quantile(own.filter((_, i) => on[i]), 0.25);
  // Its frequency, from the looks in which it is alone: where the top lies between three neighbours.
  const pure = looks.filter((_, i) => on[i] && own[i] < usual + 4);
  const mean = (j) => pure.reduce((v, { dbs }) => v + dbs[j], 0) / pure.length;
  const top = [k - 1, k, k + 1].find((j) => mean(j) >= mean(j - 1) && mean(j) > mean(j + 1));
  if (top === undefined) return [];
  const [p, q, r] = [mean(top - 1), mean(top), mean(top + 1)];
  const off = Math.abs((top + (0.5 * (p - r)) / (p - 2 * q + r)) * STEP - hz * n) / n;
  const beats = quantile(pure.map((l) => l.beats[place]), 0.5);
  const there = own.map((v) => v >= usual - 6).map((v, i, all) => v || (all[i - 1] && all[i + 1]));
  const line = [];
  for (let i = 0, j; i < looks.length; i = j + 1) {
    for (j = i; there[j]; j++);
    const heard = out.slice(i, j).filter((_, m) => on[i + m]);
    const long = looks.slice(i, j).reduce((v, l) => v + l.long, 0);
    if (heard.length < 3 || (long < LASTS && j - i < looks.length)) continue;
    const fits = (need) => heard.length >= need.seen * (j - i) && off <= need.off && beats <= need.beats;
    if (fits(TOGETHER)) for (let m = i; m < j; m++) line[m] = { db: quantile(heard, 0.5), alone: fits(ALONE) };
  }
  return line;
}

// Finds which of the two hums in some parts of files, [{ file, skip, a, b }] in seconds, that were recorded in one go:
// how far it stands out, and for every part from when to when. Null when nothing does. loud: how loud the loud parts are.
export function humOf(parts, { loud = 0 } = {}) {
  const files = new Map();
  const open = ({ file, skip = 0 }) => { if (!files.has(file)) { const fd = openSync(file, 'r'); files.set(file, { fd, ...reader(fd, skip) }); } return files.get(file); };
  try {
    const all = parts.reduce((n, { a, b }) => n + b - a, 0);
    const more = Math.max(0, ENOUGH - all) / parts.length / 2;
    const every = Math.max(SPAN / RATE / 2, (all + 2 * more * parts.length) / MOST);
    const looks = parts.filter((_, i) => i % Math.ceil(parts.length / MOST) === 0).flatMap((part) => {
      const file = open(part);
      const [a, b] = [Math.max(0, part.a - more), Math.min(file.total / RATE, part.b + more)];
      const n = Math.max(1, Math.round((b - a) / every));
      return Array.from({ length: n }, (_, i) => { const at = a + ((i + 0.5) * (b - a)) / n; return { part, at, long: (b - a) / n, ...lows(file, at) }; });
    });
    const found = [50, 60].map((hz) => {
      const lines = [1, 2, 3, 4, 5].map((n) => lineOf(looks, hz, n, loud));
      const hums = looks.map((_, i) => lines.filter((l) => l[i]).length > 1 || lines.some((l) => l[i]?.alone));
      return { hz, many: hums.filter(Boolean).length, db: Math.max(0, ...lines.flatMap((l) => l.filter((_, i) => hums[i]).map((x) => x.db))), hums };
    }).filter(({ many }) => many).sort((x, y) => y.many - x.many || y.db - x.db)[0];
    if (!found) return null;
    const spans = parts.map((part) => looks.filter((l, i) => l.part === part && found.hums[i]).map(({ at, long }) => [Math.max(part.a, at - long / 2), Math.min(part.b, at + long / 2)]).filter(([a, b]) => b > a)
      .reduce((list, [a, b]) => { if (list.length && a - list.at(-1)[1] < 0.01) list.at(-1)[1] = b; else list.push([a, b]); return list; }, []));
    return spans.some((s) => s.length) ? { hz: found.hz, db: found.db, spans } : null;
  } finally { for (const { fd } of files.values()) closeSync(fd); }
}

// ---- what was recorded too loud

// The tops of such waves are cut off, all at one height: each stays near its top far longer than one that turns round
// by itself. FLAT: that part of a top that lies near its very height; of a voice or a song it is 0.5, of a wave that is
// 2 dB too loud 0.8. Coding ripples the tops, and lets a few stick out; so the height is that which one sample in 2000
// goes beyond. A quiet recording was hardly cut off.
const [FLAT, QUIETEST, SAMPLES, GAP, BEYOND] = [0.8, 0.2, 8, 0.3, 1 / 2000];

// From when to when a file has such tops, in seconds. A single one hurts nobody.
export const cutOff = (file, { skip = 0, a = 0, b = Infinity } = {}) => reading(file, (fd) => {
  const { total, read } = reader(fd, skip);
  const [first, end] = [Math.max(0, Math.round(a * RATE)), Math.min(total, Math.round(b * RATE))];
  const heights = new Float64Array(1025);
  for (let at = first; at < end; at += RATE) {
    const s = read(at, Math.min(RATE, end - at));
    for (let i = 0; i < s.length; i++) heights[(s[i] < 0 ? -s[i] : s[i]) >> 5]++;
  }
  let usual = 1024;
  for (let left = 2 * (end - first) * BEYOND; usual > 0 && (left -= heights[usual]) > 0; usual--);
  if (usual < QUIETEST * 1024) return [];
  const [high, edge] = [0.88 * usual * 32, 0.66 * usual * 32];
  const found = [];
  const sides = [[], []];
  const close = (top, at) => {
    const n = top.length;
    if (n < SAMPLES) return;
    let most = 0;
    for (const v of top) if (v > most) most = v;
    if (most < high) return;
    let [near, about] = [0, 0];
    for (const v of top) { if (v >= 0.75 * most) { about++; if (v >= 0.92 * most) near++; } }
    if (about >= SAMPLES && near >= FLAT * about) found.push(at / RATE);
  };
  for (let at = first; at < end; at += RATE) {
    const n = Math.min(RATE, end - at);
    const s = read(at, n);
    for (const side of [0, 1]) {
      let top = sides[side];
      for (let i = side, k = 0; k < n; i += 2, k++) {
        const v = s[i];
        const up = v > 0 ? v : -v;
        if (up < edge) { if (top.length) { close(top, at + k); top = []; } } else top.push(up);
      }
      sides[side] = top;
    }
  }
  const spans = [];
  for (const t of found.sort((x, y) => x - y)) {
    const last = spans.at(-1);
    if (last && t - last.b <= GAP) { last.b = t; last.n++; } else spans.push({ a: t, b: t, n: 1 });
  }
  return spans.filter(({ n }) => n >= 3).map((x) => [Math.max(a, x.a - 0.01), Math.min(b, x.b + 0.01)]);
});
