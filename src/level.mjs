// Makes everybody who speaks equally loud: the one beside the microphone and the one across the room. A recording is taken
// apart once into stretches in which somebody speaks, and it is noted how loud each of them is. Stretches that are about
// equally loud and near each other are one person: they are moved together, so that a word that is stressed stays so.
import { openSound, RATE } from './audio.mjs';
import { HOP } from './denoise.mjs';
import { levelsAt } from './voice.mjs';

const PER = RATE / HOP; // steps a second
const steps = (seconds) => Math.round(seconds * PER);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const db = (v) => -0.691 + 10 * Math.log10(v + 1e-12);
const quantile = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];

// ---- how loud it is, as an ear hears it

// The weights of loudness meters (ITU-R BS.1770), but without what lies below a voice.
function highpass(hz) {
  const w = (2 * Math.PI * hz) / RATE;
  const [c, al] = [Math.cos(w), Math.sin(w) / Math.SQRT2];
  return [(1 + c) / 2, -(1 + c), (1 + c) / 2, -2 * c, 1 - al].map((v) => v / (1 + al));
}
const FILTERS = [[1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241, 0.73248077421585], highpass(110)];

function loudness({ length, read }) {
  const n = Math.floor(length / HOP);
  const power = new Float64Array(n);
  const past = [0, 1].map(() => FILTERS.map(() => new Float64Array(4)));
  const MANY = 128; // steps that are read at once
  for (let h = 0; h < n; h += MANY) {
    const many = Math.min(MANY, n - h);
    const x = read(h * HOP, many * HOP);
    for (const ch of [0, 1]) FILTERS.forEach(([b0, b1, b2, a1, a2], f) => {
      let [x1, x2, y1, y2] = past[ch][f];
      for (let i = ch; i < x.length; i += 2) { const v = x[i]; const y = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = v; y2 = y1; y1 = y; x[i] = y; }
      past[ch][f].set([x1, x2, y1, y2]);
    });
    for (let k = 0; k < many; k++) { let sum = 0; for (let i = 2 * k * HOP, end = i + 2 * HOP; i < end; i++) sum += x[i] * x[i]; power[h + k] = sum / HOP; }
  }
  return power;
}

// ---- who speaks when

const [ALONE, PAUSE, SHORT] = [0.25, 0.16, 0.5].map(steps); // the least of a stretch, a pause that ends one, the least of a person
const APART = 5; // so many dB between two who speak without a pause
const ALIKE = 4; // what differs by less, dB, is rather one person who stresses something

// Whether something swings as a voice does, 70 to 400 times a second, in at least a quarter of some moments.
function isVoice(read, where) {
  const EACH = 6;
  const some = where.filter((_, i) => i % Math.max(1, Math.floor(where.length / 12)) === 0).slice(0, 12);
  let found = 0;
  for (const h of some) {
    const x = read(h * HOP - HOP, 4 * HOP);
    const y = Float64Array.from({ length: Math.floor(x.length / 2 / EACH) }, (_, i) => { let sum = 0; for (let k = 0; k < 2 * EACH; k++) sum += x[2 * EACH * i + k]; return sum; });
    const mean = y.reduce((s, v) => s + v, 0) / y.length;
    y.forEach((v, i) => { y[i] = v - mean; });
    let best = 0;
    for (let lag = 20; lag <= 114; lag++) {
      let [xy, xx, yy] = [0, 0, 0];
      for (let i = lag; i < y.length; i++) { xy += y[i] * y[i - lag]; xx += y[i] * y[i]; yy += y[i - lag] * y[i - lag]; }
      best = Math.max(best, xy / Math.sqrt(xx * yy + 1e-18));
    }
    if (best > 0.55) found++;
  }
  return found >= some.length / 4;
}

// How loud the words of a stretch are: the pauses between them and the room behind them do not count.
function levelOf(power, a, b) {
  const own = power.slice(a, b).sort();
  const least = quantile(own, 0.95) / 10 ** 1.2;
  let [sum, n] = [0, 0];
  for (let h = a; h < b; h++) if (power[h] >= least) { sum += power[h]; n++; }
  return { loud: db(sum / n), much: n, least };
}

// Where one speaks after another without a pause: the place that parts the loud from the quiet best.
function parted(power, a, b) {
  const { least } = levelOf(power, a, b);
  const x = Array.from(power.slice(a, b), (v) => Math.max(db(v), db(least) - 25));
  const sums = [0];
  for (const v of x) sums.push(sums.at(-1) + v);
  let [best, at] = [0, 0];
  for (let k = SHORT; k <= x.length - SHORT; k++) {
    const [l, r] = [sums[k] / k, (sums.at(-1) - sums[k]) / (x.length - k)];
    const score = Math.abs(l - r) * Math.sqrt((k * (x.length - k)) / x.length);
    if (score > best) [best, at] = [score, k];
  }
  if (!at) return [[a, b]];
  // Between two words, if there is such a place near.
  let cut = a + at;
  for (let h = cut - steps(0.15); h <= cut + steps(0.15); h++) if (h > a && h < b && power[h] < power[cut]) cut = h;
  if (cut - a < SHORT || b - cut < SHORT || Math.abs(levelOf(power, a, cut).loud - levelOf(power, cut, b).loud) < APART) return [[a, b]];
  return [...parted(power, a, cut), ...parted(power, cut, b)];
}

// The stretches of a sound in which somebody speaks: { a, b: from and to, in seconds, loud: LUFS, own: the same as voice.mjs measures }.
export function phrasesOf(pcm) {
  const sound = openSound(pcm);
  try {
    const raw = loudness(sound);
    const power = raw.map((_, i) => { let [sum, n] = [0, 0]; for (let k = Math.max(0, i - 2); k <= Math.min(raw.length - 1, i + 2); k++) { sum += raw[k]; n++; } return sum / n; });
    // What is always there, for every ten seconds and those around them.
    const block = steps(10);
    const floor = Array.from({ length: Math.ceil(power.length / block) }, (_, i) => quantile(power.slice(Math.max(0, (i - 1) * block), (i + 2) * block).filter((v) => v > 1e-9).sort(), 0.1) ?? 0);
    const isLoud = (h) => power[h] > 1e-6 && power[h] > floor[Math.floor(h / block)] * 10 ** 0.8;
    const runs = [];
    for (let h = 0; h < power.length; h++) {
      if (!isLoud(h)) continue;
      if (runs.length && h - runs.at(-1)[1] < PAUSE) runs.at(-1)[1] = h + 1; else runs.push([h, h + 1]);
    }
    const spoken = runs.filter(([a, b]) => b - a >= ALONE).flatMap(([a, b]) => parted(power, a, b)).flatMap(([a, b]) => {
      const { loud, much, least } = levelOf(power, a, b);
      const where = Array.from({ length: b - a }, (_, i) => a + i).filter((h) => power[h] >= least);
      if (!isVoice(sound.read, where)) return [];
      const own = levelsAt(sound.read, a, b - a);
      let [sum, all] = [0, 0];
      for (const h of where) { const p = 10 ** (own[h - a] / 10); sum += p * own[h - a]; all += p; }
      return [{ a, b, loud, own: sum / all, much }];
    });
    if (!spoken.length) return [];
    // Somebody far behind the others is not one of them.
    const sorted = [...spoken].sort((x, y) => y.loud - x.loud);
    let left = 0.2 * spoken.reduce((s, x) => s + x.much, 0);
    const main = sorted.find((x) => (left -= x.much) <= 0).loud;
    const heard = spoken.filter((x) => x.loud > main - 22);
    const round = (v, n = 100) => Math.round(v * n) / n;
    return heard.map((x) => {
      let [loud, own, all] = [0, 0, 0];
      for (const y of heard) {
        const w = y.much * Math.exp(-(((x.a + x.b - y.a - y.b) / 2 / steps(20)) ** 2) - ((x.loud - y.loud) / ALIKE) ** 2);
        loud += w * y.loud; own += w * y.own; all += w;
      }
      return { a: round(x.a / PER, 1000), b: round(x.b / PER, 1000), loud: round(loud / all), own: round(own / all) };
    });
  } finally { sound.close(); }
}

// ---- what is done to it

const [DOWN, UP] = [-15, 20]; // the most, dB

// A line through the stretches: what of() says holds for as long as somebody speaks, and changes in the pauses. With
// [seconds, value] for every bend.
function bends(phrases, of) {
  const out = [];
  phrases.forEach((x, i) => {
    const before = i ? (x.a - phrases[i - 1].b) / 2 : Infinity;
    const after = i < phrases.length - 1 ? (phrases[i + 1].a - x.b) / 2 : Infinity;
    // A word begins softly and dies away. Without a pause it changes within 60 ms.
    const from = x.a - (before > 0.03 ? Math.min(0.06, before - 0.02) : before - 0.03);
    const to = x.b + (after > 0.03 ? Math.min(0.12, after - 0.01) : after - 0.03);
    out.push([from, of(x)], [Math.max(from, to), of(x)]);
  });
  return out;
}
// How much louder a stretch gets: as loud as is wanted, if that is not too far away.
export const gainFor = (x, target) => clamp(target - x.loud, DOWN, UP);
export const gainsOf = (phrases, target) => bends(phrases, (x) => gainFor(x, target));
export const aimsOf = (phrases) => bends(phrases, (x) => x.own);

// The value of such a line at any moment. It is asked for one moment after the other.
export function along(points) {
  let i = 0;
  return (t) => {
    if (i && t < points[i - 1][0]) i = 0;
    while (i < points.length && points[i][0] <= t) i++;
    if (!i) return points[0][1];
    if (i === points.length) return points.at(-1)[1];
    const [[t0, a], [t1, b]] = [points[i - 1], points[i]];
    return a + ((b - a) * (t - t0)) / (t1 - t0);
  };
}

// Changes how loud stereo samples are that begin at a sample of the sound.
const FEW = 64;
export function leveller(points) {
  const at = along(points);
  const gain = (sample) => 10 ** (at(sample / RATE) / 20);
  return (x, from) => {
    let next = gain(from);
    for (let i = 0; i < x.length / 2; i += FEW) {
      const now = next;
      const n = Math.min(FEW, x.length / 2 - i);
      next = gain(from + i + n);
      for (let k = 0; k < n; k++) { const g = now + ((next - now) * k) / n; x[2 * (i + k)] *= g; x[2 * (i + k) + 1] *= g; }
    }
    return x;
  };
}
