// Looks through what was filmed, shot by shot: how sharp, steady and bright each is, what the camera does, what is
// heard, what is wrong with it, and a picture of each.
import { createHash } from 'node:crypto';
import { isSteady } from './audio.mjs';
import { fail } from './errors.mjs';
import { measures } from './format.mjs';
import { ensureSource, proxyFile, readLevels } from './ingest.mjs';
import { cameraIn, faultsIn, sum, worth } from './judge.mjs';
import { cellLayout, deliver, drawCells, sizeLine } from './look.mjs';
import { filmed, sourceProblems } from './project.mjs';
import { alike, sightOf } from './sight.mjs';
import { wordsOf } from './speech.mjs';
import { fitRange, fmt, parseRange } from './timeparse.mjs';

// What is less like the first moment of a shot than this shows something else. A shot that lasts less than
// this many seconds is a flash, and belongs to the next one.
const [ELSEWHERE, FLASH] = [0.4, 0.2];
// More than this nobody wants to read at once.
const ROWS = 40;

// The moments whose middle lies between two frames; at least one.
export function momentsIn({ n, every }, fps, a, b) {
  const [first, end] = [a, b].map((f) => Math.max(0, Math.min(n, Math.ceil(f / fps / every - 0.5))));
  return end > first ? [first, end] : [Math.min(n - 1, first), Math.min(n, first + 1)];
}

// A take without a cut, divided where the camera has come to see something else. No part is shorter than
// "least" seconds.
function divided(sight, fps, [from, to], least) {
  const { print, every, dx, dy } = sight;
  const [k0, k1] = momentsIn(sight, fps, from, to);
  const parts = [];
  let [start, like, other] = [from, k0, 0];
  for (let k = k0 + 1; k < k1; k++) {
    // As long as it is turned quickly the camera has not arrived.
    if (parts.length && like === k - 1 && Math.hypot(dx[k], dy[k]) > 2) { like = k; continue; }
    other = alike(print(like), print(k)) < ELSEWHERE ? other + 1 : 0;
    // For a second: who walks past the lens is not another place.
    if (other * every < 1) continue;
    const at = Math.round((k + 1 - other) * every * fps);
    if (to - at < least * fps) break;
    // What was seen before that for a moment only belongs to what comes now.
    if (at - start >= least * fps) { parts.push([start, at]); start = at; }
    [like, other] = [k, 0];
  }
  return [...parts, [start, to]];
}

// The shots of a source from frame a to b, each as [from, to].
export function shotsOf(meta, sight, a, b, least = 2) {
  const { fps } = meta;
  const edges = [a];
  for (const f of meta.scenes.map((t) => Math.round(t * fps))) if (f - edges.at(-1) >= FLASH * fps && b - f >= FLASH * fps) edges.push(f);
  return [...edges.slice(1), b].flatMap((to, i) => divided(sight, fps, [edges[i], to], least));
}

const share = (list, q) => list.toSorted()[Math.min(list.length - 1, Math.floor(q * list.length))];
// What is heard in a part of a source: how much of the time there is a sound, and how loud.
function heard(p, id, { audio, fps }, [a, b]) {
  if (!audio) return '';
  const levels = readLevels(p, id).subarray(Math.floor((a / fps) * 50), Math.ceil((b / fps) * 50));
  if (!levels.length) return 'quiet';
  const [loud, sounds] = [share(levels, 0.95), levels.filter((x) => x >= audio.thr).length / levels.length];
  if (loud < -60 || sounds < 0.05) return 'quiet';
  return `sound ${isSteady(audio) ? '' : `${Math.round(sounds * 100)}% `}${Math.round(loud)} dB`;
}

// The first words that are said there.
function saying(words, [a, b], fps) {
  const text = [];
  for (const w of words) {
    if (((w.a + w.b) / 2) * fps < a || ((w.a + w.b) / 2) * fps >= b) continue;
    if ([...text, w.text].join(' ').length > 32) return `"${text.join(' ')}..."`;
    text.push(w.text);
  }
  return text.length ? `"${text.join(' ')}"` : '';
}

// The words that are known of a source, if any are.
export const spoken = (p, id) => { try { return wordsOf(p, id)?.lines.flatMap((l) => l.words) ?? []; } catch { return []; } };
const whole = (v) => (Number.isNaN(v) ? '-' : String(Math.round(v)));

// Which sources are meant: those named, or all that can be seen.
export function pictured(p, names = []) {
  const all = Object.keys(p.sources);
  const ids = !names.length || names.includes('all') ? filmed(p).filter((id) => p.sources[id].kind !== 'audio') : [...new Set(names)];
  if (!ids.length) fail(all.length ? 'nothing here has a picture' : 'nothing here yet; start with: kurgu ingest <video>');
  for (const id of ids) {
    if (!Object.hasOwn(p.sources, id)) fail(`no source "${id}" (sources: ${all.join(', ')})`);
    if (p.sources[id].kind === 'audio') fail(`"${id}" has no picture`);
  }
  return ids;
}

// What there is to know about the sources that are meant, from frame a to b. usage(video) is an example of the
// command, for who did not say of which video the times are.
export async function gather(p, { names, when, usage }) {
  const ids = pictured(p, names);
  if (when && (ids.length > 1 || p.sources[ids[0]].kind !== 'video')) fail(`say of which video ${when} is meant, e.g. ${usage(ids.find((id) => p.sources[id].kind === 'video') ?? '<video>')}`);
  const all = [];
  for (const id of ids) {
    const meta = await ensureSource(p, id);
    const end = meta.kind === 'image' ? 1 : meta.frames;
    const { a, b } = when ? fitRange(parseRange(when, { fps: meta.fps, end }), end, id, meta.fps) : { a: 0, b: end };
    all.push({ id, meta, a, b, sight: await sightOf(p, id), words: meta.audio ? spoken(p, id) : [] });
  }
  return all;
}

// What the picture for some sources is named after: another question must not write over it.
export function nameOf(all, when) {
  const [{ id, a, b, meta: { fps } }] = all;
  if (all.length === 1) return when ? `${id}_${fmt(a, fps)}-${fmt(b, fps)}` : id;
  const names = all.map((s) => s.id).join('_');
  return names.length <= 48 ? names : `${all.length}_files_${createHash('sha1').update(names).digest('hex').slice(0, 6)}`;
}
// What is wrong with their files.
export const troubles = (p, all) => sourceProblems(p, all.map((s) => s.id)).map((s) => `note: ${s}`);

// What the camera does from frame a to b of a source, what is said or heard there, and what is wrong with it.
export function aboutPart(p, { id, meta, sight, words }, a, b) {
  const span = momentsIn(sight, meta.fps, a, b);
  return [...(meta.kind === 'image' ? [] : cameraIn(sight, ...span)), saying(words, [a, b], meta.fps) || heard(p, id, meta, [a, b]), ...faultsIn(sight, ...span)].filter(Boolean).join(', ');
}

// The moment of a part that is worth most, in seconds; none for a photo. Not at its very edge, where the picture may still
// be about to change.
export function bestIn({ meta, sight }, a, b) {
  if (meta.kind === 'image') return undefined;
  const [k0, k1] = momentsIn(sight, meta.fps, a, b);
  const [from, to] = k1 - k0 > 4 ? [k0 + 1, k1 - 1] : [k0, k1];
  let best = from;
  for (let k = from; k < to; k++) if (worth(sight, k) > worth(sight, best)) best = k;
  return Math.min(b - 1, Math.max(a, Math.floor((best + 0.5) * sight.every * meta.fps))) / meta.fps;
}

// The same film or photo once more: every moment of it looks the same.
function isCopy(x, y) {
  if (x.sight.n !== y.sight.n || x.meta.kind !== y.meta.kind) return false;
  for (let k = 0; k < x.sight.n; k++) {
    const [a, b] = [x.sight.print(k), y.sight.print(k)];
    if (a.reduce((n, v, i) => n + Math.abs(v - b[i]), 0) > a.length) return false;
  }
  return true;
}
// Files that are there twice: which are not needed, and what to say about them.
export function copiesIn(all) {
  const found = all.flatMap((s, i) => { const of = all.slice(0, i).find((x) => isCopy(x, s)); return of ? [{ s, of }] : []; });
  const notes = found.slice(0, 4).map(({ s, of }) => `note: "${s.id}" is the same ${s.meta.kind === 'image' ? 'photo' : 'film'} as "${of.id}" and was left out`);
  return { copies: found.map((c) => c.s), notes: found.length > 4 ? [...notes, `note: ${found.length - 4} more files are copies of others and were left out`] : notes };
}

// Draws a moment of each part, numbered as in the table: { id, at, label }, at in seconds, none for a photo.
export async function drawParts(p, all, parts, { name, w, out, force }) {
  const layout = cellLayout(parts.map(({ id }) => { const { proxy } = all.find((x) => x.id === id).meta; return proxy.w / proxy.h; }), w);
  return deliver(p, 'look', name, { out, force, types: ['.jpg', '.jpeg', '.png'] }, async (tmp) => {
    await drawCells(p, { cells: parts.map(({ id, at, label, n }, i) => ({ file: proxyFile(p, id), at, label: `${n ?? i + 1}  ${label}` })), layout, out: tmp });
    return { w: layout.W, h: layout.H, layout };
  });
}

export async function shots(p, { names, when, w, out, force } = {}) {
  const all = await gather(p, { names, when, usage: (id) => `kurgu shots ${id} ${when}` });
  // Long takes are divided less finely when there would be too many parts.
  let least = 2;
  const divide = () => { for (const s of all) s.shots = shotsOf(s.meta, s.sight, s.a, s.b, least); return all.reduce((n, s) => n + s.shots.length, 0); };
  for (let n = divide(), before = Infinity; n > ROWS && least < 600 && n > 0; before = n) { least *= 2; n = divide(); if (n === before) break; }

  const rows = [];
  for (const s of all) {
    const { id, meta, sight } = s;
    for (const [a, b] of s.shots) {
      const [k0, k1] = momentsIn(sight, meta.fps, a, b);
      const still = meta.kind === 'image';
      const m = sum(sight, k0, k1);
      rows.push({
        id, a, b, best: bestIn(s, a, b),
        text: [String(rows.length + 1), still ? '' : `${fmt(a, meta.fps)}-${fmt(b, meta.fps)}`, still ? '' : `${((b - a) / meta.fps).toFixed(1)}s`, whole(m.sharp), still ? '-' : whole(m.steady), whole(m.light), still ? '-' : whole(m.moves)],
        about: aboutPart(p, s, a, b),
      });
    }
  }

  const shown = rows.slice(0, ROWS);
  const table = measures(['#', 'from-to', 'long', 'sharp', 'steady', 'light', 'moves'], shown);
  const lines = [];
  shown.forEach((r, i) => {
    const s = all.find((x) => x.id === r.id);
    if (shown[i - 1]?.id !== r.id) {
      const { probe, fps, audio } = s.meta;
      lines.push(s.meta.kind === 'image' ? `${r.id} ${probe.w}x${probe.h}, a photo${s.meta.photo ? ' as edited' : ''}` : `${r.id} ${when ? `${fmt(s.a, fps)}-${fmt(s.b, fps)}` : `${fmt(s.b, fps)}s`}, ${s.shots.length} shot${s.shots.length === 1 ? '' : 's'}${audio ? '' : ', no sound'}`);
      if (!i) lines.push(table.head);
    }
    lines.push(table.lines[i]);
  });
  const rest = rows[shown.length];
  if (rest) {
    const { fps } = all.find((x) => x.id === rest.id).meta;
    const others = [...new Set(rows.slice(shown.length).map((r) => r.id))];
    lines.push(`  ... ${rows.length - shown.length} more; ${all.length > 1 ? `they are in ${others.slice(0, 8).join(' ')}${others.length > 8 ? ` and ${others.length - 8} more files` : ''}; name the files you want` : `go on with: kurgu shots ${rest.id} ${fmt(rest.a, fps)}-end`}`);
  }

  lines.push(...troubles(p, all));
  const r = await drawParts(p, all, shown.map((s) => ({ id: s.id, at: s.best, label: `${all.length > 1 ? `${s.id} ` : ''}${s.text[1]}` })), { name: `${nameOf(all, true)}_shots.jpg`, w, out, force });
  lines.push(r.file, `${sizeLine(r.w, r.h)} | the best moment of each shot`);
  return { ...r, lines };
}
