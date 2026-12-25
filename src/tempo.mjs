// Sound that runs at a speed which changes on the way, at the pitch it had. Small overlapping pieces are laid one after
// the other; each is taken from where it should come, give or take a few milliseconds, so that its waves go on from
// those of the piece before.
export const HOP = 960; // 20 ms at 48 kHz: how far apart the pieces are laid; each is twice as long
const REACH = 480;
const STEP = 4; // every 4th sample is enough to compare two waves

// pcm: Int16Array, left and right in turns. at(k): which moment of it, in samples, belongs to moment k of the result, which
// is n samples long.
export function atCourse(pcm, at, n) {
  const long = pcm.length / 2;
  const out = new Int16Array(n * 2);
  const mix = new Float32Array(n * 2 + 4 * HOP);
  const both = (i) => (i >= 0 && i < long ? pcm[2 * i] + pcm[2 * i + 1] : 0);
  const fade = Float32Array.from({ length: 2 * HOP }, (_, i) => 0.5 - 0.5 * Math.cos((Math.PI * (i + 0.5)) / HOP));
  let last = null;
  // The first piece begins before the result, so that this is as loud from its first moment on.
  for (let to = -HOP; to < n; to += HOP) {
    const want = Math.round(at(Math.max(0, to)) + Math.min(0, to));
    let from = want;
    if (last !== null) {
      const next = last + HOP;
      let best = -Infinity;
      for (let d = -REACH; d <= REACH; d += STEP) {
        let [sum, a, b] = [0, 1, 1];
        for (let i = 0; i < 2 * HOP; i += STEP * 2) { const [x, y] = [both(next + i), both(want + d + i)]; sum += x * y; a += x * x; b += y * y; }
        // Of two that go on equally well the nearer one.
        const good = sum / Math.sqrt(a * b) - (Math.abs(d) / REACH) * 0.02;
        if (good > best) { best = good; from = want + d; }
      }
      // Where the speed is that of the recording nothing has to be sought.
      if (Math.abs(next - want) <= STEP) from = next;
    }
    for (let i = 0; i < 2 * HOP; i++) {
      const [k, j] = [to + i, from + i];
      if (k < 0 || k >= n || j < 0 || j >= long) continue;
      mix[2 * k] += pcm[2 * j] * fade[i];
      mix[2 * k + 1] += pcm[2 * j + 1] * fade[i];
    }
    last = from;
  }
  for (let i = 0; i < out.length; i++) out[i] = Math.max(-32768, Math.min(32767, Math.round(mix[i])));
  return out;
}

export function backwards(pcm) {
  const out = new Int16Array(pcm.length);
  for (let i = 0, j = pcm.length - 2; j >= 0; i += 2, j -= 2) { out[i] = pcm[j]; out[i + 1] = pcm[j + 1]; }
  return out;
}
