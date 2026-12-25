// The settings of tone.mjs on a whole picture without ffmpeg: for the window, where the colours have to
// follow a slider at once. A picture is a row of [red, green, blue, seen] in bytes.
import { grade } from './tone.mjs';

// Gives paint(from, to, { own, across, over }), which puts the colours of a tone on a picture. own is the
// part { x, y, w, h } they belong to, in a picture so many pixels across. over is the same picture with
// something laid over it: where the two differ it is seen as it is.
//
// The colours are worked out for so many steps from black to white and found in between for the rest: 17
// are quick, 33 hardly differ from the colour itself.
export function shader(tone, steps = 17) {
  const table = new Float32Array(steps ** 3 * 3);
  const of = grade(tone);
  const last = steps - 1;
  let n = 0;
  // Half a step more, because what comes out is cut to whole numbers.
  for (let b = 0; b < steps; b++) for (let g = 0; g < steps; g++) for (let r = 0; r < steps; r++) for (const v of of([r / last, g / last, b / last])) table[n++] = v * 255 + 0.5;

  // Where each value lies: at which step, and how far behind it.
  const [R, G, B] = [3, 3 * steps, 3 * steps * steps];
  const at = (by) => Int32Array.from({ length: 256 }, (_, v) => Math.min(last - 1, Math.floor((v * last) / 255)) * by);
  const [red, green, blue] = [at(R), at(G), at(B)];
  const part = Float64Array.from({ length: 256 }, (_, v) => (v * last) / 255 - red[v] / R);
  const [RG, RB, GB, RGB] = [R + G, R + B, G + B, R + G + B];

  const words = (bytes) => new Uint32Array(bytes.buffer, bytes.byteOffset, bytes.length >> 2);
  // Written out plainly: lists made and taken apart for every pixel would take four times as long.
  const run = (from, to, top, i, end) => {
    for (; i < end; i++) {
      const v = from[i];
      if (top && top[i] !== v) { to[i] = top[i]; continue; }
      const r = v & 255;
      const g = (v >> 8) & 255;
      const b = (v >> 16) & 255;
      const x = part[r];
      const y = part[g];
      const z = part[b];
      const k = red[r] + green[g] + blue[b];
      // From the darker corner to the brighter one along the longest way first.
      let p; let q; let s; let t; let u;
      if (x >= y) {
        if (y >= z) { p = k + R; q = k + RG; s = x; t = y; u = z; } else if (x >= z) { p = k + R; q = k + RB; s = x; t = z; u = y; } else { p = k + B; q = k + RB; s = z; t = x; u = y; }
      } else if (x >= z) { p = k + G; q = k + RG; s = y; t = x; u = z; } else if (y >= z) { p = k + G; q = k + GB; s = y; t = z; u = x; } else { p = k + B; q = k + GB; s = z; t = y; u = x; }
      const e = 1 - s;
      const f = s - t;
      const h = t - u;
      const w = k + RGB;
      const one = table[k] * e + table[p] * f + table[q] * h + table[w] * u;
      const two = table[k + 1] * e + table[p + 1] * f + table[q + 1] * h + table[w + 1] * u;
      const three = table[k + 2] * e + table[p + 2] * f + table[q + 2] * h + table[w + 2] * u;
      to[i] = (v & 0xff000000) | (three << 16) | (two << 8) | one;
    }
  };
  return (from, to, { own, across, over } = {}) => {
    const [a, b, top] = [words(from), words(to), over && words(over)];
    if (!own) { run(a, b, top, 0, a.length); return; }
    b.set(a);
    for (let y = own.y; y < own.y + own.h; y++) run(a, b, top, y * across + own.x, y * across + own.x + own.w);
  };
}
