// Holds a picture still that a hand made tremble. Where a frame belongs is the mean of where it lies in the
// frames around it, so what is quick goes and what the camera was turned for stays. That needs a little more of
// the picture than there is, so it is shown somewhat larger.
//
// Only what is near a frame counts for it: wherever a clip is cut or divided, each frame stays where it was.
// Steps are those of shake.mjs, and so are what a frame is read by: a point of the calm picture lies there in it.
import { shapedPlace, shapedSize, unshapedPlace } from './geometry.mjs';
import { readMeta } from './ingest.mjs';
import { paced } from './pace.mjs';
import { sidesOf } from './plan.mjs';
import { back, both, part, stepsOf, unmeasured, watch } from './shake.mjs';
import { tremble } from './sight.mjs';

// Over so many seconds it is evened out, the first of them that fits; and how far the weights of the frames reach.
const OVER = [1.5, 1, 0.7, 0.5, 0.35];
const REACH = 2.5;
// Where more would have to be cut off than is allowed, it begins to give way so many seconds before.
const GIVE = 0.3;
// So many frames on both sides of a frame have a say in where it belongs.
const around = (over, fps) => Math.ceil(REACH * over * fps) + 2 * Math.round(GIVE * fps) + 1;

// The steps to the frames from a up to b in one row, four numbers each, and those back in another.
function rows(steps, a, b) {
  const [on, off] = [0, 1].map(() => new Float64Array(4 * (b - a)).fill(NaN));
  for (let k = a; k < b; k++) { const step = steps(k); if (step) { on.set(step, 4 * (k - a)); off.set(back(step), 4 * (k - a)); } }
  return { on, off, n: b - a };
}

// The step that leads the frame at place f of such rows to where it belongs. Around it a straight line goes through
// the places where it lies, or at the end of a recording a picture that moves would be held back. Written out
// plainly: a clip of a minute has half a million of these.
function calm({ on, off, n }, f, weights) {
  let [s0, s1, s2] = [1, 0, 0];
  let [a0, b0, x0, y0, a1, b1, x1, y1] = [1, 0, 0, 0, 0, 0, 0, 0];
  for (let way = 1; way > -2; way -= 2) {
    const list = way > 0 ? on : off;
    let [a, b, x, y] = [1, 0, 0, 0];
    for (let d = 1; d < weights.length; d++) {
      const i = way > 0 ? f + d : f - d + 1;
      if (i < 0 || i >= n) break;
      const c = list[4 * i];
      if (Number.isNaN(c)) break;
      const e = list[4 * i + 1];
      const [p, q, u, v] = [c * a - e * b, e * a + c * b, c * x - e * y + list[4 * i + 2], e * x + c * y + list[4 * i + 3]];
      a = p; b = q; x = u; y = v;
      const k = weights[d];
      const m = k * d * way;
      s0 += k; s1 += m; s2 += m * d * way;
      a0 += k * a; b0 += k * b; x0 += k * x; y0 += k * y;
      a1 += m * a; b1 += m * b; x1 += m * x; y1 += m * y;
    }
  }
  const det = s0 * s2 - s1 * s1;
  const [g, h] = det > 1e-9 ? [s2 / det, s1 / det] : [1 / s0, 0];
  return [g * a0 - h * a1, g * b0 - h * b1, g * x0 - h * x1, g * y0 - h * y1];
}
const weights = (over, fps) => Float64Array.from({ length: Math.ceil(REACH * over * fps) + 1 }, (_, d) => Math.exp(-((d / (over * fps)) ** 2) / 2));

const half = ({ w, h }) => [w, h].map((v) => v / Math.max(w, h) / 2);
// How much larger the picture has to be shown so that nothing beyond its edges is seen, read by such a step.
function closer(step, [hw, hh]) {
  const seen = (zoom) => [[1, 1], [1, -1]].every(([i, j]) => {
    const [u, v] = [(i * hw) / zoom, (j * hh) / zoom];
    // The opposite corner lies on the other side of the middle.
    return Math.abs(step[0] * u - step[1] * v) + Math.abs(step[2]) <= hw && Math.abs(step[1] * u + step[0] * v) + Math.abs(step[3]) <= hh;
  });
  if (seen(1)) return 1;
  let [lo, hi] = [1, 2];
  while (!seen(hi) && hi < 64) hi *= 2;
  for (let i = 0; i < 24; i++) { const mid = (lo + hi) / 2; if (seen(mid)) hi = mid; else lo = mid; }
  return hi;
}

// What the frames from a up to b are read by.
export function heldBy(steps, a, b, { over, zoom }, { fps, w, h }) {
  const [size, give] = [half({ w, h }), Math.round(GIVE * fps)];
  const [from, to, k] = [a - 2 * give, b + 2 * give, weights(over, fps)];
  const all = rows(steps, from - k.length, to + k.length);
  const wanted = Array.from({ length: to - from }, (_, i) => calm(all, i + k.length, k));
  // The share of it that fits.
  const share = wanted.map((step) => {
    const fits = (k) => closer(back(part(step, k)), size) <= zoom + 1e-9;
    if (fits(1)) return 1;
    let [lo, hi] = [0, 1];
    for (let i = 0; i < 16; i++) { const mid = (lo + hi) / 2; if (fits(mid)) lo = mid; else hi = mid; }
    return lo;
  });
  // The least of those around, then their mean: that comes and goes softly and is never more than what fits.
  const least = share.map((_, i) => Math.min(...share.slice(Math.max(0, i - give), i + give + 1)));
  return Array.from({ length: b - a }, (_, n) => {
    const i = n + 2 * give;
    let [sum, much] = [0, 0];
    for (let d = -give; d <= give; d++) { const soft = 1 + Math.cos((Math.PI * d) / (give + 1)); sum += soft * least[i + d]; much += soft; }
    return back(part(wanted[i], sum / much));
  });
}

// How much the picture trembles from frame a up to b, as sight.mjs measures it: in percent of the longer side.
export function trembling(steps, a, b, fps) {
  let [squares, n] = [0, 0];
  for (let from = a; from < b;) {
    const way = [[0], [0], [0], [0]];
    let to = from + 1;
    for (let step; to < b && (step = steps(to)); to++) [step[2] * 100, step[3] * 100, (step[0] - 1) * 33, step[1] * 33].forEach((v, c) => way[c].push(way[c].at(-1) + v));
    if (to - from > 4) { for (const off of way.map((path) => tremble(path, Math.round(fps / 2)))) for (const v of off) squares += v * v; n += to - from; }
    from = to;
  }
  return n ? Math.sqrt(squares / n) : NaN;
}

// How parts of a recording, each { steps, a, b }, are held still when the picture may come no more than "most" percent
// closer: over how many seconds it is evened out, how much larger it is shown, and how much it trembled (was) and will
// (is). It is the same for all of them.
export function steadied(parts, most, size) {
  const allowed = 1 + most / 100;
  const far = weights(OVER[0], size.fps).length;
  const all = parts.map(({ steps, a, b }) => ({ rows: rows(steps, a - far, b + far), n: b - a }));
  const needed = (over) => {
    const k = weights(over, size.fps);
    let zoom = 1;
    for (const x of all) for (let i = 0; i < x.n && zoom <= allowed; i++) zoom = Math.max(zoom, closer(back(calm(x.rows, far + i, k)), half(size)));
    return zoom;
  };
  let [over, zoom] = [OVER.at(-1), allowed];
  for (const o of OVER) { const z = needed(o); if (z <= allowed) { [over, zoom] = [o, z]; break; } }
  // As it is written down, and never less than what it takes.
  zoom = Math.min(allowed, Math.ceil(zoom * 1e4 - 1e-6) / 1e4);
  const mean = (list) => { const known = list.filter(([v]) => !Number.isNaN(v)); return known.length ? Math.sqrt(known.reduce((n, [v, k]) => n + v * v * k, 0) / known.reduce((n, [, k]) => n + k, 0)) : NaN; };
  const [was, is] = [[], []];
  for (const { steps, a, b } of parts) {
    const held = heldBy(steps, a, b, { over, zoom }, size);
    const seen = (k) => (k > a && steps(k) ? both(both(held[k - a - 1], steps(k)), back(held[k - a])) : null);
    was.push([trembling(steps, a, b, size.fps), b - a]);
    is.push([trembling(seen, a, b, size.fps), b - a]);
  }
  return { over, zoom, was: mean(was), is: mean(is) };
}

// ---- in a project

// The camera has to be measured before this can be told; measure() does it, which takes a while.
export class Unmeasured extends Error {
  constructor(p, stretches) { super('the camera is not measured yet'); this.what = JSON.stringify([p.state.canvas.fps, stretches]); this.measure = (options) => watch(p, stretches, options); }
}

// A step of a whole picture as one of what is left of it when that is turned and cut.
function within(size, shape) {
  if (!shape) return (step) => step;
  const cut = shapedSize(size, shape);
  const longer = ({ w, h }) => Math.max(w, h);
  const [inCut, inWhole] = [[size, cut], [cut, size]].map(([one, other], i) => ([x, y]) => {
    const place = [(x * longer(one)) / one.w + 0.5, (y * longer(one)) / one.h + 0.5, 0, 0];
    const [u, v] = (i ? unshapedPlace : shapedPlace)(size, shape, place);
    return [((u - 0.5) * other.w) / longer(other), ((v - 0.5) * other.h) / longer(other)];
  });
  return (step) => {
    if (!step) return null;
    const [a, b, x, y] = step;
    const [p, q] = [[0, 0], [0.25, 0]].map((at) => { const [u, v] = inWhole(at); return inCut([a * u - b * v + x, b * u + a * v + y]); });
    return [(q[0] - p[0]) * 4, (q[1] - p[1]) * 4, p[0], p[1]];
  };
}

// The steps from frame a up to b of a source of paced(), in the picture that is left of it, and the size of that.
function look(p, src, shape, a, b) {
  const { proxy, fps } = readMeta(p, p.sources[src].of ?? src);
  const [steps, seen] = [stepsOf(p, src, a, b), within(proxy, shape)];
  return { steps: (k) => seen(steps(k)), size: { fps, ...shapedSize(proxy, shape ?? {}) } };
}

// What a clip or overlay of this state plays: its source as paced() has it, and its first and last frame.
function played(p, state, items) {
  const q = paced(p, state);
  return { q, parts: items.map(({ id }) => { const c = [...q.state.clips, ...q.state.overs].find((x) => x.id === id); return { c, a: c.in, b: c.in + (c.out === undefined ? c.end - c.start : c.out - c.in) }; }) };
}
function known(q, stretches) {
  if (unmeasured(q, stretches).length) throw new Unmeasured(q, stretches);
}

// How clips or overlays that show one recording in the same way are held still; null if nothing in them can be held on to.
export function steadiedOf(p, state, items, most) {
  const { q, parts } = played(p, state, items);
  const far = around(OVER[0], state.canvas.fps);
  known(q, parts.map(({ c, a, b }) => [c.src, a - far, b + far]));
  const all = parts.map(({ c, a, b }) => ({ a, b, ...look(q, c.src, c, a - far, b + far) }));
  const plan = steadied(all, most, all[0].size);
  return Number.isNaN(plan.was) ? null : plan;
}

// Where a place of the steady picture lies in the picture as it was filmed, from 0 to 1, in one frame of the source.
export function heldPlace(p, state, item, frame, [x, y]) {
  const { q, parts: [{ c }] } = played(p, state, [item]);
  const far = around(c.steady.over, state.canvas.fps);
  known(q, [[c.src, frame - far, frame + far]]);
  const { steps, size } = look(q, c.src, c, frame - far, frame + far);
  // One frozen moment of a recording is held as that was then.
  const [a, b, dx, dy] = c.steady.at ?? heldBy(steps, frame, frame + 1, c.steady, size)[0];
  const longer = Math.max(size.w, size.h);
  const [u, v] = [((x - 0.5) * size.w) / longer / c.steady.zoom, ((y - 0.5) * size.h) / longer / c.steady.zoom];
  return [((a * u - b * v + dx) * longer) / size.w + 0.5, ((b * u + a * v + dy) * longer) / size.h + 0.5];
}

// How one frame of a clip that is held still is moved for that, and how the photo of it is then held, too.
export function heldAt(p, state, item, frame) {
  const { q, parts: [{ c }] } = played(p, state, [item]);
  const far = around(c.steady.over, state.canvas.fps);
  known(q, [[c.src, frame - far, frame + far]]);
  const { steps, size } = look(q, c.src, c, frame - far, frame + far);
  return heldBy(steps, frame, frame + 1, c.steady, size)[0].map((v) => Math.round(v * 1e6) / 1e6);
}

// Makes ready what is needed to draw these segments: each picture in them that is held still can tell afterwards
// how, for any of its frames.
export async function holdStill(p, segments, options) {
  const wanted = new Map();
  const want = (x, a, b) => {
    if (!x.steady) return;
    if (x.steady.at) { if (!x.steady.held) Object.defineProperty(x.steady, 'held', { value: (from, to) => Array(to - from).fill(x.steady.at) }); return; }
    const w = wanted.get(x.steady) ?? { x, a, b };
    wanted.set(x.steady, { x, a: Math.min(w.a, a), b: Math.max(w.b, b) });
  };
  for (const s of segments) {
    for (const x of sidesOf(s)) want(x, s.mix ? x.lo : s.in, s.mix ? x.hi : s.out);
    for (const o of s.overs ?? []) want(o, s.in + o.delta, s.out + o.delta);
  }
  const all = [...wanted.values()].map(({ x, a, b }) => { const far = around(x.steady.over, p.state.canvas.fps); return { x, a: a - far, b: b + far }; });
  if (!all.length) return;
  await watch(p, all.map(({ x, a, b }) => [x.src, a, b]), options);
  for (const { x, a, b } of all) {
    const { steps, size } = look(p, x.src, x.shape, a, b);
    // Not to be seen by who compares or names segments: it all follows from what is.
    Object.defineProperty(x.steady, 'held', { value: (from, to) => heldBy(steps, from, to, x.steady, size) });
  }
}

// ffmpeg reads the whole of a list anew for every frame, so a long one goes to several filters, each for so many frames. One
// takes about 40 MB for a Full HD picture: a segment must not be too long either (roomFor in plan.mjs).
const LIST = 50;

// The filter that holds a picture still, whose first frame is number "from" of n: from one of w by h it makes one of W by H,
// no larger than that. If the same settings are to give another picture, raise HELD in plan.mjs.
export function holdFilter(steady, { w, h }, { w: W, h: H }, { from, n }) {
  const longer = Math.max(w, h);
  const held = steady.held(from, from + n);
  // Where a corner of the new picture lies in the old one. Pixels are counted from their middle, and what
  // the filter gives is as large as what it gets, so the corners are those of a larger picture.
  const at = (x, y) => held.map(([a, b, dx, dy]) => {
    const [u, v] = [(((x + 0.5) / W - 0.5) * w) / longer / steady.zoom, (((y + 0.5) / H - 0.5) * h) / longer / steady.zoom];
    return [(a * u - b * v + dx) * longer + w / 2 - 0.5, (b * u + a * v + dy) * longer + h / 2 - 0.5];
  });
  const number = (v) => String(Number(v.toFixed(3)));
  // Frame by frame from a list: halved again and again, so that the last one is found as soon as the first.
  const listed = (list, a = 0, b = list.length) => { const m = (a + b) >> 1; return b - a === 1 ? number(list[a]) : `if(lt(on,${m + 1}),${listed(list, a, m)},${listed(list, m, b)})`; };
  const ways = [[0, 0], [w, 0], [0, h], [w, h]].flatMap(([x, y], i) => { const way = at(x, y); return [[`x${i}`, way.map((q) => q[0])], [`y${i}`, way.map((q) => q[1])]]; });
  const filters = [];
  for (let a = 0; a < n; a += LIST) {
    const b = Math.min(n, a + LIST);
    // The last one goes on for whatever may still come.
    const when = n <= LIST ? '' : b < n ? `:enable='between(n,${a},${b - 1})'` : `:enable='gte(n,${a})'`;
    filters.push(`perspective=${ways.map(([name, list]) => `${name}='${listed(list, a, b)}'`).join(':')}:interpolation=cubic:eval=frame${when}`);
  }
  return `format=yuv420p,${filters.join(',')}${W < w || H < h ? `,crop=${W}:${H}:0:0` : ''}`;
}
