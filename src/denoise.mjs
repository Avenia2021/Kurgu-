// Takes a steady noise off a voice: hiss, hum, a fan, traffic far away. What the noise sounds like is
// learned from the pauses of the recording, where nothing else is heard. Then every moment is taken
// apart into its frequencies, and each is turned down as far as it is noise and not voice (after
// Ephraim and Malah, 1985). Nothing is moved in time.

// 43 ms at 48 kHz: a voice stands still for about that long.
export const SIZE = 2048;
// Every sample lies in four windows.
export const HOP = SIZE / 4;
export const HALF = SIZE / 2;
const WINDOW = Float64Array.from({ length: SIZE }, (_, i) => Math.sin((Math.PI * (i + 0.5)) / SIZE));

// ---- the Fourier transform, in place

const REVERSED = Uint16Array.from({ length: SIZE }, (_, i) => { let r = 0; for (let b = 1; b < SIZE; b <<= 1) { r = (r << 1) | (i & 1); i >>= 1; } return r; });
const COS = Float64Array.from({ length: HALF }, (_, i) => Math.cos((2 * Math.PI * i) / SIZE));
const SIN = Float64Array.from({ length: HALF }, (_, i) => -Math.sin((2 * Math.PI * i) / SIZE));

// Two halvings at once, which reads and writes every number half as often.
export function fft(re, im) {
  for (let i = 0; i < SIZE; i++) {
    const j = REVERSED[i];
    if (j <= i) continue;
    const x = re[i]; re[i] = re[j]; re[j] = x;
    const y = im[i]; im[i] = im[j]; im[j] = y;
  }
  for (let i = 0; i < SIZE; i += 2) {
    const x = re[i + 1]; re[i + 1] = re[i] - x; re[i] += x;
    const y = im[i + 1]; im[i + 1] = im[i] - y; im[i] += y;
  }
  for (let q = 2; q < SIZE; q *= 4) {
    const step = HALF / q;
    for (let k = 0; k < q; k++) {
      const c1 = COS[k * step];
      const s1 = SIN[k * step];
      const c2 = COS[(k * step) / 2];
      const s2 = SIN[(k * step) / 2];
      for (let a = k; a < SIZE; a += 4 * q) {
        const b = a + q;
        const c = b + q;
        const d = c + q;
        let x = re[b] * c1 - im[b] * s1;
        let y = re[b] * s1 + im[b] * c1;
        const ar = re[a] + x; const ai = im[a] + y;
        const br = re[a] - x; const bi = im[a] - y;
        x = re[d] * c1 - im[d] * s1;
        y = re[d] * s1 + im[d] * c1;
        const cr = re[c] + x; const ci = im[c] + y;
        const dr = re[c] - x; const di = im[c] - y;
        x = cr * c2 - ci * s2;
        y = cr * s2 + ci * c2;
        re[a] = ar + x; im[a] = ai + y;
        re[c] = ar - x; im[c] = ai - y;
        x = dr * c2 - di * s2;
        y = dr * s2 + di * c2;
        re[b] = br + y; im[b] = bi - x;
        re[d] = br - y; im[d] = bi + x;
      }
    }
  }
}

// One window of a stereo sound as a complex one, left in re and right in im: a single transform does
// both. The power of the two together in frequency k is what lies at k and at SIZE - k, halved.
const [re, im] = [new Float64Array(SIZE), new Float64Array(SIZE)];
function transform(x, at) {
  for (let i = 0; i < SIZE; i++) { re[i] = x[2 * (at + i)] * WINDOW[i]; im[i] = x[2 * (at + i) + 1] * WINDOW[i]; }
  fft(re, im);
}
const power = (k) => { const m = (SIZE - k) % SIZE; return (re[k] * re[k] + im[k] * im[k] + re[m] * re[m] + im[m] * im[m]) / 2; };

// ---- how much of a frequency to keep

// The gain for a frequency is part * exp(E1(v) / 2): gentle where voice and noise are close. By
// table, times the root of v, which leaves a curve without steep places.
const [PER, UPTO] = [64, 32];
const SOFTER = Float64Array.from({ length: PER * UPTO }, (_, i) => {
  const v = (i + 0.5) / PER;
  const e1 = v < 1
    ? -Math.log(v) - 0.57721566 + v * (0.99999193 - v * (0.24991055 - v * (0.05519968 - v * (0.00976004 - v * 0.00107857))))
    : (Math.exp(-v) / v) * ((v * v + 2.334733 * v + 0.250621) / (v * v + 3.330657 * v + 1.681534));
  return Math.exp(e1 / 2) * Math.sqrt(v);
});
const softer = (v) => (v >= UPTO ? 1 : SOFTER[Math.floor(v * PER)] / Math.sqrt(v));

// How much of each frequency a stereo sound holds, one reading for every SIZE samples.
export function readings(x) {
  const out = [];
  for (let at = 0; 2 * (at + SIZE) <= x.length; at += SIZE) {
    transform(x, at);
    const r = new Float64Array(HALF + 1);
    for (let k = 0; k <= HALF; k++) r[k] = power(k);
    out.push(r);
  }
  return out;
}
export function average(list) {
  const sum = new Float64Array(HALF + 1);
  for (const r of list) for (let k = 0; k <= HALF; k++) sum[k] += r[k] / list.length;
  return sum;
}

// Works through a stereo sound piece by piece. give takes samples and returns those that are ready,
// end the rest; together they are as many as went in. learn tells how much noise each frequency holds
// from here on. by is how far, in dB, it goes down; the voice stays as loud as it was. shape(at, power, keep), if there is
// one, changes how much is kept of each frequency in the window that begins at a sample, counted from "from" on.
export function cleaner({ by, rate = 48_000, from = 0, shape }) {
  const least = 10 ** (-by / 20);
  // No voice reaches below 75 Hz, only wind, steps and motors do.
  const low = Float64Array.from({ length: HALF + 1 }, (_, k) => Math.max(0.05, Math.min(1, ((k * rate) / SIZE - 35) / 40)));
  const before = new Float64Array(HALF + 1);
  let noise = new Float64Array(HALF + 1);
  // The first windows begin before the sound does.
  let input = new Float64Array(2 * (SIZE - HOP));
  let skip = 2 * (SIZE - HOP);
  const sum = new Float64Array(2 * SIZE);
  let place = from - (SIZE - HOP);
  const [much, keep] = [new Float64Array(HALF + 1), new Float64Array(HALF + 1)];

  function step(at, out, to) {
    transform(input, at);
    for (let k = 0; k <= HALF; k++) {
      much[k] = power(k);
      const now = Math.min(1000, much[k] / (noise[k] + 1e-9));
      // Mostly how much voice there was a moment ago, or single tones of the noise would twitter.
      const share = Math.max(0.003, 0.98 * before[k] + 0.02 * Math.max(0, now - 1));
      const part = share / (1 + share);
      const g = Math.min(1, part * softer(part * now + 1e-5));
      before[k] = g * g * now;
      keep[k] = Math.max(least, g) * low[k];
    }
    shape?.(place, much, keep);
    place += HOP;
    for (let k = 0; k <= HALF; k++) {
      re[k] *= keep[k]; im[k] *= keep[k];
      if (k && k < HALF) { re[SIZE - k] *= keep[k]; im[SIZE - k] *= keep[k]; }
    }
    // Backwards is the same transform with real and imaginary parts changing places. Four windows,
    // squared, lie over every sample and add up to two.
    fft(im, re);
    for (let i = 0; i < SIZE; i++) {
      const w = WINDOW[i] / (2 * SIZE);
      sum[2 * i] += re[i] * w;
      sum[2 * i + 1] += im[i] * w;
    }
    out.set(sum.subarray(0, 2 * HOP), to);
    sum.copyWithin(0, 2 * HOP);
    sum.fill(0, 2 * (SIZE - HOP));
  }

  function give(samples) {
    const all = new Float64Array(input.length + samples.length);
    all.set(input);
    all.set(samples, input.length);
    input = all;
    const steps = Math.max(0, Math.floor((all.length / 2 - SIZE) / HOP) + 1);
    const out = new Float64Array(steps * 2 * HOP);
    for (let i = 0; i < steps; i++) step(i * HOP, out, i * 2 * HOP);
    input = all.slice(steps * 2 * HOP);
    const from = Math.min(skip, out.length);
    skip -= from;
    return out.subarray(from);
  }
  return {
    give,
    learn(next) { noise = next; },
    // What still waits is pushed out by silence, which is not given back.
    end() { const left = input.length - skip; return left > 0 ? give(new Float64Array(2 * SIZE)).subarray(0, left) : new Float64Array(0); },
  };
}
