// The project folder: kurgu.json, its history, locks and safe writes.
import {
  appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync,
  rmSync, statSync, writeFileSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, parse, relative, resolve, sep } from 'node:path';
import { manyOf, wayOf } from './course.mjs';
import { fail } from './errors.mjs';
import { checkLength } from './inside.mjs';
import { lasts, speedOf } from './pace.mjs';
import { fmt } from './timeparse.mjs';
import { DEFAULT_CANVAS, emptyState, fromJson, toJson } from './timeline.mjs';

const FILE = 'kurgu.json';
const WIN = process.platform === 'win32';
const wait = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const BUSY = new Set(['EPERM', 'EBUSY', 'EACCES']);

// Windows refuses to replace or remove what another program has open. Virus scanners do so for a moment,
// and a program that was just stopped lets go a little later. It is tried often to the end: who waits longer every time misses the short
// moments in which a file that is read again and again is free.
function patiently(work, patience) {
  const end = performance.now() + patience;
  for (let i = 1; ; i++) {
    try { return work(); } catch (e) {
      if (!(BUSY.has(e.code) || e.code === 'ENOTEMPTY') || performance.now() >= end) throw e;
      wait(Math.min(2 * i, 5 + 20 * Math.random()));
    }
  }
}
export const replaceFile = (from, to, { patience = 1500 } = {}) => patiently(() => renameSync(from, to), patience);
// rmSync has a patience of its own, but does not wait between its tries.
export const removeFolder = (dir, { patience = 1500 } = {}) => patiently(() => rmSync(dir, { recursive: true, force: true }), patience);

// Puts a finished file where the user asked for it, also on another drive.
export function moveInto(from, to) {
  const near = `${to}.${process.pid}.tmp`;
  try {
    try { replaceFile(from, to); } catch (e) {
      if (e.code !== 'EXDEV') throw e;
      copyFileSync(from, near);
      replaceFile(near, to);
    }
  } catch (e) {
    rmSync(near, { force: true });
    if (BUSY.has(e.code)) fail(`cannot write ${to}: it is open in another program, or the folder is read-only`);
    if (e.code === 'ENOSPC') fail(`cannot write ${to}: the disk is full`);
    throw e;
  }
}

export function writeAtomic(file, data) {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, data);
  // On a busy computer others may read it for seconds.
  try { replaceFile(tmp, file, { patience: 5000 }); } catch (e) {
    rmSync(tmp, { force: true });
    if (BUSY.has(e.code)) fail(`cannot write ${file}: it is open in another program, or the folder is read-only`);
    throw e;
  }
}

// Text from any editor or shell: UTF-8 with or without a mark, or the UTF-16 PowerShell writes.
// Anything else would put garbled words into the video, so it is refused.
export function decodeText(buf, what = 'it') {
  if (buf[0] === 0xff && buf[1] === 0xfe) return buf.subarray(2).toString('utf16le');
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { return fail(`${what} is not UTF-8; save it as UTF-8 (in PowerShell: -Encoding utf8)`); }
}
const readJson = (file) => JSON.parse(decodeText(readFileSync(file)));

// ---- locks

const real = (path) => {
  let r = resolve(path);
  try { r = realpathSync.native(r); } catch { /* does not exist yet */ }
  return WIN ? r.toLowerCase() : r;
};

// A lock is a named channel only one process can own. The system takes it back the moment that
// process ends, however it ends, so there is never a stale lock to clean up.
function claim(path) {
  return new Promise((done, refuse) => {
    const server = createServer((stranger) => stranger.destroy());
    server.once('error', (e) => (e.code === 'EADDRINUSE' ? done(null) : refuse(e)));
    server.listen(path, () => done(server));
  });
}

export async function withLock(dir, name, fn, { patience = 15_000 } = {}) {
  const id = `kurgu-${createHash('sha1').update(`${real(dir)}|${name}`).digest('hex').slice(0, 24)}`;
  const path = WIN ? `\\\\.\\pipe\\${id}` : process.platform === 'linux' ? `\0${id}` : join(tmpdir(), `${id}.sock`);
  const until = performance.now() + patience;
  let lock;
  while (!(lock = await claim(path))) {
    if (performance.now() > until) fail('another kurgu command is still working in this folder; try again when it ends');
    await new Promise((r) => { setTimeout(r, 15 + Math.random() * 35); });
  }
  try { return await fn(); } finally { await new Promise((r) => { lock.close(r); }); }
}

// ---- open and save

export function findProjectDir(from) {
  for (let dir = resolve(from); ; dir = dirname(dir)) {
    if (existsSync(join(dir, FILE))) return dir;
    if (dir === parse(dir).root) return null;
  }
}

const list = (items) => (items.length ? `[\n${items.map((x) => `    ${JSON.stringify(x)}`).join(',\n')}\n  ]` : '[]');
const table = (obj) => {
  const rows = Object.entries(obj).map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)}`);
  return rows.length ? `{\n${rows.join(',\n')}\n  }` : '{}';
};

// One item per line, so the file is easy to read, edit by hand and compare.
function render(state, head) {
  const j = toJson(state);
  const parts = [
    ...head, `"canvas": ${JSON.stringify(j.canvas)}`,
    `"clips": ${list(j.clips)}`, `"overs": ${list(j.overs)}`, `"texts": ${list(j.texts)}`, `"music": ${list(j.music)}`,
    ...(j.notes ? [`"notes": ${list(j.notes)}`] : []),
    ...(j.captions ? [`"captions": ${JSON.stringify(j.captions)}`] : []), ...(j.said ? [`"said": ${JSON.stringify(j.said)}`] : []), ...(j.bleeps ? [`"bleeps": ${JSON.stringify(j.bleeps)}`] : []), ...(j.transitions ? [`"transitions": ${table(j.transitions)}`] : []),
    ...(j.ends ? [`"ends": ${JSON.stringify(j.ends)}`] : []), ...(j.photos ? [`"photos": ${table(j.photos)}`] : []), `"seq": ${JSON.stringify(j.seq)}`,
  ];
  return `{\n  ${parts.join(',\n  ')}\n}\n`;
}

// Writes nothing unless the caller holds the project lock and says so.
export function openProject(dir, { create = false, locked = false } = {}) {
  const file = join(dir, FILE);
  const p = { dir, cache: join(dir, '.kurgu'), name: basename(dir) || 'kurgu', sources: {}, state: emptyState(), version: 0 };
  p.at = (...parts) => join(p.cache, ...parts);
  if (!existsSync(file)) {
    if (!create) fail(`no project in ${dir} (no ${FILE}); start one with: kurgu ingest <video>`);
    checkLength(dir);
    // Steps of a project whose file is gone would come back with redo; they are kept, but aside.
    if (existsSync(p.at('history'))) replaceFile(p.at('history'), p.at(`history-${Date.now()}`));
    return p;
  }
  let json;
  try { json = readJson(file); } catch (e) { fail(`${FILE} is not valid JSON: ${e.message.replace(/\s+/g, ' ')}`); }
  if (!json || typeof json !== 'object' || Array.isArray(json)) fail(`${FILE} is not a kurgu project`);
  if (json.version > 1) fail(`${FILE} was made by a newer kurgu (format ${json.version})`);
  p.name = json.name || p.name;
  p.sources = json.sources ?? {};
  p.state = fromJson(json, p.sources);
  const head = readHead(p);
  p.version = head ?? 0;
  p.settled = head !== null && isSnapshot(p, head);
  if (!p.settled && locked) {
    if (head === null) writeSnapshot(p, 0);
    else commit(p, p.state, { ops: '(kurgu.json edited by hand)', lines: [] });
    p.settled = true;
  }
  return p;
}

// For commands that only read. A file that differs from the last step was edited by hand, or another
// command is just writing it; only the holder of the lock can tell, and make a step of a hand edit.
export async function readProject(dir) {
  const p = openProject(dir);
  return p.settled ? p : withLock(dir, 'project', () => openProject(dir, { locked: true }));
}

const writeProject = (p) => writeAtomic(join(p.dir, FILE), render(p.state, [
  '"version": 1', `"name": ${JSON.stringify(p.name)}`, `"sources": ${table(p.sources)}`,
]));

// amend rewrites the current version instead of adding one (used when ingest sets the canvas).
export function saveProject(p, { amend = false } = {}) {
  writeProject(p);
  if (amend || readHead(p) === null) writeSnapshot(p, p.version);
}

export function signature(path) { const s = statSync(path); return `${s.size}:${Math.round(s.mtimeMs)}`; }

// What is made of other footage (made.mjs) lies in the cache, under the mark of all that it depends on. Raise MADE when it is made
// in another way.
const MADE = 1;
const madeMark = (p, { made }) => {
  const of = p.sources[made.of];
  // Marks and small sounds are made of nothing; a mark has the size of the frame.
  if (!made.of) { const { w, h } = p.state.canvas ?? DEFAULT_CANVAS; return createHash('sha1').update(JSON.stringify([MADE, made, ...(made.how === 'mark' || made.how === 'card' ? [w, h] : [])])).digest('hex').slice(0, 16); }
  return createHash('sha1').update(JSON.stringify([MADE, made, (p.state.canvas ?? DEFAULT_CANVAS).fps, of?.made ? madeMark(p, of) : of?.sig])).digest('hex').slice(0, 16);
};
// The mark by which the cache of a source knows that it is still right; null if the file is missing.
export const markOfFile = (p, id) => { const s = p.sources[id]; if (s.made) return madeMark(p, s); const file = sourcePath(p, id); return existsSync(file) ? signature(file) : null; };
// Whether there is no file for a source, nor one from which it could be made.
export function isLost(p, id) {
  const { made } = p.sources[id];
  return !existsSync(sourcePath(p, id)) && (!made || (!!made.of && (!p.sources[made.of] || isLost(p, made.of))));
}
// The recording behind a source, whatever was made of it since, and what to say when it is lost.
export const originOf = (p, id) => { const s = p.sources[id]; return s?.made?.of ? originOf(p, s.made.of) : s?.of ?? id; };
export const missing = (p, id) => { const of = originOf(p, id); return `the source file of "${of}" is missing${p.sources[of] ? `: ${sourcePath(p, of)}` : ''}`; };
// Which stretch of which recording is seen from second a to b of a source: { id, a, b }.
export function filmedAs(p, id, a, b) {
  const { made, of } = p.sources[id];
  if (!made?.of) return { id: of ?? id, a, b };
  const [lo, hi] = made.how === 'still' ? [made.at, made.at] : [a, b].map(wayOf(made).at).sort((x, y) => x - y);
  return filmedAs(p, made.of, lo, hi);
}
// How many pictures a second a source has. What runs backwards has all that the camera took (made.mjs).
export function rateOf(p, id) {
  const { made, fps } = p.sources[id];
  if (!made?.of || made.how === 'still') return fps;
  const own = (p.state.canvas ?? DEFAULT_CANVAS).fps;
  return made.how === 'back' ? own * manyOf(rateOf(p, made.of) ?? own, own) : own;
}
// All that was brought in by the user.
// Where the scenes lie that are written as code (drawing.mjs). Nobody filmed them, so nobody has to get to know them.
export const DRAWN = 'cizim';
export const isDrawn = (p, id) => p.sources[id].path.startsWith(`${DRAWN}/`);
// Also what was made of it: another speed, backwards, a standing picture. It has the colours, the movement and the sound that somebody wrote: no
// advice for a camera or a microphone.
export const wasDrawn = (p, id) => { const of = originOf(p, id); return !!p.sources[of] && isDrawn(p, of); };
export const filmed = (p) => Object.keys(p.sources).filter((id) => !p.sources[id].made);

export function sourcePath(p, id) {
  const { path, made } = p.sources[id];
  if (made) return p.at('made', `${madeMark(p, p.sources[id])}.${{ still: 'png', mark: 'png', card: 'png', sound: 'wav' }[made.how] ?? 'mov'}`);
  return isAbsolute(path) ? path : join(p.dir, path);
}

export function storedPath(p, abs) {
  const rel = relative(p.dir, abs);
  return rel && !rel.startsWith('..') && !isAbsolute(rel) ? rel.split(sep).join('/') : abs;
}

// What is wrong with the files behind the sources, or behind some of them, in words.
export function sourceProblems(p, ids = Object.keys(p.sources)) {
  const origin = (id) => (p.sources[id]?.made ? origin(p.sources[id].made.of) : id);
  return [...new Set(ids.map(origin))].filter((id) => p.sources[id]).map((id) => [id, p.sources[id]]).flatMap(([id, s]) => {
    const file = sourcePath(p, id);
    if (!existsSync(file)) return [`the file of "${id}" is missing: ${file}; if it moved: kurgu ingest "<new place>" --id ${id}`];
    return s.sig && signature(file) !== s.sig ? [`the file of "${id}" changed since it was read; run: kurgu ingest "${s.path}"`] : [];
  });
}

// The same for what was made of a recording that is shorter now: it is made anew, and stands still where there is nothing.
function outrun(p, { id, src, in: a, out, start, end }, fps) {
  const { made } = p.sources[src];
  if (!made?.of) return [];
  const k = speedOf({ speed: p.sources[src].speed }) / fps;
  const film = filmedAs(p, src, a * k, (out ?? a + end - start) * k);
  const { dur } = p.sources[film.id] ?? {};
  if (!(film.b > dur + 1.5 / fps)) return [];
  const sec = (s) => fmt(Math.round(s * fps), fps);
  return [`${id} shows ${made.how === 'still' ? `the moment ${sec(film.b)}` : `${sec(film.a)}-${sec(film.b)}`} of "${film.id}"${made.how === 'back' ? ' backwards' : ''}, and "${film.id}" is only ${sec(dur)}s long now; read the longer file in again or remove ${id}`];
}

// Clips that want more than their source holds, as after it was replaced by a shorter file.
export function overruns(p) {
  const { fps } = p.state.canvas ?? DEFAULT_CANVAS;
  const beyond = [...p.state.clips, ...p.state.overs.filter((o) => o.end < Infinity)].flatMap((c) => outrun(p, c, fps));
  const short = p.state.overs.filter((o) => p.sources[o.src].kind === 'video').flatMap((o) => {
    const end = Math.round(p.sources[o.src].dur * fps);
    const over = o.in + o.end - o.start - end;
    if (o.in >= end) return [`${o.id} lies past the end of "${o.src}", which is ${fmt(end, fps)}s long; change it with setover or remove it with rmover`];
    return over <= 1 ? [] : [`${o.id} runs ${fmt(over, fps)}s past the end of "${o.src}", where it stands still; setover ${o.id} ${fmt(o.in, fps)}-${fmt(end, fps)}`];
  });
  const quiet = p.state.music.flatMap((m) => {
    const end = Math.round(p.sources[m.src].dur * fps);
    if (m.in >= end) return [`${m.id} lies past the end of "${m.src}", which is ${fmt(end, fps)}s long; setmusic ${m.id} <range>, or rmmusic ${m.id}`];
    return m.out <= end + 1 ? [] : [`${m.id} ends ${fmt(m.out - end, fps)}s early, "${m.src}" has no more; setmusic ${m.id} ${fmt(m.in, fps)}-${fmt(end, fps)}`];
  });
  return beyond.concat(short, quiet, p.state.clips.flatMap((c) => {
    const end = Math.round(p.sources[c.src].dur * fps);
    const speed = speedOf(c);
    if (c.out <= lasts(end, speed) + 1) return [];
    if (c.in * speed >= end) return [`${c.id} lies past the end of "${c.src}", which is ${fmt(end, fps)}s long; trim or remove it`];
    return [`${c.id} runs ${fmt(c.out * speed - end, fps)}s past the end of "${c.src}", where the picture stands still and the sound stops; trim ${c.id} out=${fmt(end, fps)}`];
  }));
}

// ---- history

const snapshot = (p, v) => p.at('history', `${String(v).padStart(4, '0')}.json`);
const headFile = (p) => p.at('history', 'head');
const logFile = (p) => p.at('history', 'log.jsonl');

function readHead(p) {
  try {
    const v = Number(readFileSync(headFile(p), 'utf8'));
    return Number.isInteger(v) && v >= 0 ? v : null;
  } catch { return null; }
}

function writeSnapshot(p, v) {
  writeAtomic(snapshot(p, v), render(p.state, []));
  writeAtomic(headFile(p), String(v));
  p.version = v;
}

// How the timeline was at a step, as text; null if there is no such step.
export function stepText(p, v) {
  try { return readFileSync(snapshot(p, v), 'utf8'); } catch { return null; }
}

// The timeline as it was written last, whoever did.
export const lastText = (p) => stepText(p, readHead(p) ?? 0);

// The same mark, the same timeline: numbers are given anew after steps were taken back.
// What is seen and heard: notes are neither.
export const filmMark = ({ state: { notes, ...state } }) => markOf({ state });
export const markOf = (p) => createHash('sha1').update(render(p.state, [])).digest('hex').slice(0, 12);

export const versions = (p) => readdirSync(p.at('history')).map((f) => /^(\d{4,})\.json$/.exec(f)).filter(Boolean).map((m) => Number(m[1]));

function isSnapshot(p, v) {
  try { return readFileSync(snapshot(p, v), 'utf8') === render(p.state, []); } catch { return false; }
}

export function readLog(p) {
  let text = '';
  try { text = readFileSync(logFile(p), 'utf8'); } catch { return []; }
  return text.split('\n').filter(Boolean).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
}

// Sources that were taken out of the project (remove.mjs), for the steps from before that.
const removedFile = (p) => p.at('removed.json');
export const removed = (p) => { try { return readJson(removedFile(p)); } catch { return {}; } };
export function putAside(p, ids) {
  let aside = {};
  // One that only cannot be read just now must not be written over.
  try { aside = readJson(removedFile(p)); } catch (e) { if (e.code && e.code !== 'ENOENT') throw e; }
  writeAtomic(removedFile(p), JSON.stringify({ ...aside, ...Object.fromEntries(ids.map((id) => [id, p.sources[id]])) }));
  for (const id of ids) delete p.sources[id];
}
// It is a source like any other again.
export function takeIn(p, id) {
  const { [id]: it, ...rest } = removed(p);
  if (it) writeAtomic(removedFile(p), JSON.stringify(rest));
}
// The names that are taken: a step back must not find another file under the name of one that was taken out.
export const namesOf = (p) => new Set([...Object.keys(p.sources), ...Object.keys(removed(p))]);
// The timeline of a step from before. What it needs of what was taken out since comes back into the project with it.
export function stateFrom(p, json) {
  const aside = removed(p);
  const fetch = (id) => {
    if (id === undefined || Object.hasOwn(p.sources, id) || !Object.hasOwn(aside, id)) return;
    p.sources[id] = aside[id];
    fetch(aside[id].made?.of);
  };
  for (const id of [...[json.clips, json.overs, json.music].flatMap((list) => (Array.isArray(list) ? list : [])).map((x) => x?.src), ...Object.keys(json.photos ?? {})]) fetch(id);
  return fromJson(json, p.sources);
}

// What only a step back had brought into the list goes with the next step, unless its file is there again.
function letGo(p) {
  const aside = removed(p);
  const used = new Set([...[...p.state.clips, ...p.state.overs, ...p.state.music].map((x) => x.src), ...Object.keys(p.state.photos)]);
  const idle = (id) => Object.hasOwn(p.sources, id) && !used.has(id) && !Object.values(p.sources).some((s) => s.made?.of === id);
  const [made, own] = [[], []];
  for (const id of Object.keys(aside)) (aside[id].made ? made : own).push(id);
  for (const id of made) if (idle(id)) delete p.sources[id];
  for (const id of own) if (idle(id) && !existsSync(sourcePath(p, id))) delete p.sources[id];
}

// What would keep a project with this timeline from being opened again, in words; null if nothing does.
export function unreadable(p, state = p.state) {
  try { fromJson(JSON.parse(render(state, [])), p.sources); return null; } catch (e) { return e.message.replace(/^kurgu\.json: /, ''); }
}

export function commit(p, state, { ops, lines }) {
  const why = unreadable(p, state);
  if (why) fail(`this would leave a project that cannot be opened: ${why}; nothing was changed`);
  const v = p.version + 1;
  const stale = versions(p).filter((x) => x >= v);
  if (stale.length) {
    for (const x of stale) {
      rmSync(snapshot(p, x), { force: true });
      // The number is used again for another edit, so its pictures must not stay around.
      for (const dir of ['look', 'clip']) for (const f of existsSync(p.at(dir)) ? readdirSync(p.at(dir)) : []) if (f.startsWith(`tl-v${x}_`)) rmSync(p.at(dir, f), { force: true });
    }
    writeAtomic(logFile(p), readLog(p).filter((l) => l.v < v).map((l) => `${JSON.stringify(l)}\n`).join(''));
  }
  p.state = state;
  writeProject(p);
  writeSnapshot(p, v);
  appendFileSync(logFile(p), `${JSON.stringify({ v, at: new Date().toISOString(), ops, lines })}\n`);
  return v;
}

function jump(p, to) {
  const from = p.version;
  let json;
  try { json = readJson(snapshot(p, to)); } catch { fail(`version ${to} is missing from the history`); }
  p.state = stateFrom(p, json);
  letGo(p);
  writeProject(p);
  writeAtomic(headFile(p), String(to));
  p.version = to;
  return { from, to };
}

export function undo(p, n = 1) {
  if (p.version === 0) fail('nothing to undo');
  return jump(p, Math.max(0, p.version - n));
}

export function redo(p, n = 1) {
  const last = Math.max(...versions(p));
  if (p.version >= last) fail('nothing to redo');
  return jump(p, Math.min(last, p.version + n));
}

// ---- output files

const outputs = (p) => { try { return readJson(p.at('outputs.json')); } catch { return {}; } };

// Made by kurgu and not touched since; with a shape, "1080x1920", also of that shape.
export function isOwnOutput(p, path, shape) {
  if (!existsSync(path)) return false;
  const [sig, of] = (outputs(p)[real(path)] ?? '').split(' ');
  return sig === signature(path) && (!shape || !of || of === shape);
}

// Of the files that lie in the folder of the project, those that are neither its sources nor made by
// kurgu. Asks the disk little, so that it is quick among many.
export function newIn(p, names) {
  const folder = real(p.dir);
  const at = (name) => join(folder, WIN ? name.toLowerCase() : name);
  const sources = new Set(Object.values(p.sources).map(({ path }) => (/[\\/]/.test(path) ? real(resolve(p.dir, path)) : at(path))));
  const made = outputs(p);
  return names.filter((name) => {
    const [sig] = (made[at(name)] ?? '').split(' ');
    if (sources.has(at(name))) return false;
    try { return !sig || sig !== signature(join(p.dir, name)); } catch { return false; } // it is gone again
  });
}

export const sourceAt = (p, path) => Object.keys(p.sources).find((id) => real(sourcePath(p, id)) === real(path));

// The folder for finished films: among the recordings they would be hard to find.
export const DONE = 'Bitenler';
// A name in it that begins like the project. mark: what kind of file it is; one of the same kind that kurgu made is replaced,
// and beside everything else a number is put.
export function doneName(p, tail, mark) {
  const name = p.name.replace(/[<>:"/\\|?*\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim() || 'kurgu';
  const [, stem, ending] = /^(.*)(\.\w+)$/.exec(tail);
  for (let i = 1; ; i++) {
    const file = resolve(p.dir, DONE, `${name}${stem}${i > 1 ? `-${i}` : ''}${ending}`);
    if (!sourceAt(p, file) && (!existsSync(file) || isOwnOutput(p, file, mark))) return file;
  }
}
export function safeOutput(p, path, { force = false, make = true } = {}) {
  const abs = resolve(path);
  const clash = sourceAt(p, abs);
  if (clash) fail(`${abs} is the source file of "${clash}"; kurgu never writes over sources, so give another name with --out`);
  if (existsSync(abs)) {
    if (statSync(abs).isDirectory()) fail(`${abs} is a folder; give a file name`);
    if (!force && !isOwnOutput(p, abs)) fail(`${abs} exists and was not made by kurgu; choose another name or add --force`);
  }
  if (make) mkdirSync(dirname(abs), { recursive: true });
  return abs;
}

export function recordOutput(p, path, shape) {
  writeAtomic(p.at('outputs.json'), JSON.stringify({ ...outputs(p), [real(path)]: [signature(path), shape].filter(Boolean).join(' ') }, null, 1));
}
