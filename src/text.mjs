// Laying out titles and turning them into a drawtext filter.
import { copyFileSync, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { extname } from 'node:path';
import { hexOf } from './colors.mjs';
import { loadFont, styled } from './fonts.mjs';
import { isDressed, isMoving, nameScript, script, widest } from './moving.mjs';
import { APPS, isFullScreen } from './over.mjs';
import { hash } from './plan.mjs';

const WIDTH = 0.9;
const LINE = 1.2;
const segmenter = new Intl.Segmenter('und', { granularity: 'grapheme' });
const INVISIBLE = /^[\s\u200b-\u200f\u2060\ufe00-\ufe0f]$/u;

function wrap(words, measure, limit) {
  const lines = [];
  for (const w of words) {
    const joined = lines.length ? `${lines.at(-1)} ${w}` : w;
    if (lines.length && measure(joined) <= limit) lines[lines.length - 1] = joined;
    else lines.push(w);
  }
  return lines;
}

// The narrowest width that needs no extra line gives lines of similar length.
function balanced(words, measure, limit) {
  const count = wrap(words, measure, limit).length;
  if (count === 1) return [words.join(' ')];
  let [lo, hi] = [Math.max(...words.map(measure)), limit];
  for (let i = 0; i < 12; i++) {
    const mid = (lo + hi) / 2;
    if (wrap(words, measure, mid).length > count) lo = mid;
    else hi = mid;
  }
  return wrap(words, measure, hi);
}

export const titleSize = (canvas) => Math.round(canvas.h * 0.06);

export function layoutText(t, canvas, font) {
  const units = (s) => [...s].reduce((n, c) => n + (INVISIBLE.test(c) && c !== ' ' ? 0 : font.advance(c)), 0);
  const paragraphs = t.text.replace(/\r/g, '').split('\n').map((p) => p.trim().split(/\s+/).filter(Boolean));
  const room = canvas.w * WIDTH;
  const longest = Math.max(...paragraphs.flat().map(units));
  let size = Math.min(t.size ?? titleSize(canvas), Math.floor(room / longest));
  let lines;
  for (;;) {
    const limit = room / size;
    lines = paragraphs.flatMap((words) => (words.length ? balanced(words, units, limit) : ['']));
    if (lines.length * size * LINE <= canvas.h * WIDTH || size <= 8) break;
    size = Math.max(8, Math.floor(size * 0.94));
  }
  const missing = [...new Set([...segmenter.segment(t.text)].map((g) => g.segment)
    .filter((g) => !INVISIBLE.test(g) && [...g].some((c) => !INVISIBLE.test(c) && !font.has(c))))];
  return { lines, size, missing };
}

// Lines longer than this, in letter heights, are tiring to read.
const READABLE = 22;
// For dividing long texts: whether words fit into so many lines, and how much of these they fill.
export function room({ font: name, size, bold, italic }, canvas, lines) {
  const font = loadFont(styled(name, { bold, italic }).file);
  const known = new Map();
  const width = (w) => {
    if (!known.has(w)) known.set(w, [...w].reduce((n, c) => n + font.advance(c), 0));
    return known.get(w);
  };
  const space = font.advance(' ');
  const limit = Math.min((canvas.w * WIDTH) / size, READABLE);
  // Counts the lines that wrap would make.
  const count = (words) => {
    let [n, filled] = [0, 0];
    for (const w of words) {
      const more = filled + space + width(w);
      if (n && more <= limit) filled = more;
      else { n++; filled = width(w); }
    }
    return n;
  };
  return {
    fits: (words) => count(words) <= lines,
    share: (words) => (words.reduce((n, w) => n + width(w), 0) + space * (words.length - 1)) / (limit * lines),
    ...(lines > 1 ? { alone: (words) => count(words) === 1 } : {}),
  };
}

// The # of a number that counts, put back into lines that were laid out with the number itself.
function withHash(lines, text, number) {
  let before = text.slice(0, text.indexOf('#')).replace(/\s/g, '').length;
  return lines.map((l) => {
    if (before < 0) return l;
    const solid = l.replace(/\s/g, '').length;
    if (before >= solid) { before -= solid; return l; }
    let i = 0;
    for (let n = before; n || /\s/.test(l[i]); i++) if (!/\s/.test(l[i])) n--;
    before = -1;
    return `${l.slice(0, i)}#${l.slice(i + number.length)}`;
  });
}

// A name on its box: the first line large, what is below smaller, a bar at one side.
export const nameSize = ({ w, h }) => Math.round(Math.min(h * 0.055, w * 0.05));
function layoutName(t, canvas, [bold, light]) {
  const { w, h } = canvas;
  const lines = t.text.replace(/\r/g, '').split('\n').map((l) => l.trim().replace(/\s+/g, ' ')).filter(Boolean);
  const wideOf = (l, i) => [...l].reduce((n, c) => n + (INVISIBLE.test(c) && c !== ' ' ? 0 : (i ? light : bold).advance(c)), 0) * (i ? 0.62 : 1);
  const longest = Math.max(...lines.map(wideOf));
  const size = Math.max(8, Math.floor(Math.min(t.size ?? nameSize(canvas), (0.78 * w) / longest)));
  const [pad, thick] = [size * 0.42, Math.max(2, size * 0.13)];
  let y = pad * 0.8;
  const rows = lines.map((text, i) => {
    const [font, own] = i ? [light, size * 0.62] : [bold, size];
    const row = { text, font, size: own, y };
    y += own * font.height + size * (i === lines.length - 1 ? 0 : 0.06);
    return row;
  });
  const [tall, wide] = [y + pad * 0.8, longest * size + 2 * pad + thick];
  const place = /^([\d.]+)%,([\d.]+)%$/.exec(t.pos)?.slice(1).map(Number);
  const [side, full] = [t.side ?? 'left', isFullScreen(canvas)];
  const within = (v, all, most) => Math.max(0, Math.min(most - all, v));
  const top = place ? within((place[1] / 100) * h - tall / 2, tall, h) : { top: h * (full ? APPS.top : 0.08), center: (h - tall) / 2, bottom: h * (1 - (full ? APPS.bottom : 0.1)) - tall }[t.pos];
  const x = place ? within((place[0] / 100) * w - wide / 2, wide, w) : side === 'right' ? w * 0.94 - wide : w * 0.06;
  return { rows: rows.map((r) => ({ ...r, y: top + r.y })), size, x, top, wide, tall, thick, pad, side };
}
function prepareName(p, t) {
  const canvas = p.state.canvas;
  const files = [true, false].map((heavy) => styled(t.font, { bold: heavy ? t.bold ?? true : false, italic: t.italic }).file);
  const fonts = files.map(loadFont);
  const at = layoutName(t, canvas, fonts);
  const rgb = hexOf(t.color ?? 'white');
  const words = nameScript(t, { ...at, rows: at.rows.map((r) => ({ ...r, rgb })) }, canvas);
  const file = `text/${hash(words)}.ass`;
  const { missing } = layoutText({ text: t.text, size: at.size }, canvas, fonts[0]);
  return {
    look: [file, canvas.w, canvas.h, ...files.map(fontPathOf)], size: at.size, missing, lines: at.rows.map((r) => r.text),
    write() {
      for (const d of ['fonts', 'text']) mkdirSync(p.at(d), { recursive: true });
      for (const f of files) if (!existsSync(p.at(fontPathOf(f)))) copyFileSync(f, p.at(fontPathOf(f)));
      if (!existsSync(p.at(file))) writeFileSync(p.at(file), words);
    },
    filter: (_, from = 0) => { const later = `round(${from}/${canvas.fps}/TB)`; return `setpts=PTS+${later},ass=${file}:fontsdir=fonts,setpts=PTS-${later}`; },
    area: [at.x / canvas.w, at.top / canvas.h, (at.x + at.wide) / canvas.w, (at.top + at.tall) / canvas.h],
  };
}

const margin = (canvas, pos) => (isFullScreen(canvas) ? APPS[pos] ?? APPS.bottom : 0.07);

// Where a title stands on the canvas. at: its middle, if it has a place of its own; it is kept inside the picture.
function standing(t, { lines, size }, canvas, font) {
  const { w, h } = canvas;
  const height = size * font.height;
  const step = height + size * 0.08;
  const tall = height + step * (lines.length - 1);
  const wide = Math.max(...lines.map((l) => [...l].reduce((n, c) => n + font.advance(c), 0))) * size;
  const place = /^([\d.]+)%,([\d.]+)%$/.exec(t.pos)?.slice(1).map(Number);
  const within = (v, half, all) => (half * 2 >= all ? all / 2 : Math.max(half, Math.min(all - half, v)));
  const room = size * 0.3; // for the box behind it
  const at = place && [within((place[0] / 100) * w, wide / 2 + room, w), within((place[1] / 100) * h, tall / 2 + room, h)];
  const edge = place ? 0 : h * margin(canvas, t.pos);
  const top = at ? at[1] - tall / 2 : { top: edge, center: (h - tall) / 2, bottom: h - edge - tall }[t.pos];
  return { at, top, step, height, tall, wide, middle: at ? at[0] : w / 2 };
}

// Whether two titles are drawn over each other when both are there.
export function meet(p, x, y) {
  if (![x, y].some((t) => t.pos.includes('%'))) return x.pos === y.pos;
  const [[l, t, r, b], [L, T, R, B]] = [x, y].map((z) => prepareText(p, z).area);
  return l < R && L < r && t < B && T < b;
}
// Which third of the picture a title stands in.
export const bandOf = (pos) => { const [, y] = pos.match(/,([\d.]+)%$/) ?? []; return y === undefined ? pos : y < 33 ? 'top' : y > 67 ? 'bottom' : 'center'; };

// Where in the cache a font lies.
export const fontPathOf = (file) => `fonts/${hash(`${file}:${statSync(file).size}`)}${extname(file).toLowerCase()}`;

// Fonts and words are copied into the cache under plain names, so nothing in the filter graph
// ever needs escaping. The filter of a text that moves has to know with which frame of the text it begins.
export function prepareText(p, t) {
  if (t.bar) return prepareName(p, t);
  const canvas = p.state.canvas;
  const { file, thick, slant } = styled(t.font, t);
  const font = loadFont(file);
  const number = t.count && t.text.includes('#') ? widest(t.count) : null;
  const { lines, size, missing } = layoutText(number ? { ...t, text: t.text.replace('#', number) } : t, canvas, font);
  const fontPath = fontPathOf(file);
  const words = lines.join('\n');
  const spot = standing(t, { lines, size }, canvas, font);
  // Letters that have to be made thicker or slanted are drawn like those that move, too.
  const moving = isMoving(t) || isDressed(t) || thick || slant
    ? script({ ...t, thick, slant, rgb: hexOf(t.color ?? 'white'), ...(t.lit ? { lit: hexOf(t.lit) } : {}) }, { lines: number ? withHash(lines, t.text, number) : lines, size, ...spot }, canvas, font) : null;
  const textPath = moving ? `text/${hash(moving)}.ass` : `text/${hash(words)}.txt`;
  const look = [fontPath, words, size, t.pos, spot.at ? spot.at : margin(canvas, t.pos), t.color ?? 'white', !!t.box, canvas.w, canvas.h, ...(moving ? [textPath] : [])];

  const write = () => {
    for (const d of ['fonts', 'text']) mkdirSync(p.at(d), { recursive: true });
    if (!existsSync(p.at(fontPath))) copyFileSync(file, p.at(fontPath));
    if (!existsSync(p.at(textPath))) writeFileSync(p.at(textPath), moving ?? words);
  };
  const filter = ({ h }, from = 0) => {
    if (moving) {
      const later = `round(${from}/${canvas.fps}/TB)`;
      return `setpts=PTS+${later},ass=${textPath}:fontsdir=fonts,setpts=PTS-${later}`;
    }
    const k = h / canvas.h;
    const px = Math.max(1, Math.round(size * k));
    const gap = Math.round(size * k * 0.08);
    const edge = spot.at ? 0 : Math.round(h * margin(canvas, t.pos));
    const block = `(${lines.length}*line_h+${(lines.length - 1) * gap})`;
    const y = spot.at ? `${(spot.at[1] / canvas.h).toFixed(5)}*h-${block}/2` : { top: String(edge), center: `(h-${block})/2`, bottom: `h-${edge}-${block}` }[t.pos];
    const x = spot.at ? `${(spot.at[0] / canvas.w).toFixed(5)}*w-text_w/2` : '(w-text_w)/2';
    const color = (t.color ?? 'white').replace('#', '0x');
    const frame = t.box
      ? `box=1:boxcolor=black@0.6:boxborderw=${Math.max(2, Math.round(px * 0.3))}`
      : `borderw=${Math.max(1, Math.round(px * 0.07))}:bordercolor=black@0.9`;
    return `drawtext=fontfile=${fontPath}:textfile=${textPath}:expansion=none:fontsize=${px}:fontcolor=${color}:line_spacing=${gap}`
      + `:text_align=center:y_align=font:x=${x}:y=${y}:${frame}`;
  };
  // The part of the picture it covers: left, top, right and bottom edge, each from 0 to 1.
  const area = [(spot.middle - spot.wide / 2) / canvas.w, spot.top / canvas.h, (spot.middle + spot.wide / 2) / canvas.w, (spot.top + spot.tall) / canvas.h];
  return { look, write, filter, missing, size, lines, area };
}
