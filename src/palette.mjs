// What is done to colours beyond the plain settings of tone.mjs: to one colour and not to the others,
// along a drawn curve, and to the dark and the bright part each in its own way. ffmpeg has no quick
// filter for these, so they reach the picture as a table. Pure functions over [red, green, blue].

// The colours that can be named, by where they lie on the wheel (OKLCH, in degrees). Skin is orange.
export const FAMILIES = { red: 25, orange: 55, yellow: 100, green: 142, aqua: 195, blue: 255, purple: 300, pink: 350 };
const NAMES = Object.keys(FAMILIES);
const ALSO = { teal: 'aqua', cyan: 'aqua', turquoise: 'aqua', violet: 'purple', magenta: 'pink' };
export const familyOf = (name) => (NAMES.includes(name) ? name : ALSO[name]);
const PARTS = ['hue', 'saturation', 'light'];
export const SINGLES = NAMES.flatMap((name) => PARTS.map((part) => `${name}.${part}`));

const clamp = (x) => Math.min(1, Math.max(0, x));
const soft = (x) => { const t = clamp(x); return t * t * (3 - 2 * t); };
const luma = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const RADIAN = Math.PI / 180;

// ---- colours as the eye orders them (OKLab, Björn Ottosson): how light, and two ways of being coloured

const linear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const shown = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
export function toEye(c) {
  const [r, g, b] = c.map(linear);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
function fromEye([L, a, b]) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return inside([4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s].map((v) => (v < 0 ? v * 12.92 : shown(v))));
}
// A colour no screen has loses as much of its colour as it takes.
function inside(c) {
  const y = clamp(luma(c));
  const keep = Math.min(1, ...c.map((v) => (v < 0 ? y / (y - v) : v > 1 ? (1 - y) / (v - y) : 1)));
  return c.map((v) => clamp(y + (v - y) * keep));
}

// ---- one colour

const ANGLES = Object.values(FAMILIES);
// The two named colours a hue lies between, and how far it is from the first to the second.
function between(hue) {
  const h = hue < ANGLES[0] ? hue + 360 : hue;
  const i = ANGLES.findLastIndex((a) => a <= h);
  const j = (i + 1) % ANGLES.length;
  return [i, j, soft((h - ANGLES[i]) / (ANGLES[j] + (j ? 0 : 360) - ANGLES[i]))];
}

function single(tone) {
  if (!SINGLES.some((k) => tone[k])) return null;
  // How far it is to the next colour on either side: 100 goes all the way.
  const gap = (i, way) => { const j = (i + way + ANGLES.length) % ANGLES.length; return ((ANGLES[j] - ANGLES[i]) * way + 360) % 360; };
  const set = NAMES.map((name, i) => {
    const [hue, saturation, light] = PARTS.map((part) => (tone[`${name}.${part}`] ?? 0) / 100);
    return { turn: hue * gap(i, hue < 0 ? -1 : 1), saturation, light };
  });
  return ([L, a, b]) => {
    const C = Math.hypot(a, b);
    if (C < 1e-6) return [L, a, b];
    const hue = (Math.atan2(b, a) / RADIAN + 360) % 360;
    const [i, j, t] = between(hue);
    const mix = (k) => set[i][k] * (1 - t) + set[j][k] * t;
    // What has hardly any colour is as good as grey, and grey belongs to none of them.
    const light = mix('light') * soft(C / 0.08);
    const to = (hue + mix('turn')) * RADIAN;
    // A darker colour has less of it, and so has one on its way to white.
    const [now, less] = light < 0 ? [L * (1 + 0.45 * light), 1 + 0.45 * light] : [L + (1 - L) * 0.55 * light, 1 - 0.25 * light];
    const strong = C * (1 + mix('saturation')) * less;
    return [now, strong * Math.cos(to), strong * Math.sin(to)];
  };
}

// ---- a colour for the dark part, one for the bright part

// Written as a colour and how much of it, "blue:30" or "#ffcc88:20". At 100 it is this strong.
const MOST = 0.13;
export const splitTint = (text) => { const m = /^(.+):(\d+(?:\.\d+)?)$/.exec(text); return [m[1], Number(m[2])]; };
function tintOf(text) {
  if (!text) return [0, 0];
  const [name, much] = splitTint(text);
  const [, a, b] = name[0] === '#' ? toEye([1, 3, 5].map((i) => parseInt(name.slice(i, i + 2), 16) / 255)) : [0, Math.cos(FAMILIES[name] * RADIAN), Math.sin(FAMILIES[name] * RADIAN)];
  const strong = Math.hypot(a, b);
  // A grey has no colour to give.
  return strong < 0.01 ? [0, 0] : [a, b].map((v) => (v / strong) * MOST * (much / 100));
}
function tints({ shadowtint, highlighttint }) {
  if (!shadowtint && !highlighttint) return null;
  const [dark, bright] = [tintOf(shadowtint), tintOf(highlighttint)];
  return ([L, a, b]) => {
    // White itself stays white.
    const [low, high] = [1 - soft((L - 0.2) / 0.6), soft((L - 0.45) / 0.45) * (1 - soft((L - 0.9) / 0.1))];
    return [L, a + dark[0] * low + bright[0] * high, b + dark[1] * low + bright[1] * high];
  };
}

// ---- the curve

// Points as "25:20,75:82", in percent: what is a quarter light comes out a fifth light.
export const pointsOf = (text) => text.split(',').map((p) => p.split(':').map((v) => Number(v) / 100));

// A line through all points that nowhere swings over them (Fritsch and Carlson).
function curve(text) {
  if (!text) return null;
  const given = pointsOf(text);
  const points = [...(given[0][0] > 0 ? [[0, 0]] : []), ...given, ...(given.at(-1)[0] < 1 ? [[1, 1]] : [])];
  const n = points.length - 1;
  const rise = Array.from({ length: n }, (_, i) => (points[i + 1][1] - points[i][1]) / (points[i + 1][0] - points[i][0]));
  const slope = points.map((_, i) => (i === 0 ? rise[0] : i === n ? rise[n - 1] : rise[i - 1] * rise[i] <= 0 ? 0 : (rise[i - 1] + rise[i]) / 2));
  rise.forEach((d, i) => {
    if (d === 0) { slope[i] = slope[i + 1] = 0; return; }
    const [a, b] = [slope[i] / d, slope[i + 1] / d];
    const far = Math.hypot(a, b);
    if (far > 3) { slope[i] = (3 * a * d) / far; slope[i + 1] = (3 * b * d) / far; }
  });
  return (x) => {
    const i = Math.min(n - 1, Math.max(0, points.findLastIndex((p) => p[0] <= x)));
    const [[x0, y0], [x1, y1]] = [points[i], points[i + 1]];
    const [h, t] = [x1 - x0, clamp((x - x0) / (x1 - x0))];
    return clamp((1 + 2 * t) * (1 - t) ** 2 * y0 + t * (1 - t) ** 2 * h * slope[i] + t * t * (3 - 2 * t) * y1 + t * t * (t - 1) * h * slope[i + 1]);
  };
}

// ---- one colour stays and the others turn grey, "red" or "red,blue:80"

export function onlyOf(text) {
  const [, list, much = '100'] = /^(.*?)(?::(\d+(?:\.\d+)?))?$/.exec(text);
  return { names: list.split(','), much: Number(much) };
}
function alone(text) {
  if (!text) return null;
  const { names, much } = onlyOf(text);
  const stays = NAMES.map((n) => (names.includes(n) ? 1 : 0));
  return ([L, a, b]) => {
    const [i, j, t] = between((Math.atan2(b, a) / RADIAN + 360) % 360);
    // The colour itself, and what is a little beside it: skin is not to be half red.
    const k = 1 - (1 - soft((stays[i] * (1 - t) + stays[j] * t - 0.25) / 0.5)) * (much / 100);
    return [L, a * k, b * k];
  };
}

export const EXTRAS = [...SINGLES, 'curve', 'shadowtint', 'highlighttint', 'only'];

// All of this after one another, or null where nothing of it is set.
export function extra(tone) {
  const [bend, one, two, sole] = [curve(tone.curve), single(tone), tints(tone), alone(tone.only)];
  if (!bend && !one && !two && !sole) return null;
  return (pixel) => {
    let c = sole ? fromEye(sole(toEye(pixel))) : pixel;
    if (one) c = fromEye(one(toEye(c)));
    if (bend) c = c.map(bend);
    return two ? fromEye(two(toEye(c))) : c;
  };
}
