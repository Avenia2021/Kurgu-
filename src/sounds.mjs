// Sounds that a service made out of words: spoken text, small sounds and music. They lie in a folder beside the recordings, with a list
// that says out of what each was made. Each has cost the user something, so what is there already is found again and not made anew.
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { putAside, readKept } from './cache.mjs';
import { fail } from './errors.mjs';
import { checkLength } from './inside.mjs';
import { moveInto, writeAtomic } from './project.mjs';
import { kindOf, safe } from './web.mjs';

export const SOUNDS = 'Sesler';
const LIST = 'sesler.json';
export const KINDS = { say: 'Söz', effect: 'Efekt', music: 'Müzik' };
const SECONDS = 30; // of music, when nobody says how long

const plain = (text) => String(text ?? '').replace(/\s+/g, ' ').trim();
const lengthOf = (kind, seconds) => (kind === 'say' ? null : seconds === undefined || seconds === null || seconds === '' ? (kind === 'music' ? SECONDS : null) : Number(seconds));

// What is to be made, looked at before anybody is asked for it: { kind, text, voice: { id, name } or null, seconds or null }.
export function orderOf({ kind, text, voice, seconds }, limits) {
  if (!Object.hasOwn(KINDS, kind)) fail(`audio makes ${Object.keys(KINDS).join(', ')}, not "${kind}"`);
  const words = plain(text);
  if (!words) fail('there are no words to make a sound of');
  const most = kind === 'say' ? limits.letters : limits.words;
  if (words.length > most) fail(`the text for the sound has ${words.length} letters; ${most} at most`);
  if (kind === 'say') {
    if (!voice?.id) fail('choose a voice first: kurgu audio voices');
    return { kind, text: words, voice: { id: voice.id, name: voice.name }, seconds: null };
  }
  const n = lengthOf(kind, seconds);
  const [least, longest] = limits[kind];
  if (n !== null && !(n >= least && n <= longest)) fail(`${kind} lasts ${least} to ${longest} seconds, got ${seconds}`);
  return { kind, text: words, voice: null, seconds: n };
}

// ---- the list

const isCalled = new Intl.Collator('en', { sensitivity: 'base' }).compare;
export const isVoice = (v, said) => v.id === said || isCalled(v.name ?? '', said) === 0;
function listed(root) {
  const file = join(root, SOUNDS, LIST);
  const { value } = readKept(file);
  if (value !== null && !Array.isArray(value)) { putAside(file); return []; }
  return (value ?? []).filter((x) => x && typeof x === 'object');
}
// The list can come with a folder from somebody else: only what lies beside it counts.
const fileOf = (root, { file }) => (typeof file === 'string' && basename(file) === file && existsSync(join(root, SOUNDS, file)) ? join(root, SOUNDS, file) : null);
// The one that was made of the same, or null. voice may be its name here.
export function known(root, { kind, text, voice, seconds }) {
  const [words, n, who] = [plain(text), lengthOf(kind, seconds), voice?.id ?? voice];
  const x = listed(root).findLast((e) => e.kind === kind && e.text === words && (e.seconds ?? null) === n && (kind !== 'say' || (!!who && !!e.voice && isVoice(e.voice, who))) && fileOf(root, e));
  return x ? { kind, text: x.text, voice: x.voice ?? null, seconds: x.seconds ?? null, file: fileOf(root, x) } : null;
}

// ---- making

const nameOf = ({ kind, text }) => { const some = text.length > 40 ? text.slice(0, 40).replace(/\s+\S*$/, '') : text; return safe(`${KINDS[kind]} ${some.replace(/[:.,;!?…]+/g, '')}`); };
const begun = new Map(); // what is being made: two clicks are one sound
// buy() has it made and gives { data, cost }. by: who makes it. Returns { file, old, cost }.
export function make(root, order, by, buy) {
  const key = JSON.stringify([root, order.kind, order.text, order.voice?.id, order.seconds]);
  if (!begun.has(key)) begun.set(key, one(root, order, by, buy).finally(() => begun.delete(key)));
  return begun.get(key);
}
async function one(root, order, by, buy) {
  const before = known(root, order);
  if (before) return { file: before.file, old: true };
  const [folder, name] = [join(root, SOUNDS), nameOf(order)];
  checkLength(join(folder, `${name}-99.mp3`));
  mkdirSync(folder, { recursive: true });
  const tmp = join(folder, `yeni-${randomBytes(4).toString('hex')}.${process.pid}.tmp`);
  try {
    // Where nothing can be written nothing is bought.
    writeFileSync(tmp, '');
    const { data, cost } = await buy();
    writeFileSync(tmp, data);
    const end = kindOf(data) ?? 'mp3';
    let file;
    for (let i = 1; !file || existsSync(file); i++) file = join(folder, `${name}${i > 1 ? `-${i}` : ''}.${end}`);
    moveInto(tmp, file);
    // The sound is what was paid for; it does not go for want of a line in the list.
    try { writeAtomic(join(folder, LIST), `${JSON.stringify([...listed(root).filter((e) => e.file !== basename(file)), { file: basename(file), kind: order.kind, text: order.text, voice: order.voice, seconds: order.seconds, by, cost, at: new Date().toISOString() }], null, 1)}\n`); } catch (e) { console.error(`the list of sounds was not written: ${e.message}`); }
    return { file, old: false, cost };
  } finally { rmSync(tmp, { force: true }); }
}
