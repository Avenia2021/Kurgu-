// What the code of a drawing is given to work with, in the closed area. The same code draws the same picture every time: chance
// has a seed, and the clock stands still.
const mixed = (n) => { let h = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); return (h ^ (h >>> 16)) >>> 0; };
export const chance = (seed) => { let a = mixed(seed); return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; }; };

const RealDate = Date;
export function standStill() {
  Math.random = chance(1);
  globalThis.Date = class extends RealDate { constructor(...a) { if (a.length) super(...a); else super(0); } static now() { return 0; } };
  performance.now = () => 0;
}

const clamp = (v) => Math.max(0, Math.min(1, v));
const ease = {
  line: (u) => u,
  in: (u) => u ** 3,
  out: (u) => 1 - (1 - u) ** 3,
  inOut: (u) => (u < 0.5 ? 4 * u ** 3 : 1 - (2 - 2 * u) ** 3 / 2),
  back: (u) => 1 + 2.70158 * (u - 1) ** 3 + 1.70158 * (u - 1) ** 2,
  spring: (u) => (u <= 0 ? 0 : u >= 1 ? 1 : 1 + 2 ** (-10 * u) * Math.sin((u * 10 - 0.75) * ((2 * Math.PI) / 3))),
  bounce: (u) => { for (const [to, off, up] of [[1 / 2.75, 0, 0], [2 / 2.75, 1.5, 0.75], [2.5 / 2.75, 2.25, 0.9375], [Infinity, 2.625, 0.984375]]) if (u < to) return 7.5625 * (u - off / 2.75) ** 2 + up; return 1; },
};
// Smooth chance between -1 and 1: places that are close to each other have values that are close, too.
const corner = (x, y, z) => mixed(x + Math.imul(y, 57_113) + Math.imul(z, 912_271)) / 2 ** 31 - 1;
const soft = (u) => u * u * u * (u * (u * 6 - 15) + 10);
const between = (a, b, u) => a + (b - a) * u;
function noise(x, y = 0, z = 0) {
  const [i, j, k] = [x, y, z].map(Math.floor);
  const [u, v, w] = [x - i, y - j, z - k].map(soft);
  const row = (b, c) => between(corner(i, b, c), corner(i + 1, b, c), u);
  const plane = (c) => (v ? between(row(j, c), row(j + 1, c), v) : row(j, c));
  return w ? between(plane(k), plane(k + 1), w) : plane(k);
}

// anew() is called before every frame: rnd() then gives the same row of numbers again, so that things stay where they are.
// rnd(n) is the number that belongs to n: rnd(k.f) is another one in every frame.
// knobs: the settings the code names, as they are set.
export function kitOf({ w, h, fps, seconds, uses, knobs = {} }) {
  let next = chance(2);
  const kit = {
    w, h, fps, seconds, uses, knobs, f: 0, t: 0, ease, noise,
    rnd: (n) => (n === undefined ? next() : chance(Math.round(n * 1000) + 3)()),
    mix: between,
    // How far something is that goes from second a to second b, 0 to 1.
    go: (t, a, b, how = 'inOut') => (typeof how === 'function' ? how : ease[how])(clamp(b > a ? (t - a) / (b - a) : t >= b ? 1 : 0)),
  };
  return { kit, anew(f) { next = chance(2); kit.f = f; kit.t = f / fps; } };
}
