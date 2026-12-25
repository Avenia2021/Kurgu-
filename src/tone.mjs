// Light and colour of a clip: what the settings do to a colour, and how one picture is made to
// look like another. Pure functions over [red, green, blue] from 0 to 1, as a screen gets them.

import { extra, EXTRAS, toEye } from './palette.mjs';

// Each goes from -100 to 100, and 0 is as filmed.
export const PLAIN = ['light', 'contrast', 'highlights', 'shadows', 'whites', 'blacks', 'saturation', 'vibrance', 'warmth', 'tint'];
// These cannot be done by a quick filter; a picture gets them, and all the others with them, by a table.
const BY_TABLE = [...EXTRAS, 'look'];
// These change the picture as a whole and not its colours; effects.mjs makes them.
export const EFFECTS = ['smooth', 'dehaze', 'skin', 'sharpen', 'clarity', 'blur', 'glow', 'vignette', 'grain'];
export const SETTINGS = [...PLAIN, ...BY_TABLE, ...EFFECTS];
export const needsTable = (tone) => BY_TABLE.some((k) => tone[k]);
export const toneOf = (c) => {
  const set = SETTINGS.filter((k) => c[k]).map((k) => [k, c[k]]);
  return set.length ? Object.fromEntries(set) : null;
};

export const luma = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const clamp = (x) => Math.min(1, Math.max(0, x));

// The numbers behind the settings. Every channel goes through a curve of its own: x times its gain,
// then lit, then its dark and its bright part each by itself, then the two ends, then spread. After
// that colours are drawn away from grey or towards it: first the pale ones, then all.
export function recipe({ light = 0, contrast = 0, highlights = 0, shadows = 0, whites = 0, blacks = 0, saturation = 0, vibrance = 0, warmth = 0, tint = 0 }) {
  // More red and less blue, or the other way round, less green for a pink one, and a grey stays as
  // light as it was.
  const [r, g, b] = [2 ** (warmth / 400), 2 ** (-tint / 400), 2 ** (-warmth / 400)];
  const even = 1 / luma([r, g, b]);
  // Raising the shadows goes further than sinking them, or black would swallow all that is near it.
  // Both together never turn the order of two greys round.
  const part = (v) => (v > 0 ? 1.9 : 0.9) * (v / 100);
  return {
    gains: [r * even, g * even, b * even],
    // Moves everything between black and white, so nothing burns out; -20 takes back what 20 did.
    lift: 2 ** (light / 50),
    ...(shadows || highlights ? { dark: part(shadows), bright: -part(-highlights) } : {}),
    ...(whites || blacks ? { white: whites / 400, black: blacks / 400 } : {}),
    ...(contrast > 0 ? { power: 1 + contrast / 100 } : { slope: 1 + contrast / 200 }),
    ...(vibrance ? { pale: vibrance / 100 } : {}),
    colour: 1 + saturation / 100,
  };
}

// Ready looks are made of the same settings. A picture is put right first and gets its look after that.
export const LOOKS = {
  film: { contrast: 12, curve: '0:4,25:23,75:78,100:97', shadowtint: 'aqua:20', highlighttint: 'orange:16', saturation: -8, 'green.hue': -20, 'green.saturation': -25, grain: 14, vignette: 14 },
  cinema: { contrast: 20, shadowtint: 'aqua:45', highlighttint: 'orange:32', 'blue.hue': -35, 'green.saturation': -40, vibrance: 10, vignette: 20 },
  golden: { warmth: 34, light: 6, shadows: 12, highlighttint: '#ffb870:26', vibrance: 12, 'aqua.saturation': -35, 'blue.saturation': -20, glow: 18 },
  cold: { warmth: -30, tint: -4, saturation: -15, contrast: 8, shadowtint: 'blue:24' },
  night: { light: -50, highlights: -40, contrast: 15, warmth: -45, saturation: -35, shadowtint: 'blue:40', vignette: 28 },
  vintage: { curve: '0:11,30:32,70:71,100:91', saturation: -25, warmth: 18, shadowtint: 'purple:18', highlighttint: '#f0c080:26', 'aqua.saturation': -25, grain: 18, vignette: 26 },
  matte: { curve: '0:12,25:28,75:76,100:95', saturation: -12 },
  vivid: { contrast: 18, shadows: 10, vibrance: 45, saturation: 8 },
  pastel: { light: 16, contrast: -20, blacks: 25, saturation: -18, vibrance: 15, highlighttint: 'pink:16' },
  bleach: { saturation: -55, contrast: 45, highlights: 12 },
  sepia: { saturation: -100, contrast: 5, shadowtint: '#a9793f:42', highlighttint: '#e0b070:32', grain: 12, vignette: 22 },
  bw: { saturation: -100, contrast: 15 },
  noir: { saturation: -100, contrast: 60, blacks: -20, grain: 16, vignette: 34 },
};
// "film" is all of it, "film:60" goes 60 % of the way there.
export const lookOf = (text) => { const m = /^(.*?)(?::(\d+(?:\.\d+)?))?$/.exec(text); return { name: m[1], much: Number(m[2] ?? 100) }; };

// What a tone does to a colour. tableOf gives the function behind a table that lies in a file.
export function grade(tone, tableOf) {
  const own = basic(tone);
  if (!needsTable(tone)) return own;
  const more = extra(tone) ?? ((c) => c);
  if (!tone.look) return (pixel) => more(own(pixel));
  const { name, much } = lookOf(tone.look);
  const look = LOOKS[name] ? grade(LOOKS[name]) : tableOf(name);
  return (pixel) => { const c = more(own(pixel)); return look(c).map((v, i) => c[i] + (v - c[i]) * (much / 100)); };
}

// Written out plainly: to match two pictures hundreds of thousands of pixels go through here.
function basic(tone) {
  const { gains, lift, dark, bright, white, black, power, slope, pale, colour } = recipe(tone);
  const curve = (v, gain) => {
    let x = clamp(v * gain);
    // In the last digit white can come out above 1, and what is then below 0 has no root.
    x = Math.min(1, (lift * x) / (1 + (lift - 1) * x));
    if (dark !== undefined) x = x + dark * x * (1 - x) ** 3 + bright * x ** 3 * (1 - x);
    if (white !== undefined) x = clamp(x + white * x ** 4 + black * (1 - x) ** 4);
    if (!power) return 0.5 + (x - 0.5) * slope;
    const up = x ** power;
    return up / (up + (1 - x) ** power);
  };
  const pull = (c, k) => { const y = luma(c); return [clamp(y + (c[0] - y) * k), clamp(y + (c[1] - y) * k), clamp(y + (c[2] - y) * k)]; };
  return (pixel) => {
    let c = [curve(pixel[0], gains[0]), curve(pixel[1], gains[1]), curve(pixel[2], gains[2])];
    if (pale) c = pull(c, 1 + pale * (1 - Math.max(c[0], c[1], c[2]) + Math.min(c[0], c[1], c[2])));
    return pull(c, colour);
  };
}

// ---- put right by itself

// How bright each of them is, from the darkest to the brightest.
function lumas(pixels) {
  const all = new Float64Array(pixels.length);
  for (let i = 0; i < all.length; i++) all[i] = luma(pixels[i]);
  return all.sort();
}
const at = (sorted, share) => sorted[Math.round(share * (sorted.length - 1))];

// Bars around a picture tell nothing about its light.
export const lit = (pixels) => pixels.filter((c) => luma(c) > 0.02);
const LEAST = 3;
const rounded = (tone) => Object.fromEntries(PLAIN.filter((k) => k in tone).map((k) => [k, Math.round(tone[k])]).filter(([, v]) => Math.abs(v) >= LEAST));

// The warmth and the tint that make a colour grey.
export function neutral([r, g, b]) {
  const warmth = 200 * Math.log2(b / r);
  return { warmth, tint: 400 * Math.log2(g / Math.sqrt(r * b)) };
}

// What a picture that lacks something would be helped by. It goes most of the way and never far, and
// where a picture can be meant to be as it is, it stays so: fog, snow, a night. The colour of the
// light is only told, as cast: whether a wall is yellow or the lamp is, one has to see.
export const BALANCED = ['light', 'contrast', 'shadows', 'vibrance'];
export function balance(pixels) {
  const own = lit(pixels);
  if (own.length < 20) return { tone: {} };
  const tone = {};
  // The same is asked more than once.
  const asked = new Map();
  const measure = (now, share) => {
    const key = JSON.stringify(now);
    if (!asked.has(key)) asked.set(key, lumas(own.map(grade(now))));
    return at(asked.get(key), share);
  };
  // How far a setting has to go for a measure of the picture to reach a goal.
  const reach = (key, of, goal, most) => {
    let [lo, hi] = [-most, most];
    for (let i = 0; i < 9; i++) { const mid = (lo + hi) / 2; if (of({ ...tone, [key]: mid }) < goal) lo = mid; else hi = mid; }
    return (lo + hi) / 2;
  };
  // How far it is from the darkest to the brightest.
  const wide = (t) => measure(t, 0.99) - measure(t, 0.01);
  const now = wide(tone);
  if (now < 0.68) tone.contrast = reach('contrast', wide, now + 0.6 * (0.8 - now), 40);

  const middle = measure(tone, 0.5);
  // Dark all over is too little light. Dark with something bright in it is a night, or somebody in
  // front of a window; only the dark part is raised there, and a little.
  if (middle < 0.2 && measure(tone, 0.98) > 0.6) tone.shadows = Math.min(30, (0.3 - middle) * 110);
  else if (middle < 0.3) {
    const raise = () => { tone.light = reach('light', (t) => measure(t, 0.5), 0.36, 50); };
    raise();
    // Contrast pushes down what is still dark then. In a picture that is nearly black this takes away more than it gives:
    // without it there is more between the darkest and the brightest.
    const { contrast, ...without } = tone;
    if (contrast && wide(without) >= wide(tone)) { delete tone.contrast; raise(); }
  }
  else if (middle > 0.8 && measure(tone, 0.05) > 0.5) tone.light = reach('light', (t) => measure(t, 0.5), 0.74, 40);

  // Pale is not the same as grey: there has to be some colour to strengthen. In the dark there never
  // is much, so that part does not count.
  const eyes = own.map(toEye);
  const seen = eyes.filter(([L]) => L > 0.35);
  const strong = seen.reduce((n, [, a, b]) => n + Math.hypot(a, b), 0) / seen.length;
  if (seen.length > 0.2 * own.length && strong > 0.006 && strong < 0.02) tone.vibrance = Math.min(25, (0.02 - strong) * 2500);

  // What is nearly grey is likely grey: walls, streets, clouds, shirts.
  const greyish = own.filter((_, i) => { const [L, a, b] = eyes[i]; return L > 0.3 && L < 0.97 && Math.hypot(a, b) < 0.065; });
  const cast = greyish.length > 0.12 * own.length ? rounded(neutral([0, 1, 2].map((i) => greyish.reduce((n, c) => n + c[i], 0)))) : {};
  return { tone: rounded(tone), ...(Object.values(cast).some((v) => Math.abs(v) >= 15) ? { cast } : {}) };
}

// ---- matching

// What tells how a picture looks as a whole. Each of these follows one of the settings.
const mean = (pixels, of) => { let n = 0; for (const c of pixels) n += of(c); return n / pixels.length; };
const means = (pixels) => [0, 1, 2].map((i) => mean(pixels, (c) => c[i]) + 0.01);
const FACTS = {
  warmth: (pixels) => { const [r, , b] = means(pixels); return Math.log(r / b); },
  tint: (pixels) => { const [r, g, b] = means(pixels); return Math.log((r * b) / g ** 2); },
  light: (pixels) => at(lumas(pixels), 0.5),
  contrast: (pixels) => { const all = lumas(pixels); return at(all, 0.9) - at(all, 0.1); },
  saturation: (pixels) => mean(pixels, (c) => Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2])),
};

// No picture is turned upside down for the sake of another one. Only black and white goes all the way.
const MOST = { warmth: [-60, 60], tint: [-60, 60], light: [-60, 60], contrast: [-60, 60], saturation: [-100, 60] };
const [ROUNDS, SAMPLE] = [8, 700];

// The settings that make one picture look like the other, which hold only for pictures of the same
// kind of scene. Both are lists of pixels.
export function match(from, to) {
  const seen = (list) => {
    const rest = lit(list);
    const step = Math.max(1, rest.length / SAMPLE);
    return Array.from({ length: Math.floor(rest.length / step) }, (_, i) => rest[Math.floor(i * step)]);
  };
  const [own, other] = [seen(from), seen(to)];
  if (!own.length || !other.length) return {};
  const goal = Object.fromEntries(Object.keys(MOST).map((k) => [k, FACTS[k](other)]));
  const tone = {};
  const look = (k, v) => FACTS[k](own.map(grade({ ...tone, [k]: v })));
  for (let round = 0; round < ROUNDS; round++) {
    for (const [k, ends] of Object.entries(MOST)) {
      let [lo, hi] = ends;
      const [least, most] = [look(k, lo), look(k, hi)];
      // A grey picture has no colour to strengthen.
      if (most - least < 0.02) { tone[k] = 0; continue; }
      if (goal[k] <= least) { tone[k] = lo; continue; }
      for (let i = 0; i < 8; i++) {
        const mid = (lo + hi) / 2;
        if (look(k, mid) < goal[k]) lo = mid; else hi = mid;
      }
      tone[k] = (lo + hi) / 2;
    }
  }
  return rounded(tone);
}
