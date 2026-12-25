// Colour tables as other programs write them (.cube): for every colour the one it turns into. This
// tool writes such a table itself wherever ffmpeg has no quick filter for what is asked.
import { fail } from './errors.mjs';

const SIZES = { LUT_3D_SIZE: [2, 129], LUT_1D_SIZE: [2, 65536] };
const clamp = (x) => Math.min(1, Math.max(0, x));

// The function a table stands for, over [red, green, blue] from 0 to 1. A line of three numbers for
// each colour, red counts fastest; or one for each step of brightness.
export function cube(text) {
  let [kind, size, from, to] = [null, 0, [0, 0, 0], [1, 1, 1]];
  const rows = [];
  // Some programs put a mark before the text that tells how it is stored.
  text.replace(/^(\uFEFF|\u00EF\u00BB\u00BF)/, '').split(/\r\n?|\n/).forEach((line, i) => {
    const words = line.replace(/#.*/, '').trim().split(/\s+/);
    if (!words[0] || words[0] === 'TITLE') return;
    if (SIZES[words[0]]) {
      [kind, size] = [words[0], Number(words[1])];
      const [least, most] = SIZES[kind];
      if (!(Number.isInteger(size) && size >= least && size <= most)) fail(`a table of size ${words[1]} cannot be read`);
    } else if (words[0] === 'DOMAIN_MIN' || words[0] === 'DOMAIN_MAX') {
      const ends = words.slice(1, 4).map(Number);
      if (words[0] === 'DOMAIN_MIN') from = ends; else to = ends;
    } else if (/^[A-Z]/.test(words[0]) && !/^(NAN|INF)/i.test(words[0])) return;
    else {
      const row = words.slice(0, 3).map(Number);
      if (row.length < 3 || !row.every(Number.isFinite)) fail(kind ? `line ${i + 1} is not three numbers` : 'no size in it, so it is not a colour table');
      rows.push(row);
    }
  });
  if (!kind) fail('no size in it, so it is not a colour table');
  const want = kind === 'LUT_3D_SIZE' ? size ** 3 : size;
  if (rows.length !== want) fail(`has ${rows.length} of its ${want} colours`);
  if (![...from, ...to].every(Number.isFinite) || from.some((v, i) => v >= to[i])) fail('its DOMAIN lines make no sense');
  // Where a colour lies between the points, on each of the three ways.
  const place = (c) => c.map((v, i) => clamp((v - from[i]) / (to[i] - from[i])) * (size - 1));
  if (kind === 'LUT_1D_SIZE') return (c) => place(c).map((x, i) => { const k = Math.min(size - 2, Math.floor(x)); return clamp(rows[k][i] + (rows[k + 1][i] - rows[k][i]) * (x - k)); });
  return (c) => {
    const at = place(c);
    const low = at.map((x) => Math.min(size - 2, Math.floor(x)));
    const part = at.map((x, i) => x - low[i]);
    const step = [1, size, size * size];
    // From the nearest darker point one step at a time, the longest way first: four points in all.
    let k = low[0] + low[1] * size + low[2] * size * size;
    const order = [0, 1, 2].sort((a, b) => part[b] - part[a]);
    let share = 1 - part[order[0]];
    const out = rows[k].map((v) => v * share);
    order.forEach((way, i) => {
      k += step[way];
      share = part[way] - (part[order[i + 1]] ?? 0);
      for (const n of [0, 1, 2]) out[n] += rows[k][n] * share;
    });
    return out.map(clamp);
  };
}

// The other way round: the text of a table for a function.
export function cubeText(of, size) {
  const steps = Array.from({ length: size }, (_, i) => i / (size - 1));
  const rows = [];
  for (const b of steps) for (const g of steps) for (const r of steps) { const c = of([r, g, b]); rows.push(`${c[0].toFixed(5)} ${c[1].toFixed(5)} ${c[2].toFixed(5)}`); }
  return `LUT_3D_SIZE ${size}\n${rows.join('\n')}\n`;
}
