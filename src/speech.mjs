// What is said in the sources and in the finished video, for a project whose sources have their
// words written down in a file beside them.
import { existsSync } from 'node:fs';
import { basename, extname, resolve } from 'node:path';
import { isSteady } from './audio.mjs';
import { chunks } from './captions.mjs';
import { fail } from './errors.mjs';
import { isOff } from './hearing.mjs';
import { readMeta } from './ingest.mjs';
import { speedOf } from './pace.mjs';
import { wayOf } from './course.mjs';
import { filmed, openProject, originOf, saveProject, sourcePath, storedPath, withLock } from './project.mjs';
import { room } from './text.mjs';
import { duration, soundSpans } from './timeline.mjs';
import { readTranscript, wordsFile } from './transcript.mjs';
import { putRight, spread } from './words.mjs';

// ---- of a source

// Lines and words in seconds of the source, or null. exact tells whether the times of the words
// were in the file; else they are guessed from the lines and the pauses between the sounds.
export function wordsOf(p, id) {
  const of = p.sources[id].of ?? id;
  const { made } = p.sources[of];
  if (made) {
    // Nobody understands what is said backwards. At another speed it is said at other times.
    const all = Object.hasOwn(p.sources, made.of) ? wordsOf(p, made.of) : null;
    if (made.how !== 'course' || !all) return all && { ...all, lines: [] };
    const { when } = wayOf(made);
    const inside = (w) => (w.a + w.b) / 2 >= made.from - made.lead && (w.a + w.b) / 2 <= made.to + made.tail;
    return { ...all, lines: all.lines.map((l) => ({ ...l, a: when(l.a), b: when(l.b), words: l.words.filter(inside).map((w) => ({ ...w, a: when(w.a), b: when(w.b) })) })).filter((l) => l.words.length) };
  }
  const file = p.sources[of].audio === false ? null : wordsFile(p, of);
  if (!file) return null;
  const { lines, exact } = readTranscript(file);
  const silences = readMeta(p, of)?.silences ?? [];
  const pairs = p.state?.said ?? [];
  return { file, exact, lines: lines.map((l) => ({ ...l, words: putRight(l.words ?? spread(l, silences), pairs) })).filter((l) => l.words.length) };
}

// How often something is heard, as the words are now, in all recordings.
export function timesHeard(p, text) {
  let n = 0;
  for (const id of filmed(p)) { let all = null; try { all = wordsOf(p, id); } catch { /* its file is gone */ } for (const l of all?.lines ?? []) putRight(l.words, [[text, text]], () => n++); }
  return n;
}

// Notes down whose words a file has. One that lies beside its source needs no note.
export function ingestWords(dir, path, { id } = {}) {
  const file = resolve(path);
  if (!existsSync(file)) fail(`no such file: ${path}`);
  readTranscript(file);
  return withLock(dir, 'project', () => {
    const p = openProject(dir, { locked: true });
    if (id && !Object.hasOwn(p.sources, id)) fail(`no source "${id}" (sources: ${Object.keys(p.sources).join(', ') || 'none'})`);
    if (id && p.sources[id].made) fail(`"${id}" is made of "${originOf(p, id)}" and takes its words from there: kurgu ingest "${storedPath(p, file)}" --id ${originOf(p, id)}`);
    const heard = filmed(p).filter((k) => p.sources[k].audio);
    const name = basename(file).toLowerCase();
    const twin = heard.find((k) => { const media = basename(sourcePath(p, k)); return name.startsWith(`${basename(media, extname(media)).toLowerCase()}.`); });
    const whose = id ?? twin ?? (heard.length === 1 ? heard[0] : null);
    if (!whose) fail(`whose words are these? kurgu ingest "${storedPath(p, file)}" --id <${heard.slice(0, 8).join(' | ') || 'a source with sound'}>`);
    if (!p.sources[whose].audio) fail(`"${whose}" has no sound, so nothing is said in it`);
    delete p.sources[whose].words;
    if (wordsFile(p, whose) !== file) p.sources[whose].words = storedPath(p, file);
    saveProject(p);
    return { id: whose, p };
  });
}

// ---- in the finished video

// Every word that is heard, in frames of the timeline: what says it (id) and from where to where
// that is seen or heard (start, end), whether it is cut, and its place among the words of its
// source (n) and their lines (line).
export function said(p) {
  const { state } = p;
  if (!state.canvas) return [];
  const { fps } = state.canvas;
  const total = duration(state);
  const voices = [
    ...soundSpans(state),
    ...state.overs.map((o) => ({ c: o, in: o.in, out: o.in + Math.min(o.end, total) - o.start, at: o.start })),
    ...state.music.map((m) => ({ c: m, in: m.in, out: Math.min(m.out, m.in + total - m.at), at: m.at })),
  ].filter((v) => !isOff(v.c) && v.out > v.in);
  const texts = new Map();
  return voices.flatMap((v) => {
    const src = v.c.of ?? v.c.src;
    if (!texts.has(src)) {
      let n = 0;
      texts.set(src, (wordsOf(p, src)?.lines ?? []).map(({ words }, line) => { n += words.length; return { words, line, first: n - words.length }; }));
    }
    const k = fps / speedOf(v.c);
    return texts.get(src).filter(({ words }) => words.at(-1).b * k >= v.in && words[0].a * k <= v.out).flatMap(({ words, line, first }) => words.flatMap((w, i) => {
      const [a, b] = [w.a * k, w.b * k];
      if ((a + b) / 2 < v.in || (a + b) / 2 >= v.out) return [];
      const cut = a < v.in - 1 ? 'start' : b > v.out + 1 ? 'end' : undefined;
      return [{ a: v.at + Math.max(a, v.in) - v.in, b: v.at + Math.min(b, v.out) - v.in, text: w.text, id: v.c.id, src, line, n: first + i, start: v.at, end: v.at + v.out - v.in, cut }];
    }));
  }).sort((x, y) => x.a - y.a);
}

// Where some words are said one after the other in the finished video: [{ id, a, b, words }] in frames.
export function saidAt(p, text, all = said(p)) {
  const found = [];
  for (const words of Map.groupBy(all, (w) => w.id).values()) putRight(words, [[text, text]], (these) => found.push({ id: these[0].id, a: these[0].a, b: these.at(-1).b, words: these }));
  return found.sort((x, y) => x.a - y.a);
}
// Where a tone covers what is said, in whole frames, with a little room, as the times of words are not exact.
const ROOM = 0.06; // seconds
export function bleepsOf(p, all) {
  const list = p.state.bleeps ?? [];
  if (!list.length) return [];
  const words = all ?? said(p);
  const room = ROOM * p.state.canvas.fps;
  return list.flatMap((text) => saidAt(p, text, words)).map((x) => ({ ...x, a: Math.max(0, Math.round(x.a - room)), b: Math.min(duration(p.state), Math.round(x.b + room)) })).sort((x, y) => x.a - y.a);
}
const starred = (text) => text.replace(/(\p{L}|\p{N})[\p{L}\p{N}'’]*/gu, '$1***');

// ---- captions

// Letters large enough for a phone, in a wide and in a tall video.
export const captionSize = ({ w, h }) => Math.round(Math.min(w * 0.06, h * 0.05));
const LINES = 2;

// The captions as texts of the timeline, if they are turned on.
export function captionsOf(p, style = p.state.captions) {
  if (!style) return [];
  const { lines = LINES, words: some, word, in: enter, ...look } = { pos: 'bottom', size: captionSize(p.state.canvas), ...style };
  const most = some || Infinity;
  const heard = said(p);
  const hidden = new Set(bleepsOf(p, heard).flatMap((x) => x.words));
  const words = heard.map((w) => (hidden.has(w) ? { ...w, text: starred(w.text) } : w));
  // Clips speak one after another; a narration and what lies over the clips have captions of their
  // own. Where two speak at once the one who began last is read.
  const lanes = Map.groupBy(words, (w) => (w.id[0] === 'c' ? 'c' : w.id));
  const own = room(look, p.state.canvas, lines);
  const tools = { ...own, fps: p.state.canvas.fps, fits: (list) => list.length <= most && own.fits(list), share: (list) => Math.max(own.share(list), list.length / most) };
  const all = [...lanes.values()].flatMap((lane) => chunks(lane, tools)).sort((x, y) => x.start - y.start);
  return all.flatMap(({ src, said: spoken, ...c }, i) => {
    const end = Math.min(c.end, all[i + 1]?.start ?? Infinity);
    return end > c.start ? [{ id: 'captions', of: src, ...look, ...c, end, ...(enter ? { enter } : {}), ...(word ? { said: spoken, lit: word } : {}) }] : [];
  });
}

// The same for someone who just asked for them, and has to hear why there are none.
export function wantedCaptions(p) {
  const { clips, overs, music } = p.state;
  const heard = [...new Set([...clips, ...overs, ...music].filter((x) => !isOff(x) && p.sources[x.src].audio && x.hit === undefined).map((x) => originOf(p, x.src)))];
  if (heard.length && !heard.some((id) => wordsFile(p, id))) {
    const file = basename(sourcePath(p, heard[0]));
    fail(`nothing that is heard has its words written down; kurgu listen ${heard.length > 3 ? 'all' : heard.join(' ')} does that, or put subtitles beside the file (${file.replace(/\.[^.]*$/, '')}.srt beside ${file}), or name them: kurgu ingest <file.srt> --id ${heard[0]}`);
  }
  return captionsOf(p);
}

// Who asked for captions should know which voices they leave out.
export function untold(p) {
  if (!p.state.captions) return [];
  const heard = [...new Set([...p.state.clips, ...p.state.overs].filter((c) => !isOff(c)).map((c) => c.src))];
  const lost = heard.filter((id) => { const audio = readMeta(p, id)?.audio; return audio && !isSteady(audio) && !wordsOf(p, id); });
  return lost.length ? [`note: the captions leave out what is said in ${lost.join(', ')}; its words are not written down`] : [];
}

const stamp = (f, fps, dot) => {
  const ms = Math.round((f / fps) * 1000);
  const two = (n) => String(Math.floor(n)).padStart(2, '0');
  return `${two(ms / 3_600_000)}:${two((ms / 60_000) % 60)}:${two((ms / 1000) % 60)}${dot}${String(ms % 1000).padStart(3, '0')}`;
};

// The same captions as a file for a player or for YouTube.
export function subtitles(p, kind = 'srt') {
  const { fps } = p.state.canvas;
  const vtt = kind === 'vtt';
  const safe = (s) => (vtt ? s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') : s);
  const cues = captionsOf(p, p.state.captions ?? {}).map((c, i) => `${vtt ? '' : `${i + 1}\n`}${stamp(c.start, fps, vtt ? '.' : ',')} --> ${stamp(c.end, fps, vtt ? '.' : ',')}\n${safe(c.text)}\n`);
  return `${vtt ? 'WEBVTT\n\n' : ''}${cues.join('\n')}`;
}
