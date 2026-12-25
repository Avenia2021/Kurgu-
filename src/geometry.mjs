// A recording or photo put right before it is framed: turned upright, mirrored, what the lens bent made straight, what was
// taken at a slant seen from the front, straightened, its edges cut off, in this order. Everything that comes after sees
// the picture that this leaves.
export const SHAPES = ['turn', 'flip', 'lens', 'upright', 'straighten', 'crop'];
export function shapeOf(c) {
  const set = SHAPES.filter((k) => c[k]).map((k) => [k, c[k]]);
  return set.length ? Object.fromEntries(set) : null;
}

const even = (v) => 2 * Math.round(v / 2);
const TURNS = { 90: 'transpose=clock', 180: 'hflip,vflip', 270: 'transpose=cclock' };
const FLIPS = { h: 'hflip', v: 'vflip', hv: 'hflip,vflip' };

// How far a picture of w by h has to come closer when it is turned, so that no corner is empty.
function leaning(w, h, straighten) {
  const angle = (straighten * Math.PI) / 180;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  return { angle, cos, sin, closer: cos + Math.abs(sin) * Math.max(w / h, h / w) };
}
// What a crop takes of it, in whole pixels, and never more than there is.
function cutting(w, h, crop) {
  const [x, y, across, down] = crop.split(',').map((v) => parseFloat(v) / 100);
  const [cw, ch] = [[across, w], [down, h]].map(([share, all]) => Math.min(all, Math.max(2, Math.min(even(share * all), 2 * Math.floor(all / 2)))));
  return { cw, ch, left: Math.min(w - cw, even(x * w)), top: Math.min(h - ch, even(y * h)) };
}

// ---- what a lens bent. Seen from the middle, half the way to a corner being 1, a point that belongs at r was filmed at
// r (1 - k r²): a wide lens draws it nearer to the middle. All four edges stay filled, so what is seen is a little more or
// less than there was.
const BENT = 0.25;
function bending(w, h, lens) {
  const k = (lens / 100) * BENT;
  const half = Math.hypot(w, h);
  // How large it becomes until the first edge is reached: the middle of the long sides, or else the corners.
  const edge = k > 0 ? k * (Math.min(w, h) / half) ** 2 : k;
  let [lo, hi] = k > 0 ? [1, Math.min(1.5, Math.sqrt(0.3 / k))] : [0.5, 1];
  for (let i = 0; i < 40; i++) { const p = (lo + hi) / 2; if (p * (1 - edge * p * p) < 0.998) lo = p; else hi = p; }
  const [nw, nh] = [w, h].map((v) => (k > 0 ? v + 4 * Math.floor((v * (lo - 1)) / 4) : 2 * Math.floor((v * lo) / 2)));
  return { k, w: nw, h: nh, half };
}
function unbent(w, h, lens) {
  const { k, w: nw, h: nh, half } = bending(w, h, lens);
  const back = ([x, y]) => {
    const [u, v] = [(x - 0.5) * nw, (y - 0.5) * nh];
    const by = 1 - k * ((2 * Math.hypot(u, v)) / half) ** 2;
    return [(u * by) / w + 0.5, (v * by) / h + 0.5];
  };
  const to = ([x, y]) => {
    const [u, v] = [(x - 0.5) * w, (y - 0.5) * h];
    const r = (2 * Math.hypot(u, v)) / half;
    let at = r;
    for (let i = 0; i < 30; i++) at -= (at * (1 - k * at * at) - r) / Math.max(0.1, 1 - 3 * k * at * at);
    const by = r ? at / r : 1;
    return [(u * by) / nw + 0.5, (v * by) / nh + 0.5];
  };
  return { to, back };
}

// ---- what was taken at a slant: "8,-3" or four corners, clockwise from the top left, in percent of the picture

// Where the corners of what will be seen lie in the picture, as shares of it.
export function cornersOf(upright) {
  const v = String(upright).split(',').map((x) => parseFloat(x) / 100);
  if (v.length > 2) return [[v[0], v[1]], [v[2], v[3]], [v[4], v[5]], [v[6], v[7]]];
  // The first number tells how much narrower things are at the top than at the bottom, the second at the right.
  const [top, bottom, right, left] = [v[0], -v[0], v[1] ?? 0, -(v[1] ?? 0)].map((x) => Math.max(0, x) / 2);
  return [[top, left], [1 - top, right], [1 - bottom, 1 - right], [bottom, 1 - left]];
}
function facing(w, h, upright) {
  const at = cornersOf(upright);
  const long = (i, j) => Math.hypot((at[i][0] - at[j][0]) * w, (at[i][1] - at[j][1]) * h);
  const own = String(upright).split(',').length > 2;
  const size = own ? [Math.max(long(0, 1), long(2, 3)), Math.max(long(0, 3), long(1, 2))].map((v) => Math.max(2, even(v))) : [w, h];
  // The one way to lay a square over four corners so that straight lines stay straight.
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = at;
  const [dx1, dy1, dx2, dy2, sx, sy] = [x1 - x2, y1 - y2, x3 - x2, y3 - y2, x0 - x1 + x2 - x3, y0 - y1 + y2 - y3];
  const den = dx1 * dy2 - dx2 * dy1;
  const [g, k] = [(sx * dy2 - dx2 * sy) / den, (dx1 * sy - sx * dy1) / den];
  const [a, b, c, d, e, f] = [x1 - x0 + g * x1, x3 - x0 + k * x3, x0, y1 - y0 + g * y1, y3 - y0 + k * y3, y0];
  const through = ([p, q, r, s, t, u, m, n, o]) => ([x, y]) => { const z = m * x + n * y + o; return [(p * x + q * y + r) / z, (s * x + t * y + u) / z]; };
  return {
    at, w: size[0], h: size[1], back: through([a, b, c, d, e, f, g, k, 1]),
    to: through([e - f * k, c * k - b, b * f - c * e, f * g - d, a - c * g, c * d - a * f, d * k - e * g, b * g - a * k, a * e - b * d]),
  };
}
// How much larger or smaller things become at a place, across and down.
const growth = (to) => ([x, y]) => [Math.abs(to([x + 0.005, y])[0] - to([x - 0.005, y])[0]) * 100, Math.abs(to([x, y + 0.005])[1] - to([x, y - 0.005])[1]) * 100];

// The filters for that and the size of what they leave, for a picture of sw by sh. info tells about
// the file, if it is an original.
export function reshape({ sw, sh, info }, shape) {
  if (!shape) return { sw, sh, info, filter: '' };
  const { turn, flip, lens, upright, straighten, crop } = shape;
  const list = [];
  // Narrow pixels would not be narrow any more after a turn, but low ones.
  if (info?.square === false) { list.push(`scale=${sw}:${sh}:flags=bicubic,setsar=1`); info = { ...info, square: true }; }
  let [w, h] = [sw, sh];
  if (turn) {
    list.push(TURNS[turn]);
    if (turn !== 180) [w, h] = [h, w];
  }
  if (flip) list.push(FLIPS[flip]);
  if (lens) {
    const { k, w: nw, h: nh, half } = bending(w, h, lens);
    // The filter measures from the corners of what it is given, so the room comes first.
    if (nw > w || nh > h) list.push(`pad=${nw}:${nh}:${(nw - w) / 2}:${(nh - h) / 2}`);
    list.push(`lenscorrection=k1=${(-k * (k > 0 ? (Math.hypot(nw, nh) / half) ** 2 : 1)).toFixed(6)}:k2=0:i=bilinear`);
    if (nw < w || nh < h) list.push(`crop=${nw}:${nh}`);
    [w, h] = [nw, nh];
  }
  if (upright) {
    const { at: [p0, p1, p2, p3], w: nw, h: nh } = facing(w, h, upright);
    list.push(`perspective=${[p0, p1, p3, p2].map(([x, y], i) => `x${i}=${(x * w).toFixed(3)}:y${i}=${(y * h).toFixed(3)}`).join(':')}:interpolation=cubic`);
    if (nw !== w || nh !== h) list.push(`scale=${nw}:${nh}:flags=bicubic,setsar=1`);
    [w, h] = [nw, nh];
  }
  if (straighten) {
    // Turned clockwise around its middle, and so much closer that no corner is empty.
    const { angle, cos, sin, closer } = leaning(w, h, straighten);
    if (info?.hdr) {
      // The better filter below knows 8 bits only, too few before the light is brought down.
      const [nw, nh] = [w, h].map((v) => 2 * Math.floor(v / closer / 2));
      list.push(`rotate=${angle.toFixed(6)}:ow=${nw}:oh=${nh}`);
      [w, h] = [nw, nh];
    } else {
      const corners = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([i, j], n) => {
        const [x, y] = [(i * w) / 2 / closer, (j * h) / 2 / closer];
        return `x${n}=${(w / 2 + cos * x + sin * y).toFixed(4)}:y${n}=${(h / 2 - sin * x + cos * y).toFixed(4)}`;
      });
      list.push(`perspective=${corners.join(':')}:interpolation=cubic`);
    }
  }
  if (crop) {
    const { cw, ch, left, top } = cutting(w, h, crop);
    list.push(`crop=${cw}:${ch}:${left}:${top}`);
    [w, h] = [cw, ch];
  }
  return { sw: w, sh: h, info, filter: list.join(',') };
}

// The same steps for a place in the picture: where its middle goes and comes from, how much larger it
// gets, and whether across becomes down. A place is [x, y, across, down], shares of the picture.
function steps({ w, h }, shape) {
  const { turn, flip, lens, upright, straighten, crop } = shape ?? {};
  const list = [];
  if (turn) {
    const way = { 90: ([x, y]) => [1 - y, x], 180: ([x, y]) => [1 - x, 1 - y], 270: ([x, y]) => [y, 1 - x] };
    list.push({ to: way[turn], back: way[360 - turn], by: [1, 1], swap: turn !== 180 });
    if (turn !== 180) [w, h] = [h, w];
  }
  if (flip) {
    const other = ([x, y]) => [flip.includes('h') ? 1 - x : x, flip.includes('v') ? 1 - y : y];
    list.push({ to: other, back: other, by: [1, 1] });
  }
  if (lens) {
    const { to, back } = unbent(w, h, lens);
    list.push({ to, back, by: growth(to) });
    ({ w, h } = bending(w, h, lens));
  }
  if (upright) {
    const { to, back, w: nw, h: nh } = facing(w, h, upright);
    list.push({ to, back, by: growth(to) });
    [w, h] = [nw, nh];
  }
  if (straighten) {
    const { cos, sin, closer } = leaning(w, h, straighten);
    const [W, H] = [w, h];
    const around = (x, y, s, k) => { const [u, v] = [(x - 0.5) * W * k, (y - 0.5) * H * k]; return [0.5 + (cos * u - s * v) / W, 0.5 + (s * u + cos * v) / H]; };
    list.push({ to: ([x, y]) => around(x, y, sin, closer), back: ([x, y]) => around(x, y, -sin, 1 / closer), by: [closer, closer] });
  }
  if (crop) {
    const { cw, ch, left, top } = cutting(w, h, crop);
    const [W, H] = [w, h];
    list.push({ to: ([x, y]) => [(x * W - left) / cw, (y * H - top) / ch], back: ([x, y]) => [(x * cw + left) / W, (y * ch + top) / H], by: [W / cw, H / ch] });
  }
  return list;
}
export const shapedPlace = (size, shape, place) => steps(size, shape).reduce(([x, y, across, down], s) => {
  const [a, b] = s.swap ? [down, across] : [across, down];
  const by = typeof s.by === 'function' ? s.by([x, y]) : s.by;
  return [...s.to([x, y]), a * by[0], b * by[1]];
}, place);
export const unshapedPlace = (size, shape, place) => steps(size, shape).reduceRight(([x, y, across, down], s) => {
  const at = s.back([x, y]);
  const by = typeof s.by === 'function' ? s.by(at) : s.by;
  const [a, b] = [across / by[0], down / by[1]];
  return [...at, ...(s.swap ? [b, a] : [a, b])];
}, place);

// The settings that turn the picture once more to the right, or mirror it, as it is seen with those it
// has: what is cut off and how it is straightened goes along. All four are told, 0 for none.
const MIRROR = { h: { 0: 'h', h: 0, v: 'hv', hv: 'v' }, v: { 0: 'v', v: 0, h: 'hv', hv: 'h' } };
function told({ turn = 0, flip = 0, straighten = 0, crop = 0, lens, upright }) {
  // Both mirrors are half a turn, and a mirrored half turn is the other mirror.
  if (flip === 'hv') [turn, flip] = [(turn + 180) % 360, 0];
  if (flip && turn === 180) [turn, flip] = [0, flip === 'h' ? 'v' : 'h'];
  if (flip === 'v' && turn) [turn, flip] = [360 - turn, 'h'];
  return { turn, flip, ...(lens ? { lens } : {}), ...(upright ? { upright } : {}), straighten: straighten || 0, crop };
}
// The corners in another order and at other places. Two numbers stay two numbers.
const short = (v) => Number(v.toFixed(3));
function slanted(upright, { two, corner, from }) {
  if (!upright) return upright;
  const v = String(upright).split(',').map(parseFloat);
  if (v.length < 3) return two([v[0], v[1] ?? 0]).map((x) => short(x) || 0).join(',');
  return Array.from({ length: 4 }, (_, i) => { const j = from[i]; return corner([v[2 * j], v[2 * j + 1]]); }).flat().map(short).join(',');
}
const ASIDE = { two: ([tall, wide]) => [-wide, tall], corner: ([x, y]) => [100 - y, x], from: [3, 0, 1, 2] };
const MIRRORED = { h: { two: ([tall, wide]) => [tall, -wide], corner: ([x, y]) => [100 - x, y], from: [1, 0, 3, 2] }, v: { two: ([tall, wide]) => [-tall, wide], corner: ([x, y]) => [x, 100 - y], from: [3, 2, 1, 0] } };
const cropped = (crop, to) => (crop ? to(crop.split(',').map(parseFloat)).map((v) => `${Number(v.toFixed(3))}%`).join(',') : 0);
export function turned(shape, by) {
  const { turn = 0, flip = 0, straighten = 0, crop = 0, lens, upright } = shape ?? {};
  if (!by) return told({ turn, flip, straighten, crop, lens, upright });
  return turned({ lens, upright: slanted(upright, ASIDE), turn: (turn + 90) % 360, flip: { h: 'v', v: 'h' }[flip] ?? flip, straighten, crop: cropped(crop, ([x, y, w, h]) => [100 - y - h, x, h, w]) }, by - 90);
}
export function mirrored(shape, way) {
  const { turn = 0, flip = 0, straighten = 0, crop = 0, lens, upright } = shape ?? {};
  return told({ lens, upright: slanted(upright, MIRRORED[way]), turn, flip: MIRROR[way][flip], straighten: -straighten, crop: cropped(crop, ([x, y, w, h]) => (way === 'h' ? [100 - x - w, y, w, h] : [x, 100 - y - h, w, h])) });
}

// The size of a picture of w by h after that.
export function shapedSize({ w, h }, c) {
  const { sw, sh } = reshape({ sw: w, sh: h }, shapeOf(c));
  return { w: sw, h: sh };
}

// The frame around a photo, as wide on every side, in percent of the shorter one: "5:white".
export function border({ w, h }, { frame }) {
  if (!frame) return { b: 0 };
  const [much, colour = 'white'] = String(frame).split(':');
  return { b: 2 * Math.round((Math.min(w, h) * much) / 200), colour };
}

// The size of a photo of w by h with its settings, if it has any.
export function developedSize({ w, h }, photo) {
  if (!photo) return { w, h };
  const size = shapedSize({ w, h }, photo);
  const { b } = border(size, photo);
  return { w: size.w + 2 * b, h: size.h + 2 * b };
}

// A place in the file of a photo of w by h as the edited photo has it, and one in that in the file.
export function developedPlace({ w, h }, photo, place) {
  if (!photo) return place;
  const size = shapedSize({ w, h }, photo);
  const { b } = border(size, photo);
  const [x, y, across, down] = shapedPlace({ w, h }, shapeOf(photo), place);
  const [W, H] = [size.w + 2 * b, size.h + 2 * b];
  return [(x * size.w + b) / W, (y * size.h + b) / H, (across * size.w) / W, (down * size.h) / H];
}
export function undevelopedPlace({ w, h }, photo, [x, y, across, down]) {
  if (!photo) return [x, y, across, down];
  const size = shapedSize({ w, h }, photo);
  const { b } = border(size, photo);
  return unshapedPlace({ w, h }, shapeOf(photo), [...insideFrame({ w, h }, photo, [x, y]), (across * (size.w + 2 * b)) / size.w, (down * (size.h + 2 * b)) / size.h]);
}

// Where a place in a photo with its frame lies in the picture inside, both from 0 to 1.
export function insideFrame({ w, h }, photo, [x, y]) {
  const size = shapedSize({ w, h }, photo);
  const { b } = border(size, photo);
  return [(x * (size.w + 2 * b) - b) / size.w, (y * (size.h + 2 * b) - b) / size.h];
}
