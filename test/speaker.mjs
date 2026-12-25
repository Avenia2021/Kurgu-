// Somebody who speaks, made of nothing but sums, for the tests of the sound.
export const RATE = 48_000;
export const db = (x) => 10 * Math.log10(Math.max(1e-12, x));
export const random = (seed) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32 - 0.5; };

// Somebody who speaks: tones of 150 Hz and its multiples, as strong as in a voice, in syllables of 0.15 s, for 2.2 of
// every 3 seconds; every sixth syllable is an s.
const loud = (hz) => 10 ** ((hz < 600 ? 0 : -9 * Math.log2(hz / 600)) / 20);
const WAVE = Float64Array.from({ length: 320 }, (_, i) => { let sum = 0; for (let k = 1; k <= 50; k++) sum += loud(150 * k) * Math.sin((2 * Math.PI * k * i) / 320 + k * k); return 0.05 * sum; });
export const PIECE = 0.22;
export const isSpoken = (t) => t % 3 < 2.2 && (t % 3) % PIECE < 0.15;
export const isS = (t) => Math.floor((t % 3) / PIECE) % 6 === 5;
export function speech(seconds, { s = 1, gain = () => 1, noise = 0.0004 } = {}) {
  const next = random(5);
  let [a, b] = [0, 0];
  return Float64Array.from({ length: seconds * RATE }, (_, i) => {
    const t = i / RATE;
    const u = (t % 3) % PIECE;
    const open = isSpoken(t) ? Math.min(1, u / 0.02, (0.15 - u) / 0.02) : 0;
    const n = next();
    const high = n - 1.2 * a + 0.5 * b;
    [a, b] = [n, a];
    return gain(t) * open * (isS(t) ? 0.05 * s * high : WAVE[i % 320]) + noise * next();
  });
}
// Mean power between two seconds, or of all moments for which that is asked.
export const level = (x, a, b, when = () => true) => { let [sum, n] = [0, 0]; for (let i = Math.round(a * RATE); i < b * RATE; i++) if (when(i / RATE)) { sum += x[i] ** 2; n++; } return db(sum / n); };
