// Cuts of the video that are kept under a name: a short one and a long one, or how it was before an idea was tried.
import { existsSync, readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { fail, UserError } from './errors.mjs';
import { commit, decodeText, openProject, stateFrom, withLock, writeAtomic } from './project.mjs';
import { requireClips } from './render.mjs';
import { duration, toJson } from './timeline.mjs';
import { fmt } from './timeparse.mjs';

const NAME = /^[\p{L}\p{N}][\p{L}\p{N} _.-]{0,39}$/u;
const plain = (name) => name.trim().normalize('NFC');
// Nobody remembers in which letters it was written.
const alike = (a, b) => a.toLocaleLowerCase('tr') === b.toLocaleLowerCase('tr');

const fileOf = (p) => p.at('kept.json');
function read(p) {
  const file = fileOf(p);
  if (!existsSync(file)) return [];
  try { return JSON.parse(decodeText(readFileSync(file))); } catch { return fail(`${file} cannot be read; without it kurgu starts a new list of kept cuts`); }
}
const listOf = (p) => { const all = read(p); return Array.isArray(all) ? all : Object.entries(all).map(([name, x]) => ({ name, ...x })); };
const find = (all, name) => all.find((x) => alike(x.name, plain(name)));
const names = (all) => all.map((x) => x.name).join(', ');

const about = (state) => { const { w, h, fps } = state.canvas; const n = state.clips.length; return [`${fmt(duration(state), fps)}s`, `${n} clip${n === 1 ? '' : 's'}`, `${w}x${h}`]; };
// The numbers that are given next say nothing about what is seen.
const sameCut = (a, b) => isDeepStrictEqual({ ...a, seq: 0 }, { ...b, seq: 0 });
const written = (state) => JSON.parse(JSON.stringify(toJson(state)));

export function keptCuts(p) {
  const all = listOf(p);
  if (!all.length) return { names: [], lines: ['no cut is kept yet; kurgu keep <name> keeps the timeline as it is now'] };
  const wide = Math.max(...all.map((x) => x.name.length));
  const cell = (k) => Math.max(...all.map((x) => (x.about?.[k] ?? '').length));
  const when = (at) => { const t = new Date(at); const two = (n) => String(n).padStart(2, '0'); return `${t.getFullYear()}-${two(t.getMonth() + 1)}-${two(t.getDate())} ${two(t.getHours())}:${two(t.getMinutes())}`; };
  return { names: all.map((x) => x.name), lines: all.map((x) => [x.name.padEnd(wide), ...[0, 1, 2].map((k) => (x.about?.[k] ?? '').padEnd(cell(k))), when(x.at)].join('  ')) };
}

export const keepCut = (dir, wish, { off = false, force = false } = {}) => withLock(dir, 'project', () => {
  const p = openProject(dir, { locked: true });
  const name = plain(wish);
  const all = listOf(p);
  const known = find(all, name);
  if (off) {
    if (!known) fail(`no cut "${name}"${all.length ? ` (kept: ${names(all)})` : '; none is kept'}`);
    writeAtomic(fileOf(p), JSON.stringify(all.filter((x) => x !== known)));
    return { lines: [`"${known.name}" is not kept any more`] };
  }
  if (!NAME.test(name)) fail(`a name has letters, digits, spaces, - and _, 40 at most, got "${wish}"`);
  requireClips(p);
  const timeline = written(p.state);
  if (known && sameCut(known.timeline, timeline)) return { lines: [`"${known.name}" is this timeline already`] };
  if (known && !force) fail(`there is a cut "${known.name}" already${known.about ? ` (${known.about.join(', ')})` : ''}; give another name, or --force to put this one in its place`);
  const item = { name, at: new Date().toISOString(), about: about(p.state), timeline };
  writeAtomic(fileOf(p), JSON.stringify(known ? all.map((x) => (x === known ? item : x)) : [...all, item]));
  return { lines: [`kept "${name}": ${item.about.join(', ')}; go back to it with: kurgu open "${name}"`] };
});

// The timeline of a kept cut, or null if none has this name.
export function keptState(p, name) {
  const known = find(listOf(p), name);
  return known ? stateFrom(p, known.timeline) : null;
}

// One step more in the history, so that undo brings back what was there.
export const openCut = (dir, wish) => withLock(dir, 'project', () => {
  const p = openProject(dir, { locked: true });
  const all = listOf(p);
  const known = find(all, wish);
  if (!known) fail(`no cut "${plain(wish)}"${all.length ? ` (kept: ${names(all)})` : '; none is kept: kurgu keep <name>'}`);
  if (sameCut(known.timeline, written(p.state))) return { p, lines: [`"${known.name}" is this timeline already`] };
  let state;
  try { state = stateFrom(p, known.timeline); } catch (e) {
    if (!(e instanceof UserError)) throw e;
    fail(`the cut "${known.name}" cannot be opened: ${e.message.replace(/^kurgu\.json: /, '')}`);
  }
  const had = p.state.clips.length > 0;
  const lines = [`opened "${known.name}"${had ? '; the timeline that was here is one step back: kurgu undo' : ''}`];
  commit(p, state, { ops: `open "${known.name}"`, lines });
  return { p, lines };
});
