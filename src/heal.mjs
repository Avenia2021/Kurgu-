// Takes a spot out of a picture: covers it with another part of the same picture that would go on there without a
// seam. Which part that is, and how much lighter or redder it has to be, is measured once and kept in the area:
// "52%,30%:4,-2,1" is the middle of that part and what is added to its red, green and blue, from 0 to 255.
import { fail } from './errors.mjs';
import { tidy } from './motion.mjs';

// Once found it may lie outside: what is left after a photo was cut keeps its places.
const KEPT = /^(-?\d+(?:\.\d+)?)%,(-?\d+(?:\.\d+)?)%(?::(-?\d{1,3}),(-?\d{1,3}),(-?\d{1,3}))?$/;

// What somebody writes, a place, and what is kept.
export function readHeal(v) {
  if (/^(off|none|0)$/i.test(v)) return 0;
  const m = KEPT.exec(v) ?? fail(`heal is written alone, or with the place that is to cover the spot, e.g. heal=30%,40%; got "${v}"`);
  if (!isFound(v) && [m[1], m[2]].some((x) => x < 0 || x > 100)) fail(`heal=${v} lies outside the picture`);
  return v;
}
export const isFound = (heal) => heal.includes(':');
export const healWhere = (heal) => heal.split(':')[0];
export const healText = (from, add) => `${from.map((v) => `${tidy(v * 100, 2)}%`).join(',')}:${add.join(',')}`;
export function healOf(heal) {
  const [, x, y, ...add] = KEPT.exec(heal);
  return { from: [x / 100, y / 100], add: add.map(Number) };
}

// How far around a spot is looked, in halves of its size.
export const REACH = 6;
const STEPS = 11;

// The part of a picture that fits best over a spot. The picture is { w, h, data } with red, green and blue one after the
// other; the spot has its middle x, y and half its size rw, rh in pixels of it, and all of it is covered as many times that
// size. from: the middle of the part, if somebody
// chose it. Gives { x, y, add }, or null if the picture has no room for one.
export function patchFor({ w, h, data }, { x, y, rw, rh, all }, from) {
  const points = [];
  for (let j = -STEPS; j <= STEPS; j++) for (let i = -STEPS; i <= STEPS; i++) {
    const [u, v] = [(i / STEPS) * (all + 0.3), (j / STEPS) * (all + 0.3)];
    const r = Math.hypot(u, v);
    if (r <= all + 0.3) points.push({ dx: u * rw, dy: v * rh, ring: r > 1.02 });
  }
  const within = (px, py) => px >= 0 && py >= 0 && px <= w - 1 && py <= h - 1;
  const at = (px, py) => 3 * (Math.round(py) * w + Math.round(px));
  // Its surroundings; at the edge of the picture only a part of them is there.
  const near = points.filter((q) => q.ring && within(x + q.dx, y + q.dy)).map((q) => ({ ...q, t: at(x + q.dx, y + q.dy) }));
  const inner = points.filter((q) => !q.ring);
  const spread = (values) => { const m = values.reduce((s, v) => s + v, 0) / values.length; return { m, s: Math.sqrt(values.reduce((s, v) => s + (v - m) ** 2, 0) / values.length) }; };
  const own = [0, 1, 2].map((c) => spread(near.map((q) => data[q.t + c])));

  const judge = (px, py) => {
    let score = 0;
    const add = [0, 0, 0];
    for (let c = 0; c < 3; c++) {
      let [sum, squares, ring] = [0, 0, 0];
      for (const q of near) {
        const s = data[at(Math.max(0, Math.min(w - 1, px + q.dx)), Math.max(0, Math.min(h - 1, py + q.dy))) + c];
        const d = data[q.t + c] - s;
        sum += d; squares += d * d; ring += s;
      }
      const n = near.length;
      const m = sum / n;
      add[c] = m;
      const middle = spread(inner.map((q) => data[at(px + q.dx, py + q.dy) + c]));
      // The seam, how much its colour has to be changed, and whether something lies on it that was not around the spot.
      score += squares / n - m * m + 0.15 * m * m + (middle.m - ring / n) ** 2 + Math.max(0, middle.s - own[c].s) ** 2;
    }
    return { x: px, y: py, add: add.map(Math.round), score: score + 0.05 * (((px - x) / rw) ** 2 + ((py - y) / rh) ** 2) };
  };
  if (near.length < 12) return null;
  const [mx, my] = [rw * all, rh * all];
  if (from) return judge(from.x, from.y);
  const fits = (px, py) => px - mx >= 0 && py - my >= 0 && px + mx <= w - 1 && py + my <= h - 1 && (Math.abs(px - x) >= mx + rw * 1.05 || Math.abs(py - y) >= my + rh * 1.05);
  let best = null;
  const look = (x0, x1, y0, y1, step) => {
    for (let py = y0; py <= y1; py += step[1]) for (let px = x0; px <= x1; px += step[0]) {
      if (!fits(px, py)) continue;
      const found = judge(px, py);
      if (!best || found.score < best.score) best = found;
    }
  };
  const step = [rw, rh].map((r) => Math.max(1, r / 3));
  look(x - REACH * rw, x + REACH * rw, y - REACH * rh, y + REACH * rh, step);
  // A line that runs through, such as a horizon, has to meet itself.
  if (best && Math.max(...step) > 1) { const { x: bx, y: by } = best; look(bx - step[0], bx + step[0], by - step[1], by + step[1], step.map((v) => Math.max(1, v / 4))); }
  return best;
}
