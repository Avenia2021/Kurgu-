// Somebody who speaks, and two microphones that hear it, for the tests that lay two recordings side by side.
import { random, RATE } from './speaker.mjs';

// Somebody who speaks and never says the same twice: syllables of any length and pitch.
export function talk(seconds, seed = 7) {
  const next = random(seed);
  const x = new Float64Array(seconds * RATE);
  let t = 0.3;
  while (t < seconds) {
    const [long, hz, loud] = [0.1 + 0.15 * (next() + 0.5), 110 + 120 * (next() + 0.5), 0.05 + 0.15 * (next() + 0.5)];
    for (let i = Math.round(t * RATE), k = 0; k < long * RATE && i < x.length; i++, k++) {
      const s = k / RATE;
      let v = 0;
      for (const [h, g] of [[1, 1], [2, 0.8], [3, 0.6], [5, 0.5], [9, 0.3], [14, 0.2]]) v += g * Math.sin(2 * Math.PI * h * hz * (s + 0.4 * s * s));
      x[i] += loud * v * Math.min(1, s / 0.01, (long - s) / 0.02) * 0.4;
    }
    t += long + (next() > 0.35 ? 0.6 * (next() + 0.5) : 0.04);
  }
  return x;
}
// What a microphone makes of it: from a second on, for so long, in a room with noise, dull or not, with a clock that runs fast.
export function recorded(x, { from, seconds, noise = 0.001, dull = 0, gain = 1, echo = 0, fast = 0, seed = 3 }) {
  const next = random(seed);
  let low = 0;
  return Float64Array.from({ length: seconds * RATE }, (_, i) => {
    const at = from * RATE + i * (1 + fast);
    const k = Math.floor(at);
    const v = (n) => (x[n] ?? 0) + ((x[n + 1] ?? 0) - (x[n] ?? 0)) * (at - k);
    low += (v(k) + echo * v(k - 1500) - low) * (1 - dull);
    return gain * low + noise * next();
  });
}
