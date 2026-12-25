// The beat of a piece of music: when every beat falls and which ones are strong. A beat is where the
// sound suddenly grows, in the bass or anywhere above it, again and again after the same time (after
// Ellis, "Beat Tracking by Dynamic Programming", 2007).
import { closeSync, openSync, readSync } from 'node:fs';
import { fft, SIZE } from './denoise.mjs';

// That of audio.mjs, which cannot be asked: it needs the timeline, and the timeline needs this.
const RATE = 48000;
const HOP = 480;
const PER = RATE / HOP; // readings a second
// From 40 Hz to 10 kHz, at least one frequency of the transform wide.
const EDGES = [...new Set(Array.from({ length: 33 }, (_, i) => Math.round((40 * 250 ** (i / 32) * SIZE) / RATE)))];
const BANDS = EDGES.length - 1;
const BASS = EDGES.findIndex((e) => (e * RATE) / SIZE >= 160);
// Where chords are told apart: single frequencies from 94 Hz to 2 kHz, ten times a second.
const [LOW, HIGH] = [4, 85];
const TONES = HIGH - LOW;
const SLOT = PER / 10;
const WINDOW = Float64Array.from({ length: SIZE }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / SIZE));
const [SLOWEST, FASTEST] = [60, 200]; // beats a minute

// How strong every band is, PER times a second, and every tone. Two moments go through one transform.
function strengths(pcm) {
  const fd = openSync(pcm, 'r');
  try {
    const block = HOP * 1000;
    const bytes = Buffer.alloc((block + SIZE) * 4);
    const x = new Int16Array(bytes.buffer, bytes.byteOffset, bytes.length / 2);
    const mono = new Float64Array(block + SIZE);
    const [re, im] = [new Float64Array(SIZE), new Float64Array(SIZE)];
    const parts = [];
    for (let from = 0; ; from += block) {
      const got = Math.floor(readSync(fd, bytes, 0, bytes.length, from * 4) / 4);
      const n = Math.min(1000, Math.floor((got - SIZE) / HOP) + 1);
      if (n < 1) break;
      for (let i = 0; i < got; i++) mono[i] = (x[2 * i] + x[2 * i + 1]) / 65536;
      const out = new Float32Array(n * BANDS);
      const notes = new Float32Array(Math.ceil(n / SLOT) * TONES);
      for (let t = 0; t < n; t += 2) {
        const [a, b] = [t * HOP, Math.min(t + 1, n - 1) * HOP];
        for (let i = 0; i < SIZE; i++) { re[i] = mono[a + i] * WINDOW[i]; im[i] = mono[b + i] * WINDOW[i]; }
        fft(re, im);
        for (let k = 0; k < BANDS; k++) {
          let [p, q] = [0, 0];
          for (let f = EDGES[k]; f < EDGES[k + 1]; f++) {
            const m = SIZE - f;
            p += (re[f] + re[m]) ** 2 + (im[f] - im[m]) ** 2;
            q += (im[f] + im[m]) ** 2 + (re[m] - re[f]) ** 2;
          }
          out[t * BANDS + k] = p;
          if (t + 1 < n) out[(t + 1) * BANDS + k] = q;
        }
        const slot = Math.floor(t / SLOT) * TONES;
        for (let f = LOW; f < HIGH; f++) { const m = SIZE - f; notes[slot + f - LOW] += Math.sqrt(re[f] * re[f] + im[f] * im[f] + re[m] * re[m] + im[m] * im[m]); }
      }
      parts.push([out, notes]);
      if (n < 1000) break;
    }
    return { bands: joined(parts.map(([a]) => a)), tones: joined(parts.map(([, b]) => b)) };
  } finally { closeSync(fd); }
}
function joined(parts) {
  const all = new Float32Array(parts.reduce((n, a) => n + a.length, 0));
  let at = 0;
  for (const a of parts) { all.set(a, at); at += a.length; }
  return all;
}

// How much louder it gets at every moment, over all bands and in the bass alone.
function rises(all) {
  const n = all.length / BANDS;
  let top = 0;
  for (let i = 0; i < all.length; i++) if (all[i] > top) top = all[i];
  const floor = Math.max(top * 1e-6, 1e-12);
  const db = new Float32Array(all.length);
  for (let i = 0; i < all.length; i++) db[i] = 10 * Math.log10(Math.max(all[i], floor));
  const [whole, bass] = [new Float64Array(n), new Float64Array(n)];
  for (let t = 1; t + 1 < n; t++) {
    for (let k = 0; k < BANDS; k++) {
      const d = db[(t + 1) * BANDS + k] - db[(t - 1) * BANDS + k];
      if (d <= 0) continue;
      whole[t] += d;
      if (k < BASS) bass[t] += d;
    }
  }
  return { whole, bass };
}

// What stands out from the second around it, softened a little and in units of its own spread.
function standOut(x) {
  const n = x.length;
  const sums = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) sums[i + 1] = sums[i] + x[i];
  const y = new Float64Array(n);
  const near = PER / 2;
  for (let i = 0; i < n; i++) {
    const [a, b] = [Math.max(0, i - near), Math.min(n, i + near + 1)];
    y[i] = Math.max(0, x[i] - (sums[b] - sums[a]) / (b - a));
  }
  const z = new Float64Array(n);
  let sum = 0;
  for (let i = 0; i < n; i++) { z[i] = ((y[i - 1] ?? 0) + 2 * y[i] + (y[i + 1] ?? 0)) / 4; sum += z[i] * z[i]; }
  const spread = Math.sqrt(sum / n) || 1;
  for (let i = 0; i < n; i++) z[i] /= spread;
  return z;
}

// How alike the sound is to itself some readings later, 1 for the same.
function likeness(x, most) {
  let mean = 0;
  for (let i = 0; i < x.length; i++) mean += x[i] / x.length;
  const out = new Float64Array(most + 2);
  for (let lag = 0; lag < out.length; lag++) {
    let sum = 0;
    for (let i = lag; i < x.length; i++) sum += (x[i] - mean) * (x[i - lag] - mean);
    out[lag] = sum / Math.max(1, x.length - lag);
  }
  for (let lag = out.length - 1; lag >= 0; lag--) out[lag] /= out[0] || 1;
  return out;
}

// How well beats that lie p readings apart fit what is alike.
const fits = (like) => {
  const at = (t) => { const i = Math.floor(t); return like[i] + (like[i + 1] - like[i]) * (t - i); };
  return (p, times) => { let sum = 0; for (let k = 1; k <= times; k++) sum += at(k * p); return sum / times; };
};

// Readings from one beat to the next. Twice and half as fast fit nearly as well; near 120 a minute is
// what people tap to.
function period(like) {
  const fit = fits(like);
  let best = { v: -Infinity, p: 0 };
  for (let p = (60 * PER) / FASTEST; p <= (60 * PER) / SLOWEST; p += 0.1) {
    const v = fit(p, 4) * Math.exp(-0.5 * (Math.log2(p / (PER / 2)) / 0.9) ** 2);
    if (v > best.v) best = { v, p };
  }
  let fine = { v: -Infinity, p: best.p };
  for (let p = best.p - 0.6; p <= best.p + 0.6; p += 0.01) { const v = fit(p, 8); if (v > fine.v) fine = { v, p }; }
  return { p: fine.p, sure: fit(fine.p, 4) };
}

const LAGS = Math.ceil((8 * 60 * PER) / SLOWEST) + 8;
// Half or twice as fast and the like is the same beat, counted in another way, and a little faster
// is a band that sways.
const RATIOS = [1, 2, 3, 3 / 2, 4 / 3];
const isSame = (p, q) => RATIOS.some((r) => Math.abs(Math.log(Math.max(p, q) / Math.min(p, q) / r)) < (r === 1 ? 0.08 : 0.03));

// Where the tempo changes for good: every stretch of the music with its period. Sixteen seconds at a
// time are looked at; to change has to pay for more than one of them.
function stretches(x, { p, sure }) {
  const [look, step] = [16 * PER, 8 * PER];
  const views = [];
  for (let a = 0; a + look <= x.length; a += step) views.push({ a, b: a + look });
  const single = [{ from: 0, p, sure }];
  if (views.length < 2) return single;
  for (const v of views) { v.like = likeness(x.subarray(v.a, v.b), LAGS); v.own = period(v.like); v.fit = fits(v.like); }
  const kinds = [p];
  for (const { own } of views) if (own.sure > 0.3 && !kinds.some((q) => isSame(q, own.p))) kinds.push(own.p);
  if (kinds.length === 1) return single;
  const around = (fit, q, times = 4) => { let best = { v: -Infinity }; for (let d = -0.02; d <= 0.02; d += 0.002) { const v = fit(q * (1 + d), times); if (v > best.v) best = { v, p: q * (1 + d) }; } return best; };
  // The best way through all views, every change at a price.
  let row = kinds.map(() => 0);
  const back = views.map((v) => {
    const top = row.indexOf(Math.max(...row));
    const came = row.map((r, k) => (r >= row[top] - 0.5 ? k : top));
    row = kinds.map((q, k) => around(v.fit, q).v + (came[k] === k ? row[k] : row[top] - 0.5));
    return came;
  });
  const way = [];
  for (let i = views.length - 1, k = row.indexOf(Math.max(...row)); i >= 0; i--) { way[i] = k; k = back[i][k]; }
  const out = [{ from: 0, kind: way[0] }];
  for (let i = 1; i < way.length; i++) {
    if (way[i] === way[i - 1]) continue;
    // Up to the change every beat has one before it, from there on one behind it.
    const [was, now] = [Math.round(kinds[way[i - 1]]), Math.round(kinds[way[i]])];
    const [a, b] = [Math.max(views[i - 1].a, was), Math.min(views[i].b, x.length - now)];
    let [sum, best, at] = [0, -Infinity, a];
    for (let t = a; t < b; t++) { sum += x[t] * x[t - was] - x[t] * x[t + now]; if (sum > best) { best = sum; at = t + 1; } }
    out.push({ from: Math.max(at, out.at(-1).from + 1), kind: way[i] });
  }
  return out.map(({ from, kind }, i) => {
    const like = likeness(x.subarray(from, out[i + 1]?.from ?? x.length), LAGS);
    return { from, p: around(fits(like), kinds[kind], 8).p, sure: around(fits(like), kinds[kind]).v };
  });
}

// The row of moments that stand out most and lie about one period apart.
function follow(x, parts) {
  const n = x.length;
  const score = new Float64Array(n);
  const from = new Int32Array(n).fill(-1);
  let [p, near, far, cost, next] = [0, 0, 0, null, 0];
  for (let t = 0; t < n; t++) {
    if (parts[next]?.from <= t) {
      p = parts[next++].p;
      [near, far] = [Math.round(p / 2), Math.round(p * 2)];
      cost = Float64Array.from({ length: far + 1 }, (_, d) => (d ? 100 * Math.log(d / p) ** 2 : Infinity));
    }
    let [best, where] = [0, -1];
    for (let d = near; d <= far && d <= t; d++) {
      const v = score[t - d] - cost[d];
      if (v > best) { best = v; where = t - d; }
    }
    score[t] = x[t] + best;
    from[t] = where;
  }
  let last = n - 1;
  for (let t = Math.max(0, n - Math.round(p)); t < n; t++) if (score[t] > score[last]) last = t;
  const beats = [];
  for (let t = last; t >= 0; t = from[t]) { beats.push(t); if (from[t] < 0) break; }
  return beats.reverse();
}

// How much other tones there are after every beat than before it: chords change where a bar begins.
function changes(tones, beats, p) {
  const slots = tones.length / TONES;
  const between = [...beats, beats.at(-1) + p].slice(0, -1).map((t, i) => {
    const sum = new Float64Array(TONES);
    const [a, b] = [Math.ceil(t / SLOT), Math.floor((beats[i + 1] ?? t + p) / SLOT)];
    for (let s = Math.min(a, slots - 1); s < Math.min(Math.max(b, a + 1), slots); s++) for (let k = 0; k < TONES; k++) sum[k] += tones[s * TONES + k];
    const size = Math.hypot(...sum) || 1;
    return sum.map((v) => v / size);
  });
  return between.map((v, i) => { let same = 0; if (!i) return 0; for (let k = 0; k < TONES; k++) same += v[k] * between[i - 1][k]; return 1 - same; });
}

// Every beat in seconds with how strong it is. sure: how much alike one beat's time is to the next.
export function findBeats(pcm) {
  const { bands, tones } = strengths(pcm);
  const { whole, bass } = rises(bands);
  if (whole.length < 4 * PER) return { sure: 0, bpm: 0, beats: [], accents: [], parts: [] };
  const [x, low] = [standOut(whole), standOut(bass)];
  const parts = stretches(x, period(likeness(x, LAGS)));
  const beats = follow(x, parts);
  const long = parts.map(({ from }, i) => (parts[i + 1]?.from ?? x.length) - from);
  const [main, { p }] = [parts[long.indexOf(Math.max(...long))], parts.at(-1)];
  const even = (list) => { const mean = list.reduce((n, v) => n + v, 0) / list.length || 1; return list.map((v) => Math.min(4, v / mean)); };
  const [kicks, chords] = [even(beats.map((t) => Math.max(low[t - 1] ?? 0, low[t], low[t + 1] ?? 0))), even(changes(tones, beats, p))];
  return {
    sure: parts.reduce((n, x, i) => n + x.sure * long[i], 0) / long.reduce((n, v) => n + v, 0),
    bpm: (60 * PER) / main.p,
    // From which beat on which tempo holds.
    parts: parts.map((x, i) => ({ from: i ? Math.max(0, beats.findIndex((t) => t >= x.from)) : 0, bpm: (60 * PER) / x.p })),
    // The sound is found growing one reading before the ear hears it.
    beats: beats.map((t) => ((t + 1) * HOP + SIZE / 2) / RATE),
    accents: beats.map((_, i) => kicks[i] + chords[i]),
  };
}

// Made-up music came to 0.7 and more, talk and noise to a few hundredths.
export const hasBeat = (found) => found.sure > 0.15 && found.beats.length > 3;

// Which of every n beats is the strong one, counted from the first beat.
export function strongest(accents, n) {
  const sums = new Float64Array(n);
  accents.forEach((a, i) => { sums[i % n] += a / Math.ceil((accents.length - (i % n)) / n); });
  return sums.indexOf(Math.max(...sums));
}

const partsOf = ({ parts, bpm }) => (parts?.length ? parts : [{ from: 0, bpm }]);
// Which beats these are when every nth counts. After a change of the tempo they are counted anew.
export function strong(found, n) {
  const parts = partsOf(found);
  return new Set(parts.flatMap(({ from }, k) => {
    const accents = found.accents.slice(from, parts[k + 1]?.from);
    const first = n > 1 ? strongest(accents, n) : 0;
    return accents.map((_, i) => i).filter((i) => i % n === first).map((i) => from + i);
  }));
}
// The tempo at a moment of the music, and all of it in words.
export const tempoAt = (found, t) => partsOf(found).findLast(({ from }) => !from || found.beats[from] <= t).bpm;
export const tempoText = (found) => partsOf(found).map(({ from, bpm }, i) => (i ? `from ${found.beats[from].toFixed(2)} on ${bpm.toFixed(1)}` : `${bpm.toFixed(1)} a minute`)).join(', ');

// The beats of a piece of music as it lies on the timeline, every nth of them, in frames.
export function beatsUnder(found, m, fps, every = 1) {
  const these = strong(found, every);
  return found.beats.filter((_, i) => these.has(i)).map((t) => Math.round(t * fps)).filter((f) => f >= m.in && f < m.out).map((f) => f - m.in + m.at);
}
