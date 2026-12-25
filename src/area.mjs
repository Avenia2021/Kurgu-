// What an area is: a part of a picture with settings of its own, or all but that part. It belongs to
// a clip or a photo and stays on what is filmed, whatever is done to the frame: "at" is its middle
// and "size" its width and height, both in percent of the picture as it lies in the file.
//
// "path" is there when it follows something: [second in the source, x%, y%, times the size]. "seen" is the
// second at which that was at the place that was named.
import { shapedPlace } from './geometry.mjs';
import { healOf, healWhere } from './heal.mjs';
import { SETTINGS, toneOf } from './tone.mjs';

export const SOFT = 20;
const shares = (text) => text.split(',').map((v) => parseFloat(v) / 100);
export const placeOf = ({ at, size }) => [...shares(at), ...shares(size)];

// In words, as it is written in an operation.
export const areaWhere = ({ shape, at, size }) => `${shape ?? 'oval'} ${at} ${size}`;
export const areaSettings = (a) => [...(a.outside ? ['outside'] : []), ...(a.heal ? [`heal=${healWhere(a.heal)}`] : []), ...['soft', ...SETTINGS, 'pixels'].filter((k) => a[k] !== undefined).map((k) => `${k}=${a[k]}`)].join(' ');

// The areas of a clip as they are drawn: places from 0 to 1, the way counted in frames that play.
export function laidAreas({ areas, speed = 1 }, fps) {
  if (!areas?.length) return null;
  return areas.map((a) => {
    const [tone, place] = [toneOf(a), placeOf(a)];
    const heal = a.heal && healOf(a.heal);
    return {
      place, ...(heal ? { heal: { by: heal.from.map((v, i) => v - place[i]), add: heal.add } } : {}), shape: a.shape ?? 'oval', soft: a.soft ?? SOFT, ...(a.outside ? { outside: true } : {}), ...(a.pixels ? { pixels: a.pixels } : {}), ...(tone ? { tone } : {}),
      ...(a.path ? { path: a.path.map(([t, x, y, k]) => [(t * fps) / speed, x / 100, y / 100, k]), fps } : {}),
    };
  });
}

// The edge gets softer to the outside, so all of what was named is covered.
export const grown = (soft) => 1 + soft / 100;

// Where something is at a time: between the points of its way straight from one to the next, and still
// before the first and behind the last.
function onWay(path, t) {
  let [a, b] = [0, path.length - 1];
  if (t <= path[a][0]) return path[a];
  if (t >= path[b][0]) return path[b];
  while (b - a > 1) { const m = (a + b) >> 1; if (path[m][0] <= t) a = m; else b = m; }
  const [p, q] = [path[a], path[b]];
  return p.map((v, i) => v + ((q[i] - v) * (t - p[0])) / (q[0] - p[0]));
}
// The part of a way that is gone in n frames from "from" on; one point if it stands still.
export function meanwhile(path, from, n) {
  const last = from + n - 1;
  const at = (t) => [t, ...onWay(path, t).slice(1)];
  const way = [at(from), ...path.filter(([t]) => t > from && t < last), at(last)];
  return way.every((q) => [1, 2, 3].every((c) => q[c] === way[0][c])) ? [way[0]] : way;
}

// Whether two places meet at any time, with their soft edges and a little more.
function meet(a, b) {
  if (a.outside || b.outside) return true;
  const edges = ({ place: [x, y, w, h], path, soft }, t) => {
    const [, px, py, k] = path ? onWay(path, t) : [0, x, y, 1];
    const [rw, rh] = [w, h].map((v) => (v * grown(soft) * k) / 2 + 0.004);
    return [px - rw, py - rh, px + rw, py + rh];
  };
  const times = [...new Set([[0], ...(a.path ?? []), ...(b.path ?? [])].map(([t]) => t))].sort((p, q) => p - q);
  // How far they reach over each other, seen from the left, the right, the top and the bottom.
  const over = times.map((t) => { const [p, q] = [edges(a, t), edges(b, t)]; return [q[2] - p[0], p[2] - q[0], q[3] - p[1], p[3] - q[1]]; });
  return over.some((now, i) => {
    if (now.every((v) => v > 0)) return true;
    // From one point to the next each of the four goes straight.
    const next = over[i + 1];
    if (!next) return false;
    let [from, to] = [0, 1];
    now.forEach((v, c) => {
      const w = next[c];
      if (v <= 0 && w <= 0) to = -1;
      else if (v <= 0) from = Math.max(from, v / (v - w));
      else if (w <= 0) to = Math.min(to, v / (v - w));
    });
    return from < to;
  });
}

// Areas in rows, one row to be drawn after the other: what is in one row lies apart from each other. For
// every row ffmpeg takes twice as long, for more in a row hardly. More rows than ROWS would never be done.
export const ROWS = 12;
export function rowsOf(areas) {
  const rows = [];
  for (const a of areas) (rows[rows.findLastIndex((r) => r.some((b) => meet(a, b))) + 1] ??= []).push(a);
  return rows;
}

// The same in the picture that is left when that of w by h is turned and cut.
export function areasOn(size, shape, areas) {
  return areas.map((a) => {
    const [x, y, w, h] = shapedPlace(size, shape, a.place);
    const from = a.heal && shapedPlace(size, shape, [a.place[0] + a.heal.by[0], a.place[1] + a.heal.by[1], 0, 0]);
    return { ...a, place: [x, y, w, h], ...(from ? { heal: { ...a.heal, by: [from[0] - x, from[1] - y] } } : {}), ...(a.path ? { path: a.path.map(([t, px, py, k]) => [t, ...shapedPlace(size, shape, [px, py, 0, 0]).slice(0, 2), k]) } : {}) };
  });
}
