// Texts that move: they come and go in some way, or the word that is spoken just now has another colour. They are
// written down as subtitles in the format ASS, which ffmpeg draws with letters that can stand between two pixels. There
// is one entry for every frame in which something moves and a single one for as long as nothing does. Texts that stand
// still are drawn as before (text.mjs).
import { hexOf } from './colors.mjs';

const segmenter = new Intl.Segmenter('und', { granularity: 'grapheme' });
const letters = (s) => [...segmenter.segment(s)].map((g) => g.segment);
const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));

// ---- the ways to come and to go

// Slow at the place where the text stands, and a little beyond its size.
const slowing = (u) => 1 - (1 - u) ** 3;
const springing = (u) => 1 + 2.7 * (u - 1) ** 3 + 1.7 * (u - 1) ** 2;
// Where a text is when so much of its way is done, in heights of its letters and in widths of the frame.
const WAYS = {
  rise: (u, on) => ({ y: 1.2 * (1 - slowing(u)) * (on ? 1 : -1), seen: slowing(u) }),
  drop: (u, on) => ({ y: 1.2 * (1 - slowing(u)) * (on ? -1 : 1), seen: slowing(u) }),
  left: (u) => ({ x: -0.16 * (1 - slowing(u)), seen: slowing(u) }),
  right: (u) => ({ x: 0.16 * (1 - slowing(u)), seen: slowing(u) }),
  pop: (u) => ({ size: 0.5 + 0.5 * springing(u), seen: clamp(3 * u) }),
  type: (u) => ({ letters: u }),
  words: (u) => ({ words: u }),
};
export const COMING = Object.keys(WAYS);
export const GOING = COMING.filter((k) => k !== 'type' && k !== 'words');
// How long each takes if nobody says so, in seconds; these two for every letter and every word.
const LONG = { pop: 0.35, type: 0.045, words: 0.2 };
const ONE = { type: (lines) => letters(lines.join('')).length, words: (lines) => lines.join(' ').split(' ').length };

export const isMoving = (t) => !!(t.enter || t.leave || t.lit || t.count || t.bar);

// ---- a number that counts

// It stands where the # is in the text: "0..1200", or "0..1200:2" for two seconds. As it is written in Turkish, 1.200 and 12,5, but a
// year has no dot.
const countOf = (count) => { const [, a, b, long] = /^(-?[\d.]+?)\.\.(-?[\d.]+)(?::([\d.]+))?$/.exec(count); return { a, b, long: long && Number(long) }; };
export function counted(count, u) {
  const { a, b } = countOf(count);
  const digits = Math.max(...[a, b].map((v) => (v.split('.')[1] ?? '').length));
  const isYear = !digits && [a, b].every((v) => v >= 1900 && v <= 2100);
  return (Number(a) + (b - a) * slowing(u)).toLocaleString('tr-TR', { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: !isYear }).replace(/^-(?=[0.,]*$)/, '');
}
export const widest = (count) => [0, 1].map((u) => counted(count, u)).reduce((a, b) => (b.length >= a.length ? b : a));

// ---- what is around the letters

// { box, edge, shadow }: colour and how much of it is seen, and how thick the edge is in heights of the letters.
export function inkOf({ box, outline, shadow }) {
  const [own, much = '60'] = typeof box === 'string' ? box.split(':') : ['black'];
  const [thick, colour = 'black'] = (outline ?? (box ? '0' : '7')).split(':');
  return {
    box: box ? { rgb: hexOf(own), seen: much / 100 } : null,
    edge: { thick: thick / 100, rgb: hexOf(colour), seen: outline === undefined ? 0.9 : 1 },
    shadow: (shadow ?? 0) / 100,
  };
}
export const isDressed = (t) => t.outline !== undefined || !!t.shadow || typeof t.box === 'string';

// In how many frames a text comes and in how many it goes. It stands still for some time in between.
export function ways(t, fps, lines) {
  const all = t.end - t.start;
  const long = (way, most) => {
    if (!way) return 0;
    const [kind, seconds = (LONG[kind] ?? 0.5) * (ONE[kind]?.(lines) ?? 1)] = way.split(':');
    return clamp(Math.round(seconds * fps), 0, Math.floor(all * most));
  };
  const slow = /^(type|words)/.test(t.enter ?? '');
  return { come: long(t.enter, slow ? 0.7 : 0.4), go: long(t.leave, slow ? 0.25 : 0.4) };
}

// ---- written down

const two = (n) => String(n).padStart(2, '0');
// Between two frames, so that no rounding brings one over to the other side.
const stamp = (frame, fps) => {
  const cs = Math.max(0, Math.round(((frame - 0.5) / fps) * 100));
  return `${Math.floor(cs / 360_000)}:${two(Math.floor(cs / 6000) % 60)}:${two(Math.floor(cs / 100) % 60)}.${two(cs % 100)}`;
};
const hex = (v) => two(Math.round(clamp(v) * 255).toString(16).toUpperCase());
const inked = (rgb) => `&H${(rgb.slice(4) + rgb.slice(2, 4) + rgb.slice(0, 2)).toUpperCase()}&`;
const paint = (rgb) => `{\\1c${inked(rgb)}}`;
// A word joiner keeps a backslash from meaning something.
const plain = (s) => s.replace(/\\/g, '\\\u2060').replace(/[{}]/g, '\\$&');
const num = (v) => String(Number(v.toFixed(2)));

// t: the text with start and end in frames, enter, leave, colour (rgb), box and, for captions, said: [{ a, text }] with lit,
// the colour (rgb) of the word that is spoken; thick and slant make the letters what the font does not have. lines, size: how it is laid out on the canvas. place: from where the first
// line goes down and by how much each next one, how wide the widest is. font: { name, scale: of its size, lift }.
export function script(t, { lines, size, top, step, height, wide, middle }, canvas, font) {
  const { w, h, fps } = canvas;
  const across = middle ?? w / 2;
  const ink = inkOf(t);
  const see = (k) => `{\\1a&H${hex(1 - k)}&\\3a&H${hex(1 - ink.edge.seen * k)}&${ink.shadow ? `\\4a&H${hex(1 - ink.shadow * k)}&` : ''}}`;
  const all = t.end - t.start;
  const { come, go } = ways(t, fps, lines);
  const tall = step * (lines.length - 1) + height;
  const centre = top + tall / 2;

  // Which frame every word of the lines is spoken in.
  const spoken = (t.said ?? []).flatMap(({ a, text }) => text.split(/\s+/).filter(Boolean).map(() => Math.round(a - t.start)));
  const running = t.count ? Math.max(1, Math.min(all, Math.round((countOf(t.count).long ?? Math.min(2, (0.6 * all) / fps)) * fps))) : 0;
  const wordsAt = (f) => lines.map((l) => (t.count ? l.replace('#', counted(t.count, Math.min(1, f / running))) : l).split(' ').filter(Boolean));
  const own = wordsAt(all);
  const many = own.flat().length;
  const count = letters(lines.join('')).length;

  const inside = (f) => {
    // No frame is still where it comes from or has gone already: these are the frames before and behind.
    const [on, off] = [f < come ? (f + 1) / (come + 1) : 1, all - f <= go ? (all - f) / (go + 1) : 1];
    const [way, u] = off < 1 ? [t.leave.split(':')[0], off] : on < 1 ? [t.enter.split(':')[0], on] : [null, 1];
    const { x = 0, y = 0, size: grown = 1, seen = 1, letters: typed = 1, words: told = 1 } = way ? WAYS[way](u, off === 1) : {};
    const words = t.count ? wordsAt(f) : own;
    const now = t.lit ? spoken.findLastIndex((a) => a <= f) : -1;
    let [letter, word] = [0, 0];
    const shown = Math.round(typed * count);
    const body = words.map((line) => {
      if (typed < 1) {
        const own = letters(line.join(' '));
        const n = clamp(shown - letter, 0, own.length);
        letter += own.length;
        return `${plain(own.slice(0, n).join(''))}${n < own.length ? `${see(0)}${plain(own.slice(n).join(''))}` : ''}`;
      }
      return line.map((one) => {
        const i = word++;
        const there = clamp((told * (many + 1) - i) / 1.5) * seen;
        return `${told < 1 ? see(there) : ''}${i === now ? paint(t.lit) : ''}${plain(one)}${i === now ? paint(t.rgb) : ''}`;
      }).join(' ');
    });
    const at = (dy) => num(centre + (dy - tall / 2) * grown + y * size);
    const [left, scale] = [num(across + x * w), num(100 * grown)];
    const edge = size * 0.3;
    const box = t.box ? [`0,{\\an5\\pos(${left},${num(centre + y * size)})\\fscx${scale}\\fscy${scale}\\bord0\\1c${inked(ink.box.rgb)}\\1a&H${hex(1 - ink.box.seen * seen)}&\\p1}m 0 0 l ${num(wide + 2 * edge)} 0 ${num(wide + 2 * edge)} ${num(tall + 2 * edge)} 0 ${num(tall + 2 * edge)}`] : [];
    return [...box, ...body.map((s, i) => `1,{\\an8\\pos(${left},${at(i * step + font.lift * size)})\\fscx${scale}\\fscy${scale}\\bord${num(size * ink.edge.thick * grown)}${ink.edge.rgb === '000000' ? '' : `\\3c${inked(ink.edge.rgb)}`}${ink.shadow ? `\\shad${num(size * 0.07 * grown)}` : ''}}${see(seen)}${s}`)];
  };

  const quiet = (f) => !t.lit && f > Math.max(come, running) && f <= all - go - 1;
  // Letters of a word that look different are placed one by one, others by their neighbours. Then a word that is only
  // partly there would stand elsewhere than the whole one.
  return written(entriesOf(all, fps, inside, quiet), { w, h, fps }, font, { ...t, size, apart: t.lit || /^(type|words)/.test(t.enter ?? '') });
}

// What stays the same from one frame to the next is one entry. inside(f) tells what is there in frame f, quiet(f) that it is the
// same as in the one before.
function entriesOf(all, fps, inside, quiet) {
  const entries = [];
  const open = [];
  const until = (f, list) => {
    for (let i = 0; i < Math.max(open.length, list.length); i++) {
      if (open[i] && open[i].text === list[i]) continue;
      if (open[i]) entries.push({ ...open[i], to: f });
      open[i] = list[i] ? { text: list[i], from: f } : undefined;
    }
  };
  for (let f = 0; f < all; f++) if (!quiet(f)) until(f, inside(f));
  until(all + fps, []);
  return entries;
}

function written(entries, { w, h, fps }, font, { rgb, thick, slant, size, apart }) {
  return `[Script Info]
ScriptType: v4.00+
PlayResX: ${w}
PlayResY: ${h}
WrapStyle: 2
ScaledBorderAndShadow: yes
Kerning: ${apart ? 'no' : 'yes'}
YCbCr Matrix: None

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: a,${font.name.replace(/,/g, ' ')},${num(size * font.scale)},${paint(rgb).slice(4, -2)},&H00FFFFFF,&H00000000,&H00000000,${thick ? -1 : 0},${slant ? -1 : 0},0,0,100,100,0,0,1,0,0,8,0,0,0,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${entries.map(({ text, from, to }) => { const i = text.indexOf(','); return `Dialogue: ${text.slice(0, i)},${stamp(from, fps)},${stamp(to, fps)},a,,0,0,0,,${text.slice(i + 1)}`; }).join('\n')}
`;
}

// ---- a name with a bar beside it

// A bar grows, and the name comes out from behind it on its box; at the end it goes back. rows: [{ text, y, size, font, rgb }], from where
// each goes down. x, top, wide, tall: where the box lies with its bar, which is so thick. side: at which side that is.
export function nameScript(t, { rows, x, top, wide, tall, thick, pad, side }, canvas) {
  const { w, h, fps } = canvas;
  const all = t.end - t.start;
  const [come, go] = [0.5, 0.4].map((s) => Math.min(Math.round(s * fps), Math.floor(all * 0.4)));
  const ink = inkOf({ ...t, box: t.box ?? '#101418:75', outline: t.outline ?? '0' });
  const right = side === 'right';
  const rect = (l, u, r, d, rgb, seen, clip = '') => `{\\an7\\pos(0,0)\\bord0\\shad0\\1c${inked(rgb)}\\1a&H${hex(1 - seen)}&${clip}\\p1}m ${num(l)} ${num(u)} l ${num(r)} ${num(u)} ${num(r)} ${num(d)} ${num(l)} ${num(d)}{\\p0}`;
  const inside = (f) => {
    const u = Math.min(1, f < come ? (f + 1) / (come + 1) : 1, all - f <= go ? (all - f) / (go + 1) : 1);
    const [grown, out] = [slowing(clamp(u / 0.5)), slowing(clamp((u - 0.25) / 0.75))];
    const reach = (wide - thick) * out;
    const [l, r] = right ? [x + wide - thick - reach, x + wide - thick] : [x + thick, x + thick + reach];
    const clip = `\\clip(${Math.round(l)},0,${Math.round(r)},${h})`;
    const bar = right ? x + wide - thick : x;
    return [
      ...(out && ink.box ? [`0,${rect(right ? x : x + thick, top, right ? x + wide - thick : x + wide, top + tall, ink.box.rgb, ink.box.seen, clip)}`] : []),
      `1,${rect(bar, top + tall * (1 - grown), bar + thick, top + tall, hexOf(t.bar), 1)}`,
      ...(out ? rows.map(({ text, y, size, font, rgb }) => `2,{\\an${right ? 9 : 7}\\pos(${num(right ? x + wide - thick - pad : x + thick + pad)},${num(y + font.lift * size)})\\fn${font.name.replace(/[\\{},]/g, ' ')}\\fs${num(size * font.scale)}\\1c${inked(rgb)}\\bord${num(size * ink.edge.thick)}\\3c${inked(ink.edge.rgb)}\\shad${ink.shadow ? num(size * 0.07) : 0}\\4a&H${hex(1 - ink.shadow)}&${clip}}${plain(text)}`) : []),
    ];
  };
  return written(entriesOf(all, fps, inside, (f) => f > come && f <= all - go - 1), canvas, rows[0].font, { rgb: rows[0].rgb, size: rows[0].size });
}
