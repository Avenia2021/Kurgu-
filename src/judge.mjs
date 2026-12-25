// What the measures of sight.mjs mean: how good a moment is to look at, and what is wrong with it.

const between = (lo, hi) => (v) => Math.max(0, Math.min(1, (v - lo) / (hi - lo)));
// Of measures of which some may be missing.
export const middle = (list) => { const s = list.filter((v) => !Number.isNaN(v)).sort((a, b) => a - b); return s.length ? (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2 : NaN; };

// From 0 to 100, more is better: a picture out of focus is under 35, one that swings about so that it hurts to
// watch under 25. NaN: it cannot be told. Photos of all kinds that were blurred step by step have a focus of 0.87 and
// more as they are, 0.55 when everybody sees that they are not sharp (3.5 points of a Full HD picture), and never
// less than 0.38.
export const sharpness = (focus) => 100 * between(0.38, 0.85)(focus);
export const steadiness = (shake) => 100 * (1 - between(0, 0.6)(shake));
// How much closer a picture that is held still may come next, if so many percent were not enough.
export const closerThan = (most) => [10, 20, 30].find((n) => n > most);
// How much moves besides the camera, 0 to 100. Little things count: a face that speaks is about 20.
export const liveliness = (change) => 100 * Math.sqrt(between(0, 0.25)(change));

// A shot with too little light has no bright place at all. A street at night has its lamps, a dark screen its letters.
const [BLACK, DARK] = [0.08, 0.4];
export const SHAKY = 25;
export const CALM = 95; // from here on there is nothing to hold still
const FAULTS = [
  ['black', (s, k) => s.high[k] < BLACK],
  ['dark', (s, k) => s.high[k] >= BLACK && s.high[k] < DARK],
  ['blurred', (s, k) => sharpness(s.focus[k]) < 35],
  ['shaky', (s, k) => steadiness(s.shake[k]) < SHAKY],
];
// So much of the picture is pure white: burnt out, or a page.
const WHITE = 0.35;

// What is wrong from moment a up to b, each { name, all: whether it is so all along, spans: the moments from where to where }.
export function troublesIn(s, a, b) {
  return FAULTS.flatMap(([name, bad]) => {
    const spans = [];
    let n = 0;
    for (let k = a; k < b; k++) {
      if (!bad(s, k)) continue;
      n++;
      if (spans.length && k - spans.at(-1)[1] <= 1) spans.at(-1)[1] = k + 1; else spans.push([k, k + 1]);
    }
    if (n >= 0.8 * (b - a)) return [{ name, all: true, spans: [[a, b]] }];
    const long = spans.filter(([p, q]) => q - p >= 2);
    return long.length ? [{ name, all: false, spans: long }] : [];
  });
}
// The same in words, with the seconds.
export function faultsIn(s, a, b) {
  const found = troublesIn(s, a, b).map(({ name, all, spans }) => (all ? name : `${name} ${spans.slice(0, 3).map((x) => x.map((k) => (k * s.every).toFixed(1)).join('-')).join(' ')}${spans.length > 3 ? ' and more' : ''}`));
  const white = middle(Array.from(s.burnt.subarray(a, b)));
  return white > WHITE ? [...found, `${Math.round(white * 100)}% white`] : found;
}

// The measures of the moments from a up to b, each as one number.
export function sum(s, a, b) {
  const of = (key) => Array.from(s[key].subarray(a, b));
  const mean = (list) => list.reduce((x, y) => x + y, 0) / list.length;
  return { sharp: sharpness(middle(of('focus'))), steady: steadiness(middle(of('shake'))), light: 100 * mean(of('light')), moves: liveliness(mean(of('change'))) };
}

// What the camera did from moment a up to b, if that is much. In percent of the longer side of the picture.
export function cameraIn(s, a, b) {
  // Where it is swung about it goes nowhere.
  if (middle(Array.from(s.shake.subarray(a, b))) > 2) return [];
  const [x, y, grow] = ['dx', 'dy', 'grow'].map((key) => s[key].subarray(a, b).reduce((n, v) => n + v, 0));
  const way = Math.abs(x) >= 15 && Math.abs(x) >= Math.abs(y) ? `pans ${x > 0 ? 'right' : 'left'}` : Math.abs(y) >= 12 ? `tilts ${y > 0 ? 'down' : 'up'}` : '';
  return [way, grow >= 25 ? 'moves closer' : grow <= -20 ? 'moves away' : ''].filter(Boolean);
}

// How much a moment is worth showing, 0 to 1. Whatever is badly wrong spoils it; it gets better where something
// moves or, for "talk" of the time, somebody speaks.
export function worth(s, k, talk = 0) {
  const or = (v, unknown) => (Number.isNaN(v) ? unknown : v);
  // What is out of focus is still worth something to who has nothing else, unless nothing can be made out at all.
  const sharp = or(0.06 * between(0.34, 0.4)(s.focus[k]) + 0.94 * between(30, 80)(sharpness(s.focus[k])), 0.25);
  const steady = or(1 - between(0.1, 0.6)(s.shake[k]), 0.3);
  const light = s.high[k] < DARK ? 0.15 : s.light[k] < 0.15 || s.burnt[k] > WHITE ? 0.6 : 1;
  return sharp * steady * light * (0.5 + 0.5 * Math.max(between(0, 45)(liveliness(s.change[k])), 0.8 * talk));
}
