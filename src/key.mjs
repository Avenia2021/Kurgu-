// A green or blue wall behind somebody, taken away: which colour it really has, and the filters that make it
// see-through. What is kept in the project is that colour and how much around it goes as well: #2f9a4a:40.
import { fail } from './errors.mjs';

const WALLS = {
  green: ([r, g, b]) => g > 1.15 * r && g > 1.15 * b && g - Math.max(r, b) > 0.08,
  blue: ([r, g, b]) => b > 1.15 * r && b > 1.1 * g && b - Math.max(r, g) > 0.08,
};
export const USUAL = 40;
// So much of the picture has to be wall.
const LEAST = 0.1;

const numbers = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
// Its colour without its light: a wall is never lit evenly.
function chroma([r, g, b]) {
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return [(b - y) / 1.8556, (r - y) / 1.5748].map((v) => 224 * v);
}

// What somebody writes: green or blue, to be looked for, or a colour; how much goes, from 1 to 100.
export function readKey(v) {
  if (/^(off|none|0)$/i.test(v)) return 0;
  const [, what, much = String(USUAL)] = /^(green|blue|#[0-9a-f]{6})(?::(\d{1,3}))?%?$/i.exec(v) ?? fail(`key must be green, blue or the colour of the wall such as #2f9a4a, with how much of it goes from 1 to 100 after a colon if ${USUAL} is not right, e.g. key=green:55; or off; got "${v}"`);
  if (much < 1 || much > 100) fail(`how much of the wall goes must be from 1 to 100, got ${much}`);
  if (what[0] === '#' && Math.hypot(...chroma(numbers(what))) < 20) fail(`${what} is hardly a colour; a wall can only be taken away if it is clearly green, blue or the like`);
  return `${what.toLowerCase()}:${Number(much)}`;
}
export const isMeasured = (key) => key[0] === '#';

// The colour of the wall in a few pixels, red, green and blue from 0 to 1 each; null if there is none.
export function wallIn(pixels, which) {
  const found = pixels.filter(WALLS[which]);
  if (found.length < Math.max(1, pixels.length * LEAST)) return null;
  const middle = (i) => found.map((c) => c[i]).sort((a, b) => a - b)[found.length >> 1];
  return `#${[0, 1, 2].map((i) => Math.round(middle(i) * 255).toString(16).padStart(2, '0')).join('')}`;
}

// Takes a picture in the colours of the canvas and gives one in red, green, blue and how much is seen. What
// the wall throws on hair and shoulders goes too: nothing stays greener than the redder or bluer of its other two.
export function keyed(key, tag) {
  const [hex, much] = key.split(':');
  const [r, g, b] = numbers(hex);
  const [u, v] = chroma([r, g, b]);
  const far = Math.hypot(u, v) / (255 * Math.SQRT2);
  const two = (x) => Math.round(128 + x).toString(16).padStart(2, '0');
  const [own, other] = g > b ? ['g', 'b'] : ['b', 'g'];
  const [x, one, more, a, c, most] = ['x', 'r', 'o', 'a', 'c', 'm'].map((n) => `[${tag}k${n}]`);
  const as = (from) => `colorchannelmixer=${own}${own}=0:${own}${from}=1`;
  return [
    `format=yuva444p,chromakey=color=0x80${two(u)}${two(v)}:similarity=${(far * (0.1 + (0.9 * much) / 100)).toFixed(5)}:blend=${(far * 0.25).toFixed(5)}:yuv=1`,
    `scale=flags=bilinear:in_color_matrix=bt709:in_range=tv:out_range=pc,format=gbrap,split=3${x}${one}${more}`,
  ].join(',') + `;${one}${as('r')}${a};${more}${as(other)}${c};${a}${c}blend=all_mode=lighten${most};${x}${most}blend=all_mode=darken`;
}
