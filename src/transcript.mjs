// The file a source has its words written down in: which one it is, and what it holds.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, dirname, extname, isAbsolute, join } from 'node:path';
import { readJsonFile } from './cache.mjs';
import { fail, UserError } from './errors.mjs';
import { signature, sourcePath, storedPath } from './project.mjs';
import { decodeWords, parseWords } from './words.mjs';

export const TRANSCRIPT = /\.(srt|vtt|json)$/i;

const known = new Map();
export function readTranscript(file) {
  const key = `${file}|${signature(file)}`;
  if (!known.has(key)) {
    let text;
    try { text = parseWords(decodeWords(readFileSync(file))); } catch (e) { text = e; }
    known.set(key, text);
  }
  const found = known.get(key);
  if (found instanceof UserError) fail(`${basename(file)}: ${found.message}`);
  if (found instanceof Error) throw found;
  return found;
}

// What lies beside a recording under its name: cekim.srt, cekim.tr.vtt or the cekim.json of whisper.
// Of several the one changed last counts: it may have been corrected.
function beside(media) {
  const name = basename(media, extname(media)).toLowerCase();
  let all = [];
  try { all = readdirSync(dirname(media)); } catch { return null; }
  const files = all.filter((f) => {
    const g = f.toLowerCase();
    return TRANSCRIPT.test(g) && g.startsWith(`${name}.`) && /^(\.[a-z]{2,3}(-[a-z0-9]+)?)?\.(srt|vtt)$|^\.json$/.test(g.slice(name.length));
  }).map((f) => join(dirname(media), f)).sort((x, y) => statSync(y).mtimeMs - statSync(x).mtimeMs);
  // Cameras and downloads write .json files, too, which have nothing to do with speech.
  return files.find((f) => { if (!/\.json$/i.test(f)) return true; try { return !!readTranscript(f); } catch { return false; } }) ?? null;
}

// What Neon heard in the whole of a source (watch.mjs), as long as its file is still the same.
export const heardFile = (id) => `src/${id}/neon/neon.json`;
const heard = (p, id) => written(p, id, heardFile(id));
function written(p, id, name) {
  const file = p.at(name);
  const notes = existsSync(file) && readJsonFile(file);
  try { if (!notes || notes.sig !== signature(sourcePath(p, id))) return null; } catch { return null; }
  // Nobody may have spoken, or nothing came that is a word.
  try { readTranscript(file); return { file }; } catch { return {}; }
}
// What was written down on this computer (listen.mjs). It has a time for every word, so it counts more than Neon's.
export const listenedFile = (id) => `src/${id}/listened.json`;
const listened = (p, id) => written(p, id, listenedFile(id));

// Whether the whole of a source was listened to and nobody spoke.
export const isSilent = (p, id) => { const notes = listened(p, id) ?? heard(p, id); return !!notes && !notes.file; };

// The one that was named, what lies beside the source, what was written down here, or what Neon heard.
export function wordsFile(p, id) {
  const { words } = p.sources[id];
  if (!words) return beside(sourcePath(p, id)) ?? listened(p, id)?.file ?? heard(p, id)?.file ?? null;
  const file = isAbsolute(words) ? words : join(p.dir, words);
  return existsSync(file) ? file : fail(`the words of "${id}" are missing: ${file}; name the file again: kurgu ingest "<file>" --id ${id}`);
}

// A video that got another name or place keeps its words: they lie where it was, or moved along with
// it under the name it had.
export function keepWords(p, id, was) {
  const source = p.sources[id];
  const now = sourcePath(p, id);
  const noted = source.words && (isAbsolute(source.words) ? source.words : join(p.dir, source.words));
  if (!source.audio || (noted && existsSync(noted))) return;
  if (beside(now)) { delete source.words; return; }
  const along = noted && join(dirname(now), basename(noted));
  const file = noted ? existsSync(along) && along : beside(was) ?? beside(join(dirname(now), basename(was)));
  if (file) source.words = storedPath(p, file);
}
