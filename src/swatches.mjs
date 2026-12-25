// The colours a picture is made of, and which can be read over it: for titles in the colours of a logo, or words over a shot.
import { fail } from './errors.mjs';
import { ffmpeg, pool } from './ff.mjs';
import { tableOf } from './grading.mjs';
import { ensureSource, plainFile } from './ingest.mjs';
import { FAMILIES, toEye } from './palette.mjs';
import { filmed, sourcePath } from './project.mjs';
import { findAll } from './timeline.mjs';
import { speedOf } from './pace.mjs';
import { fmt, parseTime } from './timeparse.mjs';
import { grade, luma, toneOf } from './tone.mjs';

const MOST = 6;
// Nearer than this two colours are one, farther than that a colour is worth a name of its own even if there is little of it.
const [SAME, LEAST] = [0.09, 0.015];

const hexOf = (c) => `#${c.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0')).join('')}`;
const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

export function colourName(c) {
  const [L, a, b] = toEye(c);
  const C = Math.hypot(a, b);
  if (C < 0.028) return L < 0.2 ? 'black' : L > 0.94 ? 'white' : L < 0.42 ? 'dark grey' : L > 0.8 ? 'light grey' : 'grey';
  const hue = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
  const off = (h) => Math.abs(((hue - h + 540) % 360) - 180);
  const [name] = Object.entries(FAMILIES).sort((x, y) => off(x[1]) - off(y[1]))[0];
  if (name === 'orange' && L < 0.6) return L < 0.4 ? 'dark brown' : 'brown';
  return `${L < 0.42 ? 'dark ' : L > 0.82 && C < 0.1 ? 'pale ' : ''}${name}`;
}

// Puts the pixels, [red, green, blue] from 0 to 1, into a few groups. The same picture always gives the same ones.
export function coloursIn(pixels) {
  if (!pixels.length) return [];
  const step = Math.max(1, Math.floor(pixels.length / 6000));
  const own = pixels.filter((_, i) => i % step === 0);
  const eyes = own.map(toEye);
  // It begins with the most common colour, then takes what is farthest from all it has.
  const boxes = Map.groupBy(eyes.keys(), (i) => eyes[i].map((v) => Math.round(v * 12)).join());
  let at = [eyes[[...boxes.values()].sort((x, y) => y.length - x.length)[0][0]]];
  while (at.length < MOST) {
    // Single odd pixels are no colour: the farthest one that has some like it.
    const far = [...boxes.values()].filter((l) => l.length >= own.length * LEAST).map((l) => eyes[l[0]]).map((e) => [Math.min(...at.map((c) => apart(c, e))), e]).sort((x, y) => y[0] - x[0])[0];
    if (!far || far[0] < SAME) break;
    at.push(far[1]);
  }
  let groups = [];
  for (let round = 0; round < 12; round++) {
    groups = at.map(() => []);
    eyes.forEach((e, i) => { let [best, k] = [Infinity, 0]; at.forEach((c, j) => { const d = apart(c, e); if (d < best) [best, k] = [d, j]; }); groups[k].push(i); });
    at = at.map((c, k) => (groups[k].length ? [0, 1, 2].map((n) => groups[k].reduce((s, i) => s + eyes[i][n], 0) / groups[k].length) : c));
  }
  return groups.filter((g) => g.length >= own.length * LEAST).map((g) => {
    // The pixel in the middle and not the mean, so that it is a colour of the picture.
    const middle = [0, 1, 2].map((n) => g.map((i) => own[i][n]).sort((x, y) => x - y)[Math.floor(g.length / 2)]);
    return { at: middle, hex: hexOf(middle), share: g.length / own.length };
  }).sort((x, y) => y.share - x.share);
}

// How well one colour is told from another, from 1 to 21 (WCAG); from 4.5 on small words can be read.
const light = (c) => luma(c.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)));
export const contrast = (a, b) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

// White or black, whichever is read better, and the colours of the picture itself that can be read over most of it.
export function readable(found) {
  const over = (c) => {
    const rest = found.filter((f) => apart(toEye(f.at), toEye(c)) > SAME).map((f) => [contrast(c, f.at), f.share]).sort((x, y) => x[0] - y[0]);
    const all = rest.reduce((n, [, s]) => n + s, 0);
    let seen = 0;
    // Bad for a tenth of the picture is no harm.
    for (const [v, s] of rest) { seen += s; if (seen > all * 0.1) return v; }
    return 1;
  };
  const plain = [[1, 1, 1], [0, 0, 0]].map((c) => ({ hex: hexOf(c), name: c[0] ? 'white' : 'black', contrast: over(c) })).sort((x, y) => y.contrast - x.contrast);
  const own = found.map((f) => ({ hex: f.hex, name: colourName(f.at), contrast: over(f.at) })).filter((c) => c.contrast >= 3).sort((x, y) => y.contrast - x.contrast);
  return [plain[0], ...own.filter((c) => c.hex !== plain[0].hex), ...(plain[1].contrast >= 4.5 ? [plain[1]] : [])];
}

const ACROSS = 96;
async function pixelsOf(args, cwd) {
  const { stdout } = await ffmpeg([...args, '-frames:v', '1', '-vf', `scale=${ACROSS}:-2:flags=area,format=rgba`, '-f', 'rawvideo', '-'], { cwd, what: 'reading the colours' });
  // What is see-through is no colour of the picture.
  return Array.from({ length: stdout.length / 4 }, (_, i) => i * 4).filter((i) => stdout[i + 3] > 200).map((i) => [stdout[i] / 255, stdout[i + 1] / 255, stdout[i + 2] / 255]);
}

// The colours of a source, at one time if it is told, or of a clip as it is coloured.
export async function coloursOf(p, name, when) {
  const isPiece = /^[co]\d+$/.test(name);
  const item = isPiece ? findAll(p.state, [name], name[0])[0] : { src: name };
  if (!Object.hasOwn(p.sources, item.src)) fail(`no source "${name}" (sources: ${filmed(p).join(', ') || 'none'}; or a clip such as c3)`);
  const meta = await ensureSource(p, item.src);
  if (meta.kind === 'audio') fail(`"${item.src}" has no picture`);
  let pixels;
  if (meta.kind === 'image') pixels = await pixelsOf(['-i', meta.probe.alpha && !meta.photo ? sourcePath(p, item.src) : p.at(plainFile(item.src))]);
  else {
    const { fps, frames } = meta;
    const speed = isPiece ? speedOf(item) : 1;
    const [a, b] = isPiece ? [item.in * speed, (item.out ?? item.in + item.end - item.start) * speed] : [0, frames];
    const at = when === undefined ? [0.1, 0.3, 0.5, 0.7, 0.9].map((k) => a + (b - 1 - a) * k) : [parseTime(when, fps)];
    if (at.some((k) => k < 0 || k >= frames)) fail(`${name} ends at ${fmt(frames, fps)}`);
    pixels = (await pool(3, at.map((k) => () => pixelsOf(['-ss', String(Math.max(0, Math.round(k) / fps - 0.001)), '-i', p.at(plainFile(item.src))])))).flat();
  }
  const tone = toneOf(item);
  if (tone) { const to = grade(tone, (n) => tableOf(p, n)); pixels = pixels.map((c) => to(c)); }
  if (!pixels.length) fail(`${name} is see-through all over`);
  return coloursIn(pixels);
}

export async function tellColours(p, name, when) {
  const found = await coloursOf(p, name, when);
  const words = readable(found);
  return [
    `${name}${when === undefined ? '' : ` at ${when}`} | ${found.length} ${found.length === 1 ? 'colour' : 'colours'}`,
    ...found.map((c) => `${c.hex} ${String(Math.round(c.share * 100)).padStart(3)}%  ${colourName(c.at)}`),
    `for words over it: ${words.map((c) => `${c.hex} ${c.name} (${c.contrast.toFixed(1)})`).join(', ')}; from 4.5 on small ones can be read${words[0].contrast < 4.5 ? ', so give them box=1 here' : ''}`,
  ];
}
