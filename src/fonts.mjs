// Finding installed fonts and reading their character widths.
import { execFileSync } from 'node:child_process';
import { closeSync, existsSync, openSync, readFileSync, readSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, extname, join, resolve } from 'node:path';
import { fail } from './errors.mjs';

const WIN = process.platform === 'win32';
// What a title gets when nobody chose: the first of these that is there.
const DEFAULTS = ['Segoe UI Bold', 'Arial Bold', 'Liberation Sans Bold', 'DejaVu Sans Bold'];
const DIRS = WIN
  ? [join(process.env.WINDIR ?? 'C:\\Windows', 'Fonts'), join(process.env.LOCALAPPDATA ?? '', 'Microsoft', 'Windows', 'Fonts')]
  : ['/System/Library/Fonts/Supplemental', '/System/Library/Fonts', '/Library/Fonts', '/usr/share/fonts/truetype/msttcorefonts', '/usr/share/fonts/truetype/liberation', '/usr/share/fonts/truetype/dejavu'];
const FILES = /\.(ttf|otf|ttc)$/i;
// Not every font has these; what is offered has them all.
const LETTERS = [...'ığüşöçİĞÜŞÖÇ'];

// Fonts that look well in a film, by what they are like. Monotype Corsiva is not among them: ffmpeg cuts off what
// its last letter reaches beyond its own width.
export const KINDS = {
  plain: { about: 'clean, for titles and captions', names: ['Segoe UI Bold', 'Century Gothic Bold', 'Franklin Gothic Demi', 'Trebuchet MS Bold', 'Corbel Bold', 'Bahnschrift', 'Arial Bold'] },
  heavy: { about: 'loud, for a few big words', names: ['Segoe UI Black', 'Franklin Gothic Heavy', 'Arial Black', 'Impact'] },
  narrow: { about: 'much text in little room', names: ['Franklin Gothic Demi Cond', 'Arial Narrow Bold', 'Haettenschweiler', 'Bodoni MT Poster Compressed'] },
  thin: { about: 'quiet and elegant, large and on calm pictures only', names: ['Segoe UI Light', 'Century Gothic', 'Corbel Light', 'Calibri Light'] },
  classic: { about: 'like a book, for tradition and craft', names: ['Georgia Bold', 'Constantia Bold', 'Book Antiqua Bold', 'Garamond Bold', 'Elephant'] },
  hand: { about: 'handwriting, warm and personal', names: ['Segoe Print Bold', 'Segoe Script Bold', 'Ink Free', 'Mistral', 'Gabriola'] },
};

const slug = (s) => s.toLowerCase().replace(/[\s_-]+/g, '');

let index;
// Asking Windows takes half a second, so the answer is kept until a font folder changes.
function fontIndex() {
  if (index) return index;
  const saved = join(tmpdir(), 'kurgu-fonts-4.json');
  const stamp = DIRS.map((d) => { try { return statSync(d).mtimeMs; } catch { return 0; } }).join();
  try {
    const old = JSON.parse(readFileSync(saved, 'utf8'));
    if (old.stamp === stamp) return (index = new Map(old.fonts));
  } catch { /* built below */ }
  index = buildIndex();
  try { writeFileSync(saved, JSON.stringify({ stamp, fonts: [...index] })); } catch { /* only slower */ }
  return index;
}

function buildIndex() {
  const index = new Map();
  const add = (name, file) => { if (!index.has(slug(name))) index.set(slug(name), { name, file }); };
  if (WIN) {
    for (const hive of ['HKLM', 'HKCU']) {
      let out = '';
      try {
        out = execFileSync('reg', ['query', `${hive}\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Fonts`], { encoding: 'latin1', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
      } catch { continue; }
      for (const [, title, value] of out.matchAll(/^ {4}(.+?) {4}REG_SZ {4}(.+?)\r?$/gm)) {
        // Folder names come back garbled when they are not plain ASCII; the file name is enough.
        const file = DIRS.map((d) => join(d, basename(value))).find((f) => existsSync(f));
        if (file && FILES.test(file)) for (const name of title.replace(/\s*\([^)]*\)\s*$/, '').split(' & ')) add(name, file);
      }
    }
  }
  for (const dir of DIRS) {
    let files = [];
    try { files = readdirSync(dir); } catch { continue; }
    for (const f of files) if (FILES.test(f)) add(basename(f, extname(f)), join(dir, f));
  }
  // Windows in another language calls them "Arial Narrow Kalın"; the file itself knows the name everybody uses.
  for (const file of new Set([...index.values()].map((f) => f.file))) {
    const { name, ...more } = facts(file);
    if (name) index.set(slug(name), { name, file, ...more });
  }
  return index;
}

// The full name of the first font in a file, whether all LETTERS are in it, its family and how heavy, wide and slanted
// it is in there, without reading the whole file: some are 30 MB large.
function facts(file) {
  const f = openSync(file, 'r');
  const read = (at, n) => { const b = Buffer.alloc(n); return b.subarray(0, readSync(f, b, 0, n, at)); };
  try {
    const head = read(0, 16);
    const base = head.toString('latin1', 0, 4) === 'ttcf' ? head.readUInt32BE(12) : 0;
    const tables = read(base + 12, 16 * read(base, 12).readUInt16BE(4));
    // Not every file that calls itself a font is one.
    const table = (tag) => {
      for (let at = 0; at + 16 <= tables.length; at += 16) if (tables.toString('latin1', at, at + 4) === tag) return read(tables.readUInt32BE(at + 8), Math.min(tables.readUInt32BE(at + 12), 1 << 24));
      throw new Error('no font');
    };
    const glyph = readCmap(table('cmap'), 0);
    const [names, how] = [table('name'), table('OS/2')];
    return {
      name: named(names, 0, 4), full: !!glyph && LETTERS.every((c) => glyph(c.codePointAt(0)) > 0),
      family: named(names, 0, 16) ?? named(names, 0, 1), weight: how.readUInt16BE(4), width: how.readUInt16BE(6), italic: (how.readUInt16BE(62) & 1) === 1,
    };
  } catch { return {}; } finally { closeSync(f); }
}

// The fonts of each kind that are on this computer.
export function fontChoice() {
  const there = fontIndex();
  return Object.entries(KINDS).map(([kind, { names }]) => ({ kind, names: names.filter((n) => there.get(slug(n))?.full) })).filter((g) => g.names.length);
}
export const allFonts = () => [...new Set([...fontIndex().values()].filter((f) => f.full).map((f) => f.name))].sort((a, b) => a.localeCompare(b, 'en'));

export const usualFont = () => DEFAULTS.map((n) => fontIndex().get(slug(n))).find(Boolean) ?? [...fontIndex().values()][0];

// Asked for all the time, so without the index.
const quickDefault = join(DIRS[0], 'segoeuib.ttf');

export function findFont(name) {
  if (!name || slug(name) === slug(DEFAULTS[0])) {
    if (existsSync(quickDefault)) return quickDefault;
    if (!name) return usualFont()?.file ?? fail('no font found on this computer; give one with font=<path to a .ttf>');
  }
  // Windows would find a file by such a name: it forgets what stands before a "..".
  if (/[\u0000-\u001f]/.test(name)) fail('no font has a line break in its name');
  if (/[\\/]/.test(name) || FILES.test(name)) {
    const inFonts = DIRS.map((d) => join(d, name)).find((f) => !/[\\/]/.test(name) && existsSync(f));
    return inFonts ?? (existsSync(name) ? resolve(name) : fail(`no font file ${name}`));
  }
  const direct = ['.ttf', '.ttc', '.otf'].map((ext) => join(DIRS[0], slug(name) + ext)).find((f) => existsSync(f));
  if (direct) return direct;
  const fonts = fontIndex();
  const hit = fonts.get(slug(name)) ?? fonts.get(`${slug(name)}regular`);
  if (hit) return hit.file;
  const near = suggestions(name, [...fonts.values()].map((f) => f.name));
  return fail(`no font "${name}"${near.length ? ` (close: ${near.join(', ')})` : ''}`);
}

const HEAVY = 600; // from this weight on letters count as bold
const read = new Map();
const factsOf = (file) => { if (!read.has(file)) read.set(file, facts(file)); return read.get(file); };
// The font of that name with bold or slanted letters, or without them, if that is said. Where the family has none like
// that the letters are made thicker, or slanted, when they are drawn (thick, slant). bold and italic tell how they are then.
export function styled(name, { bold, italic } = {}) {
  const file = findFont(name);
  const own = factsOf(file);
  if (!own.family) return { file, thick: !!bold, slant: !!italic, bold: !!bold, italic: !!italic };
  const want = { italic: italic ?? own.italic, weight: bold === undefined || bold === own.weight >= HEAVY ? own.weight : bold ? 700 : 400 };
  let best = { ...own, file };
  if (want.italic !== own.italic || want.weight !== own.weight) {
    // A wrong weight is worse than letters that have to be slanted, unless it is a small difference.
    const off = (f) => (f.italic === want.italic ? 0 : 150) + Math.abs(f.weight - want.weight);
    for (const f of fontIndex().values()) if (f.family === own.family && f.width === own.width && (f.full || !own.full) && off(f) < off(best)) best = f;
  }
  const [thick, slant] = [bold === true && best.weight < HEAVY, want.italic && !best.italic];
  return { file: best.file, thick, slant, bold: thick || best.weight >= HEAVY, italic: want.italic || best.italic };
}

// Close names by shared letter pairs, enough to catch a typo.
function suggestions(name, all) {
  const pairs = (s) => { const t = slug(s); return new Set(Array.from({ length: Math.max(0, t.length - 1) }, (_, i) => t.slice(i, i + 2))); };
  const want = pairs(name);
  return all.map((n) => { const p = pairs(n); return [n, (2 * [...want].filter((x) => p.has(x)).length) / (want.size + p.size)]; })
    .filter(([, s]) => s > 0.4).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([n]) => n);
}

// ---- widths, straight from the font file

const loaded = new Map();
export function loadFont(file) {
  if (!loaded.has(file)) loaded.set(file, readMetrics(readFileSync(file)));
  return loaded.get(file);
}

function readMetrics(b) {
  // Used when a font is laid out in a way this reader does not know: a safe average.
  const unknown = { advance: () => 0.6, has: () => true, name: 'Arial', scale: 1.15, lift: 0, height: 1.15 };
  try {
    const base = b.toString('latin1', 0, 4) === 'ttcf' ? b.readUInt32BE(12) : 0;
    const tables = {};
    for (let i = 0; i < b.readUInt16BE(base + 4); i++) {
      const at = base + 12 + i * 16;
      tables[b.toString('latin1', at, at + 4)] = b.readUInt32BE(at + 8);
    }
    const unit = b.readUInt16BE(tables.head + 18);
    const count = b.readUInt16BE(tables.hhea + 34);
    const glyph = readCmap(b, tables.cmap);
    if (!glyph || !unit || !count) return unknown;
    const code = (c) => c.codePointAt(0);
    // Subtitles measure a font from the highest to the lowest it may reach on Windows, titles by what is meant for a line.
    const [up, down, between] = [b.readInt16BE(tables.hhea + 4) / unit, -b.readInt16BE(tables.hhea + 6) / unit, b.readInt16BE(tables.hhea + 8) / unit];
    const [high, low] = tables['OS/2'] ? [74, 76].map((i) => b.readUInt16BE(tables['OS/2'] + i) / unit) : [up, down];
    return {
      name: readName(b, tables.name), scale: high + low, lift: up - high, height: up + down + between,
      has: (c) => glyph(code(c)) > 0,
      advance: (c) => b.readUInt16BE(tables.hmtx + 4 * Math.min(glyph(code(c)), count - 1)) / unit,
    };
  } catch { return unknown; }
}

// The full name, such as Arial Bold, in English if there is one; a font that has none is called by its family.
function readName(b, at) {
  try { return named(b, at, 4) ?? named(b, at, 1) ?? 'Arial'; } catch { return 'Arial'; }
}
function named(b, at, which) {
  const [count, strings] = [b.readUInt16BE(at + 2), at + b.readUInt16BE(at + 4)];
  const names = Array.from({ length: count }, (_, i) => [0, 4, 6, 8, 10].map((k) => b.readUInt16BE(at + 6 + i * 12 + k))).filter(([platform, , id]) => platform === 3 && id === which);
  if (!names.length) return null;
  const [, , , size, from] = names.find(([, lang]) => lang === 0x409) ?? names[0];
  return Buffer.from(b.subarray(strings + from, strings + from + size)).swap16().toString('utf16le');
}

function readCmap(b, at) {
  let best = null;
  for (let i = 0; i < b.readUInt16BE(at + 2); i++) {
    const [platform, encoding, offset] = [b.readUInt16BE(at + 4 + i * 8), b.readUInt16BE(at + 6 + i * 8), b.readUInt32BE(at + 8 + i * 8)];
    const format = b.readUInt16BE(at + offset);
    const unicode = platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10));
    if (unicode && (format === 12 || (format === 4 && best?.format !== 12))) best = { format, at: at + offset };
  }
  if (!best) return null;
  const s = best.at;
  if (best.format === 12) {
    const n = b.readUInt32BE(s + 12);
    return (c) => {
      let [lo, hi] = [0, n - 1];
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const g = s + 16 + mid * 12;
        if (c < b.readUInt32BE(g)) hi = mid - 1;
        else if (c > b.readUInt32BE(g + 4)) lo = mid + 1;
        else return b.readUInt32BE(g + 8) + c - b.readUInt32BE(g);
      }
      return 0;
    };
  }
  const n = b.readUInt16BE(s + 6) / 2;
  const [ends, starts, deltas, offsets] = [s + 14, s + 16 + n * 2, s + 16 + n * 4, s + 16 + n * 6];
  return (c) => {
    if (c > 0xffff) return 0;
    for (let i = 0; i < n; i++) {
      if (c > b.readUInt16BE(ends + i * 2)) continue;
      const first = b.readUInt16BE(starts + i * 2);
      if (c < first) return 0;
      const delta = b.readUInt16BE(deltas + i * 2);
      const off = b.readUInt16BE(offsets + i * 2);
      if (!off) return (c + delta) & 0xffff;
      const g = b.readUInt16BE(offsets + i * 2 + off + (c - first) * 2);
      return g ? (g + delta) & 0xffff : 0;
    }
    return 0;
  };
}
