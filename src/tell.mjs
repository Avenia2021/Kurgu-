// Printing what is said, for agents that cannot hear it, and writing it down as subtitles.
import { writeFileSync } from 'node:fs';
import { basename, extname } from 'node:path';
import { fail } from './errors.mjs';
import { recordOutput, safeOutput, sourcePath } from './project.mjs';
import { captionsOf, said, subtitles, wantedCaptions, wordsOf } from './speech.mjs';
import { duration } from './timeline.mjs';
import { fitRange, fmt, isRange, isTime, parseRange, parseTime } from './timeparse.mjs';
import { isSilent } from './transcript.mjs';

// More than this is no answer but a book; the rest is there for whoever asks for it.
const MOST = 200;
const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
const amount = ({ lines }) => `${lines.reduce((n, l) => n + l.words.length, 0)} in ${plural(lines.length, 'line')}`;

// One line about the words of a source, or null when there are none.
export function aboutWords(p, id) {
  try {
    const found = wordsOf(p, id);
    return found && `words: ${basename(found.file)}, ${amount(found)}; kurgu words ${id} prints them`;
  } catch (e) { return `note: ${e.message}`; }
}

function when(range, end, name, fps) {
  if (!range) return { a: 0, b: end };
  if (!isRange(range) && isTime(range)) { const t = parseTime(range, fps); return { a: t, b: t + 1 }; }
  return fitRange(parseRange(range, { fps, end }), end, name, fps);
}

const row = (at, words, each) => (each ? `${words.map((w) => `${at(w.a)} ${w.text}`).join(' ')} ${at(words.at(-1).b)}` : `${at(words[0].a)}-${at(words.at(-1).b)}  ${words.map((w) => w.text).join(' ')}`);
function print(rows, more) {
  if (!rows.length) return ['nothing is said here'];
  return rows.length <= MOST ? rows.map((r) => r.text) : [...rows.slice(0, MOST).map((r) => r.text), `... ${rows.length - MOST} more lines, from ${rows[MOST].at} on; go on with: ${more} ${rows[MOST].at}-end`];
}

export function tell(p, { target, when: range, each, out, force } = {}) {
  if (out) return write(p, { target, range, out, force });
  const onTimeline = target === undefined || target === 'tl';
  if (onTimeline && !p.state.clips.length) fail(`the timeline is empty; what is said in a source is printed by: kurgu words ${Object.keys(p.sources)[0] ?? '<source>'}`);
  const { fps } = p.state.canvas ?? { fps: 30 };

  if (onTimeline) {
    const { a, b } = when(range, duration(p.state), 'the timeline', fps);
    const lines = [...Map.groupBy(said(p), (w) => `${w.id} ${w.src} ${w.line}`).values()].filter((words) => words[0].a < b && words.at(-1).b > a);
    if (!lines.length && !range) wantedCaptions(p);
    const wide = Math.max(0, ...lines.map(([w]) => w.id.length));
    const mark = (w) => (w.cut === 'start' ? { ...w, text: `~${w.text}` } : w.cut ? { ...w, text: `${w.text}~` } : w);
    const rows = lines.map((words) => ({ at: fmt(words[0].a, fps), text: `${words[0].id.padEnd(wide)}  ${row((f) => fmt(f, fps), words.map(mark), each)}` }));
    return { lines: [...print(rows, 'kurgu words'), ...(lines.flat().some((w) => w.cut) ? ['~ marks a word that a cut goes through'] : [])] };
  }

  if (!Object.hasOwn(p.sources, target)) fail(`no source "${target}" (sources: ${Object.keys(p.sources).join(', ') || 'none'})`);
  const s = p.sources[target];
  if (!s.audio) fail(`"${target}" has no sound, so nothing is said in it`);
  const found = wordsOf(p, target);
  const file = basename(sourcePath(p, target));
  if (!found && isSilent(p, target)) fail(`nobody was heard to speak in "${target}"; if somebody does, put subtitles beside the file: ${basename(file, extname(file))}.srt`);
  if (!found) fail(`the words of "${target}" are not written down; put subtitles beside the file (${basename(file, extname(file))}.srt beside ${file}), or name them: kurgu ingest <file.srt> --id ${target}; or have it written down: kurgu listen ${target}`);
  const { a, b } = when(range, Math.round(s.dur * fps), target, fps);
  const sec = (t) => t.toFixed(2);
  const rows = found.lines.filter((l) => l.a * fps < b && l.b * fps > a).map((l) => ({ at: sec(l.words[0].a), text: row(sec, l.words, each) }));
  return { lines: [`${basename(found.file)}: ${found.exact ? 'every word has its time' : 'the lines have times, those of single words are guessed'}`, ...print(rows, `kurgu words ${target}`)] };
}

function write(p, { target, range, out, force }) {
  if (target !== undefined || range) fail('subtitles are written for the whole video; leave out the source and the range');
  const kind = extname(out).toLowerCase().slice(1);
  if (kind !== 'srt' && kind !== 'vtt') fail('--out must end in .srt or .vtt');
  // Beside a source and under its name such a file would be read as what is said in it.
  const name = (f) => basename(f, extname(f)).toLowerCase();
  const twin = Object.keys(p.sources).find((id) => { const n = name(sourcePath(p, id)); return name(out) === n || name(out).startsWith(`${n}.`); });
  if (twin) fail(`${basename(out)} would be taken for the words of "${twin}"; give it another name`);
  if (!p.state.clips.length) fail('the timeline is empty');
  if (!captionsOf(p, p.state.captions ?? {}).length) { wantedCaptions(p); fail('nothing is said on the timeline'); }
  const file = safeOutput(p, out, { force });
  writeFileSync(file, subtitles(p, kind));
  recordOutput(p, file);
  return { lines: [file, `${plural(captionsOf(p, p.state.captions ?? {}).length, 'caption')} with the times of the finished video`] };
}
