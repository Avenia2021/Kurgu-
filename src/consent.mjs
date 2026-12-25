// Whether the user lets small copies of what is in a project folder go to Google, for Neon to watch
// (watch.mjs), and how films of the studio are made. It holds for this folder and the films in it, on this computer, for this
// user: a project that came from somebody else, with their yes in it, asks again. at finds a file in the folder of kurgu.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { hostname, userInfo } from 'node:os';
import { dirname, join } from 'node:path';
import { rootOf } from './studio.mjs';

// A film has no say of its own: what the user takes back for the recordings is taken back for it, too.
function place(at, name) {
  const dir = dirname(dirname(at('neon')));
  const root = rootOf(dir);
  return root === dir ? at(name) : join(root, '.kurgu', name);
}
const slip = (at) => place(at, 'neon/allowed');
const whose = (file) => createHash('sha256').update(JSON.stringify([hostname(), userInfo().username, realpathSync.native(dirname(file)).toLowerCase()])).digest('hex');

// The words of a watch command: a question has spaces in it or a question mark, the others say what to watch.
export function askedFor(words) {
  const isQuestion = (w) => /\s|\?$/.test(w.trim());
  const rest = words.filter((w) => !isQuestion(w));
  return { questions: words.filter(isQuestion), rest, what: rest.find((w) => !/^[\d.]/.test(w)) };
}

export function isAllowed(at) {
  try { return readFileSync(slip(at), 'utf8').trim() === whose(slip(at)); } catch { return false; }
}
export function allow(at, yes = true) {
  if (!yes) { rmSync(slip(at), { force: true }); return; }
  mkdirSync(dirname(slip(at)), { recursive: true });
  writeFileSync(slip(at), `${whose(slip(at))}\n`);
}

// Whether what Claude is told may go to somebody else, too: ChatGPT ("gpt") or Gemini ("gemini"), whom the user has chosen for the work.
const OTHERS = ['gpt', 'gemini'];
const word = (at, by) => { if (!OTHERS.includes(by)) throw new Error(`nobody of that name: ${by}`); return place(at, `makers/${by}`); };
export function mayUse(at, by) {
  try { return readFileSync(word(at, by), 'utf8').trim() === whose(word(at, by)); } catch { return false; }
}
export function letUse(at, by, yes = true) {
  const file = word(at, by);
  if (!yes) { rmSync(file, { force: true }); return; }
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${whose(file)}\n`);
}

// Who does the work in this folder: { model } beside the timeline and { studioModel } for the films, as far as the user has chosen here.
const picked = (at) => place(at, 'makers/chosen');
export function chosenIn(at) {
  try { const { who, ...models } = JSON.parse(readFileSync(picked(at), 'utf8')); return who === whose(picked(at)) ? models : {}; } catch { return {}; }
}
export function choose(at, models) {
  mkdirSync(dirname(picked(at)), { recursive: true });
  writeFileSync(picked(at), JSON.stringify({ ...chosenIn(at), ...models, who: whose(picked(at)) }));
}

// How films are made. "closed": scenes and music are written as code that runs in the closed area (closed.mjs) and reaches nothing;
// "free": the Claude that makes a film also writes programs and runs them on this computer; "plain": no code at all. null: the
// user has not said yet.
export const WAYS = ['closed', 'free', 'plain'];
const choice = (at) => place(at, 'studio/way');
export function wayOf(at) {
  try { const [way, who] = readFileSync(choice(at), 'utf8').trim().split(' '); return WAYS.includes(way) && who === whose(choice(at)) ? way : null; } catch { return null; }
}
export function setWay(at, way) {
  if (!WAYS.includes(way)) throw new Error(`no such way: ${way}`);
  mkdirSync(dirname(choice(at)), { recursive: true });
  writeFileSync(choice(at), `${way} ${whose(choice(at))}\n`);
}
