// The best a film has been, so that hours of work on it never leave it worse: its timeline, what was drawn for it, and how it looked.
// A cut that is kept (kept.mjs) is not enough for that, because a drawing that is made anew stands in the place of the old one.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { inside } from './inside.mjs';
import { ingestFile } from './ingest.mjs';
import { commit, DRAWN, openProject, readProject, recordOutput, signature, sourcePath, stateFrom, withLock } from './project.mjs';
import { toJson } from './timeline.mjs';

const NOTES = ['drawn.json', 'kept.json'];
const home = (p) => p.at('best');
// Everything that belongs to this film alone: the drawings with their code, and what its own programs made. Recordings are borrowed.
function own(p) {
  const drawn = join(p.dir, DRAWN);
  const files = existsSync(drawn) ? readdirSync(drawn, { withFileTypes: true }).filter((f) => f.isFile() && !f.name.endsWith('.tmp')).map((f) => join(drawn, f.name)) : [];
  const sources = Object.keys(p.sources).filter((id) => !p.sources[id].made).map((id) => sourcePath(p, id)).filter((f) => existsSync(f) && inside(p.dir, f) && !inside(p.cache, f));
  return [...new Set([...files, ...sources])];
}
// The date goes along: by it kurgu knows a file again.
function copy(from, to) {
  mkdirSync(dirname(to), { recursive: true });
  copyFileSync(from, to);
  const { atime, mtime } = statSync(from);
  utimesSync(to, atime, mtime);
}

// more: what is to be remembered with it.
export async function keepBest(dir, more = {}) {
  const p = await readProject(dir);
  const next = `${home(p)}.new`;
  rmSync(next, { recursive: true, force: true });
  mkdirSync(next, { recursive: true });
  const files = own(p).map((f, n) => { const e = { at: relative(p.dir, f), as: `f${n}`, sig: signature(f) }; copy(f, join(next, e.as)); return e; });
  for (const n of NOTES) if (existsSync(p.at(n))) copy(p.at(n), join(next, n));
  writeFileSync(join(next, 'best.json'), JSON.stringify({ files, timeline: toJson(p.state), ...more }));
  // Only a whole one takes the place of the last.
  rmSync(home(p), { recursive: true, force: true });
  renameSync(next, home(p));
}
export async function bestOf(dir) {
  const p = await readProject(dir);
  try { return JSON.parse(readFileSync(join(home(p), 'best.json'), 'utf8')); } catch { return null; }
}
// Puts it back. One step more in the history, like every other change.
export async function backToBest(dir) {
  const best = await bestOf(dir);
  if (!best) return false;
  const p = await readProject(dir);
  const changed = best.files.filter(({ at, sig }) => !existsSync(join(p.dir, at)) || signature(join(p.dir, at)) !== sig);
  for (const { at, as } of changed) {
    const file = join(p.dir, at);
    copy(join(home(p), as), file);
    const id = Object.keys(p.sources).find((k) => !p.sources[k].made && sourcePath(p, k) === file);
    if (at.startsWith(DRAWN) && !at.endsWith('.js')) recordOutput(p, file);
    if (id) await ingestFile(dir, file, { id, own: true });
  }
  await withLock(dir, 'project', () => {
    const now = openProject(dir, { locked: true });
    for (const n of NOTES) { if (existsSync(join(home(p), n))) copy(join(home(p), n), p.at(n)); else rmSync(p.at(n), { force: true }); }
    commit(now, stateFrom(now, JSON.parse(JSON.stringify(best.timeline))), { ops: '(back to the best so far)', lines: [] });
  });
  return true;
}
export async function forgetBest(dir) { const p = await readProject(dir); rmSync(home(p), { recursive: true, force: true }); }
