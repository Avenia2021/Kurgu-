// What the studio knows of a folder: what was filmed, in words, and the ideas for films that could be made of it. Both lie in
// Studyo/studyo.json, where the films themselves have their folders, too (film.mjs).
import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fail } from './errors.mjs';
import { decodeText, filmed, isDrawn, openProject, withLock, writeAtomic } from './project.mjs';
import { fmt } from './timeparse.mjs';

export const STUDIO = 'Studyo';
const FILE = 'studyo.json';
const VERSION = 1;
export const SHAPES = ['16:9', '9:16', '1:1'];
// A post is one picture, or several to swipe through, all in one shape. Every picture is a drawing of the post's own project, by this name.
export const POST_SHAPES = ['1:1', '4:5', '9:16'];
export const MOST_PICTURES = 10;
export const pictureName = (n) => `gorsel${n}`;
export const isPicture = (name) => /^gorsel([1-9]|10)$/.test(name);
// Ideas from before there were posts say nothing about it: they are films.
export const isPost = (idea) => idea?.kind === 'post';
// What an idea goes through. Only the user moves it on from "new", or the loop when they let it.
export const STATES = ['new', 'approved', 'making', 'done', 'failed', 'dropped'];
const FIELDS = ['title', 'line', 'style', 'seconds', 'shapes', 'scenes'];
const POST_FIELDS = ['title', 'line', 'style', 'shapes', 'scenes'];
const SCENE = ['at', 'see', 'say', 'sound', 'from'];
const PICTURE = ['see', 'say', 'from'];
// A mistake in the form shows the whole of it: told one name at a time, a maker gives up before the last one.
export const FORM = '{"title":"...","line":"...","style":"...","seconds":30,"shapes":["16:9","9:16"],"scenes":[{"at":"0-6","see":"...","from":"cekim 2-5","say":"...","sound":"..."}]}';
export const POST_FORM = '{"kind":"post","title":"...","line":"...","style":"...","shapes":["4:5"],"scenes":[{"see":"...","say":"...","from":"foto"}]}';
const misformed = (why, form = FORM) => fail(`${why}; ${form === FORM ? 'an idea' : 'a post'} is written like ${form}`);

const fileOf = (root) => join(root, STUDIO, FILE);
// The folder with the recordings: of a film the one its studio is in, else the folder itself.
export function rootOf(dir) {
  const studio = dirname(dir);
  return basename(studio) === STUDIO && existsSync(join(studio, FILE)) ? dirname(studio) : dir;
}

// The idea of the post whose project lies in this folder, or null.
export function postOf(dir) {
  const root = rootOf(dir);
  if (root === dir) return null;
  try { return readStudio(root).ideas.find((i) => i.folder === basename(dir) && isPost(i)) ?? null; } catch { return null; }
}

const empty = () => ({ version: VERSION, next: 1, notes: {}, ideas: [] });
export function readStudio(root) {
  const file = fileOf(root);
  if (!existsSync(file)) return empty();
  let json;
  try { json = JSON.parse(decodeText(readFileSync(file))); } catch { json = null; }
  if (!json || typeof json !== 'object' || !Array.isArray(json.ideas)) fail(`${file} cannot be read; put it right, or move it away to begin anew`);
  if (json.version > VERSION) fail(`${file} was made by a newer kurgu`);
  return { ...empty(), ...json };
}
// fn changes what it is given; what it returns comes back. If it fails nothing is written.
export const changeStudio = (root, fn) => withLock(root, 'studio', async () => {
  const s = readStudio(root);
  const result = await fn(s);
  writeAtomic(fileOf(root), `${JSON.stringify(s, null, 1)}\n`);
  return result;
});

// ---- what was filmed

const notesOf = (p) => readStudio(rootOf(p.dir)).notes;
const isOld = (p, id, note) => !!note?.sig && note.sig !== p.sources[id].sig;
// The recordings nobody has written about, or that are others by now.
// Scenes that were drawn are no recordings.
export const recorded = (p) => filmed(p).filter((id) => !isDrawn(p, id));
export const unknown = (p, notes = notesOf(p)) => recorded(p).filter((id) => !notes[id] || isOld(p, id, notes[id]));

export async function know(root, what, text) {
  const p = openProject(root);
  const all = recorded(p);
  if (what !== 'all' && !all.includes(what)) fail(`unknown source "${what}" (have: ${all.join(', ') || 'none'})`);
  const words = text.replace(/\s+/g, ' ').trim();
  if (!words) fail(`say what is in it: kurgu know ${what} "who and what is seen, what is said, the best moments"`);
  await changeStudio(root, (s) => { s.notes[what] = { text: words, ...(what === 'all' ? {} : { sig: p.sources[what].sig }) }; });
  return { lines: [`noted: ${what}`] };
}

export function formatNotes(p) {
  const notes = notesOf(p);
  const all = recorded(p);
  const known = all.filter((id) => notes[id]);
  const [fresh, old] = [all.filter((id) => !notes[id]), known.filter((id) => isOld(p, id, notes[id]))];
  const { fps } = p.state.canvas ?? { fps: 30 };
  return [
    ...(notes.all ? [`all  ${notes.all.text}`] : []),
    ...known.map((id) => { const { dur, kind } = p.sources[id]; return `${id}  ${kind === 'image' ? 'photo' : `${fmt(Math.round(dur * fps), fps)}s ${kind}`}  ${notes[id].text}`; }),
    ...(old.length ? [`changed since: ${old.join(', ')}`] : []),
    ...(fresh.length ? [`no note yet: ${fresh.join(', ')}`] : []),
  ];
}

// ---- ideas

const line = (v, name, most) => {
  if (typeof v !== 'string' || !v.trim()) fail(`${name} has to be words`);
  const text = v.replace(/\s+/g, ' ').trim();
  return text.length <= most ? text : fail(`${name} is too long, ${text.length} letters and not at most ${most}`);
};
const listed = (v, name) => (Array.isArray(v) ? v : misformed(`${name} has to be a list`));
// "16:9 yatay" says 16:9.
const shapesIn = (v) => [v].flat().flatMap((x) => (typeof x === 'string' && x.match(/(?<!\d)(?:16:9|9:16|1:1)(?!\d)/g)) || misformed(`shapes has to be a list of ${SHAPES.join(', ')}; the first one is the main one`));

function sceneOf(x, i, names, post) {
  const [name, FIELD, form] = post ? [`picture ${i + 1}`, PICTURE, POST_FORM] : [`scene ${i + 1}`, SCENE, FORM];
  if (!x || typeof x !== 'object' || Array.isArray(x)) misformed(`${name} is no ${post ? 'picture' : 'scene'}`, form);
  for (const k of Object.keys(x)) if (!FIELD.includes(k)) misformed(`${name} has no "${k}" (${FIELD.join(', ')})`, form);
  const scene = Object.fromEntries(FIELD.filter((k) => x[k] !== undefined && x[k] !== null && x[k] !== '').map((k) => [k, line(String(x[k]), `${name}: ${k}`, 600)]));
  if (!scene.see) misformed(`${name} does not say what is seen ("see")`, form);
  // Several recordings are parted by commas; what is drawn or found elsewhere is said in other words.
  for (const part of (scene.from ?? '').split(',').map((w) => w.trim()).filter(Boolean)) {
    const [, id] = /^([a-z][a-z0-9_]*)\s+[\d.]/.exec(part) ?? [];
    if (id && !names.includes(id)) fail(`${name} takes "${id}", which is not here (have: ${names.join(', ') || 'none'})`);
  }
  return scene;
}

const CHECKS = {
  title: (v) => line(v, 'title', 60),
  line: (v) => line(v, 'line', 300),
  style: (v) => line(v, 'style', 120),
  seconds: (v) => (Number.isFinite(v) && v >= 4 && v <= 600 ? Math.round(v) : misformed(`seconds has to be a number from 4 to 600, got ${JSON.stringify(v)}`)),
  shapes(v) { const list = [...new Set(shapesIn(v))]; return list.length ? list : misformed('shapes is empty'); },
  scenes: (v, names) => { const list = listed(v, 'scenes'); return list.length <= 60 ? list.map((x, i) => sceneOf(x, i, names)) : fail('scenes has more than 60 entries'); },
};
// What is another about a post: one shape, and pictures in place of scenes.
const POST_CHECKS = {
  ...CHECKS,
  shapes(v) {
    const list = [...new Set([v].flat().flatMap((s) => (typeof s === 'string' && s.match(/(?<!\d)(?:1:1|4:5|9:16)(?!\d)/g)) || []))];
    return list.length === 1 ? list : misformed(`shapes of a post has to be one of ${POST_SHAPES.join(', ')}`, POST_FORM);
  },
  scenes(v, names) {
    if (!Array.isArray(v)) misformed('scenes has to be a list, one entry for every picture', POST_FORM);
    return v.length <= MOST_PICTURES ? v.map((x, i) => sceneOf(x, i, names, true)) : fail(`a post has at most ${MOST_PICTURES} pictures`);
  },
};
// post: whether the idea that is changed is one; a new one says it by itself.
function fieldsOf(x, names, post = isPost(x)) {
  if (!x || typeof x !== 'object' || Array.isArray(x)) misformed('this is no idea');
  if (x.state !== undefined) fail('the state of an idea is not set here; the user approves it in the window');
  const { kind, ...rest } = x;
  if (kind !== undefined && !['film', 'post'].includes(kind)) misformed(`kind is film or post, got ${JSON.stringify(kind)}`);
  if (kind !== undefined && (kind === 'post') !== post) fail('an idea stays what it is, a film or a post; store a new one with "idea add"');
  const [fields, checks, form] = post ? [POST_FIELDS, POST_CHECKS, POST_FORM] : [FIELDS, CHECKS, FORM];
  for (const k of Object.keys(rest)) if (!fields.includes(k)) misformed(`${post ? 'a post' : 'an idea'} has no "${k}" (${fields.join(', ')})`, form);
  return Object.fromEntries(fields.filter((k) => rest[k] !== undefined).map((k) => [k, checks[k](rest[k], names)]));
}
const parsed = (text) => { try { return JSON.parse(text); } catch (e) { return fail(`the idea is not valid JSON: ${e.message.replace(/\s+/g, ' ')}`); } };
export const findIdea = (s, id) => s.ideas.find((i) => i.id === id) ?? fail(`no idea "${id}" (have: ${s.ideas.map((i) => i.id).join(', ') || 'none'})`);
const lasting = (i) => (isPost(i) ? `post, ${i.scenes.length} picture${i.scenes.length === 1 ? '' : 's'}` : `${i.seconds}s`);
const short = (i) => [i.id, i.state, i.title, lasting(i), i.shapes.join(' '), i.line].join('  ');

// json: one idea, or a list of them.
export async function addIdeas(root, json, { by = 'claude' } = {}) {
  const names = recorded(openProject(root));
  const list = [parsed(json)].flat();
  if (!list.length) fail('there is no idea in this list');
  const fresh = list.map((x) => ({ ...(isPost(x) ? { kind: 'post' } : {}), style: '', shapes: isPost(x) ? ['4:5'] : ['16:9', '9:16'], scenes: [], ...fieldsOf(x, names) }));
  for (const x of fresh) for (const k of ['title', 'line', ...(isPost(x) ? [] : ['seconds'])]) if (x[k] === undefined) misformed(`${isPost(x) ? 'a post' : 'an idea'} needs its ${k}`, isPost(x) ? POST_FORM : FORM);
  return changeStudio(root, (s) => {
    const added = fresh.map((x) => ({ id: `f${s.next++}`, ...x, state: 'new', by, at: new Date().toISOString() }));
    s.ideas.push(...added);
    return { added: added.map((i) => i.id), lines: added.map(short) };
  });
}

// from: the folder it is asked in. Whoever draws a post in its folder may bring the pictures of its concept along with what the user wished.
export async function setIdea(root, id, json, { from = root } = {}) {
  const names = recorded(openProject(root));
  return changeStudio(root, (s) => {
    const idea = findIdea(s, id);
    const change = fieldsOf(parsed(json), names, isPost(idea));
    const isOwn = isPost(idea) && !!idea.wishes?.length && basename(from) === idea.folder && Object.keys(change).join() === 'scenes' && change.scenes.length > 0;
    if (idea.state === 'making' && !isOwn) fail(`${id} is being made just now; change it when that is done`);
    Object.assign(idea, change);
    return { lines: [short(idea)] };
  });
}

export function formatIdeas(root) {
  const { ideas } = readStudio(root);
  return ideas.length ? ideas.map(short) : ['no idea yet; kurgu idea add \'{"title":"...","line":"...","seconds":30,"scenes":[...]}\''];
}
export function formatIdea(root, id) {
  const i = findIdea(readStudio(root), id);
  return [
    short(i), ...(i.style ? [`style: ${i.style}`] : []),
    ...i.scenes.map((x, n) => (isPost(i) ? [`picture ${n + 1}  ${x.see}`, x.from && `[${x.from}]`, x.say ? `words on it: ${x.say}` : 'no words on it'].filter(Boolean).join('  ') : [`${x.at ?? '-'}  ${x.see}`, x.from && `[${x.from}]`, x.say && `says: ${x.say}`, x.sound && `sound: ${x.sound}`].filter(Boolean).join('  '))),
    ...(i.wishes?.length ? [`the user wants changed: ${i.wishes.join(' | ')}`] : []),
    ...(i.note ? [`note: ${i.note}`] : []),
  ];
}
