// Makes somebody who speaks easy to understand. What a voice sounds like in a recording is measured once, from moments
// spread over all of it: how loud it is, how its frequencies are shared out, how long the room goes on sounding. From
// that follows what is done to every window of sound: a dull or thin voice comes nearer to how voices are, quiet words
// come up and loud ones down, a hissing s is softened, and what the room adds after each word is turned down.
import { openSound, RATE } from './audio.mjs';
import { average, HALF, HOP, readings, SIZE } from './denoise.mjs';
import { along } from './level.mjs';

const db = (v) => 10 * Math.log10(v + 1e-12);
const linear = (v) => 10 ** (v / 20);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const quantile = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];

// ---- how loud it is, for every step of the windows

// A sound less itself a third of a millisecond before: what lies below a voice counts little, what makes words most.
const LAG = 16;
const NOTHING = -85;
export function levelsAt(read, from, n) {
  const x = read(from * HOP - LAG, n * HOP + LAG);
  return Float64Array.from({ length: n }, (_, h) => {
    let sum = 0;
    for (let i = 2 * (LAG + h * HOP), end = i + 2 * HOP; i < end; i++) { const d = x[i] - x[i - 2 * LAG]; sum += d * d; }
    return Math.max(NOTHING, db(sum / (2 * HOP)));
  });
}

// ---- what the voice of a recording is like

// Thirds of an octave, and how loud each is in voices: men and women in twelve languages (Byrne and others, 1994).
const BANDS = [63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300, 8000, 10000, 12500, 16000];
const USUAL = [38.6, 43.5, 54.4, 57.7, 56.8, 60.2, 60.3, 59.0, 62.1, 62.1, 60.5, 56.8, 53.7, 53.0, 52.0, 48.7, 48.1, 46.8, 45.6, 44.5, 44.3, 43.7, 43.4, 41.3, 40.7];
const inBands = (r) => BANDS.map((hz) => {
  const [a, b] = [-1, 1].map((e) => (hz * 2 ** (e / 6) * SIZE) / RATE);
  let sum = 0;
  for (let k = Math.floor(a + 0.5); k <= Math.min(HALF, Math.ceil(b - 0.5)); k++) sum += r[k] * Math.max(0, Math.min(b, k + 0.5) - Math.max(a, k - 0.5));
  return sum;
});

// So many windows are one moment, about two seconds, and so many moments are looked at.
const [WINDOWS, MOMENTS] = [47, 150];
const STEPS = (WINDOWS * SIZE) / HOP;

// How long a room goes on sounding, in seconds until it is 60 dB down: words end at once, so that where the sound dies
// away fastest it is the room that is heard.
function lastingOf(moments, floor, above) {
  const found = [];
  for (const levels of moments) {
    const y = levels.map((_, i) => { let sum = 0; for (let k = -2; k <= 2; k++) sum += levels[clamp(i + k, 0, levels.length - 1)]; return sum / 5; });
    for (let i = 1; i < y.length - 1; i++) {
      if (y[i] < above + 3 || y[i] < y[i - 1] || y[i] <= y[i + 1]) continue;
      let end = i;
      while (end + 1 < y.length && y[end + 1] <= y[end] + 0.3 && y[end + 1] > floor + 3) end++;
      let from = i;
      // The word itself ends faster than the room does, so its first 5 dB do not count.
      while (from < end && y[from] > y[i] - 5) from++;
      const n = end - from + 1;
      if (n >= 4 && y[from] - y[end] >= 6) {
        const mid = (n - 1) / 2;
        let [xy, xx] = [0, 0];
        for (let k = 0; k < n; k++) { xy += (k - mid) * y[from + k]; xx += (k - mid) ** 2; }
        found.push((-60 * HOP) / RATE / (xy / xx));
      }
      i = end;
    }
  }
  // Where a room is so loud that there is hardly a pause, the few there are have to do.
  return found.length < 2 ? 0 : quantile(found.sort((a, b) => a - b), found.length < 8 ? 0.5 : 0.35);
}

// How loud the words are among some levels, and how many of the steps are words. Loud steps count for more, and the end of a
// word that dies away in the room for almost nothing, or it would be taken for a quiet word and brought up.
const FADING = 12;
function wordsIn(levels, above, weight = () => 1) {
  let [sum, all] = [0, 0];
  levels.forEach((v, i) => { if (v > above) { const p = weight(i) * 10 ** (v / 10); sum += p * v; all += p; } });
  if (!all) return { level: 0, much: 0 };
  const level = sum / all;
  let much = 0;
  levels.forEach((v, i) => { if (v > above && v > level - FADING) much += weight(i); });
  return { level, much };
}

// What the voice of a recording is like: { above: from how loud on somebody speaks, level: how loud that is on the whole, noisy: how
// loud its pauses are, room: how long it goes on sounding, voice, noise: how much there is in each band }, or null if nobody is heard to speak in it.
export function profileOf(pcm) {
  const { length, read, close } = openSound(pcm);
  try {
    const pieces = Math.max(1, Math.floor(length / (WINDOWS * SIZE)));
    const n = Math.min(MOMENTS, pieces);
    const moments = Array.from({ length: n }, (_, i) => {
      const at = Math.floor(((i + 0.5) * pieces) / n) * WINDOWS * SIZE;
      return { levels: levelsAt(read, at / HOP, STEPS), windows: readings(read(at, WINDOWS * SIZE)) };
    });
    const all = moments.flatMap((m) => [...m.levels]).filter((v) => v > NOTHING).sort((a, b) => a - b);
    if (all.length < 40) return null;
    const [floor, top] = [quantile(all, 0.1), quantile(all, 0.95)];
    // What is much more quiet than the loudest words is no word any more, but what the room makes of one.
    const above = Math.max(floor + Math.max(6, 0.3 * (top - floor)), top - 22);
    const quiet = floor + Math.min(6, 0.35 * (top - floor));
    const [voice, noise] = [[], []];
    for (const { levels, windows } of moments) windows.forEach((r, i) => {
      const own = levels.subarray((i * SIZE) / HOP, ((i + 1) * SIZE) / HOP);
      if (own.every((v) => v > above)) voice.push(r); else if (own.every((v) => v <= quiet && v > NOTHING)) noise.push(r);
    });
    // Every moment counts alike, a loud one no more than a quiet one: they shall meet in the middle.
    const spoken = moments.map((m) => wordsIn(m.levels, above)).filter((w) => w.much >= 10);
    if (voice.length < 10 || !spoken.length) return null;
    const round = (v) => Number(v.toPrecision(5));
    return {
      above: round(above), noisy: noise.length ? round(floor) : null, level: round(spoken.reduce((s, w) => s + w.level, 0) / spoken.length), room: round(lastingOf(moments.map((m) => m.levels), floor, above)),
      voice: inBands(average(voice)).map(round), noise: noise.length ? inBands(average(noise)).map(round) : BANDS.map(() => 0),
    };
  } finally { close(); }
}

// ---- what is done to it

// How far the frequencies are moved at most, dB; how far from the usual a voice may be, for that is its own; and what is
// given to those that make consonants.
const [MOST, OWN, CLEAR] = [9, 2, 2];
// How far words are brought up or down, and over how many steps on both sides that is measured, 0.6 s.
const [RIDE, AROUND] = [10, 56];
// An s may be so much louder than that part of the voice is on the whole, and is lowered so far at most.
const [S_LOW, S_HIGH] = [4500, 11000].map((hz) => Math.round((hz * SIZE) / RATE));
const [SHARP, SOFTEN] = [12, 8];
// What a room adds counts as echo from so many steps on, 53 ms, and is lowered so far at most.
const [LATE, ECHO] = [5, 10];
// In a room each frequency comes and goes by chance, so it is looked at together with so many on both sides of it, 190 Hz.
const BESIDE = 8;

// By how many dB each band goes up or down.
export function shapeOf({ voice, noise }, { strength, cleaned = 0 }) {
  const own = voice.map((v, i) => db(Math.max(v - noise[i], v / 10)));
  const middle = (list) => BANDS.reduce((s, hz, i) => (hz >= 250 && hz <= 4000 ? s + list[i] / 13 : s), 0);
  const [a, b] = [middle(own), middle(USUAL)];
  const off = own.map((v, i) => USUAL[i] - b - (v - a));
  const even = off.map((v, i) => 0.5 * v + 0.25 * (off[Math.max(0, i - 1)] + off[Math.min(off.length - 1, i + 1)]));
  const gain = even.map((v, i) => {
    const hz = BANDS[i];
    const g = Math.sign(v) * Math.max(0, Math.abs(v) - OWN) + (hz >= 2000 && hz <= 5000 ? CLEAR : 0);
    // Nothing is brought up that is below a voice or that is not there: a telephone has nothing above 4000 Hz.
    return clamp(g > 0 ? g * (hz < 160 ? 0 : clamp((45 - off[i]) / 15, 0, 1)) : g, -MOST, MOST) * strength;
  });
  // As loud as before, as an ear hears it.
  const power = (list) => BANDS.reduce((s, hz, i) => s + (hz < 100 ? 0 : voice[i] * (hz < 1600 ? 1 : 2.2) * 10 ** (list[i] / 10)), 0);
  const change = db(power(gain)) - db(power(gain.map(() => 0)));
  // What holds hardly more than noise stays as it is, or the noise would come up with it.
  return gain.map((g, i) => Math.min(g - change, Math.max(0, db(voice[i]) - db(noise[i]) - 8 + cleaned)));
}
const perFrequency = (bands) => Float64Array.from({ length: HALF + 1 }, (_, k) => {
  const at = Math.log2(Math.max(1, (k * RATE) / SIZE));
  const i = BANDS.findIndex((hz) => Math.log2(hz) >= at);
  if (i <= 0) return linear(bands.at(i));
  const [x, y] = [Math.log2(BANDS[i - 1]), Math.log2(BANDS[i])];
  return linear(bands[i - 1] + ((at - x) / (y - x)) * (bands[i] - bands[i - 1]));
});

// What cleaner() asks for every window: speaker(...)(at, power, keep) takes how much of each frequency there is in the
// window that begins at a sample of the source, and changes how much of it is kept.
// aims: how loud somebody speaks at which moment (level.mjs), if those who are more quiet are brought up elsewhere.
export function speaker({ read, profile, by, cleaned = 0, aims }) {
  const strength = by / 100;
  const aim = aims?.length ? along(aims) : () => profile.level;
  const tone = perFrequency(shapeOf(profile, { strength, cleaned }));

  // Levels are read a piece at a time, a little ahead.
  const PIECE = 256;
  const known = new Map();
  const levelAt = (h) => {
    const i = Math.floor(h / PIECE);
    if (!known.has(i)) { known.set(i, levelsAt(read, i * PIECE, PIECE)); for (const k of known.keys()) if (k < i - 1) known.delete(k); }
    return known.get(i)[h - i * PIECE];
  };
  const weight = Float64Array.from({ length: 2 * AROUND + 1 }, (_, i) => Math.cos((Math.PI * (i - AROUND)) / (2 * AROUND + 2)) ** 2);
  const near = new Float64Array(2 * AROUND + 1);
  // Where nobody speaks it goes back to nothing, so that the noise of a pause is not brought up.
  const ride = (h) => {
    for (let i = 0; i < near.length; i++) near[i] = levelAt(h + i - AROUND);
    const { level, much } = wordsIn(near, profile.above, (i) => weight[i]);
    return (clamp(aim((h * HOP) / RATE) - level, -RIDE, RIDE) * much * strength) / (much + 0.06 * AROUND);
  };

  let bright = 0;
  BANDS.forEach((hz, i) => { if (hz >= 5000 && hz <= 10000) bright += profile.voice[i]; });

  // The sound of a room dies away evenly, so what is left of a moment some steps later is known.
  const echo = strength * clamp((profile.room - 0.25) / 0.25, 0, 1);
  const left = echo && 10 ** ((-6 * LATE * HOP) / RATE / profile.room);
  const least = linear(-ECHO * echo) ** 2;
  // A vowel that goes on holds the echo of itself; it stays as loud as it was.
  const again = 1 / Math.sqrt(1 - left);
  const past = Array.from({ length: LATE }, () => new Float64Array(HALF + 1));
  const [flow, dry, sums] = [new Float64Array(HALF + 1), new Float64Array(HALF + 1), new Float64Array(HALF + 2)];
  let turn = 0;

  return (at, power, keep) => {
    if (echo) {
      const old = past[turn];
      for (let k = 0; k <= HALF; k++) sums[k + 1] = sums[k] + power[k] * keep[k] * keep[k];
      for (let k = 0; k <= HALF; k++) {
        const [a, b] = [Math.max(0, k - BESIDE), Math.min(HALF, k + BESIDE)];
        flow[k] = 0.5 * flow[k] + (0.5 * (sums[b + 1] - sums[a])) / (b + 1 - a);
        dry[k] = Math.max(least, 1 - (left * old[k]) / (flow[k] + 1e-12));
        old[k] = flow[k];
      }
      turn = (turn + 1) % LATE;
      for (let k = 0; k <= HALF; k++) keep[k] *= again * Math.sqrt((dry[Math.max(0, k - 1)] + 2 * dry[k] + dry[Math.min(HALF, k + 1)]) / 4);
    }
    let hiss = 0;
    for (let k = S_LOW; k <= S_HIGH; k++) hiss += power[k] * keep[k] * keep[k];
    const over = db(hiss) - db(bright) - SHARP;
    const soft = over > 0 ? linear(-Math.min(SOFTEN, 0.7 * over) * strength) : 1;
    const level = linear(ride(Math.round((at + SIZE / 2) / HOP)));
    for (let k = 0; k <= HALF; k++) keep[k] *= tone[k] * level * (k >= S_LOW && k <= S_HIGH ? soft : 1);
  };
}
