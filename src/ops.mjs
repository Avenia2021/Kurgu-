// The editing language: text in, a list of plain operation objects out.
// Times stay as written; the timeline resolves them when the operation is applied.
import { COLORS } from './colors.mjs';
import { SOUNDS } from './foley.mjs';
import { COMING, GOING } from './moving.mjs';
import { UserError, fail } from './errors.mjs';
import { ends, fromTo, tidy } from './motion.mjs';
import { SPEEDS } from './pace.mjs';
import { checkRange, isRange, isTime } from './timeparse.mjs';
import { RAMPS } from './course.mjs';
import { isFound, readHeal } from './heal.mjs';
import { readKey } from './key.mjs';
import { BLENDS, readPart } from './over.mjs';
import { FAMILIES, familyOf, pointsOf, SINGLES } from './palette.mjs';
import { EFFECTS, LOOKS, PLAIN } from './tone.mjs';
import { SOFT } from './area.mjs';
import { AIRS, BANDS, readAir, readPitch } from './sounding.mjs';

const QUOTES = { '"': '"', "'": "'", '“': '”', '‘': '’', '«': '»' };
export const FPS = [24, 25, 30, 50, 60];
export const FITS = ['cover', 'contain', 'blur'];
// The video as a whole can only come from a colour and go to one.
export const COLOURS = ['black', 'white'];
const SHAPES = { '16:9': [1920, 1080], '9:16': [1080, 1920], '1:1': [1080, 1080], '4:5': [1080, 1350] };

// A closing quote counts only when a word ends there, so 'Ankara'da bir gün' needs no escape.
function readQuoted(src, i, close) {
  let raw = '';
  for (; i < src.length; i++) {
    if (src[i] === '\\' && i + 1 < src.length) raw += src[i] + src[++i];
    else if (src[i] === close && (i + 1 === src.length || /[\s;]/.test(src[i + 1]))) return { raw, next: i + 1 };
    else raw += src[i];
  }
  return null;
}

function tokenize(src) {
  const statements = [];
  let words = [];
  let start = 0;
  const flush = (end) => {
    if (words.length) statements.push({ words, raw: src.slice(start, end).trim() });
    words = [];
  };
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (ch === ';' || ch === '\n') { flush(i); start = ++i; continue; }
    if (/\s/.test(ch)) { i++; continue; }
    if (ch === '#' && !words.length) {
      while (i < src.length && src[i] !== '\n') i++;
      start = i;
      continue;
    }
    if (!words.length) start = i;
    const word = { key: null, how: null, value: '', quoted: false };
    const m = /^([a-z]+(?:\.[a-z]+)?)(\+=|-=|=)/i.exec(src.slice(i, i + 24));
    if (m) { word.key = m[1].toLowerCase(); word.how = m[2]; i += m[0].length; }
    if (i < src.length && QUOTES[src[i]]) {
      const q = readQuoted(src, i + 1, QUOTES[src[i]]);
      if (!q) fail(`unclosed quote in: ${src.slice(start).split('\n')[0].trim().slice(0, 80)}`);
      word.value = q.raw;
      word.quoted = true;
      i = q.next;
    } else {
      while (i < src.length && !/[\s;]/.test(src[i])) word.value += src[i++];
    }
    words.push(word);
  }
  flush(src.length);
  return statements;
}

const unescape = (w) => w.quoted
  ? w.value.replace(/\\(.)/gs, (all, c) => (c === 'n' ? '\n' : c === '\\' || QUOTES[c] || Object.values(QUOTES).includes(c) ? c : all))
  : w.value.replace(/\\n/g, '\n');
const plain = (w) => (w.quoted ? w.value.replace(/\\(['"])/g, '$1') : w.value);

// ---- argument helpers

function number(text, name, lo, hi) {
  const m = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))$/.exec(text);
  if (!m) fail(/,/.test(text) ? `bad ${name} "${text}": use a dot for decimals` : `bad ${name} "${text}": a number is needed`);
  const v = Number(m[1]);
  if (v < lo || v > hi) fail(`${name} must be between ${lo} and ${hi}, got ${v}`);
  return v;
}
const decibel = (text) => number(text.replace(/\s*db$/i, ''), 'level in dB', -60, 24);
// How far noise goes down. Beyond 20 dB a voice would suffer, not the noise.
export const clearer = (text) => number(text.replace(/%$/, ''), 'voice', 1, 100);
// How loud everybody who speaks becomes if nothing else is said, LUFS.
export const USUAL = -20;
export const evenly = (text) => number(text.replace(/\s*db$/i, ''), 'level', -36, -10);
export const noise = (text) => number(text.replace(/\s*db$/i, ''), 'denoise', 3, 20);
// How a clip is held still: by how many percent the picture may come closer for that, and what was found to be right.
const HELD = { most: [1, 30], over: [0.1, 3], zoom: [1, 1.3] };
export function readSteady(value) {
  if (!value || typeof value !== 'object') fail(`"steady" must hold ${Object.keys(HELD).map((k) => `"${k}"`).join(', ')}`);
  const { at } = value;
  if (at !== undefined && !(Array.isArray(at) && at.length === 4 && at.every(Number.isFinite))) fail('"steady": "at" must be four numbers');
  return {
    ...Object.fromEntries(Object.entries(HELD).map(([k, [lo, hi]]) => [k, typeof value[k] === 'number' && value[k] >= lo && value[k] <= hi ? value[k] : fail(`"steady": "${k}" must be a number from ${lo} to ${hi}`)])),
    ...(at ? { at } : {}),
  };
}
// How far music steps back; -12 means the same as 12.
const step = (text) => Math.abs(number(text.replace(/^-|\s*db$/gi, ''), 'duck', 0, 40));
// How long before its picture a clip may be heard, or after the next one has come, seconds.
export const LEADS = [-10, 10];
const oneOf = (value, name, list) => (list.includes(value) ? value : fail(`${name} must be ${list.join(', ')}; got "${value}"`));
const flag = (value, name) => (/^(1|true|yes|on)$/i.test(value) ? true : /^(0|false|no|off)$/i.test(value) ? false : fail(`${name} must be 0 or 1, got "${value}"`));
const time = (text) => (isTime(text) ? text : fail(/\d,\d/.test(text) ? `bad time "${text}": use a dot for decimals` : `bad time "${text}" (use 12.4, 1:02.5 or 375f)`));

// The options of single colours, blue.light and so on, are too many to name them all.
function allowed(spec) {
  const [single, others] = [Object.keys(spec).filter((k) => k.includes('.')), Object.keys(spec).filter((k) => !k.includes('.'))];
  const parts = (i) => [...new Set(single.map((k) => k.split('.')[i]))].join('|');
  return [...others, ...(single.length ? [`<${parts(0)}>.<${parts(1)}>`] : [])].join(', ') || 'none';
}
function options(words, spec) {
  const out = {};
  for (const w of words) {
    if (!w.key) continue;
    if (!Object.hasOwn(spec, w.key)) fail(`unknown option "${w.key}" (allowed: ${allowed(spec)})`);
    if (w.how !== '=') fail(`"${w.key}${w.how}" only works in trim; use ${w.key}=`);
    out[w.key] = spec[w.key](plain(w), w);
  }
  return out;
}
const positional = (words) => words.filter((w) => !w.key);
const other = (key, what) => (v) => v || fail(`${key} needs the name of ${what}`);
const names = (words, usage) => {
  options(words, {});
  const ids = positional(words).map((w) => w.value);
  return ids.length ? ids : fail(`usage: ${usage}`);
};

// The place is named last; options may stand anywhere, also behind it.
function place(words, { bare = false } = {}) {
  const pos = positional(words);
  const [a, b] = [pos.at(-2), pos.at(-1)].map((w) => (!w || w.quoted ? '' : w.value));
  const found = (count, at) => { const used = pos.slice(-count); return { rest: words.filter((w) => !used.includes(w)), at }; };
  if (a === 'before' || a === 'after') return found(2, { where: a, clip: b });
  if (a === 'at' && /^(start|end)$/.test(b)) return found(2, { where: b });
  if (bare && /^(start|end)$/.test(b)) return found(1, { where: b });
  return { rest: words, at: null };
}

const isOff = (v) => /^(off|none|0)$/i.test(v);

// Where the frame sits: from -1 to 1, or the place in the source picture that comes to its middle.
const along = (name) => (v) => {
  const share = /^(\d+(?:\.\d+)?)%$/.exec(v)?.[1];
  if (share) return share <= 100 ? `${tidy(Number(share))}%` : fail(`${name} must be between 0% and 100%, got ${v}`);
  const n = number(v, name, -Infinity, Infinity);
  return Math.abs(n) <= 1 ? n : fail(`${name} must be between -1 and 1, or a percentage such as 60%; got ${n}`);
};
// Two values with .. between them are a movement from the one to the other over the clip.
const moving = (name, parse, example) => (v) => {
  const m = /^(.*?)\.{2,3}(.*)$/.exec(v);
  if (!m) try { return parse(v); } catch (e) { fail(e.message.replace(/a number is needed$/, `a number is needed, or two to move from one to the other: ${example}`)); }
  const [a, b] = m.slice(1).map((x) => (x ? parse(x) : fail(`bad ${name} "${v}": two values are needed, e.g. ${example}`)));
  if (typeof a !== typeof b) fail(`${name}: both ends must be percentages or both numbers, got ${v}`);
  return typeof a === 'string' ? fromTo(a, b) : fromTo(tidy(a), tidy(b));
};
export const FRAMING = {
  fit: (v) => oneOf(v, 'fit', FITS),
  x: moving('x', along('x'), 'x=30%..70%'),
  y: moving('y', along('y'), 'y=30%..70%'),
  zoom: moving('zoom', (v) => number(v, 'zoom', 1, 5), 'zoom=1..1.2'),
  part: (v) => (isOff(v) ? 0 : readPart(v) ?? fail(`part must be 1/2 for the first of two pictures side by side, 2/2 for the second, and so on for 3, 4, 6 or 9 of them, or off; got "${v}"`)),
};
// What the view goes along with: its middle in the frame, and maybe its size.
const pursued = (v) => {
  if (isOff(v)) return 0;
  const at = /^([\d.]+)%,([\d.]+)%(?:,([\d.]+)%,([\d.]+)%)?$/.exec(v)?.slice(1).filter((x) => x !== undefined).map(Number);
  if (!at || at.some((x) => !(x >= 0 && x <= 100)) || at.slice(2).some((x) => x < 1)) fail(`follow needs a place in the frame such as 60%,40%, or with its size 60%,40%,15%,30%; got "${v}"`);
  return at;
};
// How a picture is put right before that. What is cut off is measured after the turn.
export const SHAPE = {
  turn: (v) => ({ 0: 0, off: 0, 90: 90, right: 90, 180: 180, 270: 270, '-90': 270, left: 270 }[v.toLowerCase()] ?? fail(`turn must be 90, 180, 270 (to the right, in degrees) or 0; got "${v}"`)),
  flip: (v) => ({ off: 0, 0: 0, h: 'h', v: 'v', hv: 'hv', vh: 'hv' }[v.toLowerCase()] ?? fail(`flip must be h, v or hv (left and right change places, top and bottom, both), or off; got "${v}"`)),
  lens: (v) => tidy(number(v.replace(/%$/, ''), 'lens', -100, 100)),
  upright: (v) => {
    if (isOff(v)) return 0;
    const at = v.split(',').map((x) => (/^-?\d+(\.\d+)?%?$/.test(x.trim()) ? tidy(parseFloat(x), 2) : NaN));
    if (![1, 2, 8].includes(at.length) || at.some(Number.isNaN)) fail(`upright needs how much narrower things look at the top, and at the right, in percent, such as 8 or 8,-3; or the four corners of what is to be seen from the front, clockwise from the top left, such as 12%,10%,88%,8%,95%,92%,6%,95%; got "${v}"`);
    if (at.length < 3) {
      if (at.some((x) => Math.abs(x) > 60)) fail(`upright must be between -60 and 60, got "${v}"`);
      return at.some(Boolean) ? [at[0], at[1] ?? 0].join(',') : 0;
    }
    const q = [0, 1, 2, 3].map((i) => [at[2 * i], at[2 * i + 1]]);
    // Going round, every corner has to bend to the right.
    const bends = q.every((b, i) => { const [a, c] = [q[(i + 3) % 4], q[(i + 1) % 4]]; return (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) > 25; });
    if (at.some((x) => x < 0 || x > 100) || !bends) fail(`upright: the four corners go clockwise from the top left one, each between 0% and 100%; got "${v}"`);
    return at.join(',');
  },
  straighten: (v) => tidy(number(v, 'straighten', -45, 45), 2),
  crop: (v) => {
    if (isOff(v)) return 0;
    const at = /^([\d.]+)%?,([\d.]+)%?,([\d.]+)%?,([\d.]+)%?$/.exec(v)?.slice(1).map(Number);
    if (!at || at.some((x) => !Number.isFinite(x))) fail(`crop needs four numbers in percent of the picture, left, top, width, height, such as 10%,0%,80%,100%; got "${v}"`);
    const [x, y, w, h] = at;
    if (w < 5 || h < 5) fail(`crop has to leave at least 5% of the width and height, got "${v}"`);
    if (x + w > 100.01 || y + h > 100.01) fail(`crop reaches past the edge: ${x}% and ${w}% across, ${y}% and ${h}% down`);
    return x + y === 0 && w + h >= 200 ? 0 : at.map((n) => `${tidy(n)}%`).join(',');
  },
};
export function framing(set) {
  if (set.fit && set.fit !== 'cover' && !(Math.max(...ends(set.zoom ?? 1)) > 1) && [set.x, set.y].some((v) => typeof ends(v)[0] === 'string')) fail(`${set.fit} shows the whole picture, so a percentage has no meaning; x and y from -1 to 1 move it in the frame`);
  return set;
}
// From as filmed, which is 0, as far as makes sense in one direction and the other.
const shade = (name) => (v) => tidy(number(v.replace(/%$/, ''), name, -100, 100));
const amount = (name) => (v) => tidy(number(v.replace(/%$/, ''), name, 0, 100));
// A place in the frame as it is seen: across from the left, down from the top.
const spotAt = (name) => (v) => {
  const at = /^(\d+(?:\.\d+)?)%,(\d+(?:\.\d+)?)%$/.exec(v)?.slice(1).map(Number);
  return at && at.every((x) => x <= 100) ? at : fail(`${name} needs a place in the frame such as 40%,30% (across from the left, down from the top), got "${v}"`);
};
const share = (v, name) => (/^\d+(\.\d+)?%?$/.test(v) && parseFloat(v) <= 100 ? tidy(parseFloat(v)) : fail(`${name}: how much of it must be between 0 and 100, got "${v}"`));
const tinting = (name) => (v) => {
  if (isOff(v)) return 0;
  const [, colour, much = '30'] = /^(.*?)(?::([^:]*))?$/.exec(v.toLowerCase());
  const is = /^#[0-9a-f]{6}$/.test(colour) ? colour : familyOf(colour) ?? fail(`${name} needs a colour and how much of it, such as blue:30; the colours are ${Object.keys(FAMILIES).join(', ')}, or one like #ffcc88; got "${v}"`);
  return share(much, name) ? `${is}:${share(much, name)}` : 0;
};
const bend = (v) => {
  if (isOff(v)) return 0;
  if (!/^\d+(\.\d+)?:\d+(\.\d+)?(,\d+(\.\d+)?:\d+(\.\d+)?)*$/.test(v)) fail(`curve needs points such as 25:20,75:82 (what is 25% light comes out 20% light), got "${v}"`);
  const points = pointsOf(v);
  if (points.flat().some((x) => x > 1)) fail(`curve: every number must be between 0 and 100, got "${v}"`);
  if (points.some(([x], i) => i && x <= points[i - 1][0])) fail(`curve: write the points from left to right, got "${v}"`);
  return v;
};
const look = (v) => {
  if (isOff(v)) return 0;
  const [, name, much = '100'] = /^(.*?)(?::([^:]*))?$/.exec(v);
  const is = /.\.cube$/i.test(name) && !/[\\/]/.test(name) ? name : LOOKS[name.toLowerCase()] ? name.toLowerCase() : fail(`no look "${name}"; there is ${Object.keys(LOOKS).join(', ')}, or the name of a .cube file that lies in the folder of the project`);
  const n = share(much, 'look');
  return n === 100 ? is : n ? `${is}:${n}` : 0;
};
const sole = (v) => {
  if (isOff(v)) return 0;
  const [, list, much = '100'] = /^(.*?)(?::([^:]*))?$/.exec(v.toLowerCase());
  const of = list.split(',').map((x) => familyOf(x.trim()));
  if (of.some((x) => !x)) fail(`only needs one or more colours that stay, such as red or red,blue; the colours are ${Object.keys(FAMILIES).join(', ')}; got "${v}"`);
  const n = share(much, 'only');
  return n ? `${[...new Set(of)].join(',')}${n === 100 ? '' : `:${n}`}` : 0;
};
export const TONE = { ...Object.fromEntries([...PLAIN, ...SINGLES].map((k) => [k, shade(k)])), curve: bend, shadowtint: tinting('shadowtint'), highlighttint: tinting('highlighttint'), only: sole, look, ...Object.fromEntries(EFFECTS.map((k) => [k, k === 'vignette' ? shade(k) : amount(k)])) };
// A border around a photo, in percent of its shorter side, and its colour.
const frame = (v) => {
  if (isOff(v)) return 0;
  const [, much, colour] = /^(.*?)(?::(.*))?$/.exec(v);
  const n = tidy(number(much.replace(/%$/, ''), 'frame', 0, 40));
  try { return n ? [n, ...(colour === undefined ? [] : [TEXT.color(colour)])].join(':') : 0; } catch (e) { return fail(`frame: ${e.message}`); }
};
// What a photo can be set to, wherever it is shown.
export const PHOTO = { ...SHAPE, ...TONE, frame };
// A part of a picture: its middle and its size, as the frame shows them. What is done to a picture as a
// whole makes no sense there.
const { vignette: _v, grain: _g, ...PART } = TONE;
export const AREA = { ...PART, pixels: amount('pixels'), soft: amount('soft'), heal: readHeal };
const isPlace = (v) => /^\d+(\.\d+)?%,\d+(\.\d+)?%$/.test(v);
// What was named in the frame can be anywhere and of any size in the picture behind it.
const isAnyPlace = (v) => typeof v === 'string' && /^-?\d+(\.\d+)?%,-?\d+(\.\d+)?%$/.test(v);
const MARKS = ['box', 'oval', 'outside', 'inside', 'follow', 'heal', 'off'];
const both = (v) => v.split(',').map((x) => parseFloat(x));
const middle = (v) => { const at = both(v); return at.every((x) => x <= 100) ? at : fail(`the middle of an area must be between 0% and 100%, got ${v}`); };
const extent = (v) => { const size = both(v); return size.every((x) => x >= 0.5 && x <= 200) ? size : fail(`an area must be at least 0.5% and at most 200% wide and high, got ${v}`); };

// One area out of kurgu.json. Its entries stay in the order they stand in there.
export function readArea(raw) {
  const { at, size, shape, outside, path, seen, ...rest } = raw ?? {};
  if (![at, size].every(isAnyPlace) || both(size).some((v) => v <= 0)) fail('an area needs "at" and "size", such as "25%,50%" and "10%,20%"');
  if (![undefined, 'box', 'oval'].includes(shape)) fail(`area: "shape" must be box or oval, got "${shape}"`);
  const way = Array.isArray(path) && path.length && path.every((q, i) => Array.isArray(q) && q.length === 4 && q.every(Number.isFinite) && q[3] > 0 && (!i || q[0] > path[i - 1][0]));
  if (path !== undefined && !way) fail('area: "path" must be a list of [second, x%, y%, times the size], in the order of time');
  if (seen !== undefined && !(Number.isFinite(seen) && seen >= 0)) fail(`area: "seen" must be a second of the source, got "${seen}"`);
  const read = { at, size, shape: shape === 'box' && shape, outside: !!outside, path, seen };
  for (const [k, v] of Object.entries(rest)) {
    if (!Object.hasOwn(AREA, k)) fail(`area: unknown "${k}"`);
    read[k] = AREA[k](String(v));
  }
  if (read.heal && !isFound(read.heal)) fail('area: "heal" must be a place and what is added to its red, green and blue, such as "30%,40%:0,0,0"');
  return Object.fromEntries(Object.keys(raw).map((k) => [k, read[k]]).filter(([k, v]) => (k === 'soft' ? v !== SOFT : k === 'seen' || v)));
}
// "2" and "2x" are twice as fast.
const speed = (v) => tidy(number(v.replace(/x$/i, ''), 'speed', ...SPEEDS), 3);
const ADD = { ...FRAMING, ...SHAPE, speed, vol: decibel };
const PAUSES = {
  pad: (v) => number(v, 'pad', 0, 5),
  min: (v) => number(v, 'min', 0.05, 60),
  db: (v) => number(v.replace(/db$/i, ''), 'db', -90, 0),
  range: checkRange,
};

// How a text comes or goes, and maybe in how many seconds: rise or rise:0.8.
const way = (name, all) => (v) => {
  if (/^(off|none|0|)$/i.test(v)) return '';
  const [kind, seconds, ...more] = v.toLowerCase().split(':');
  if (!all.includes(kind) || more.length) fail(`${name} must be ${all.join(', ')} or off, and may name its seconds, such as ${all[0]}:0.8; got "${v}"`);
  return seconds === undefined ? kind : `${kind}:${number(seconds, `the seconds of ${name}`, 0.1, 10)}`;
};
// A name, or a place such as 70%,20%, which is that of the middle.
const spot = (v, names) => {
  const at = /^([^,]+)%,([^,]+)%$/.exec(v)?.slice(1).map((x) => number(x, 'pos', -Infinity, Infinity));
  if (!at) return names.includes(v) ? v : fail(`pos must be ${names.join(', ')}, or a place such as 70%,20%; got "${v}"`);
  return at.every((x) => x >= 0 && x <= 100) ? at.map((x) => `${tidy(x)}%`).join(',') : fail(`pos needs places between 0% and 100%, got ${v}`);
};
// As the font has it, unless one or the other is said.
const either = (name) => (v) => (/^(auto|)$/i.test(v) ? '' : flag(v, name));
export const TEXT = {
  pos: (v) => spot(v, ['top', 'center', 'bottom']),
  size: (v) => number(v, 'size', 8, 1000),
  color: (v) => {
    const c = v.toLowerCase();
    return /^#[0-9a-f]{6}$/.test(c) || COLORS.has(c) ? c : fail(`bad color "${v}" (use a name like white or #ffcc00)`);
  },
  font: (v) => v || fail('font needs a name'),
  bold: either('bold'),
  italic: either('italic'),
  box: (v) => {
    if (/^(1|0|true|false|yes|no|on|off)$/i.test(v)) return flag(v, 'box');
    const [, colour, much] = /^(.*?)(?::([^:]*))?$/.exec(v);
    try { return [TEXT.color(colour), ...(much === undefined ? [] : [share(much, 'box')])].join(':'); } catch { return fail(`box must be 1, 0 or a colour, and may say how much of it is seen, such as #e06030:80; got "${v}"`); }
  },
  // In percent of the height of the letters.
  outline: (v) => {
    if (/^(auto|)$/i.test(v)) return '';
    if (isOff(v)) return '0';
    const [, thick, colour] = /^(?:([\d.]+)%?(?::|$))?(.*)$/.exec(v);
    try { return [tidy(number(thick ?? '7', 'outline', 0, 30)), ...(colour ? [TEXT.color(colour)] : [])].join(':'); } catch { return fail(`outline must be how thick it is, 0 to 30 percent of the letters, and may name a colour, such as 4:black, or auto; got "${v}"`); }
  },
  shadow: (v) => (isOff(v) ? 0 : tidy(number(v.replace(/%$/, ''), 'shadow', 0, 100))),
  count: (v) => (/^(off|none|)$/i.test(v) ? '' : /^-?\d+(\.\d+)?\.\.-?\d+(\.\d+)?(:\d+(\.\d+)?)?$/.test(v) && !/:0*(\.0*)?$/.test(v) ? v : fail(`count needs where it begins and where it ends, and maybe in how many seconds, such as 0..1200 or 0..1200:2; got "${v}"`)),
  fade: (v) => number(v, 'fade', 0, 5),
  in: way('in', COMING),
  out: way('out', GOING),
};

// A name on a box, with a bar at one side.
const { in: _in, out: _out, fade: _fade, count: _count, ...CARD } = TEXT;
const BESIDE = { bar: (v) => (/^(off|none|0|)$/i.test(v) ? '' : TEXT.color(v)), side: (v) => oneOf(v.toLowerCase(), 'side', ['left', 'right']) };
export const TITLE = { ...TEXT, ...BESIDE };

// Captions look like titles; how many lines they may take decides how much is in one of them.
// They can come in some way, show only a few words at a time, and give the word that is spoken a colour.
const { fade: _, out: __, count: ___, ...LOOK } = TEXT;
export const CAPTIONS = { ...LOOK,
  word: (v) => (/^(off|none|)$/i.test(v) ? '' : TEXT.color(v)),
  words: (v) => (/^(off|all|0)$/i.test(v) ? 0 : /^\d+$/.test(v) ? number(v, 'words', 1, 12) : fail(`words must be a number from 1 to 12, or off; got "${v}"`)),
  lines: (v) => (/^\d+$/.test(v) ? number(v, 'lines', 1, 3) : fail(`lines must be 1, 2 or 3, got "${v}"`)) };

// Percent, with or without the sign.
const percent = (name, lo, hi) => (v) => {
  try { return tidy(number(v.replace(/%$/, ''), name, lo, hi)); } catch (e) { fail(/must be between/.test(e.message) ? `${name} must be between ${lo} and ${hi}, in percent; got ${v}` : e.message); }
};
const PLACES = ['full', 'topleft', 'top', 'topright', 'left', 'center', 'right', 'bottomleft', 'bottom', 'bottomright'];
export const OVER = {
  pos: (v) => spot(v, PLACES),
  size: percent('size', 1, 100),
  opacity: percent('opacity', 5, 100),
  key: readKey,
  fade: (v) => number(v, 'fade', 0, 5),
  in: way('in', GOING),
  out: way('out', GOING),
  // Corners in percent of the shorter side of the picture, the border in percent of that of the frame.
  round: (v) => (isOff(v) ? 0 : percent('round', 0, 50)(v)),
  border: (v) => {
    if (isOff(v)) return '';
    const [, thick, colour] = /^(?:([\d.]+)%?(?::|$))?(.*)$/.exec(v);
    try { return `${tidy(number(thick ?? '1', 'border', 0.1, 10))}:${colour ? TEXT.color(colour) : 'white'}`; } catch { return fail(`border must be how thick it is, 0.1 to 10 percent of the frame, and may name a colour, such as 1:white; got "${v}"`); }
  },
  shadow: (v) => (isOff(v) ? 0 : percent('shadow', 0, 100)(v)),
  blend: (v) => (/^(normal|off|none)$/i.test(v) ? '' : oneOf(v.toLowerCase(), 'blend', ['normal', ...BLENDS])),
};
const LAID = { at: time, ...OVER, ...FRAMING, ...SHAPE, vol: decibel };

const MUSIC = { at: time, vol: decibel, duck: step, fade: (v) => number(v, 'fade', 0, 30), fadein: (v) => number(v, 'fadein', 0, 30) };

// Which words: said= names them, which= one of the places where they are said, pad= how much is left around them.
const SAYING = {
  saying: (v) => (v.trim() ? v.trim() : fail("saying needs the words, e.g. saying='ilk parça ... gönderiyoruz'")),
  which: (v) => (/^all$/i.test(v) ? 'all' : /^[1-9]\d?$/.test(v) ? Number(v) : fail(`which must be a number or all, got "${v}"`)),
  pad: (v) => number(v, 'pad', 0, 2),
};
const isSaying = (words) => words.some((w) => w.key === 'saying');
const spoken = ({ saying: text, which, pad }) => ({ text, ...(which ? { which } : {}), ...(pad === undefined ? {} : { pad }) });
// What a clip, an overlay or a text can take from another one.
export const SAME = ['color', 'frame', 'sound'];

const PARSERS = {
  add(words) {
    const { rest, at } = place(words);
    const pos = positional(rest);
    if (!pos.length) fail('usage: add <source> <range> ... [speed= fit= x= y= zoom= vol=] | add <source> nonsilent [pad= min= db= range=] [...]');
    const base = { op: 'add', src: pos[0].value };
    const placeAt = at ?? { where: 'end' };
    if (pos[1]?.value === 'nonsilent') {
      if (pos[2]) fail(`unexpected "${pos[2].value}"; limit it with range=${isRange(pos[2].value) ? pos[2].value : '10-60'}`);
      const all = Object.entries(options(rest, { ...PAUSES, ...ADD }));
      const pick = (spec) => Object.fromEntries(all.filter(([k]) => Object.hasOwn(spec, k)));
      return { ...base, nonsilent: pick(PAUSES), set: framing(pick(ADD)), place: placeAt };
    }
    if (isSaying(rest)) {
      const all = Object.entries(options(rest, { ...ADD, ...SAYING }));
      const pick = (spec) => Object.fromEntries(all.filter(([k]) => Object.hasOwn(spec, k)));
      return { ...base, ranges: pos.slice(1).map((w) => checkRange(w.value)), saying: spoken(pick(SAYING)), set: framing(pick(ADD)), place: placeAt };
    }
    if (rest.some((w) => w.key === 'which')) fail(`which= and pad= belong to saying=, e.g. add ${base.src} saying='ilk parça' which=2`);
    const alone = rest.find((w) => Object.hasOwn(PAUSES, w.key ?? ''));
    if (alone) fail(`unknown option "${alone.key}" (allowed: ${Object.keys(ADD).join(', ')}; ${Object.keys(PAUSES).join(', ')} belong to: add ${base.src} nonsilent)`);
    return { ...base, ranges: pos.slice(1).map((w) => checkRange(w.value)), set: framing(options(rest, ADD)), place: placeAt };
  },
  rm: (words) => ({ op: 'rm', ids: names(words, 'rm <clip> ...') }),
  trim(words) {
    const usage = 'usage: trim <clip> ... [in=<t> | in+=<d> | in-=<d>] [out=<t> | out+=<d> | out-=<d>]';
    const ids = positional(words).map((w) => w.value);
    const edges = words.filter((w) => w.key);
    if (!ids.length || !edges.length) fail(usage);
    const op = { op: 'trim', ids };
    for (const w of edges) {
      if (w.key !== 'in' && w.key !== 'out') fail(`unknown option "${w.key}"; ${usage}`);
      op[w.key] = { how: w.how, t: time(w.value) };
    }
    return op;
  },
  split: (words) => ({ op: 'split', times: names(words, 'split <time> ...').map(time) }),
  cut(words) {
    if (!isSaying(words)) return { op: 'cut', ranges: names(words, 'cut <range> ...').map(checkRange) };
    const set = options(words, SAYING);
    return { op: 'cut', ranges: positional(words).map((w) => checkRange(w.value)), saying: spoken(set) };
  },
  replace(words) {
    const usage = 'usage: replace <clip> <source> [<where it begins>] [speed= fit= x= y= zoom= ...]';
    const pos = positional(words).map((w) => w.value);
    if (pos.length < 2 || pos.length > 3) fail(usage);
    const [id, src, from] = pos;
    if (from && isRange(from)) fail(`${id} stays as long as it is; say only where it begins: replace ${id} ${src} ${from.split('-')[0]}`);
    return { op: 'replace', id, src, ...(from ? { from: time(from) } : {}), set: framing(options(words, ADD)) };
  },
  same(words) {
    const usage = `usage: same <clip|all|text|overlay> ... as=<one of the same kind> [only=${SAME.join(',')}]`;
    const { as, only } = options(words, { as: other('as', 'one of the same kind'), only: (v) => v.toLowerCase().split(',').map((k) => (SAME.includes(k) ? k : fail(`only= takes ${SAME.join(', ')}; got "${k}"`))) });
    const ids = positional(words).map((w) => w.value);
    if (!as || !ids.length) fail(usage);
    if (only && as[0] === 't') fail('only= is for clips and overlays; a text gets the whole look of the other one');
    return { op: 'same', ids, as, ...(only ? { only } : {}) };
  },
  note(words) {
    const usage = "usage: note <time|clip> '<words>', e.g. note 12.5 'burası uzun'";
    options(words, {});
    const [at, text, more] = positional(words);
    if (!at || !text || more) fail(usage);
    const said = unescape(text).trim();
    if (!said || said.length > 500) fail(said ? 'a note has 500 letters at most' : usage);
    return { op: 'note', at: /^c\d+$/.test(at.value) ? at.value : time(at.value), text: said };
  },
  rmnote: (words) => ({ op: 'rmnote', ids: names(words, 'rmnote <note> ... | all') }),
  move(words) {
    const { rest, at } = place(words, { bare: true });
    if (!at) fail('usage: move <clip> ... before <clip> | after <clip> | start | end');
    return { op: 'move', ids: names(rest, 'move <clip> ... before <clip> | after <clip> | start | end'), place: at };
  },
  speed(words) {
    const usage = 'usage: speed <clip|all> ... <factor> [smooth]; 2 is twice as fast, 0.5 half as fast, 1 as filmed, *1.1 a little faster than now';
    options(words, {});
    const pos = positional(words).map((w) => w.value);
    const smooth = /^smooth$/i.test(pos.at(-1) ?? '') && !!pos.pop();
    if (pos.length < 2) fail(usage);
    const [ids, factor] = [pos.slice(0, -1), pos.at(-1)];
    if (ids.includes('*')) fail(`write the star and the number together: *${factor.replace(/^\*/, '')}`);
    return { op: 'speed', ids, ...(factor.startsWith('*') ? { times: speed(factor.slice(1)) } : { speed: speed(factor) }), ...(smooth ? { smooth } : {}) };
  },
  reverse: (words) => ({ op: 'reverse', ids: names(words, 'reverse <clip|overlay> ...') }),
  ramp(words) {
    const usage = 'usage: ramp <clip|from-to> <speed> <speed> ... [smooth] | ramp <clip> off; e.g. ramp c2 1 0.3 1 gets slow in the middle';
    options(words, {});
    const [what, ...speeds] = positional(words).map((w) => w.value);
    const smooth = /^smooth$/i.test(speeds.at(-1) ?? '') && !!speeds.pop();
    if (!what || !speeds.length) fail(usage);
    const which = isRange(what) ? { range: what } : { id: what };
    if (speeds.length === 1 && speeds[0].toLowerCase() === 'off') return which.id ? { op: 'ramp', id: what, off: true } : fail(usage);
    if (speeds.length < 2) fail(`one speed is for: speed ${which.id ?? '<clip>'} ${speeds[0]}; ${usage}`);
    if (speeds.length > 9) fail('ramp takes up to 9 speeds; for more divide the clip with split');
    return { op: 'ramp', ...which, speeds: speeds.map((v) => tidy(number(v.replace(/x$/i, ''), 'speed', ...RAMPS), 3)), ...(smooth ? { smooth } : {}) };
  },
  card(words) {
    const usage = 'usage: card <colour> <seconds> [to=<colour>] [before <clip>|after <clip>|at start]; e.g. card #102030 3 before c1';
    const { rest, at } = place(words);
    const { to } = options(rest, { to: TEXT.color });
    const [colour, long, more] = positional(rest).map((w) => w.value);
    if (!long || more) fail(usage);
    return { op: 'card', card: { colour: TEXT.color(colour), ...(to ? { to } : {}) }, long: tidy(number(long.replace(/s$/i, ''), 'how long it is seen', 0.1, 600), 3), place: at ?? { where: 'end' } };
  },
  freeze(words) {
    const usage = 'usage: freeze <time|end> [for=<seconds>]';
    const { for: long = '2' } = options(words, { for: (v) => { number(v.replace(/s$/i, ''), 'for', 0.1, 60); return v; } });
    const pos = positional(words).map((w) => w.value);
    if (pos.length !== 1) fail(pos.length > 1 ? `one moment at a time; ${usage}` : usage);
    return { op: 'freeze', at: pos[0] === 'end' ? 'end' : time(pos[0]), long };
  },
  vol(words) {
    const usage = 'vol <clip|overlay|music|all> ... <dB> [<range>]';
    const pos = names(words, usage);
    const range = pos.length > 2 && isRange(pos.at(-1)) ? pos.pop() : undefined;
    if (pos.length < 2) fail(`usage: ${usage}`);
    return { op: 'vol', ids: pos.slice(0, -1), db: decibel(pos.at(-1)), ...(range ? { range } : {}) };
  },
  lead(words) {
    const usage = 'usage: lead <clip|all> ... <seconds>|off; lead c3 0.5 lets c3 be heard half a second before it is seen, lead c3 -0.5 lets the clip before it be heard on under c3';
    options(words, {});
    const pos = positional(words).map((w) => w.value);
    const last = pos.pop() ?? '';
    if (!pos.length || !/^(off|[-+]?[\d.]+s?)$/i.test(last)) fail(usage);
    return { op: 'lead', ids: pos, seconds: isOff(last) ? 0 : tidy(number(last.replace(/s$/i, ''), 'seconds', ...LEADS), 3) };
  },
  eq(words) {
    const usage = `usage: eq <clip|overlay|music|all> ... [bass=<dB>] [mid=<dB>] [treble=<dB>] | eq <clip> ... off; from -20 to 20`;
    const set = options(words, Object.fromEntries(Object.keys(BANDS).map((k) => [k, (v) => number(v.replace(/\s*db$/i, ''), k, -20, 20)])));
    const ids = positional(words).map((w) => w.value);
    const off = /^off$/i.test(ids.at(-1) ?? '') && !!ids.pop();
    if (!ids.length || off === Object.keys(set).length > 0) fail(usage);
    return { op: 'eq', ids, set, ...(off ? { off } : {}) };
  },
  air(words) {
    const usage = `air <clip|overlay|music|all> ... <${Object.keys(AIRS).join('|')}>[:<1 to 100>] | air <clip> ... off`;
    const pos = names(words, usage);
    if (pos.length < 2) fail(`usage: ${usage}`);
    const kind = pos.pop();
    return { op: 'air', ids: pos, air: isOff(kind) ? 0 : readAir(kind) };
  },
  pitch(words) {
    const usage = 'pitch <clip|overlay|music|all> ... <-12 to 12>|off';
    const pos = names(words, usage);
    if (pos.length < 2) fail(`usage: ${usage}`);
    const by = pos.pop();
    return { op: 'pitch', ids: pos, by: isOff(by) ? 0 : readPitch(by) };
  },
  pauses(words) {
    const usage = 'pauses <clip|all> ... [<seconds that are left of each>]';
    const pos = names(words, usage);
    const keep = /^[\d.]+s?$/i.test(pos.at(-1) ?? '') ? pos.pop() : undefined;
    if (!pos.length) fail(`usage: ${usage}`);
    return { op: 'pauses', ids: pos, keep: keep === undefined ? 0.3 : number(keep.replace(/s$/i, ''), 'what is left of a pause', 0.05, 5) };
  },
  fillers(words) {
    const pos = names(words, 'fillers <clip|all> ...');
    if (!pos.length) fail('usage: fillers <clip|all> ...');
    return { op: 'fillers', ids: pos };
  },
  bleep(words) {
    const [text, off, ...rest] = positional(words).map((w) => w.value.trim());
    if (Object.keys(options(words, {})).length || rest.length || !text || (off !== undefined && !isOff(off)) || !/[\p{L}\p{N}]/u.test(text)) fail("usage: bleep '<a word or some words that are said>' [off]");
    if (text.length > 200) fail('bleep covers single words; 200 letters are the most');
    return { op: 'bleep', text, ...(off === undefined ? {} : { off: true }) };
  },
  duck(words) {
    const usage = 'duck <music|all> ... <dB>';
    const pos = names(words, usage);
    if (pos.length < 2) fail(`usage: ${usage}`);
    return { op: 'duck', ids: pos.slice(0, -1), db: step(pos.at(-1)) };
  },
  denoise(words) {
    const usage = 'denoise <clip|overlay|music|all> ... [<dB, 3 to 20>|off]';
    const pos = names(words, usage);
    const last = /^(off|[-+.\d]+(db)?)$/i.test(pos.at(-1)) ? pos.pop().toLowerCase() : '12';
    if (!pos.length) fail(`usage: ${usage}`);
    return { op: 'denoise', ids: pos, db: last === 'off' ? 0 : noise(last) };
  },
  voice(words) {
    const usage = 'voice <clip|overlay|music|all> ... [<how much, 1 to 100%>|off]';
    const pos = names(words, usage);
    const last = /^(off|[-+.\d]+%?)$/i.test(pos.at(-1)) ? pos.pop().toLowerCase() : '70';
    if (!pos.length) fail(`usage: ${usage}`);
    return { op: 'voice', ids: pos, by: last === 'off' ? 0 : clearer(last) };
  },
  level(words) {
    const usage = 'level <clip|overlay|music|all> ... [<how loud, -36 to -10 dB>|off]';
    const pos = names(words, usage);
    const last = /^(off|[-+.\d]+(db)?)$/i.test(pos.at(-1)) ? pos.pop().toLowerCase() : String(USUAL);
    if (!pos.length) fail(`usage: ${usage}`);
    return { op: 'level', ids: pos, db: last === 'off' ? 0 : evenly(last) };
  },
  flicker(words) {
    const ids = names(words, 'flicker <clip|overlay|all> ... [off]');
    const off = ids.at(-1) === 'off' && !!ids.pop();
    return ids.length ? { op: 'flicker', ids, ...(off ? { off } : {}) } : fail('usage: flicker <clip|overlay|all> ... [off]');
  },
  steady(words) {
    const usage = 'steady <clip|overlay|all> ... [<how much closer the picture may come, 1 to 30%>|off]';
    const pos = names(words, usage);
    const last = /^(off|[-+.\d]+%?)$/i.test(pos.at(-1)) ? pos.pop().toLowerCase() : '10';
    if (!pos.length) fail(`usage: ${usage}`);
    return { op: 'steady', ids: pos, ...(last === 'off' ? { off: true } : { most: number(last.replace('%', ''), 'how much closer', ...HELD.most) }) };
  },
  beat(words) {
    const usage = 'beat <clip|all> ... [every=<n>]';
    const opts = options(words, { every: (v) => (/^\d+$/.test(v) && v >= 1 && v <= 32 ? Number(v) : fail(`every must be a whole number from 1 to 32, got "${v}"`)) });
    const ids = positional(words).map((w) => w.value);
    if (!ids.length) fail(`usage: ${usage}`);
    const n = ids.find((id) => /^\d+$/.test(id));
    if (n) fail(`"${n}" is not a clip; to go by one beat in ${n}, write every=${n}`);
    return { op: 'beat', ids, every: 1, ...opts };
  },
  mute: (words) => ({ op: 'mute', ids: names(words, 'mute <clip|music|all> ...') }),
  unmute: (words) => ({ op: 'unmute', ids: names(words, 'unmute <clip|music|all> ...') }),
  fit(words) {
    const pos = positional(words).map((w) => w.value);
    const { fit, ...rest } = FRAMING;
    const { follow, at, ...set } = options(words, { ...rest, ...SHAPE, follow: pursued, at: time });
    // Without a mode only the given options change.
    const mode = /^([ctmo]\d+([.-].*)?|all)$/.test(pos.at(-1)) ? null : pos.pop();
    if (at && !follow) fail('at= tells when to look for what is followed, so it goes with follow=');
    if (follow !== undefined && (mode || ['x', 'y', 'part', ...Object.keys(SHAPE)].some((k) => set[k] !== undefined) || ends(set.zoom ?? 1)[0] !== ends(set.zoom ?? 1)[1])) fail('follow= frames the clip by itself; only zoom=, one number, goes with it');
    if (follow && (pos.length > 1 || !/^c\d+$/.test(pos[0]))) fail('one clip at a time can follow something, e.g. fit c1 follow=60%,40%');
    if (!pos.length || (!mode && follow === undefined && !Object.keys(set).length)) fail(`usage: fit <clip|all> ... [${FITS.join('|')}] [x=<0% to 100%, or -1 to 1>] [y=] [zoom=<1 to 5>] [follow=<x%>,<y%>] [turn=90|180|270] [flip=h|v] [lens=<-100 to 100>] [upright=<%>] [straighten=<degrees>] [crop=<left%>,<top%>,<width%>,<height%>]; two values move: zoom=1..1.2`);
    return framing({ op: 'fit', ids: pos, ...(mode ? { fit: fit(mode) } : {}), ...set, ...(follow === undefined ? {} : { follow }), ...(at ? { at } : {}) });
  },
  punch(words) {
    const usage = 'usage: punch <range|clip> <x%>,<y%> [<closer, 1.05 to 5>] [ease=<seconds>] | punch <clip|all> ... off; e.g. punch 4-6 60%,30% 1.4';
    const { ease = 0.25 } = options(words, { ease: (v) => number(v.replace(/s$/i, ''), 'ease', 0, 5) });
    const pos = positional(words).map((w) => w.value);
    if (pos.length > 1 && /^off$/i.test(pos.at(-1))) return { op: 'punch', ids: pos.slice(0, -1), off: true };
    const [where, place, zoom = '1.4', more] = pos;
    if (!place || more) fail(usage);
    return { op: 'punch', ...(isRange(where) ? { range: checkRange(where) } : { id: where }), place: spotAt('punch')(place), zoom: tidy(number(zoom.replace(/x$/i, ''), 'how close it comes', 1.05, 5), 3), ease };
  },
  color(words) {
    const pos = positional(words).map((w) => w.value);
    const { like, same, grey, at, ...set } = options(words, { ...TONE, like: other('like', 'a clip'), same: other('same', 'a clip'), grey: spotAt('grey'), at: time });
    const word = ['off', 'auto'].includes(pos.at(-1)) ? pos.pop() : null;
    if (!pos.length || [word, like, same, grey, Object.keys(set).length].filter(Boolean).length !== 1 || (at && !grey)) fail('usage: color <clip|overlay|all> ... [light=<-100 to 100>] [contrast=] [highlights=] [shadows=] [whites=] [blacks=] [saturation=] [vibrance=] [warmth=] [tint=] [look=] [curve=] [<colour>.light=] ... | color <clip> ... auto | color <clip> ... like=<clip> | color <clip> ... same=<clip> | color <clip> grey=<x%>,<y%> [at=<time>] | color <clip> ... off');
    return { op: 'color', ids: pos, ...(word ? { [word]: true } : {}), ...(like ? { like } : {}), ...(same ? { same } : {}), ...(grey ? { grey, ...(at ? { at } : {}) } : {}), set };
  },
  photo(words) {
    const pos = positional(words).map((w) => w.value);
    const { like, same, grey, ...set } = options(words, { ...PHOTO, like: other('like', 'a photo'), same: other('same', 'a photo'), grey: spotAt('grey') });
    const word = ['off', 'auto'].includes(pos.at(-1)) ? pos.pop() : null;
    if (!pos.length || [word, like, same, grey, Object.keys(set).length].filter(Boolean).length !== 1) fail('usage: photo <photo|all> ... [turn=90|180|270] [flip=h|v] [lens=<-100 to 100>] [upright=<%>] [straighten=<degrees>] [crop=<left%>,<top%>,<width%>,<height%>] [frame=<%>:<colour>] [light= contrast= look= ... as in color] | photo <photo|all> ... auto | photo <photo> ... like=<photo> | photo <photo> ... same=<photo> | photo <photo> grey=<x%>,<y%> | photo <photo|all> ... off');
    return { op: 'photo', ids: pos, ...(word ? { [word]: true } : {}), ...(like ? { like } : {}), ...(same ? { same } : {}), ...(grey ? { grey } : {}), set };
  },
  area(words) {
    const usage = 'usage: area <clip|photo> <x%>,<y%> <width%>,<height%> [box] [outside] [soft=<0 to 100>] [at=<time>] [follow] [heal] [blur=] [pixels=] [light=] ... (settings as in color) | area <clip>#<number> [...] changes one | area <clip>[#<number>] off';
    const { at, ...set } = options(words, { ...AREA, at: time });
    const pos = positional(words).map((w) => w.value);
    const from = pos.findIndex((v) => isPlace(v) || MARKS.includes(v));
    const [ids, rest] = from < 0 ? [pos, []] : [pos.slice(0, from), pos.slice(from)];
    const [places, marks] = [rest.filter(isPlace), rest.filter((v) => !isPlace(v))];
    const one = ids.length === 1 && ids[0].includes('#');
    if (!ids.length || ids.some((id) => /[,%]/.test(id) || (id.includes('#') && !(one && /.#[1-9]\d*$/.test(id))))) fail(usage);
    const odd = marks.find((v) => !MARKS.includes(v));
    if (odd) fail(`unexpected "${odd}"; ${usage}`);
    if (marks.includes('off')) return rest.length === 1 && !Object.keys(set).length && !at ? { op: 'area', ids, off: true } : fail(usage);
    const follow = marks.includes('follow');
    if (places.length > 2 || (!one && places.length !== 2) || (at && !places.length && !follow) || !(rest.length || Object.keys(set).length)) fail(usage);
    if (!one && !marks.includes('heal') && !Object.entries(set).some(([k, v]) => v && k !== 'soft')) fail('say what is to be done there, e.g. blur=60, pixels=50, heal, light=30 or saturation=-100');
    return {
      op: 'area', ids, ...(places.length ? { place: middle(places[0]) } : {}), ...(places[1] ? { size: extent(places[1]) } : {}),
      ...(marks.includes('box') ? { shape: 'box' } : marks.includes('oval') ? { shape: 'oval' } : {}), ...(marks.includes('outside') ? { outside: true } : marks.includes('inside') ? { outside: false } : {}),
      ...(at ? { at } : {}), ...(follow ? { follow } : {}), ...(marks.includes('heal') ? { heal: true } : {}), set,
    };
  },
  fade(words) {
    options(words, {});
    const pos = positional(words).map((w) => w.value);
    const isWhere = (x) => /^([ctmo]\d+([.-].*)?|all|start|end)$/.test(x);
    // Whether there is such a style is told where the own ones are known.
    const via = pos.length && /^[a-z]+$/i.test(pos.at(-1)) && !isWhere(pos.at(-1)) ? pos.pop().toLowerCase() : undefined;
    const seconds = pos.pop();
    if (!pos.length || isWhere(seconds)) fail(`usage: fade <clip|start|end|all> ... <seconds> [<style>]; the styles: kurgu help transitions`);
    if (via && !COLOURS.includes(via) && pos.some((x) => x === 'start' || x === 'end')) fail(`start and end come from ${COLOURS.join(' or ')}, "${via}" needs two clips`);
    return { op: 'fade', ids: pos, seconds: number(seconds, 'seconds', 0, 10), ...(via ? { via } : {}) };
  },
  transition(words) {
    options(words, {});
    const pos = positional(words);
    if (pos.length !== 2) fail("usage: transition <name> '<formula>' | transition <name> off; see: kurgu help transitions");
    const [name, formula] = [pos[0].value.toLowerCase(), pos[1].quoted ? unescape(pos[1]) : pos[1].value];
    if (!/^[a-z]{2,24}$/.test(name) || ['all', 'off', 'start', 'end'].includes(name)) fail(`a transition needs a name of 2 to 24 letters from a to z, got "${pos[0].value}"`);
    return { op: 'transition', name, formula: !pos[1].quoted && formula === 'off' ? null : formula };
  },
  text(words) {
    const pos = positional(words);
    if (pos.length !== 2) fail(`usage: text '<words>' <range> [pos= size= color= font= box= outline= shadow= count= fade=<s> in= out=]; a quote inside the words needs a backslash: \\'`);
    const text = unescape(pos[0]);
    if (!text.trim()) fail('the text is empty');
    return { op: 'text', text, range: checkRange(pos[1].value), set: options(words, TEXT) };
  },
  name(words) {
    const pos = positional(words);
    const [first, below] = pos.length === 3 ? pos : [pos[0]];
    if (pos.length < 2 || pos.length > 3) fail("usage: name '<name>' ['<what is below it>'] <range> [side=left|right] [bar=<colour>] [color=] [box=] [font=] [size=] [pos=]");
    const lines = [first, below].filter(Boolean).map((w) => unescape(w).trim());
    if (lines.some((l) => !l)) fail('the name is empty');
    return { op: 'name', text: lines.join('\n'), range: checkRange(pos.at(-1).value), set: { bar: '#f2a33a', ...options(words, { ...CARD, ...BESIDE }) } };
  },
  settext(words) {
    const pos = positional(words);
    const set = options(words, { text: (v, w) => (unescape(w).trim() ? unescape(w) : fail('the text is empty')), range: checkRange, ...TITLE });
    if (pos.length !== 1 || !Object.keys(set).length) fail(`usage: settext <text id> [text='...'] [range=] [pos=] [size=] [color=] [font=] [box=] [outline=] [shadow=] [count=] [bar=] [side=] [fade=] [in=] [out=]`);
    return { op: 'settext', id: pos[0].value, set };
  },
  captions(words) {
    const pos = positional(words).map((w) => w.value.toLowerCase());
    const set = options(words, CAPTIONS);
    if (pos.length > 1 || !/^(on|off|)$/.test(pos[0] ?? '') || (pos[0] === 'off' && Object.keys(set).length)) fail('usage: captions [on] [pos=top|center|bottom] [size=] [color=] [font=] [box=1] [lines=<1 to 3>] [words=<1 to 12>] [word=<color>] [in=] | captions off');
    return { op: 'captions', ...(pos[0] === 'off' ? { off: true } : {}), set };
  },
  say(words) {
    const [heard, is, ...rest] = positional(words).map((w) => w.value.trim());
    if (Object.keys(options(words, {})).length || rest.length || !heard || is === undefined || !/[\p{L}\p{N}]/u.test(heard)) fail('usage: say "<what is written>" "<what was said>"|off, e.g. say "norvan" "Morvan"');
    if (heard.length > 200 || is.length > 200) fail('say puts single words right; 200 letters are the most');
    return { op: 'say', heard, is: is.toLowerCase() === 'off' ? null : is };
  },
  rmtext: (words) => ({ op: 'rmtext', ids: names(words, 'rmtext <text id> ... | all') }),
  over(words) {
    const pos = positional(words).map((w) => w.value);
    if (!pos.length || pos.length > 2) fail('usage: over <source> [<range>] [at=<time>] [pos=] [size=<%>] [opacity=<%>] [fade=<s>] [in=] [out=] [round=] [border=] [shadow=] [blend=] [vol=<dB>] [key=green] [part=2/2] [fit= x= y= zoom=]');
    const { at, ...set } = options(words, LAID);
    return { op: 'over', src: pos[0], ...(pos[1] ? { range: checkRange(pos[1]) } : {}), ...(at ? { at } : {}), set };
  },
  setover(words) {
    const pos = positional(words).map((w) => w.value);
    const set = { ...(pos[1] ? { range: checkRange(pos[1]) } : {}), ...options(words, { range: checkRange, ...LAID }) };
    if (!pos.length || pos.length > 2 || !Object.keys(set).length) fail('usage: setover <overlay> [<range>] [at=<time>] [pos=] [size=<%>] [opacity=<%>] [fade=<s>] [in=] [out=] [round=] [border=] [shadow=] [blend=] [vol=<dB>] [key=green] [part=2/2] [fit= x= y= zoom=]');
    return { op: 'setover', id: pos[0], set };
  },
  angle(words) {
    const usage = 'usage: angle <source> <range|clip> [pos=] [size=<%>] [part=2/2] and the other options of over';
    const set = options(words, LAID);
    const [src, range, more] = positional(words).map((w) => w.value);
    if (!range || more || set.at) fail(usage);
    return { op: 'angle', src, range: isRange(range) ? checkRange(range) : range, set };
  },
  hear(words) {
    const usage = 'hear <clip|all> ... <source>|off';
    const pos = names(words, usage);
    if (pos.length < 2) fail(`usage: ${usage}`);
    const src = pos.pop();
    return { op: 'hear', ids: pos, ...(isOff(src) ? { off: true } : { src }) };
  },
  fitmusic(words) {
    const pos = names(words, 'fitmusic <music>');
    if (pos.length !== 1) fail('usage: fitmusic <music>, e.g. fitmusic m1');
    return { op: 'fitmusic', id: pos[0] };
  },
  mark(words) {
    const usage = "usage: mark <arrow|line> <from x%,y%> <to x%,y%> <range|clip> | mark <circle|box> <middle x%,y%> <width%>,<height%> <range|clip> [color=red] [thick=0.8] [fade=0.2]";
    const { color, thick, fade } = options(words, { color: TEXT.color, thick: percent('thick', 0.2, 10), fade: OVER.fade });
    const [kind, a, b, range, more] = positional(words).map((w) => w.value);
    if (!kind) fail(usage);
    if (!['arrow', 'line', 'circle', 'box'].includes(kind)) fail(`a mark is an arrow, line, circle or box, not "${kind}"; ${usage}`);
    if (!range || more) fail(usage);
    const pair = (v, what, lo) => {
      const at = /^([^,]+?)%?,([^,]+?)%?$/.exec(v)?.slice(1).map((x) => tidy(number(x, what, lo, 100)));
      return at ?? fail(`${what} needs two numbers in percent of the frame, such as 40%,60%; got "${v}"`);
    };
    const points = kind === 'arrow' || kind === 'line';
    const where = points ? { from: pair(a, 'from', 0), to: pair(b, 'to', 0) } : { at: pair(a, 'the middle', 0), size: pair(b, 'the size', 0.5) };
    if (points && a === b) fail(`${kind === 'arrow' ? 'an arrow' : 'a line'} needs two places, these are the same place`);
    return { op: 'mark', mark: { kind, ...where, colour: color ?? 'red', thick: thick ?? 0.8 }, range: isRange(range) ? checkRange(range) : range, set: { fade: fade ?? 0.2 } };
  },
  sound(words) {
    const usage = `usage: sound <${Object.keys(SOUNDS).join('|')}> <time|clip> ... [vol=<dB>]`;
    const { vol = -6 } = options(words, { vol: decibel });
    const [name, ...at] = positional(words).map((w) => w.value);
    if (!name) fail(usage);
    if (!Object.hasOwn(SOUNDS, name)) fail(`no sound "${name}" (${Object.keys(SOUNDS).join(', ')})`);
    if (!at.length) fail(usage);
    return { op: 'sound', name, at: at.map((t) => (/^c\d+$/.test(t) ? t : time(t))), vol };
  },
  rmover: (words) => ({ op: 'rmover', ids: names(words, 'rmover <overlay> ... | all') }),
  music(words) {
    const pos = positional(words).map((w) => w.value);
    if (!pos.length || pos.length > 2) fail('usage: music <source> [<range>] [at=<time>] [vol=<dB>] [duck=<dB>] [fade=<s>] [fadein=<s>]');
    const op = { op: 'music', src: pos[0] };
    if (pos[1]) op.range = checkRange(pos[1]);
    return { ...op, ...options(words, MUSIC) };
  },
  setmusic(words) {
    const pos = positional(words).map((w) => w.value);
    const set = { ...(pos[1] ? { range: checkRange(pos[1]) } : {}), ...options(words, { range: checkRange, ...MUSIC }) };
    if (!pos.length || pos.length > 2 || !Object.keys(set).length) fail('usage: setmusic <music> [<range>] [at=<time>] [vol=<dB>] [duck=<dB>] [fade=<s>] [fadein=<s>]');
    return { op: 'setmusic', id: pos[0], set };
  },
  rmmusic: (words) => ({ op: 'rmmusic', ids: names(words, 'rmmusic <music id> ... | all') }),
  canvas(words) {
    const pos = positional(words).map((w) => w.value.toLowerCase());
    const opts = options(words, {
      fps: (v) => (FPS.includes(Number(v)) ? Number(v) : fail(`fps must be ${FPS.join(', ')}; got "${v}"`)),
      fit: FRAMING.fit,
    });
    if (pos.length > 1 || (!pos.length && !Object.keys(opts).length)) fail(`usage: canvas <WxH> [fps=<n>] [fit=${FITS.join('|')}]`);
    if (!pos.length) return { op: 'canvas', ...opts };
    return { op: 'canvas', ...parseSize(pos[0]), ...opts };
  },
  clear: (words) => (words.length ? fail('clear takes no arguments') : { op: 'clear' }),
};
export const OPERATIONS = Object.keys(PARSERS);
PARSERS.keep = PARSERS.add;

export function parseSize(text) {
  const m = /^(\d+)x(\d+)$/.exec(text);
  const [w, h] = SHAPES[text] ?? (m ? [Number(m[1]), Number(m[2])] : fail(`bad size "${text}" (use 1080x1920, or ${Object.keys(SHAPES).join(', ')})`));
  if (w % 2 || h % 2 || w < 64 || h < 64 || w > 7680 || h > 7680) fail(`size ${w}x${h} must be even and between 64 and 7680`);
  return { w, h };
}

export const inOp = (index, raw, fn) => {
  try {
    return fn();
  } catch (e) {
    if (!(e instanceof UserError)) throw e;
    const short = raw.length > 90 ? `${raw.slice(0, 87)}...` : raw;
    throw new UserError(`op ${index + 1} "${short.replace(/\s*\n\s*/g, ' ')}": ${e.message}`);
  }
};

export function parseOps(source) {
  const statements = tokenize(source.replace(/\r\n?/g, '\n'));
  if (!statements.length) fail('no operations given (see: kurgu help do)');
  return statements.map(({ words, raw }, i) => inOp(i, raw, () => {
    const [head, ...rest] = words;
    const name = head.key ? `${head.key}=` : head.value.toLowerCase();
    if (!Object.hasOwn(PARSERS, name)) fail(`unknown operation "${name}" (known: ${Object.keys(PARSERS).join(', ')})`);
    return { ...PARSERS[name](rest), raw };
  }));
}
