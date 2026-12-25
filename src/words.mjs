// What is said in a source, read from a subtitle file or from what speech recognition wrote:
// lines, and words with their times in seconds of the source.
import { fail } from './errors.mjs';

const CLOCK = '(?:(\\d+):)?(\\d{1,2}):(\\d{2})(?:[.,](\\d{1,3}))?';
const TIMES = new RegExp(`^\\s*${CLOCK}\\s*-->\\s*${CLOCK}(?=\\s|$)`);
const INSIDE = /<((?:\d+:)?\d{1,2}:\d{2}[.,]\d{1,3})>/;
const NUMBER = /^\s*\d+\s*$/;
const clock = ([h, m, s, part]) => Math.round((Number(h ?? 0) * 3600 + Number(m) * 60 + Number(s) + Number(`0.${part ?? 0}`)) * 1000) / 1000;

// Subtitle programs on Turkish Windows still write its old encoding.
export function decodeWords(buf) {
  if (buf[0] === 0xff && buf[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf);
  if (buf[0] === 0xfe && buf[1] === 0xff) return new TextDecoder('utf-16be').decode(buf);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { return new TextDecoder('windows-1254').decode(buf); }
}

const SIGNS = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'", nbsp: ' ', lrm: '', rlm: '' };
// Without what tells how to show it.
const bare = (s) => s.replace(/<\/?(?:[bcisuv]|rt|ruby|lang|font)(?:[\s.][^>]*)?>|<[\d:.,]+>|\{\\[^}]*\}/gi, '').replace(/&(\w+|#39);/g, (all, name) => SIGNS[name.toLowerCase()] ?? all).replace(/[\s\u200b\ufeff]+/g, ' ');

// ---- words out of pieces of words

// Recognition gives pieces that begin with a space where a word begins; some give whole words
// without any. Times that are missing lie between those of the neighbours.
function join(pieces, a, b) {
  const known = pieces.filter((x) => x.text.trim());
  const spaced = known.slice(1).some((x) => /^\s/.test(x.text));
  const words = [];
  for (const x of known) {
    if (words.length && spaced && !/^\s/.test(x.text)) {
      const last = words.at(-1);
      last.text += x.text.trimEnd();
      last.b = x.b ?? last.b;
    } else words.push({ a: x.a, b: x.b, text: x.text.trim() });
  }
  for (let i = 0; i < words.length; i++) {
    if (words[i].a !== undefined) continue;
    const next = words.findIndex((w, k) => k > i && w.a !== undefined);
    const [from, to, n] = [words[i - 1]?.b ?? a, next < 0 ? b : words[next].a, (next < 0 ? words.length : next) - i];
    for (let k = 0; k < n; k++) Object.assign(words[i + k], { a: from + ((to - from) * k) / n, b: from + ((to - from) * (k + 1)) / n });
  }
  return words.map((w, i) => ({ a: w.a, b: Math.max(w.a, w.b ?? words[i + 1]?.a ?? b), text: w.text }));
}

// ---- subtitle files

// A caption that names the time of each word: "merhaba<00:00:00.640><c> arkadaşlar</c>".
function timed(raw, a, b) {
  const parts = raw.split(INSIDE);
  if (parts.length < 3) return null;
  const starts = [a, ...parts.filter((_, i) => i % 2).map((t) => clock(new RegExp(CLOCK).exec(t).slice(1)))];
  return join(parts.filter((_, i) => i % 2 === 0).map((text, i) => ({ a: starts[i], b: starts[i + 1] ?? b, text: bare(text) })), a, b);
}

function cues(text) {
  const rows = text.split(/\r\n|\r|\n/);
  const vtt = /^\s*WEBVTT/.test(text);
  const out = [];
  for (let i = 0; i < rows.length; i++) {
    const m = TIMES.exec(rows[i]);
    if (!m) continue;
    const said = [];
    for (let j = i + 1; j < rows.length && !(vtt && rows[j] === ''); j++) {
      if (TIMES.test(rows[j])) {
        // Without an empty line between them, the number of the next one stands under this text.
        if (NUMBER.test(said.at(-1) ?? '')) said.pop();
        break;
      }
      if (!vtt && !rows[j].trim()) {
        const next = rows.findIndex((r, k) => k > j && r.trim());
        if (next < 0 || TIMES.test(rows[next]) || (NUMBER.test(rows[next]) && TIMES.test(rows[next + 1] ?? ''))) break;
      }
      if (rows[j].trim()) said.push(rows[j]);
    }
    out.push({ a: clock(m.slice(1, 5)), b: clock(m.slice(5, 9)), rows: said.map((raw) => ({ raw, text: bare(raw).trim() })).filter((r) => r.text) });
  }
  return out;
}

function fromSubtitles(text) {
  const all = cues(text);
  const exact = INSIDE.test(text);
  // Captions that roll show every line twice: when it is spoken, and above the next one.
  const again = (c, i) => i > 0 && c.rows.length > 0 && c.rows[0].text === all[i - 1].rows.at(-1)?.text && c.a - all[i - 1].b < 0.1;
  const rolls = all.filter(again).length >= Math.max(1, (all.length - 1) / 2);
  return all.flatMap((c, i) => {
    const rows = rolls && again(c, i) && (c.rows.length > 1 || c.b - c.a <= 0.05) ? c.rows.slice(1) : c.rows;
    if (!rows.length) return [];
    const said = rows.map((r) => r.text).join(' ');
    const words = timed(rows.map((r) => r.raw).join(' '), c.a, c.b) ?? (exact && !said.includes(' ') ? [{ a: c.a, b: c.b, text: said }] : null);
    return [{ a: c.a, b: c.b, text: said, ...(words ? { words } : {}) }];
  });
}

// ---- speech recognition: whisper, WhisperX, faster-whisper and whisper.cpp

const isTime = (x) => typeof x === 'number' && Number.isFinite(x) && x >= 0;

function fromJson(text) {
  let j;
  try { j = JSON.parse(text); } catch { return []; }
  const cpp = Array.isArray(j?.transcription);
  const segments = cpp ? j.transcription.map((s) => ({
    start: s?.offsets?.from / 1000, end: s?.offsets?.to / 1000, text: s?.text,
    words: s?.tokens?.filter((t) => !/^\[_.*\]$/.test(t.text)).map((t) => ({ start: t.offsets?.from / 1000, end: t.offsets?.to / 1000, word: t.text })),
  })) : Array.isArray(j?.segments) ? j.segments : [];
  return segments.filter((s) => isTime(s?.start) && isTime(s?.end) && typeof s.text === 'string').map((s) => {
    const pieces = Array.isArray(s.words) ? s.words.map((w) => ({ a: isTime(w?.start) ? w.start : undefined, b: isTime(w?.end) ? w.end : undefined, text: String(w?.word ?? w?.text ?? '').replace(/\s+/g, ' ') })) : [];
    return { a: s.start, b: s.end, text: bare(s.text).trim(), ...(pieces.some((x) => x.a !== undefined) ? { words: join(pieces, s.start, s.end) } : {}) };
  });
}

// ---- lines in order

function inOrder(lines) {
  const out = [];
  for (const l of lines.filter((x) => x.text && x.b > x.a).sort((x, y) => x.a - y.a)) {
    const last = out.at(-1);
    if (last?.a === l.a) {
      // Two people at once, or one text in two places.
      out[out.length - 1] = { a: l.a, b: Math.max(last.b, l.b), text: `${last.text} ${l.text}` };
      continue;
    }
    if (last && last.b > l.a) last.b = l.a;
    out.push(l);
  }
  return out;
}

export function parseWords(text) {
  const lines = inOrder(/^\s*[{[]/.test(text) && !TIMES.test(text) ? fromJson(text) : fromSubtitles(text));
  if (!lines.length) fail('there is no text with times in it (.srt and .vtt subtitles and the .json of whisper are read)');
  return { lines, exact: lines.some((l) => l.words) };
}

// ---- words that were heard wrong

// A word without its signs, however it is written.
const PLAIN = /^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu;
export const plainly = (text) => text.trim().split(/\s+/).map((w) => w.toLocaleLowerCase('tr').replaceAll('’', "'").replace(PLAIN, '')).filter(Boolean);

// Puts words in the place of others: pairs of what was heard and what was said, one after the other. The signs around them stay,
// and in Turkish what hangs on a name: "norvan'ın" becomes "Morvan'ın". An empty text takes the words out.
// words: { a, b, text }; found is told every place.
export function putRight(words, pairs, found) {
  let all = words;
  for (const [heard, is] of pairs) {
    const wanted = plainly(heard);
    if (!wanted.length) continue;
    const out = [];
    for (let i = 0; i < all.length; i++) {
      const these = all.slice(i, i + wanted.length);
      const last = these.at(-1).text;
      const [, stem, hangs = ''] = /^([^'’]+)(['’].*)$/u.exec(last) ?? [null, last];
      const same = these.length === wanted.length && these.every((w, k) => {
        const mine = k === wanted.length - 1 ? [last, stem] : [w.text];
        return mine.some((m) => plainly(m).join(' ') === wanted[k]);
      });
      if (!same) { out.push(all[i]); continue; }
      found?.(these);
      i += wanted.length - 1;
      const whole = plainly(last).join(' ') === wanted.at(-1);
      const tail = whole ? /[^\p{L}\p{N}]*$/u.exec(last)[0] : hangs;
      const parts = is.split(/\s+/).filter(Boolean);
      if (!parts.length) { if (/[.!?…]/.test(tail) && out.length && !/[.!?…]$/.test(out.at(-1).text)) out[out.length - 1] = { ...out.at(-1), text: out.at(-1).text + tail }; continue; }
      parts[0] = /^[^\p{L}\p{N}]*/u.exec(these[0].text)[0] + parts[0];
      // "A.Ş." at the end of a sentence has its full stop already.
      parts[parts.length - 1] += tail && tail[0] === parts.at(-1).at(-1) ? tail.slice(1) : tail;
      const [a, b] = [these[0].a, these.at(-1).b];
      const letters = parts.reduce((n, w) => n + w.length, 0);
      let done = 0;
      for (const w of parts) { const from = a + ((b - a) * done) / letters; done += w.length; out.push({ a: from, b: a + ((b - a) * done) / letters, text: w }); }
    }
    all = out;
  }
  return all;
}

// ---- times for words that have none

// How long a word takes to say, roughly: by its letters; numbers are longer than they look.
const effort = (w) => [...w].reduce((n, c) => n + (/\d/.test(c) ? 3 : 1), 1);

// Shares out the time of a line among its words. Nothing is said in a pause (silences of the
// source, in seconds), so words lie around them.
export function spread({ a, b, text }, silences) {
  const voiced = [];
  let from = a;
  for (const [p, q] of [...silences.filter(([p, q]) => q > a && p < b), [b, b]]) {
    if (p > from) voiced.push([from, Math.min(p, b)]);
    from = Math.max(from, q);
  }
  if (!voiced.length) voiced.push([a, b]);
  const words = text.split(/\s+/).filter(Boolean);
  const all = words.reduce((n, w) => n + effort(w), 0);
  const sound = voiced.reduce((n, [p, q]) => n + q - p, 0);
  // The moment when so much of the sound has passed; at a pause this is before it or after it.
  const moment = (share, after) => {
    let left = share * sound;
    for (const [p, q] of voiced) {
      if (left < q - p - 1e-6 || (!after && left <= q - p + 1e-6)) return Math.min(q, p + Math.max(0, left));
      left -= q - p;
    }
    return voiced.at(-1)[1];
  };
  let done = 0;
  return words.map((w) => {
    const start = moment(done / all, true);
    done += effort(w);
    return { a: start, b: moment(done / all, false), text: w };
  });
}

// ---- finding a passage

const ENDS = /[.!?\u2026]["'\u201d\u2019\u00bb)\]]*$/;
// Where some words are said, as [first, last] places in the list. 'a ... b' goes from a to the next b, 'a ...' to the end of that
// sentence and '... b' from its beginning.
export function passages(words, text) {
  const parts = text.trim().split(/\s*(?:\.{3,}|\u2026)\s*/);
  const places = (part) => { const found = []; if (plainly(part).length) putRight(words, [[part, part]], (these) => found.push([words.indexOf(these[0]), words.indexOf(these.at(-1))])); return found; };
  if (parts.length === 1) return places(parts[0]);
  const [head, tail] = [parts[0], parts.at(-1)];
  const [first, last] = [places(head), places(tail)];
  const begin = (i) => { while (i > 0 && !ENDS.test(words[i - 1].text)) i--; return i; };
  const end = (i) => { while (i < words.length - 1 && !ENDS.test(words[i].text)) i++; return i; };
  if (!plainly(tail).length) return first.map(([i, j]) => [i, end(j)]);
  if (!plainly(head).length) return last.map(([i, j]) => [begin(i), j]);
  // Said twice before it ends, it is the later beginning that belongs to it.
  return first.flatMap(([i, j], k) => { const to = last.find(([x]) => x > j); return to && !(first[k + 1]?.[0] < to[0]) ? [[i, to[1]]] : []; });
}

// The place that comes nearest to words that nobody says so, if at least half of them are there.
export function nearestTo(words, text) {
  const wanted = plainly(text.replace(/\.{3,}|\u2026/g, ' '));
  const said = words.map((w) => plainly(w.text).join(' '));
  let best = null;
  for (let i = 0; i + wanted.length <= words.length; i++) {
    const n = wanted.filter((w, k) => said[i + k] === w).length;
    if (n > (best?.n ?? 0)) best = { n, i, j: i + wanted.length - 1 };
  }
  return best && best.n >= Math.max(2, wanted.length / 2) ? [best.i, best.j] : null;
}
