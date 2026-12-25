// Views that move over a picture. A framing value can name two ends, "1..1.2": the clip begins with
// the first and ends with the second.
//
// What moves is the view, the part of the picture that is in the frame. Its edges go along straight
// lines, and its size changes by the same factor in every second, because that is what looks like an
// even zoom. Any part of such a movement is one itself, so a clip can be divided without a jump.

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const between = (a, b, s) => a + (b - a) * s;
const AXES = ['x', 'y'];

export const tidy = (v, digits = 4) => Number(v.toFixed(digits));
export const isMoving = (v) => typeof v === 'string' && v.includes('..');
export const moves = (look) => !!look.path || ['x', 'y', 'zoom'].some((k) => isMoving(look[k]));
export const ends = (v) => (isMoving(v) ? v.split('..').map((e) => (e.endsWith('%') ? e : Number(e))) : [v, v]);
export const fromTo = (a, b) => (a === b ? a : `${a}..${b}`);

// How large a picture is on the canvas before any zoom.
export const baseScale = ({ sw, sh, W, H }, fit) => (fit === 'cover' ? Math.max : Math.min)(W / sw, H / sh);

// The view at both ends: for each direction where it begins and how much it takes in, as shares of
// the picture. Before 0 and after 1 the frame is empty.
export function views(size, { fit, x = 0, y = 0, zoom = 1 }) {
  return [0, 1].map((i) => {
    const k = baseScale(size, fit) * ends(zoom)[i];
    const along = (length, frame, pos) => {
      const part = frame / (length * k);
      const room = 1 - part;
      if (typeof pos !== 'string') return { at: (room * (pos + 1)) / 2, part };
      return { at: room > 0 ? clamp(parseFloat(pos) / 100 - part / 2, 0, room) : room / 2, part };
    };
    return { x: along(size.sw, size.W, ends(x)[i]), y: along(size.sh, size.H, ends(y)[i]) };
  });
}

export const standsStill = ([a, b]) => AXES.every((k) => Math.abs(a[k].at - b[k].at) < 1e-4 && Math.abs(a[k].part - b[k].part) < 1e-4);

// The view at one moment, from 0 at the beginning to 1 at the end.
export function viewAt(size, look, t) {
  const [first, last] = views(size, look);
  const [z0, z1] = ends(look.zoom ?? 1);
  const s = z0 === z1 ? t : ((z0 / z1) ** t - 1) / (z0 / z1 - 1);
  return Object.fromEntries(AXES.map((k) => [k, Object.fromEntries(['at', 'part'].map((v) => [v, between(first[k][v], last[k][v], s)]))]));
}

// The framing for a part of a moving clip, from share a to share b of its time, that shows what the
// whole clip shows there.
export function during(size, look, a, b) {
  const [z0, z1] = ends(look.zoom ?? 1);
  const when = (t) => {
    const s = z0 === z1 ? t : ((z0 / z1) ** t - 1) / (z0 / z1 - 1);
    const view = viewAt(size, look, t);
    const place = (k) => {
      const [p, q] = ends(look[k] ?? 0);
      const { at, part } = view[k];
      if (typeof p === 'string') return `${tidy((at + part / 2) * 100, 3)}%`;
      const room = 1 - part;
      return tidy(Math.abs(room) < 1e-9 ? between(p, q, s) : clamp((2 * at) / room - 1, -1, 1));
    };
    return { x: place('x'), y: place('y'), zoom: tidy(z0 * (z1 / z0) ** t) };
  };
  const [p, q] = [when(a), when(b)];
  return Object.fromEntries(['x', 'y', 'zoom'].map((k) => [k, fromTo(p[k], q[k])]));
}
