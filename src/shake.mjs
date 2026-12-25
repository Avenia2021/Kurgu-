// How the camera went from one frame to the next, to a small part of a pixel: across, down, turned and grown.
// Points that stand out are found in one frame and looked for in the next (after Lucas and Kanade, 1981); what
// most of them did is what the camera did. It is measured when it is needed, in blocks, and kept.
//
// A step is [a, b, x, y]: a point goes from (x, y) to (a x - b y + x', b x + a y + y'), counted from the middle of
// the picture. Here x' and y' are shares of its longer side.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { settle } from './cache.mjs';
import { UserError } from './errors.mjs';
import { readFrames } from './ff.mjs';
import { canvasFps, ensureSource, proxyFile, readMeta } from './ingest.mjs';
import { frameAt, NEAR } from './pace.mjs';
import { hash } from './plan.mjs';
import { rateOf } from './project.mjs';

// Raise the version when anything is measured in another way.
const VERSION = 1;
const BLOCK = 120;
const LONGER = 480;

// ---- one frame and the next

// Each picture is looked at in three sizes: a long way is found in the smallest, its last part in the largest.
const LEVELS = 3;
// What is looked for is a square of 15 by 15 points.
const HALF = 7;
const N = (2 * HALF + 1) ** 2;

function smaller({ w, h, g }) {
  const [W, H] = [w >> 1, h >> 1];
  const out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0, i = 2 * y * w, o = y * W; x < W; x++, i += 2, o++) out[o] = (g[i] + g[i + 1] + g[i + w] + g[i + w + 1]) / 4;
  return { w: W, h: H, g: out };
}

// The places with edges in both directions, the best one of every cell of a grid.
function corners({ w, h, g }, [cols, rows]) {
  const [cw, ch, r] = [w / cols, h / rows, 3];
  const best = Array(cols * rows).fill(null);
  for (let y = r + 1; y < h - r - 1; y += 2) for (let x = r + 1; x < w - r - 1; x += 2) {
    let a = 0;
    let b = 0;
    let c = 0;
    for (let j = y - r; j <= y + r; j++) for (let i = j * w + x - r, end = i + 2 * r; i <= end; i++) {
      const dx = g[i + 1] - g[i - 1];
      const dy = g[i + w] - g[i - w];
      a += dx * dx; b += dx * dy; c += dy * dy;
    }
    const strong = (a + c) / 2 - Math.sqrt(((a - c) / 2) ** 2 + b * b);
    const cell = Math.min(rows - 1, Math.floor(y / ch)) * cols + Math.min(cols - 1, Math.floor(x / cw));
    if (strong > (best[cell]?.strong ?? 400)) best[cell] = { strong, x, y };
  }
  return best.filter(Boolean);
}

const [WAS, ACROSS, DOWN, OFF] = Array.from({ length: 4 }, () => new Float32Array(N));
// How far the square around (px, py) of one picture lies from there in the next one, beginning with a guess, and how
// unlike the two are; null if it is lost.
function sought({ w, h, g: from }, { g: to }, px, py, [u, v], turns, fine) {
  const outside = (x, y) => x < HALF + 1 || y < HALF + 1 || x > w - HALF - 3 || y > h - HALF - 3;
  if (outside(px, py)) return null;
  // Between the pixels: from the four around it.
  const place = (x, y) => { const [i, j] = [Math.floor(x), Math.floor(y)]; const [p, q] = [x - i, y - j]; return [j * w + i, (1 - p) * (1 - q), p * (1 - q), (1 - p) * q, p * q]; };
  const [o, k1, k2, k3, k4] = place(px, py);
  const at = (i) => from[i] * k1 + from[i + 1] * k2 + from[i + w] * k3 + from[i + w + 1] * k4;
  let [a, b, c] = [0, 0, 0];
  for (let j = -HALF, n = 0; j <= HALF; j++) for (let i = o + j * w - HALF, end = i + 2 * HALF; i <= end; i++, n++) {
    WAS[n] = at(i);
    const dx = (at(i + 1) - at(i - 1)) / 2;
    const dy = (at(i + w) - at(i - w)) / 2;
    ACROSS[n] = dx; DOWN[n] = dy;
    a += dx * dx; b += dx * dy; c += dy * dy;
  }
  const det = a * c - b * b;
  if (a + c < N * 0.2 || det < 2.5e-4 * (a + c) ** 2) return null;
  let unlike = 0;
  for (let turn = 0; turn < turns; turn++) {
    if (outside(px + u, py + v)) return null;
    const [s, m1, m2, m3, m4] = place(px + u, py + v);
    // It may have got lighter or darker.
    let mean = 0;
    for (let j = -HALF, n = 0; j <= HALF; j++) for (let i = s + j * w - HALF, end = i + 2 * HALF; i <= end; i++, n++) { const d = to[i] * m1 + to[i + 1] * m2 + to[i + w] * m3 + to[i + w + 1] * m4 - WAS[n]; OFF[n] = d; mean += d; }
    mean /= N;
    let [p, q] = [0, 0];
    unlike = 0;
    for (let n = 0; n < N; n++) { const d = OFF[n] - mean; p += d * ACROSS[n]; q += d * DOWN[n]; unlike += Math.abs(d); }
    const [du, dv] = [(c * p - b * q) / det, (a * q - b * p) / det];
    u -= du;
    v -= dv;
    if (Math.abs(du) + Math.abs(dv) < fine) break;
  }
  return [u, v, unlike / N];
}

// The step that leads each point (x, y) of a list to where it is now (u, v), as nearly as that can be.
function fit(list, weigh = () => 1) {
  let [all, mx, my, mu, mv] = [0, 0, 0, 0, 0];
  for (const p of list) { const k = weigh(p); all += k; mx += k * p[0]; my += k * p[1]; mu += k * p[2]; mv += k * p[3]; }
  mx /= all; my /= all; mu /= all; mv /= all;
  let [along, beside, size] = [0, 0, 0];
  for (const p of list) {
    const k = weigh(p);
    const [x, y, u, v] = [p[0] - mx, p[1] - my, p[2] - mu, p[3] - mv];
    along += k * (x * u + y * v); beside += k * (x * v - y * u); size += k * (x * x + y * y);
  }
  const [a, b] = size > 1e-9 ? [along / size, beside / size] : [1, 0];
  return [a, b, mu - a * mx + b * my, mv - b * mx - a * my];
}
const miss = ([a, b, tx, ty], [x, y, u, v]) => Math.hypot(a * x - b * y + tx - u, b * x + a * y + ty - v);

// The step that most of them agree on; null if there is none. Those that are off by more than a little move by themselves.
const [NEARLY, FEW, ENOUGH] = [0.6, 0.3, 10];
function agreed(list) {
  if (list.length < ENOUGH) return null;
  let [best, most] = [null, 0];
  const attempt = (step) => {
    if (Math.abs(step[0] - 1) > 0.2 || Math.abs(step[1]) > 0.2) return;
    let s = 0;
    for (const p of list) { const d = miss(step, p) / NEARLY; if (d < 1) s += 1 - d * d; }
    if (s > most) [best, most] = [step, s];
  };
  // Pairs that lie well apart, drawn by lot, but the same ones every time.
  let lot = 7;
  const draw = () => { lot = (lot * 48271) % 2147483647; return list[lot % list.length]; };
  for (let k = 0; k < 120; k++) { const [p, q] = [draw(), draw()]; if (Math.hypot(p[0] - q[0], p[1] - q[1]) > 40) attempt(fit([p, q])); }
  for (let k = 0; k < list.length; k += 3) attempt([1, 0, list[k][2] - list[k][0], list[k][3] - list[k][1]]);
  // All who agree have a say in how far it was exactly.
  for (let again = 0; best && again < 4; again++) {
    const now = best;
    const near = list.filter((p) => miss(now, p) < NEARLY);
    best = near.length < 6 ? null : fit(near, (p) => (1 - (miss(now, p) / NEARLY) ** 2) ** 2 + 1e-6);
  }
  return best && list.filter((p) => miss(best, p) < NEARLY).length >= FEW * list.length ? best : null;
}

// Is handed one grey picture of w by h after the other and tells each time the step from the one before.
function walker(w, h) {
  const grid = w >= h ? [14, 8] : [8, 14];
  let before = null;
  let last = [0, 0];
  return (grey) => {
    const now = [{ w, h, g: Float32Array.from(grey) }];
    while (now.length < LEVELS) now.push(smaller(now.at(-1)));
    const list = [];
    for (const { x, y } of before ? corners(before[1], grid) : []) {
      // Where it is in the full size, and in each of the others.
      const [px, py] = [2 * x + 0.5, 2 * y + 0.5];
      let way = last.map((d) => d / 2 ** (LEVELS - 1));
      for (let l = LEVELS - 1; l >= 0; l--) {
        const found = sought(before[l], now[l], (px + 0.5) / 2 ** l - 0.5, (py + 0.5) / 2 ** l - 0.5, way, l ? 6 : 10, l ? 0.03 : 0.004);
        if (!l) { if (found && found[2] < 14) list.push([px + 0.5 - w / 2, py + 0.5 - h / 2, px + 0.5 + found[0] - w / 2, py + 0.5 + found[1] - h / 2]); }
        else way = (found ?? way).slice(0, 2).map((d) => 2 * d);
      }
    }
    const step = agreed(list);
    last = step ? step.slice(2) : [0, 0];
    before = now;
    return step;
  };
}

// ---- a source

const blockFile = (id, { sig, fps }, k) => `src/${id}/shake/${hash([VERSION, sig, fps])}-${k}.bin`;

// Measures blocks that lie one behind the other. Each is measured by itself, so it always comes out the same.
async function measure({ cwd, file, id, meta, blocks }, tell) {
  const { fps, frames, proxy } = meta;
  const k = LONGER / Math.max(proxy.w, proxy.h);
  const [w, h] = [proxy.w, proxy.h].map((v) => (k < 1 ? 2 * Math.round((v * k) / 2) : v));
  const [first, end] = [Math.max(0, blocks[0] * BLOCK - 1), Math.min(frames, (blocks.at(-1) + 1) * BLOCK)];
  const steps = new Float32Array((end - blocks[0] * BLOCK) * 4).fill(NaN);
  const longer = Math.max(w, h);
  let [i, last, next] = [first, null, walker(w, h)];
  await readFrames(['-threads', '2', '-noaccurate_seek', '-ss', ((first + 0.25) / fps).toFixed(6), '-i', file, '-vf', `scale=${w}:${h}:flags=area,format=gray`, '-fps_mode', 'passthrough', '-frames:v', String(end - first)], { cwd, size: w * h, what: 'measuring the camera', each: (grey) => {
    if (i % BLOCK === 0 && last) { next = walker(w, h); next(last); }
    const step = next(grey);
    if (step && i >= blocks[0] * BLOCK) steps.set([step[0], step[1], step[2] / longer, step[3] / longer], (i - blocks[0] * BLOCK) * 4);
    if ((i + 1) % BLOCK === 0) last = Uint8Array.from(grey);
    i++;
    tell?.();
  } });
  for (const [n, block] of blocks.entries()) {
    const target = `${cwd}/${blockFile(id, meta, block)}`;
    const tmp = `${target}.${process.pid}.${block}.tmp`;
    writeFileSync(tmp, Buffer.from(steps.slice(n * BLOCK * 4, (n + 1) * BLOCK * 4).buffer));
    settle(tmp, target);
  }
}

if (!isMainThread && workerData?.job === 'shake') {
  try { await measure(workerData, () => parentPort.postMessage({ frame: 1 })); parentPort.postMessage({ done: true }); }
  // An error loses its kind on the way.
  catch (e) { parentPort.postMessage({ failed: e.message, known: e instanceof UserError }); }
}

// The blocks that are still to be measured before stepsOf can tell of these stretches, [source of paced(), from, to].
export function unmeasured(p, stretches) {
  const blocks = new Map();
  for (const [name, a, b] of stretches) {
    const id = p.sources[name].of ?? name;
    const meta = readMeta(p, id);
    // Not read in yet, or for another canvas.
    if (meta?.fps !== canvasFps(p)) { blocks.set(id, { id }); continue; }
    const [lo, hi] = clock(p, name, meta).within(a, b);
    for (let k = Math.floor(lo / BLOCK); k * BLOCK < hi; k++) if (!existsSync(p.at(blockFile(id, meta, k)))) blocks.set(`${id} ${k}`, { id, meta, k });
  }
  return [...blocks.values()];
}

// Measures them, on several cores. progress is told how much is done, from 0 to 1.
export async function watch(p, stretches, { progress } = {}) {
  for (const id of new Set(stretches.map(([name]) => p.sources[name].of ?? name))) await ensureSource(p, id);
  const wanted = unmeasured(p, stretches).sort((x, y) => (x.id === y.id ? x.k - y.k : x.id < y.id ? -1 : 1));
  if (!wanted.length) return;
  const many = Math.min(wanted.length, 4, Math.max(1, Math.floor(availableParallelism() / 2)));
  const all = wanted.length * BLOCK;
  let frames = 0;
  // Each gets a stretch without gaps.
  const runs = [];
  for (const { id, meta, k } of wanted) {
    const run = runs.at(-1);
    if (run?.id === id && run.blocks.at(-1) === k - 1 && run.blocks.length < Math.ceil(wanted.length / many)) { run.blocks.push(k); continue; }
    mkdirSync(p.at(`src/${id}/shake`), { recursive: true });
    runs.push({ cwd: p.cache, file: proxyFile(p, id), id, meta: { sig: meta.sig, fps: meta.fps, frames: meta.frames, proxy: meta.proxy }, blocks: [k] });
  }
  const workers = [];
  const next = async () => {
    for (let run; (run = runs.shift());) {
      await new Promise((resolve, reject) => {
        const worker = new Worker(new URL(import.meta.url), { workerData: { ...run, job: 'shake' } });
        workers.push(worker);
        worker.on('message', ({ frame, done, failed, known }) => {
          if (done) resolve();
          else if (failed !== undefined) reject(known ? new UserError(failed) : new Error(failed));
          else { frames += frame; progress?.(Math.min(1, frames / all)); }
        });
        worker.on('error', reject);
        worker.on('exit', () => reject(new Error('measuring the camera stopped')));
      });
    }
  };
  try { await Promise.all(Array.from({ length: many }, next)); } finally { for (const worker of workers) worker.terminate(); }
}

export const STILL = [1, 0, 0, 0];
// One step and then another, the way back, and a part of one.
export const both = ([a, b, x, y], [c, d, u, v]) => [c * a - d * b, d * a + c * b, c * x - d * y + u, d * x + c * y + v];
export const back = ([a, b, x, y]) => { const s = a * a + b * b; const [c, d] = [a / s, -b / s]; return [c, d, d * y - c * x, -d * x - c * y]; };
export const part = ([a, b, x, y], k) => [1 + (a - 1) * k, b * k, x * k, y * k];

// So many frames in a row may be lost without breaking the way: a flash, or one that is smeared.
const LOST = 6;

// Where in the source, in frames of the canvas, the picture was taken that is shown as frame k at this speed. A slower
// clip shows pictures that may lie between two of these.
export function clock(p, name, { fps, frames }) {
  const { of, speed = 1 } = p.sources[name];
  const own = rateOf(p, of ?? name) ?? fps;
  const shown = (n) => Math.ceil(((n + 0.5) * own) / fps - NEAR) - 1;
  const place = (k) => {
    if (speed >= 1) return frameAt(k, speed);
    const q = Math.ceil(((k + 0.5) * speed * own) / fps - NEAR) - 1;
    let n = Math.max(0, Math.floor((q * fps) / own));
    while (shown(n) > q) n--;
    while (shown(n + 1) <= q) n++;
    return n + (q - shown(n)) / (shown(n + 1) - shown(n));
  };
  // What has to be known for the frames from a to b: a little more on both sides, to go on where a few are lost.
  const within = (a, b) => [Math.max(0, Math.floor(place(Math.max(0, a - 1))) - LOST - 1), Math.min(frames, Math.ceil(place(Math.max(0, a, b - 1))) + LOST + 2)];
  return { place, within };
}

// The steps to the frames from a up to b of a source of paced(), as a function: steps(k) leads from frame k - 1 to
// frame k; null where another scene begins or where nobody can tell. They have to be measured.
export function stepsOf(p, name, a, b) {
  const id = p.sources[name].of ?? name;
  const meta = readMeta(p, id);
  const { fps, frames } = meta;
  const { place, within } = clock(p, name, meta);
  const [lo, hi] = within(a, b);
  const blocks = new Map();
  const read = (n) => {
    if (n < lo || n >= hi) return null;
    const k = Math.floor(n / BLOCK);
    if (!blocks.has(k)) { const buf = readFileSync(p.at(blockFile(id, meta, k))); blocks.set(k, new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length))); }
    const step = blocks.get(k).subarray((n % BLOCK) * 4, (n % BLOCK) * 4 + 4);
    return step.length < 4 || Number.isNaN(step[0]) ? null : Array.from(step);
  };
  const cuts = new Set(meta.scenes.map((t) => Math.round(t * fps)));
  const own1 = (n) => {
    if (n < 1 || n >= frames || cuts.has(n)) return null;
    const step = read(n);
    if (step) return step;
    // It went on about as before and after.
    const near = (way) => { for (let i = 1; i <= LOST; i++) { const m = n + way * i; if (m < 1 || m >= frames || cuts.has(way > 0 ? m : m + 1)) return null; const s = read(m); if (s) return { s, i }; } return null; };
    const [p0, p1] = [near(-1), near(1)];
    return p0 && p1 && p0.i + p1.i <= LOST + 1 ? p0.s.map((v, c) => v + ((p1.s[c] - v) * p0.i) / (p0.i + p1.i)) : null;
  };
  return (k) => {
    if (k < Math.max(1, a) || k >= b) return null;
    let [from, to] = [place(k - 1), place(k)];
    let step = STILL;
    while (from < to - 1e-9) {
      const n = Math.floor(from + 1e-9);
      const one = own1(n + 1);
      if (!one) return null;
      const end = Math.min(n + 1, to);
      step = both(step, part(one, end - from));
      from = end;
    }
    return step;
  };
}
