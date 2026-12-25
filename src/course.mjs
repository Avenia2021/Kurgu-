// How a stretch of a recording runs that does not run as it was filmed (made.mjs writes it into a file of its own):
//   { of, how: 'back', from, to }                                  from its end to its beginning
//   { of, how: 'course', from, to, lead, tail, speeds: [1, 0.3] }  from the first speed to the last, evenly over from-to;
//                                                                  lead and tail are more of it at both ends
//   { of, how: 'still', at }                                       one moment of it, as a photo
// All of it in seconds of the source "of".
export const RAMPS = [0.1, 10]; // the slowest and the fastest it may get
const FINE = 480; // steps a second in which the way through the recording is summed up

const soft = (u) => u * u * (3 - 2 * u);
// The speed at moment s. From 1 to 4 it is 2 half way: twice as fast is one step for the eye, wherever it begins.
function speedAt({ from, to, speeds }, s) {
  const u = Math.max(0, Math.min(1, (s - from) / (to - from))) * (speeds.length - 1);
  const k = Math.min(speeds.length - 2, Math.floor(u));
  return speeds[k] * (speeds[k + 1] / speeds[k]) ** soft(u - k);
}

// Every picture the camera took is of use, not only those that fit the canvas: so many for each frame of it.
export const manyOf = (rate, fps) => Math.max(1, Math.min(8, Math.floor(rate / fps + 0.01)));

const known = new Map();
// { long, at(t), when(s) }: how long it lasts, which second of the source is shown at t, and when s is shown.
export function wayOf(made) {
  if (made.how === 'back') return { long: made.to - made.from, at: (t) => made.to - t, when: (s) => made.to - s };
  const key = JSON.stringify(made);
  if (known.has(key)) return known.get(key);
  const [a, b] = [made.from - made.lead, made.to + made.tail];
  const n = Math.max(1, Math.ceil((b - a) * FINE));
  const step = (b - a) / n;
  const sum = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) sum[i + 1] = sum[i] + step / speedAt(made, a + (i + 0.5) * step);
  const way = {
    long: sum[n],
    at(t) {
      if (t <= 0) return a + t * made.speeds[0];
      if (t >= sum[n]) return b + (t - sum[n]) * made.speeds.at(-1);
      let [lo, hi] = [0, n];
      while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (sum[mid] <= t) lo = mid; else hi = mid; }
      return a + (lo + (t - sum[lo]) / (sum[hi] - sum[lo])) * step;
    },
    when(s) {
      const x = (s - a) / step;
      if (x <= 0) return (s - a) / made.speeds[0];
      if (x >= n) return sum[n] + (s - b) / made.speeds.at(-1);
      const k = Math.floor(x);
      return sum[k] + (x - k) * (sum[k + 1] - sum[k]);
    },
  };
  known.set(key, way);
  return way;
}

// How many frames of the canvas such footage has.
export const framesOf = (made, fps) => (made.how === 'back' ? Math.round(made.to * fps) - Math.round(made.from * fps) : Math.max(1, Math.floor(wayOf(made).long * fps + 1e-6)));
