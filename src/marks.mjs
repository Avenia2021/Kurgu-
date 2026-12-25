// Arrows, lines, circles and boxes that point at something in the picture. Each is drawn here, dot by dot, as a
// see-through picture of the size of the frame: smooth edges, and a dark rim, so that it is seen on any picture.
export const markText = ({ kind, colour }) => `${/^[aeiou]/.test(colour) ? 'an' : 'a'} ${colour} ${kind}`;

const clamp = (v) => Math.max(0, Math.min(1, v));
const HEAD = 3.4; // how long the head of an arrow is, in widths of its line
const SPREAD = 1.7; // and how far it reaches to each side

// How far a dot lies from the line between two places.
const toLine = (ax, ay, bx, by) => {
  const [dx, dy] = [bx - ax, by - ay];
  const all = dx * dx + dy * dy || 1;
  return (x, y) => { const u = clamp(((x - ax) * dx + (y - ay) * dy) / all); return Math.hypot(x - ax - u * dx, y - ay - u * dy); };
};

// How far a dot lies from the inside of a triangle; within it that is less than nothing.
const toTriangle = (points) => {
  const sides = points.map((p, i) => [p, points[(i + 1) % 3]]);
  const turn = Math.sign((points[1][0] - points[0][0]) * (points[2][1] - points[0][1]) - (points[1][1] - points[0][1]) * (points[2][0] - points[0][0])) || 1;
  const lines = sides.map(([a, b]) => toLine(...a, ...b));
  return (x, y) => {
    const far = Math.min(...lines.map((d) => d(x, y)));
    return sides.every(([a, b]) => turn * ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])) >= 0) ? -far : far;
  };
};

// How far a dot lies from the ink of a mark, in pixels, less than nothing within it; and the part of the frame it can be in.
function shapeOf({ kind, at, size, from, to }, { w: W, h: H }, pen) {
  const place = ([x, y]) => [(x * W) / 100, (y * H) / 100];
  const half = pen / 2;
  if (kind === 'box' || kind === 'circle') {
    const [[x, y], [w, h]] = [place(at), place(size)];
    const [rx, ry] = [Math.max(half, w / 2), Math.max(half, h / 2)];
    const room = [x - rx - pen, y - ry - pen, x + rx + pen, y + ry + pen];
    if (kind === 'box') {
      return { room, far: (px, py) => {
        const [dx, dy] = [Math.abs(px - x) - rx, Math.abs(py - y) - ry];
        const edge = dx > 0 && dy > 0 ? Math.hypot(dx, dy) : Math.abs(Math.max(dx, dy));
        return edge - half;
      } };
    }
    // Good enough close to the line, which is all that is drawn; how far it is at least is told by sure.
    return { room, sure: (px, py) => Math.abs(Math.hypot((px - x) / rx, (py - y) / ry) - 1) * Math.min(rx, ry) - half, far: (px, py) => {
      const [dx, dy] = [px - x, py - y];
      const k = Math.hypot(dx / rx, dy / ry);
      const slope = Math.hypot(dx / (rx * rx), dy / (ry * ry));
      return (slope ? Math.abs((k * (k - 1)) / slope) : Math.min(rx, ry)) - half;
    } };
  }
  const [a, b] = [place(from), place(to)];
  const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const reach = pen * (HEAD + 1);
  const room = [Math.min(a[0], b[0]) - reach, Math.min(a[1], b[1]) - reach, Math.max(a[0], b[0]) + reach, Math.max(a[1], b[1]) + reach];
  if (kind === 'line') { const d = toLine(...a, ...b); return { room, far: (x, y) => d(x, y) - half }; }
  // An arrow so short that its head would not fit has a smaller head; one without any length points to the right.
  const [ux, uy] = long ? [(b[0] - a[0]) / long, (b[1] - a[1]) / long] : [1, 0];
  const head = Math.min(HEAD * pen, Math.max(long, 2 * pen));
  const side = head * (SPREAD / HEAD);
  const neck = [b[0] - ux * head, b[1] - uy * head];
  const end = [neck[0] + ux * head * 0.3, neck[1] + uy * head * 0.3];
  const tip = toTriangle([b, [neck[0] - uy * side, neck[1] + ux * side], [neck[0] + uy * side, neck[1] - ux * side]]);
  const line = toLine(...(long > head ? a : neck), ...end);
  return { room, far: (x, y) => Math.min(line(x, y) - half, tip(x, y)) };
}

// colour: [red, green, blue]; thick: percent of the shorter side of the frame. Gives red, green, blue and
// how much of it is seen, for every dot of the frame.
// A plain colour as large as the frame, or one that turns into another from the top down. Between two colours that are close to
// each other the steps would be seen; so that they are not, dots of both are mixed.
export function drawCard({ colour, to = colour }, { w, h }) {
  const data = new Uint8Array(w * h * 3);
  let seed = 1;
  const chance = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) / 2 ** 32; };
  for (let y = 0, i = 0; y < h; y++) {
    const now = colour.map((v, k) => v + ((to[k] - v) * y) / Math.max(1, h - 1));
    if (to === colour) { for (let x = 0; x < w; x++) for (let k = 0; k < 3; k++) data[i++] = colour[k]; continue; }
    for (let x = 0; x < w; x++) for (let k = 0; k < 3; k++) data[i++] = Math.min(255, Math.floor(now[k] + chance()));
  }
  return data;
}

export function drawMark({ colour, thick = 0.8, ...mark }, { w, h }) {
  const data = new Uint8ClampedArray(w * h * 4);
  const pen = Math.max(2, (thick * Math.min(w, h)) / 100);
  const rim = Math.max(1, pen * 0.22);
  const { room, far, sure = far } = shapeOf(mark, { w, h }, pen);
  const [x0, y0, x1, y1] = [Math.floor(room[0]), Math.floor(room[1]), Math.ceil(room[2]), Math.ceil(room[3])];
  for (let y = Math.max(0, y0); y < Math.min(h, y1); y++) {
    for (let x = Math.max(0, x0); x < Math.min(w, x1); x++) {
      const d = far(x + 0.5, y + 0.5);
      const ink = clamp(0.5 - d);
      const seen = ink + (1 - ink) * 0.55 * clamp(1 - (d - 0.5) / rim);
      // As far as the ink is away, nothing needs to be looked at.
      if (!seen) { x += Math.max(0, Math.floor(sure(x + 0.5, y + 0.5) - rim - 0.5) - 1); continue; }
      const i = (y * w + x) * 4;
      for (let k = 0; k < 3; k++) data[i + k] = (colour[k] * ink) / seen;
      data[i + 3] = 255 * seen;
    }
  }
  return data;
}
