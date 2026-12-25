// Lays two pictures over each other, to tell whether they show the same view, from about the same place. Very small copies
// tell it quickly but not surely; what is alike there is looked at closely.
import { AT_ONCE, bundles, ffmpeg, pool } from './ff.mjs';
import { proxyFile } from './ingest.mjs';
import { ACROSS, alike, DOWN } from './sight.mjs';

// From here on, of 1, two pictures show the same view when they are laid over each other as well as can be. The
// same place comes to 0.95 and more, another one to 0.61 at most: two lakes at sunset. What is as alike as MAYBE in the
// small copies is worth a closer look.
export const [SAME, MAYBE] = [0.68, 0.4];
// How much of the one picture the other may show, and by how much of itself a window moves on.
const [SIZES, STEP] = [[1, 0.85, 0.72, 0.6], 0.1];

// ---- a picture

// Pictures are kept in Y, U and V, small, as sums from the upper left corner on, so that the mean of any part of them is
// quickly told. The planes are what they are made of. This and the next ones are written out plainly: they run a great
// many times.
function summed(W, H, planes) {
  const parts = planes.map((plane) => {
    const sums = new Uint32Array((W + 1) * (H + 1));
    for (let y = 0, i = 0; y < H; y++) {
      for (let x = 0, row = 0, to = (y + 1) * (W + 1) + 1; x < W; x++, i++, to++) { row += plane[i]; sums[to] = sums[to - W - 1] + row; }
    }
    return sums;
  });
  return { W, H, parts };
}

// The pictures of many wishes, each { id, meta, sec }: the frame of the source that is seen "sec" seconds after its start, or a photo.
export async function picturesOf(p, wishes) {
  const seen = [];
  const jobs = [...Map.groupBy(wishes.keys(), (i) => wishes[i].id).values()].flatMap((of) => bundles(of, AT_ONCE));
  await pool(4, jobs.map((some) => async () => {
    const { id, meta: { kind, fps, frames, proxy: { w, h } } } = wishes[some[0]];
    const k = Math.min(1, Math.sqrt((320 * 270) / (w * h)));
    const [W, H] = [w, h].map((v) => Math.max(16, Math.round(v * k)));
    const place = (sec) => (kind === 'image' ? [] : ['-noaccurate_seek', '-ss', ((Math.min(frames - 1, Math.floor(sec * fps + 1e-6)) + 0.25) / fps).toFixed(6)]);
    const { stdout } = await ffmpeg([
      ...some.flatMap((i) => ['-threads', '1', ...place(wishes[i].sec), '-i', proxyFile(p, id)]),
      '-filter_complex', `${some.map((_, i) => `[${i}:v]trim=end_frame=1,scale=${W}:${H}:flags=area:out_color_matrix=bt709:out_range=tv,format=yuv444p[p${i}]`).join(';')};${some.map((_, i) => `[p${i}]`).join('')}${some.length > 1 ? `vstack=${some.length}` : 'null'}`,
      '-frames:v', '1', '-f', 'rawvideo', '-',
    ], { cwd: p.cache, what: 'reading the pictures' });
    // First Y of all of them, one above the other, then U and V.
    some.forEach((i, n) => { seen[i] = summed(W, H, [0, 1, 2].map((c) => { const from = (c * some.length + n) * W * H; return stdout.subarray(from, from + W * H); })); });
  }));
  return seen;
}
// The same, coarse, from the small copy of a moment of this shape, w to h; for that nothing has to be read.
export function roughly(print, shape) {
  const [W, H] = [ACROSS * 4, Math.max(DOWN, Math.round((ACROSS * 4) / shape))];
  return summed(W, H, [0, 1, 2].map((c) => Uint8Array.from({ length: W * H }, (_, i) => print[(Math.floor((Math.floor(i / W) * DOWN) / H) * ACROSS + ((i % W) >> 2)) * 3 + c])));
}

// A part of it as a small copy of so many places, like those of the moments.
function copyOf({ W, parts: [Y, U, V] }, [x, y, w, h], cols = ACROSS, rows = DOWN) {
  const out = new Uint8Array(cols * rows * 3);
  const xs = new Int32Array(cols + 1);
  for (let c = 0; c <= cols; c++) xs[c] = Math.round(x + (c * w) / cols);
  let low = Math.round(y);
  for (let r = 0, i = 0; r < rows; r++) {
    const high = low;
    low = Math.round(y + ((r + 1) * h) / rows);
    const [a, b] = [high * (W + 1), low * (W + 1)];
    for (let c = 0; c < cols; c++) {
      const [left, right] = [xs[c], xs[c + 1]];
      const n = Math.max(1, (right - left) * (low - high));
      out[i++] = Math.round((Y[b + right] - Y[a + right] - Y[b + left] + Y[a + left]) / n);
      out[i++] = Math.round((U[b + right] - U[a + right] - U[b + left] + U[a + left]) / n);
      out[i++] = Math.round((V[b + right] - V[a + right] - V[b + left] + V[a + left]) / n);
    }
  }
  return out;
}
const brightness = (copy) => { let sum = 0; for (let i = 0; i < copy.length; i += 3) sum += copy[i]; return (3 * sum) / copy.length; };
// Whether there is anything in a copy that could be told from something else: a bar or a clear sky lies everywhere.
export function tells(copy) {
  let [n, s, q] = [0, 0, 0];
  for (let i = 0; i < copy.length; i += 3) { n++; s += copy[i]; q += copy[i] ** 2; }
  return q / n - (s / n) ** 2 > 60;
}

// ---- quickly
//
// A way to lay a moment over a picture: "copy" is the part of the picture that lies on so many places of the moment (cols, rows),
// from x, y on; on(T, Q) tells how it is done with the pictures themselves, as closely() takes it.

const steps = (room, size) => { const n = Math.ceil(room / (STEP * size) - 1e-6); return n > 0 ? Array.from({ length: n + 1 }, (_, i) => (i * room) / n) : [0]; };

// All ways to lay a picture and a moment of this shape, w to h, over each other: a part of the picture on the whole
// moment, or the whole picture on a part of the moment.
export function waysFor(sums, shape) {
  const { W, H } = sums;
  const [bw, bh] = W / H > shape ? [H * shape, H] : [W, W / shape];
  const ways = [];
  for (const size of SIZES) {
    const [w, h] = [bw * size, bh * size];
    for (const y of steps(H - h, h)) for (const x of steps(W - w, w)) ways.push({ size, copy: copyOf(sums, [x, y, w, h]), cols: ACROSS, rows: DOWN, x: 0, y: 0, on: (T) => [w / T.W, x, y] });
  }
  const own = W / H / shape;
  for (const size of SIZES) {
    const [cols, rows] = [Math.round(ACROSS * size * Math.min(1, own)), Math.round(DOWN * size * Math.min(1, 1 / own))];
    if ((cols === ACROSS && rows === DOWN) || cols < 5 || rows < 3) continue;
    const copy = copyOf(sums, [0, 0, W, H], cols, rows);
    for (let y = 0; y <= DOWN - rows; y++) for (let x = 0; x <= ACROSS - cols; x++) ways.push({ size, copy, cols, rows, x, y, on: (T) => { const k = (W * ACROSS) / (cols * T.W); return [k, (-k * x * T.W) / ACROSS, (-k * y * T.H) / DOWN]; } });
  }
  const telling = ways.filter((way) => tells(way.copy));
  return telling.length ? telling : ways.slice(0, 1);
}

// The ways to lay a moment of this shape over a picture that was taken with the same lens from about the same place: right
// on it, or up to three places beside it and two above or below.
export function besides(sums, shape) {
  const { W, H } = sums;
  const long = Math.max(W, H);
  const [w, h] = [Math.min(long, long * shape) / ACROSS, Math.min(long, long / shape) / DOWN];
  const ways = [];
  for (let sy = -2; sy <= 2; sy++) for (let sx = -3; sx <= 3; sx++) {
    const [x0, y0] = [(W - w * ACROSS) / 2 + sx * w, (H - h * DOWN) / 2 + sy * h];
    // The places of the moment that lie on the picture.
    const [x, y] = [Math.max(0, Math.ceil(-x0 / w - 0.01)), Math.max(0, Math.ceil(-y0 / h - 0.01))];
    const [cols, rows] = [Math.min(ACROSS, Math.floor((W - x0) / w + 0.01)) - x, Math.min(DOWN, Math.floor((H - y0) / h + 0.01)) - y];
    if (cols < 5 || rows < 4) continue;
    const copy = copyOf(sums, [Math.max(0, x0 + x * w), Math.max(0, y0 + y * h), cols * w, rows * h], cols, rows);
    if (tells(copy)) ways.push({ size: (cols * rows) / (ACROSS * DOWN), copy, cols, rows, x, y, on: (T, Q) => [(w * ACROSS) / T.W, x0, y0].map((v) => (v * Q.W) / W) });
  }
  return ways;
}

// How alike a moment is to the picture, laid over it in this way. What shows less has to fit better.
export const likeness = ({ copy, cols, x, y, size }, print) => alike(copy, print, cols, y * ACROSS + x, ACROSS) * (0.9 + 0.1 * size);

// ---- closely

// How well two pictures fit when the point x, y of the second lies on k * x + dx, k * y + dy of the first, as far as
// both of them reach.
const [FINE_X, FINE_Y] = [32, 18];
function fits(Q, T, [k, dx, dy]) {
  const [x0, y0, x1, y1] = [Math.max(0, -dx / k), Math.max(0, -dy / k), Math.min(T.W, (Q.W - dx) / k), Math.min(T.H, (Q.H - dy) / k)];
  const [w, h] = [x1 - x0, y1 - y0];
  if (w < 24 || h < 16) return 0;
  // Of the one that shows less, most has to be there.
  const share = (w * h) / Math.min(T.W * T.H, (Q.W * Q.H) / k ** 2);
  if (share < 0.5) return 0;
  const [a, b] = [copyOf(Q, [k * x0 + dx, k * y0 + dy, k * w, k * h], FINE_X, FINE_Y), copyOf(T, [x0, y0, w, h], FINE_X, FINE_Y)];
  const [there, wanted] = [tells(b), tells(a)];
  if (wanted && !there) return 0;
  // Where there is nothing but one colour, all that can be told apart is how bright it is.
  const apart = wanted || there ? 0 : Math.abs(brightness(a) - brightness(b));
  return alike(a, b, FINE_X) * (0.8 + 0.2 * Math.min(1, share)) * Math.max(0, 1 - apart / 80);
}

// The best fit near a way: a little larger or smaller, a little beside.
export function closely(Q, T, way) {
  let [best, like] = [way.on(T, Q), 0];
  like = fits(Q, T, best);
  // Around the middle, so that the size and the place can be tried one by one.
  const moved = ([k, dx, dy], z, sx, sy) => { const [mx, my] = [T.W / 2, T.H / 2]; return [k * z, dx + k * mx * (1 - z) + sx, dy + k * my * (1 - z) + sy]; };
  for (const [much, far, n] of [[0.07, 1 / 3, 3], [0.035, 1 / 6, 1], [0.02, 1 / 12, 1], [0.01, 1 / 24, 1]]) {
    const [from, cell] = [best, (best[0] * T.W * far) / ACROSS];
    for (const z of n > 1 ? [-2, -1, 0, 1, 2] : [-1, 0, 1]) for (let sy = -n; sy <= n; sy++) for (let sx = -n; sx <= n; sx++) {
      const next = moved(from, 1 + z * much, sx * cell, sy * cell);
      const v = fits(Q, T, next);
      if (v > like) [best, like] = [next, v];
    }
  }
  return like;
}
