// Small helpers for files in the cache folder.
import { existsSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { replaceFile } from './project.mjs';

// Passes on how much is done, but never less than before: some work begins anew in another way.
export function rising(tell) {
  let most = 0;
  return (x) => { if (x > most) { most = x; tell(x); } };
}

// What is kept for the user and cannot be made anew. A file that is not there is none; one that cannot be understood is put aside under
// a name that is told, and one that cannot be read at all is an error: it must not be written over as if it had been empty.
export function readKept(file) {
  let text;
  for (let i = 0; ; i++) try { text = readFileSync(file, 'utf8'); break; } catch (e) {
    if (e.code === 'ENOENT') return { value: null, aside: null };
    if (i >= 30) throw e;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50); // another program holds it for a moment
  }
  try { return { value: JSON.parse(text), aside: null }; } catch { return { value: null, aside: putAside(file) }; }
}
export function putAside(file) { const other = `${file}.${Date.now()}.old`; renameSync(file, other); return other; }

export const readJsonFile = (file) => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; } };

// Two processes may finish the same piece at once; either copy will do.
export function settle(tmp, file) {
  try { replaceFile(tmp, file); } catch (e) {
    if (!existsSync(file)) throw e;
    rmSync(tmp, { force: true });
  }
}

// Keeps the files of one kind in a cache folder under a size limit, dropping those that were made
// longest ago.
export function prune(dir, limit, keep = [], kind = '') {
  if (!existsSync(dir)) return;
  const held = new Set(keep.map((f) => basename(f)));
  const files = readdirSync(dir).filter((f) => f.endsWith(kind) && !BEGUN.test(f)).flatMap((f) => {
    const s = statSync(`${dir}/${f}`, { throwIfNoEntry: false });
    return s ? [{ f, size: s.size, t: s.mtimeMs }] : [];
  }).sort((a, b) => b.t - a.t);
  let sum = 0;
  for (const { f, size } of files) {
    sum += size;
    if (sum > limit && !held.has(f)) try { rmSync(`${dir}/${f}`); sum -= size; } catch { /* in use */ }
  }
}

// Whether the process with this number is no more.
export const ended = (pid) => { try { process.kill(pid, 0); return false; } catch (e) { return e.code === 'ESRCH'; } };

// Removes what processes that were ended in the middle of their work left behind; its number stands in
// the name of every file that is not finished. Pictures that were asked for are left alone: in their
// names stand numbers as well, the seconds.
const BEGUN = /\.(\d+)(?:-[a-z0-9]{6})?(?:\.\w+){1,3}$/;
export function tidy(cache) {
  const clear = (dir, deep) => {
    let files = [];
    try { files = readdirSync(dir, { withFileTypes: true }); } catch { /* not there yet */ }
    for (const f of files) {
      if (f.isDirectory()) { if (deep) clear(join(dir, f.name), true); continue; }
      const pid = BEGUN.exec(f.name)?.[1];
      if (pid && ended(Number(pid))) try { rmSync(join(dir, f.name)); } catch { /* in use */ }
    }
  };
  clear(cache);
  for (const dir of ['final', 'seg', 'photo', 'over', 'tone', 'mask', 'lut', 'app', 'src', 'made', 'drawn']) clear(join(cache, dir), true);
}

// A list ffmpeg can join. Durations come from running totals, so rounding never adds up.
export function writeConcat(file, list, fps) {
  const us = (frames) => Math.round((frames / fps) * 1e6);
  const sec = (v) => (v / 1e6).toFixed(6);
  let at = 0;
  const body = list.map(({ file: f, start, n }) => {
    const d = us(at + n) - us(at);
    at += n;
    return `file '${f}'\ninpoint ${sec(us(start))}\noutpoint ${sec(us(start + n - 0.5))}\nduration ${sec(d)}\n`;
  });
  writeFileSync(file, `ffconcat version 1.0\n${body.join('')}`);
  return at;
}
