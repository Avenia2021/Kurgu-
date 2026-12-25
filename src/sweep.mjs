// A view that goes its own way over a picture: it follows something, or comes close at once and goes back. The way is a list of
// places, [second of the source, x%, y%, zoom]: which part of the picture, as it is turned and cut, is in the middle then and how
// close it is. Before the first and after the last one the view rests. In between it starts and ends softly and never goes
// further than the places it lies between (Fritsch and Carlson), so two alike are a rest.
import { fail } from './errors.mjs';
import { tidy, viewAt, views } from './motion.mjs';

function slopes(t, v) {
  const n = t.length;
  const d = Array.from({ length: n - 1 }, (_, i) => (v[i + 1] - v[i]) / (t[i + 1] - t[i]));
  return v.map((_, i) => {
    if (!i || i === n - 1) return 0;
    const [a, b] = [d[i - 1], d[i]];
    if (a * b <= 0) return 0;
    const [p, q] = [t[i] - t[i - 1], t[i + 1] - t[i]];
    const [x, y] = [2 * q + p, q + 2 * p];
    return (x + y) / (x / a + y / b);
  });
}
const known = new WeakMap();
function wayOf(path) {
  if (known.has(path)) return known.get(path);
  const t = path.map((k) => k[0]);
  const lists = [path.map((k) => k[1]), path.map((k) => k[2]), path.map((k) => Math.log(k[3]))];
  const tilt = lists.map((v) => slopes(t, v));
  const at = (s) => {
    if (s <= t[0] || t.length === 1) return path[0].slice(1);
    if (s >= t.at(-1)) return path.at(-1).slice(1);
    let [lo, hi] = [0, t.length - 1];
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (t[m] <= s) lo = m; else hi = m; }
    const h = t[hi] - t[lo];
    const u = (s - t[lo]) / h;
    const [x, y, z] = lists.map((v, i) => (v[lo] * (1 + 2 * u) + h * u * tilt[i][lo]) * (1 - u) ** 2 + (v[hi] * (3 - 2 * u) + h * (u - 1) * tilt[i][hi]) * u * u);
    return [x, y, Math.exp(z)];
  };
  known.set(path, at);
  return at;
}
// How the picture is framed at a second, in the words of fit.
export function lookAt(path, second) {
  const [x, y, zoom] = wayOf(path)(second);
  return { x: `${tidy(x)}%`, y: `${tidy(y)}%`, zoom: tidy(zoom, 5) };
}
// What is in view of a clip or overlay when a share t of it is over, from 0 to 1.
export function viewOf(size, look, t, fps) {
  if (!look.path) return viewAt(size, look, t);
  const n = look.out === undefined ? look.end - look.start : look.out - look.in;
  return views(size, { ...look, ...lookAt(look.path, ((look.in + t * Math.max(0, n - 1)) * (look.speed ?? 1)) / fps) })[0];
}

export function readPath(raw) {
  const isPlace = (k, i) => Array.isArray(k) && k.length === 4 && k.every(Number.isFinite) && k[1] >= 0 && k[1] <= 100 && k[2] >= 0 && k[2] <= 100 && k[3] >= 1 && k[3] <= 5 && (!i || k[0] > raw[i - 1][0]);
  if (!Array.isArray(raw) || !raw.length || !raw.every(isPlace)) fail('"path" must be a list of [second, x%, y%, zoom], in the order of time');
  return raw;
}
const written = (path) => path.map(([t, x, y, z]) => [tidy(t, 4), tidy(x, 2), tidy(y, 2), tidy(z, 3)]).filter(([t], i, l) => !i || t > l[i - 1][0]);

// The view comes close to a place between two seconds a and b. base(second) tells how it is framed otherwise; from and to
// whether it comes and goes here or is close already when the clip begins and still when it ends. step is one frame.
export function closer(path, [a, b], [x, y, zoom], { base, ease, from, to, step }) {
  const soft = Math.min(ease, (b - a) / 2);
  const place = (t, k) => [t, parseFloat(k.x), parseFloat(k.y), k.zoom];
  const near = { x, y, zoom };
  // At once is between two frames.
  const [out, back] = soft < step ? [[a - 0.6 * step, a - 0.4 * step], [b - 0.6 * step, b - 0.4 * step]] : [[a, a + soft], [b - soft, b]];
  const own = [...(from ? [place(out[0], base(a)), place(out[1], near)] : [place(a, near)]), ...(to ? [place(back[0], near), place(back[1], base(b))] : from ? [] : [place(b, near)])];
  const [first, last] = [from ? own[0][0] : -Infinity, to ? own.at(-1)[0] : Infinity];
  return written([...(path ?? []).filter(([t]) => t < first - 1e-4), ...own, ...(path ?? []).filter(([t]) => t > last + 1e-4)]);
}

const [EVERY, CALM] = [0.25, 0.4]; // seconds between two places, and how slowly the view gives way to what moves
// The way of a view that keeps something in the middle. places: [second, x, y] of it, from 0 to 1; half: how much of the
// picture the frame takes in to each side, so far it stays away from the edges.
export function after(places, half, zoom, [from, to]) {
  const when = (s, c) => {
    const i = places.findIndex((p) => p[0] >= s);
    if (i <= 0) return (i < 0 ? places.at(-1) : places[0])[c];
    const [p, q] = [places[i - 1], places[i]];
    return p[c] + ((q[c] - p[c]) * (s - p[0])) / (q[0] - p[0]);
  };
  const inside = (v, h) => Math.max(h, Math.min(1 - h, v));
  const middle = (s, c) => {
    let [sum, all] = [0, 0];
    for (let d = -3 * CALM; d <= 3 * CALM + 1e-9; d += 0.05) { const g = Math.exp(-0.5 * (d / CALM) ** 2); sum += g * inside(when(s + d, c), half[c - 1]); all += g; }
    return (100 * sum) / all;
  };
  const n = Math.max(1, Math.ceil((to - from) / EVERY));
  const path = written(Array.from({ length: n + 1 }, (_, i) => { const s = from + ((to - from) * i) / n; return [s, middle(s, 1), middle(s, 2), zoom]; }));
  const same = (a, b) => Math.abs(a[1] - b[1]) < 0.02 && Math.abs(a[2] - b[2]) < 0.02;
  return path.filter((k, i) => !i || i === path.length - 1 || !same(k, path[i - 1]) || !same(k, path[i + 1]));
}

// The same way when the footage runs otherwise: to(t) tells the new second of second t.
export const rideKnots = (path, to) => written(path.map(([t, ...k]) => [to(t), ...k]).sort((p, q) => p[0] - q[0]));
// In a line of words: how long it takes and how close it comes.
export function pathText(path) {
  const zooms = path.map((k) => k[3]);
  const [lo, hi] = [Math.min(...zooms), Math.max(...zooms)];
  return `${path[0][0].toFixed(2)}..${path.at(-1)[0].toFixed(2)}${hi > 1 ? `:${lo === hi ? hi : `${lo}..${hi}`}x` : ''}`;
}
