// Colour profiles. The numbers that a phone or camera writes often stand for stronger colours than those
// of a normal screen, and a profile in the file says for which. Shown without it such a photo is pale.
// Here the numbers are turned into those that a normal screen (sRGB) needs for the same light; what it
// cannot show comes as near as it can.
import { createHash } from 'node:crypto';
import { inflateSync } from 'node:zlib';

// So many steps from dark to light are kept of a curve, and so many has the table that is made of it.
export const STEPS = 33;
// From the light as profiles write it (XYZ under D50) to that of red, green and blue on a normal screen.
const TO_SCREEN = [[3.1338561, -1.6168667, -0.4906146], [-0.9787684, 1.9161415, 0.033454], [0.0719453, -0.2289914, 1.4052427]];
const number = (light) => (light <= 0.0031308 ? 12.92 * light : 1.055 * light ** (1 / 2.4) - 0.055);
const clamp = (x) => Math.min(1, Math.max(0, x));
const letters = (data, at) => data.toString('latin1', at, at + 4);
const fixed = (data, at) => data.readInt32BE(at) / 65536;
const round = (v) => Number(v.toFixed(6));

// How much light each number stands for: a table, or a formula with up to seven numbers in it.
function curveAt(data, at) {
  if (letters(data, at) === 'curv') {
    const n = data.readUInt32BE(at + 8);
    if (n === 0) return (x) => x;
    if (n === 1) return (x) => x ** (data.readUInt16BE(at + 12) / 256);
    return (x) => {
      const k = Math.min(n - 2, Math.floor(x * (n - 1)));
      const [a, b] = [k, k + 1].map((i) => data.readUInt16BE(at + 12 + 2 * i) / 65535);
      return a + (b - a) * (x * (n - 1) - k);
    };
  }
  if (letters(data, at) !== 'para') throw new Error('no such curve');
  const kind = data.readUInt16BE(at + 8);
  const [g, a = 1, b = 0, c = 0, d = kind === 0 ? 0 : -b / a, e = 0, f = 0] = Array.from({ length: [1, 3, 4, 5, 7][kind] }, (_, i) => fixed(data, at + 12 + 4 * i));
  // The same letter means the light that is always there in one kind, and how steep the dark part is in others.
  const [steep, add, low] = kind === 2 ? [0, c, c] : [kind > 2 ? c : 0, e, f];
  return (x) => (x >= d ? Math.max(0, a * x + b) ** g + add : steep * x + low);
}

function nameOf(data, at) {
  if (at === undefined) return '';
  if (letters(data, at) === 'desc') return data.toString('latin1', at + 12, at + 11 + data.readUInt32BE(at + 8));
  const [size, from] = [data.readUInt32BE(at + 20), at + data.readUInt32BE(at + 24)];
  return Buffer.from(data.subarray(from, from + size)).swap16().toString('utf16le');
}

// What a profile says: { key, name, matrix, curves }. null if a normal screen would show the same without
// it, or if it cannot be read: one for printing, or one that comes as a table.
export function readProfile(data) {
  try {
    if (letters(data, 16) !== 'RGB ' || letters(data, 20) !== 'XYZ ') return null;
    const tags = new Map(Array.from({ length: data.readUInt32BE(128) }, (_, i) => [letters(data, 132 + 12 * i), data.readUInt32BE(136 + 12 * i)]));
    const light = ['rXYZ', 'gXYZ', 'bXYZ'].map((tag) => [0, 1, 2].map((i) => fixed(data, tags.get(tag) + 8 + 4 * i)));
    const curves = ['rTRC', 'gTRC', 'bTRC'].map((tag) => { const of = curveAt(data, tags.get(tag)); return Array.from({ length: STEPS }, (_, i) => round(of(i / (STEPS - 1)))); });
    const matrix = TO_SCREEN.map((row) => {
      const parts = light.map((c) => c.reduce((sum, v, i) => sum + v * row[i], 0));
      const all = parts[0] + parts[1] + parts[2];
      return parts.map((v) => round(v / all)); // white stays white
    });
    if (![...matrix, ...curves].flat().every(Number.isFinite)) return null;
    const found = { matrix, curves: curves.every((c) => String(c) === String(curves[0])) ? [curves[0]] : curves };
    const some = [0, 0.25, 0.5, 0.75, 1];
    const to = toScreen(found);
    const far = some.flatMap((r) => some.flatMap((g) => some.flatMap((b) => { const c = [r, g, b]; return to(c).map((v, i) => Math.abs(v - c[i])); })));
    if (Math.max(...far) < 2 / 255) return null;
    const name = nameOf(data, tags.get('desc')).replace(/[^\x20-\x7e]+/g, ' ').trim().slice(0, 40);
    return { key: createHash('sha1').update(JSON.stringify(found)).digest('hex').slice(0, 12), name: name || 'a profile of its own', ...found };
  } catch { return null; }
}

// The colour a normal screen shows for red, green and blue from 0 to 1.
export function toScreen({ matrix, curves }) {
  const lightOf = (curve, x) => { const k = Math.min(STEPS - 2, Math.floor(x * (STEPS - 1))); return curve[k] + (curve[k + 1] - curve[k]) * (x * (STEPS - 1) - k); };
  return (c) => {
    const light = c.map((v, i) => lightOf(curves[i] ?? curves[0], v));
    return matrix.map((row) => clamp(number(row[0] * light[0] + row[1] * light[1] + row[2] * light[2])));
  };
}

// The profile that is kept in a PNG.
export function profileIn(png) {
  for (let at = 8; at + 8 < png.length;) {
    const size = png.readUInt32BE(at);
    if (letters(png, at + 4) === 'iCCP') return inflateSync(png.subarray(png.indexOf(0, at + 8) + 2, at + 8 + size));
    at += 12 + size;
  }
  return null;
}
