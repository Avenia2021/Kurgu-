// Finds a part of a picture again in the frames before and after: where it is and how much larger or
// smaller it got. frames has grey pictures of w by h, one byte a pixel: a list, or what gives one by its
// number like a list does. Where there is nothing that stands out the answer is null. When it was found up to
// here already it is k times as large at the start, and like tells what is looked for: a frame, and where
// in it that is.
const [SEEN, SURE] = [0.55, 0.8];

// The box is looked at in so many places across and down.
const steps = (pixels) => Math.max(8, Math.min(22, Math.round(pixels)));

export function track(frames, { w, h }, start, [x, y, across, down], { k: size = 1, like } = {}) {
  const [bw, bh] = [across * w, down * h];
  const [gx, gy] = [steps(bw), steps(bh)];
  const n = gx * gy;
  const spots = Array.from({ length: n }, (_, i) => [((i % gx) + 0.5) / gx - 0.5, (Math.floor(i / gx) + 0.5) / gy - 0.5]);
  const [du, dv] = [Float32Array.from(spots, ([u]) => u * bw), Float32Array.from(spots, ([, v]) => v * bh)];
  const buf = new Float32Array(n);

  // Reads the box in a frame, freed of how light and how strong it is; false if there is nothing in it.
  const read = (f, cx, cy, k, out) => {
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const px = Math.max(0, Math.min(w - 1.001, cx + du[i] * k - 0.5));
      const py = Math.max(0, Math.min(h - 1.001, cy + dv[i] * k - 0.5));
      const [ix, iy] = [px | 0, py | 0];
      const [fx, fy] = [px - ix, py - iy];
      const at = iy * w + ix;
      const v = (f[at] * (1 - fx) + f[at + 1] * fx) * (1 - fy) + (f[at + w] * (1 - fx) + f[at + w + 1] * fx) * fy;
      out[i] = v;
      sum += v;
    }
    const mean = sum / n;
    let power = 0;
    for (let i = 0; i < n; i++) { out[i] -= mean; power += out[i] * out[i]; }
    if (power < n * 4) return false;
    const g = 1 / Math.sqrt(power);
    for (let i = 0; i < n; i++) out[i] *= g;
    return true;
  };
  const alike = (f, what, cx, cy, k) => {
    if (cx < 0 || cy < 0 || cx > w || cy > h || !read(f, cx, cy, k, buf)) return -1;
    let s = 0;
    for (let i = 0; i < n; i++) s += buf[i] * what[i];
    return s;
  };

  // The best place around one, first in large steps and then in ever smaller ones.
  const search = (f, what, [cx, cy, k], reach) => {
    const step = Math.max(1, Math.min(bw, bh) * k * 0.12);
    let best = { s: -2 };
    const attempt = (px, py, pk) => { const s = alike(f, what, px, py, pk); if (s > best.s) best = { s, at: [px, py, pk] }; };
    const m = Math.ceil(reach / step);
    for (let j = -m; j <= m; j++) for (let i = -m; i <= m; i++) attempt(cx + i * step, cy + j * step, k);
    for (let d = step / 2, r = 0.05; d > 0.12; d /= 2, r /= 1.6) {
      for (let again = 0; again < 3; again++) {
        const [px, py, pk] = best.at ?? [cx, cy, k];
        const before = best.s;
        for (const [i, j] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, 1], [-1, 1], [1, -1]]) attempt(px + i * d, py + j * d, pk);
        for (const q of [1 - r, 1 + r]) attempt(px, py, Math.max(0.3, Math.min(4, pk * q)));
        if (best.s <= before) break;
      }
    }
    return best;
  };

  const first = new Float32Array(n);
  if (!(like ? read(like.frame, like.at[0] * w, like.at[1] * h, 1, first) : read(frames.at(start), x * w, y * h, 1, first))) return null;
  const places = Array(frames.length);
  const seen = Array(frames.length).fill(false);
  places[start] = [x * w, y * h, size];
  seen[start] = true;
  const there = !like || search(frames.at(start), first, places[start], 2).s > SEEN;

  for (const way of [1, -1]) {
    const now = first.slice();
    if (like && there) read(frames.at(start), ...places[start], now);
    let last = places[start];
    let speed = [0, 0];
    let gone = there ? 0 : 1;
    for (let i = start + way; i >= 0 && i < frames.length; i += way) {
      const f = frames.at(i);
      const near = [last[0] + speed[0], last[1] + speed[1], last[2]];
      const usual = 5 + 0.35 * Math.max(bw, bh) * last[2] + 0.6 * Math.hypot(...speed);
      const reach = Math.min(Math.max(w, h), gone ? usual * 1.4 ** Math.min(gone, 12) : usual);
      let found = search(f, now, near, reach);
      // What it looked like at first pulls it back into place, so that small errors do not add up.
      const origin = found.at && search(f, first, found.at, 2);
      if (origin?.s > 0.75 || (origin && origin.s > found.s)) found = origin;
      if (gone && found.s < SURE) { const whole = search(f, first, near, reach); if (whole.s > found.s) found = whole; }
      if (!(found.s > (gone ? (SEEN + SURE) / 2 : SEEN))) { gone++; speed = speed.map((v) => v * 0.7); continue; }
      if (!gone) speed = [0, 1].map((a) => 0.5 * speed[a] + 0.5 * (found.at[a] - last[a])); else speed = [0, 0];
      gone = 0;
      last = found.at;
      places[i] = last;
      seen[i] = true;
      if (found.s > SURE && read(f, ...last, buf)) {
        let power = 0;
        for (let q = 0; q < n; q++) { now[q] = 0.85 * now[q] + 0.15 * buf[q]; power += now[q] * now[q]; }
        const g = 1 / Math.sqrt(power);
        for (let q = 0; q < n; q++) now[q] *= g;
      }
    }
  }

  // In between it goes straight from where it was to where it is again.
  const lost = [];
  for (let i = 0; i < frames.length; i++) {
    if (seen[i]) continue;
    let j = i;
    while (j < frames.length && !seen[j]) j++;
    const [a, b] = [places[i - 1], places[j]];
    for (let q = i; q < j; q++) places[q] = a && b ? a.map((v, c) => v + ((b[c] - v) * (q - i + 1)) / (j - i + 1)) : a ?? b ?? places[start];
    lost.push([i, j]);
    i = j;
  }
  return { places: places.map(([px, py, k]) => [px / w, py / h, k]), lost };
}

const TOLERANCE = [0.003, 0.003, 0.025];
// Fewer points that lead the same way; each is [when, x, y, size].
export function simplify(points) {
  const keep = new Set([0, points.length - 1]);
  const divide = (a, b) => {
    let [most, at] = [1, -1];
    for (let i = a + 1; i < b; i++) {
      const r = (points[i][0] - points[a][0]) / (points[b][0] - points[a][0]);
      const off = Math.max(...TOLERANCE.map((t, c) => Math.abs(points[i][c + 1] - points[a][c + 1] - (points[b][c + 1] - points[a][c + 1]) * r) / t));
      if (off > most) [most, at] = [off, i];
    }
    if (at > 0) { keep.add(at); divide(a, at); divide(at, b); }
  };
  divide(0, points.length - 1);
  return [...keep].sort((a, b) => a - b).map((i) => points[i]);
}

// Trembling by a fraction of a pixel is not the way it went.
export function smooth(places, [near, far] = [2, 5]) {
  const mean = (i, c, r) => {
    const m = Math.min(r, i, places.length - 1 - i);
    let s = 0;
    for (let q = i - m; q <= i + m; q++) s += places[q][c];
    return s / (2 * m + 1);
  };
  return places.map((_, i) => [mean(i, 0, near), mean(i, 1, near), mean(i, 2, far)]);
}
