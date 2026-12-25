// Writing down what is said in a recording, on this computer: ffmpeg's whisper filter, with a model that is fetched once
// and only when the user wants it. Nothing of the recording leaves the computer.
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, renameSync, rmSync, statfsSync, statSync } from 'node:fs';
import { cpus } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { readJsonFile } from './cache.mjs';
import { fail, UserError } from './errors.mjs';
import { ffmpeg } from './ff.mjs';
import { ensureSource, pcmFile, readLevels } from './ingest.mjs';
import { phrasesIn } from './hearing.mjs';
import { places } from './places.mjs';
import { signature, sourcePath, writeAtomic } from './project.mjs';
import { listenedFile } from './transcript.mjs';

// KURGU_MODEL_IS lets the tests fetch something small from their own server.
export const MODEL = process.env.KURGU_MODEL_IS ? JSON.parse(process.env.KURGU_MODEL_IS) : {
  name: 'ggml-large-v3-turbo-q5_0.bin', size: 574_041_195, sha256: '394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2',
  from: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo-q5_0.bin',
};
const MB = 1e6;
const VERSION = 1; // of what is stored; raise it when the same recording would be written down in another way

// ---- the model

export const modelFile = (env = process.env) => (env.KURGU_MODEL ? resolve(env.KURGU_MODEL) : join(places(env).own, 'models', MODEL.name));
// One that is still on its way has another name.
export const hasModel = (file = modelFile()) => existsSync(file);

async function sumOf(file) {
  const sum = createHash('sha256');
  for await (const part of createReadStream(file, { highWaterMark: 1 << 20 })) sum.update(part);
  return sum.digest('hex');
}

// Fetches the model, or the rest of it if the line broke before. tell gets the share that is there, from 0 to 1.
export async function fetchModel({ model = MODEL, file = modelFile(), tell, signal } = {}) {
  if (hasModel(file)) return file;
  mkdirSync(dirname(file), { recursive: true });
  const part = `${file}.part`;
  const has = () => (existsSync(part) ? statSync(part).size : 0);
  if (has() > model.size) rmSync(part);
  const { bavail, bsize } = statfsSync(dirname(file));
  if (bavail * bsize < model.size - has() + 200 * MB) fail(`there is no room for the model: it takes ${Math.round(model.size / MB)} MB in ${dirname(file)}`);
  if (has() < model.size) {
    const from = has();
    let answer;
    try { answer = await fetch(model.from, { headers: from ? { range: `bytes=${from}-` } : {}, signal }); } catch (e) { if (signal?.aborted) throw e; fail('the model cannot be fetched: no connection to the internet, or the site does not answer'); }
    if (!answer.ok) fail(`the model cannot be fetched: the site answered ${answer.status}`);
    // A site that knows no parts begins anew.
    const goesOn = answer.status === 206;
    let there = goesOn ? from : 0;
    let told = -1;
    const count = async function* count(source) {
      for await (const d of source) {
        there += d.length;
        if (there > model.size) fail('what came is not what it should be; nothing was kept');
        const share = Math.floor((there / model.size) * 200) / 200;
        if (share > told) tell?.(told = share);
        yield d;
      }
    };
    try { await pipeline(Readable.fromWeb(answer.body), count, createWriteStream(part, { flags: goesOn ? 'a' : 'w' }), { signal }); } catch (e) {
      if (signal?.aborted) throw e;
      if (e instanceof UserError) { rmSync(part, { force: true }); throw e; }
      fail(`the line broke off after ${Math.round(has() / MB)} of ${Math.round(model.size / MB)} MB; call it again, it goes on from there`);
    }
  }
  if (has() !== model.size || await sumOf(part) !== model.sha256) { rmSync(part, { force: true }); fail('what came is not what it should be; nothing was kept'); }
  renameSync(part, file);
  return file;
}

// ---- what is listened to at a time

const HZ = 16_000; // what the model hears
const WINDOW = 30; // seconds it takes at once, always
const LONGEST = 28.5;
const ROOM = 0.3; // of a pause is kept before and after
const BREATH = 1.2; // seconds; what lies closer together than that is one thing that is said
const GAP = 0.8; // between two that are heard in one go

// Cuts the recording into pieces that end in pauses: [[a, b]] in seconds. quietest(a, b) gives the moment for a cut where
// nobody pauses for that long.
export function piecesOf(seconds, silences, quietest = (a, b) => b) {
  const spoken = [];
  let from = 0;
  for (const [a, b] of [...silences, [seconds, seconds]]) {
    if (a > from) {
      const [before, after] = [spoken.length ? silences.find(([, e]) => e === from) : null, b - a];
      spoken.push([Math.max(0, from - Math.min(ROOM, before ? (from - before[0]) / 2 : from)), Math.min(seconds, a + Math.min(ROOM, after / 2))]);
    }
    from = Math.max(from, b);
  }
  const pieces = [];
  for (let [a, b] of spoken) {
    const last = pieces.at(-1);
    if (last && a - last[1] < BREATH && b - last[0] <= LONGEST) { last[1] = b; continue; }
    while (b - a > LONGEST) {
      const cut = Math.min(a + LONGEST, Math.max(a + LONGEST / 2, quietest(a + LONGEST * 0.6, a + LONGEST)));
      pieces.push([a, cut]);
      a = cut;
    }
    pieces.push([a, b]);
  }
  return pieces;
}

// Every 30 seconds take the model as long as any others, however little is said in them. So the pieces are put together, in
// their order, as many as fit: [[{ a, b, id, at }]], where at is when a piece begins in its window and id its recording.
export function packed(pieces) {
  const windows = [];
  let full = Infinity;
  for (const [a, b, id] of pieces) {
    if (full + GAP + (b - a) > LONGEST) { windows.push([]); full = -GAP; }
    windows.at(-1).push({ a, b, id, at: full + GAP });
    full += GAP + (b - a);
  }
  return windows;
}
const spoken = (parts) => parts.reduce((n, { a, b }) => n + b - a, 0);

// Has the model listen to all windows, one after the other. What it writes comes line by line, a word on each.
async function whisper({ sound, windows, language, tell }) {
  const model = modelFile();
  const rows = [];
  let rest = '';
  const onOut = (d) => {
    const lines = (rest + d).split('\n');
    rest = lines.pop();
    for (const l of lines) { try { rows.push(JSON.parse(l)); } catch { /* not a word */ } }
    if (rows.length) tell?.(Math.min(1, (Math.floor(rows.at(-1).start / 1000 / WINDOW) + 1) / windows.length));
  };
  // The path of the model could hold letters that a filter cannot take, so it is called by its name in its folder.
  await ffmpeg([
    '-f', 's16le', '-ar', String(HZ), '-ac', '1', '-i', sound, '-filter_threads', String(Math.max(2, Math.floor(cpus().length / 2))),
    '-af', `asetnsamples=n=${HZ}:p=1,whisper=model=${basename(model)}:language=${language || 'lock'}:queue=${WINDOW}:max_len=1:format=json:destination=-`, '-f', 'null', '-y', 'NUL',
  ].map((a) => (a === 'NUL' && process.platform !== 'win32' ? '/dev/null' : a)), { cwd: dirname(model), what: 'listening', onOut, keep: false });
  return rows;
}

// ---- what it wrote

// Things the model has read under films, and writes where it hears nothing it knows.
const FILLERS = /^(altyaz[ıi]\s*(m\.?\s?k\.?|:.*)?|(izledi[ğg]iniz|dinledi[ğg]iniz) i[çc]in te[şs]ekk[üu]r(ler| ederim| ederiz)|abone olmay[ıi] unutmay[ıi]n.*|(thank you|thanks) for watching|subtitles? by .*|you)[.!\s]*$/i;
const PAUSE = 0.6; // seconds between two words of different lines
const LONG = 12; // words in a line, if nothing ends it before

// Puts the words where they belong. windows: as they were heard, see packed. isSpoken(a, b) tells whether somebody
// is known to speak there. id: only what belongs to this recording.
export function linesFrom(rows, windows, isSpoken = () => true, id = undefined) {
  const tongues = new Map();
  const words = rows.flatMap(({ start, end, text, language }) => {
    const w = Math.floor(start / 1000 / WINDOW);
    const parts = windows[w] ?? [];
    const piece = parts.findLast((x) => start / 1000 - w * WINDOW >= x.at - GAP / 2) ?? parts[0];
    const said = String(text ?? '').trim();
    if (!piece || !said || piece.id !== id) return [];
    if (language && language !== 'unknown') tongues.set(language, (tongues.get(language) ?? 0) + 1);
    const at = (ms) => Math.round((piece.a + Math.max(0, ms / 1000 - w * WINDOW - piece.at)) * 1000) / 1000;
    return at(start) < piece.b ? [{ start: at(start), end: Math.min(piece.b, Math.max(at(start), at(end))), word: said, piece }] : [];
  }).sort((x, y) => x.start - y.start);

  // Signs belong to the word before them; what stands in brackets is a sound, not a word.
  const clean = [];
  let open = null; // the piece in which a bracket was opened and not closed yet
  for (const [i, x] of words.entries()) {
    if (open !== x.piece) open = null;
    // A star or a note that stands alone opens something only where another one closes it.
    const alone = open === null && /^[*♪]$/.test(x.word);
    if (alone) { if (words.slice(i + 1).some((y) => y.piece === x.piece && /[*♪]/.test(y.word))) open = x.piece; continue; }
    if (open !== null || /^[[(♪*]/.test(x.word)) { open = /[\])♪*][.,!?]*$/.test(x.word) ? null : x.piece; continue; }
    if (!/[\p{L}\p{N}]/u.test(x.word)) { const last = clean.at(-1); if (last?.piece === x.piece) last.word += x.word; continue; }
    const again = clean.slice(-2);
    if (again.length === 2 && again.every((y) => y.word.toLowerCase() === x.word.toLowerCase()) && x.start - again[1].till < 1) { again[1].till = x.end; continue; }
    clean.push({ ...x, till: x.end });
  }

  const lines = [];
  for (const x of clean) {
    const last = lines.at(-1);
    if (last && last.at(-1).piece === x.piece && x.start - last.at(-1).end < PAUSE && last.length < LONG && !/[.!?…]["”']?$/.test(last.at(-1).word)) last.push(x); else lines.push([x]);
  }
  const segments = lines.map((l) => ({ start: l[0].start, end: Math.max(...l.map((x) => x.end)), text: l.map((x) => x.word).join(' '), words: l.map(({ start, end, word }) => ({ start, end, word })) }))
    .filter((s) => !FILLERS.test(s.text) || isSpoken(s.start, s.end));
  return { segments, language: [...tongues].sort((x, y) => y[1] - x[1])[0]?.[0] ?? null };
}

// ---- a source

const named = (code) => { try { return new Intl.DisplayNames(['en'], { type: 'language' }).of(code); } catch { return code; } };
const told = (id, { segments, language }) => {
  const words = segments.reduce((n, s) => n + s.words.length, 0);
  const many = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
  return words ? `${id}: ${many(words, 'word')} in ${many(segments.length, 'line')}${language ? `, ${named(language)}` : ''}` : `${id}: nobody is heard to speak`;
};

// The moment between a and b at which it is quietest.
const calmest = (levels) => (a, b) => {
  let best = Math.floor(b * 50) - 1;
  for (let i = Math.floor(a * 50); i < Math.min(levels.length, b * 50); i++) if (levels[i] < levels[best]) best = i;
  return best / 50;
};

// Writes the windows one after the other as the model hears them, 30 seconds each.
async function layOut(p, windows, file) {
  const plain = new Map();
  try {
    for (const id of new Set(windows.flat().map((x) => x.id))) {
      const to = `${file}.${plain.size}`;
      plain.set(id, to);
      await ffmpeg(['-f', 's16le', '-ar', '48000', '-ac', '2', '-i', pcmFile(p, id), '-ac', '1', '-ar', String(HZ), '-f', 's16le', to], { what: 'reading the sound' });
    }
    const size = WINDOW * HZ * 2;
    await pipeline(async function* cut() {
      for (const parts of windows) {
        let n = 0;
        for (const { id, a, b, at } of parts) {
          const [from, to, begin] = [a, b, at].map((t) => Math.round(t * HZ) * 2);
          if (begin > n) { yield Buffer.alloc(begin - n); n = begin; }
          if (from < statSync(plain.get(id)).size) for await (const d of createReadStream(plain.get(id), { start: from, end: to - 1 })) { n += d.length; yield d; }
        }
        yield Buffer.alloc(size - n);
      }
    }, createWriteStream(file));
  } finally { for (const f of plain.values()) rmSync(f, { force: true }); }
}

// Writes down what is said in one or several sources, unless that is known. language: a code such as tr, if it is not to be
// found out. Short recordings are heard together, or the model would take 30 seconds for each of them; what is done
// with one heap of them is stored before the next begins.
const HEAP = 8; // windows
export async function listen(p, names, { language = '', fresh = false, tell, hear = whisper } = {}) {
  const ids = [...new Set([names].flat())];
  for (const id of ids) {
    if (!Object.hasOwn(p.sources, id)) fail(`no source "${id}" (sources: ${Object.keys(p.sources).join(', ') || 'none'})`);
    const source = p.sources[id];
    if (source.made) fail(`"${id}" was made out of ${source.made.of ?? 'nothing'} by kurgu; listen to the recording itself`);
    if (!source.audio) fail(`"${id}" has no sound, so nothing is said in it`);
  }
  const sigs = new Map(ids.map((id) => [id, signature(sourcePath(p, id))]));
  const results = new Map();
  for (const id of fresh ? [] : ids) {
    const file = p.at(listenedFile(id));
    const known = existsSync(file) && readJsonFile(file);
    if (known && known.version === VERSION && known.sig === sigs.get(id) && (!language || known.asked === language)) results.set(id, known);
  }
  const open = ids.filter((id) => !results.has(id));
  if (open.length && hear === whisper && !hasModel()) fail(missing());

  const heaps = [];
  for (const id of open) {
    const meta = await ensureSource(p, id);
    const pieces = piecesOf(p.sources[id].dur, meta.silences, calmest(readLevels(p, id))).map(([a, b]) => [a, b, id]);
    const last = heaps.at(-1);
    if (last && packed([...last.pieces, ...pieces]).length <= HEAP) { last.ids.push(id); last.pieces.push(...pieces); } else heaps.push({ ids: [id], pieces });
  }
  // The fullest comes first: by it the model finds out which language is spoken.
  for (const h of heaps) h.windows = packed(h.pieces).sort((x, y) => spoken(y) - spoken(x));
  const whole = heaps.reduce((n, h) => n + h.windows.length, 0);
  let done = 0;
  for (const { ids: some, windows } of heaps) {
    let rows = [];
    if (windows.length) {
      const sound = p.at(`${listenedFile(some[0])}.${process.pid}.pcm`);
      mkdirSync(dirname(sound), { recursive: true });
      try {
        await layOut(p, windows, sound);
        rows = await hear({ sound, windows, language, tell: (share) => tell?.((done + share * windows.length) / whole) });
      } finally { rmSync(sound, { force: true }); }
      done += windows.length;
    }
    for (const id of some) {
      const phrases = phrasesIn(p, id);
      const got = linesFrom(rows, windows, (a, b) => phrases.some((x) => x.a < b && x.b > a), id);
      mkdirSync(dirname(p.at(listenedFile(id))), { recursive: true });
      writeAtomic(p.at(listenedFile(id)), JSON.stringify({ version: VERSION, sig: sigs.get(id), asked: language, ...got }));
      results.set(id, got);
    }
  }
  return { lines: ids.map((id) => told(id, results.get(id))) };
}

export const missing = () => (process.env.KURGU_MODEL ? `KURGU_MODEL names a file that is not there: ${modelFile()}`
  : `writing down what is said needs a model that is not on this computer yet: one file of ${Math.round(MODEL.size / MB)} MB from huggingface.co. If the user wants it: kurgu listen --fetch`);
