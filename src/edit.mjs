// Applying the editing language to a project on disk.
import { isDeepStrictEqual } from 'node:util';
import { fail, UserError } from './errors.mjs';
import { findFont } from './fonts.mjs';
import { framingNotes } from './framing.mjs';
import { SHAPES } from './geometry.mjs';
import { checkLook } from './grading.mjs';
import { beatsOf, clearNotes, levelNotes, musicNotes, phrasesIn, steadyNotes, voiceOf } from './hearing.mjs';
import { ensureSource, isSticker, nonsilentFrames, pcmFile, readLevels, readMeta } from './ingest.mjs';
import { wayThrough } from './fitsong.mjs';
import { findPatch, followOn, followPlace, samplePixels, sampleSpot } from './measure.mjs';
import { parseOps } from './ops.mjs';
import { madeOf } from './made.mjs';
import { heardOf, speedOf } from './pace.mjs';
import { readySync, syncOf } from './sync.mjs';
import { isMeasured } from './key.mjs';
import { commit, filmed, openProject, rateOf, withLock } from './project.mjs';
import { said, saidAt, timesHeard, wantedCaptions, wordsOf } from './speech.mjs';
import { evenedAt, flickerOf } from './flicker.mjs';
import { heldAt, heldPlace, steadiedOf } from './steady.mjs';
import { prepareText } from './text.mjs';
import { applyOps } from './timeline.mjs';

export function context(p) {
  return {
    sourceIds: Object.keys(p.sources),
    source: (id) => Object.hasOwn(p.sources, id) && {
      kind: p.sources[id].kind,
      audio: p.sources[id].audio,
      w: p.sources[id].w,
      h: p.sources[id].h,
      fps: rateOf(p, id),
      made: p.sources[id].made,
      alpha: !!readMeta(p, id)?.clear,
      sticker: isSticker(p.sources[id].path, readMeta(p, id)?.clear),
      frames: (fps) => (p.sources[id].kind === 'audio' ? Math.floor(p.sources[id].dur * fps) : Math.round(p.sources[id].dur * fps)),
    },
    nonsilent: (id, options) => nonsilentFrames(p, id, options),
    checkFont: findFont,
    checkLook: (name) => checkLook(p, name),
    pixels: (clips, fps) => samplePixels(p, clips, fps),
    spot: (clip, frame, at, fps) => sampleSpot(p, clip, frame, at, fps),
    patch: (clip, second, place, soft, from) => findPatch(p, clip, second, place, soft, from),
    follow: (clip, frame, at, fps) => followPlace(p, clip, frame, at, fps),
    followOn: (clip, area, seconds) => followOn(p, clip, area, seconds),
    steadied: (state, clips, most) => steadiedOf(p, state, clips, most),
    heldPlace: (state, clip, frame, place) => heldPlace(p, state, clip, frame, place),
    heldAt: (state, clip, frame) => heldAt(p, state, clip, frame),
    flicker: (state, clip) => flickerOf(p, state, clip),
    evenedAt: (state, clip, frame) => evenedAt(p, state, clip, frame),
    made: (want, need) => madeOf(p, want, need),
    beats: (id) => beatsOf(p, id),
    songEnd: (id) => songEnd(p, id),
    throughSong: (id, found, wish) => wayThrough(pcmFile(p, id), found, wish),
    scenes: (id) => readMeta(p, id)?.scenes ?? [],
    captions: (state) => wantedCaptions({ ...p, state }),
    saidAt: (state, text) => saidAt({ ...p, state }, text).map(({ a, b }) => [a, b]),
    sync: (a, b) => syncOf(p, a, b),
    said: (state) => said({ ...p, state }),
    wordsIn: (id) => wordsOf(p, id)?.lines.flatMap((l) => l.words) ?? null,
    isExact: (id) => !!wordsOf(p, id)?.exact,
    // The most quiet moment of the sound of a clip between two of its frames; of several the one nearest to a third.
    calmest: (clip, a, b, near, fps) => calmest(p, clip, a, b, near, fps),
    timesHeard: (state, text) => timesHeard({ ...p, state }, text),
  };
}

function calmest(p, clip, a, b, near, fps) {
  const k = (50 * speedOf(clip)) / fps; // readings of the loudness a frame
  const levels = readLevels(p, clip.src);
  const [from, to] = [Math.max(0, Math.floor(a * k)), Math.min(levels.length, Math.ceil(b * k))];
  if (to <= from) return near;
  const part = levels.subarray(from, to);
  const low = part.reduce((m, x) => Math.min(m, x), Infinity) + 3;
  let best = near;
  let far = Infinity;
  part.forEach((x, i) => { const at = (from + i + 0.5) / k; if (x <= low && Math.abs(at - near) < far) [best, far] = [at, Math.abs(at - near)]; });
  return Math.abs(best - near) * k < 0.5 ? near : best;
}

// Where a song is over, seconds: what comes after its last sound is only the end of the file.
function songEnd(p, id) {
  const levels = readLevels(p, id);
  const most = levels.reduce((n, x) => Math.max(n, x), -Infinity);
  return Math.min(p.sources[id].dur, (levels.findLastIndex((x) => x > most - 45) + 1) / 50);
}

function textNotes(p, before) {
  return p.state.texts.filter((t) => !before.some((b) => isDeepStrictEqual(b, t))).flatMap((t) => {
    const { missing, size } = prepareText(p, t);
    const notes = [];
    if (missing.length) notes.push(`note: ${t.id}: the font has no ${missing.map((c) => `"${c}"`).join(' ')}; it will show as an empty box`);
    if (t.size && size < t.size) notes.push(`note: ${t.id}: drawn at ${size}px instead of ${t.size} to fit the frame`);
    return notes;
  });
}

// Where a source is silent or see-through, how it looks and its beat are in its cache, which can take a
// while to build. Says whether these operations have to know such things.
const looks = (o) => o.like || o.auto || o.grey || o.follow || o.heal || o.set?.heal || (o.set?.key && !isMeasured(o.set.key)); // measures colours, or follows something
const slow = (o) => ['steady', 'flicker', 'reverse', 'ramp', 'freeze', 'mark', 'sound', 'card', 'same'].includes(o.op) || o.smooth; // measures the camera, or makes something
const listens = (o) => ['pauses', 'fillers'].includes(o.op); // hears where the clips are silent
const sideBySide = (o) => ['angle', 'hear'].includes(o.op) && o.src; // looks for one moment in two recordings
const curious = (ops) => ops.some((o) => o.nonsilent || o.op === 'fitmusic' || listens(o) || sideBySide(o) || ['over', 'beat'].includes(o.op) || slow(o) || (o.op === 'voice' && o.by) || (o.op === 'level' && o.db) || looks(o));
// A picture that is held still is looked at again when it plays or is cut otherwise, and when a place in it is named.
const looksAgain = (ops) => ops.some((o) => o.op === 'speed' || (o.op === 'area' && !o.off) || SHAPES.some((k) => (o.set ?? o)[k] !== undefined));
// steady: whether something on the timeline is held still.
export function asksSources(text, { steady = false } = {}) {
  try { const ops = parseOps(text); return curious(ops) || (steady && looksAgain(ops)); } catch { return false; } // the edit itself says what is wrong
}
export async function readySources(dir, text) {
  const ops = parseOps(text);
  const p = openProject(dir);
  // What is followed is followed on when more of it is seen, and what covers a spot is looked for again when the place or the
  // photo changes. If that cannot be, only such an edit fails.
  const placed = [...p.state.clips, ...p.state.overs, ...Object.entries(p.state.photos).map(([src, photo]) => ({ ...photo, src }))];
  const followed = placed.filter((c) => c.areas?.some((a) => a.path || a.heal)).map((c) => c.src);
  for (const id of new Set(followed)) await ensureSource(p, id).catch((e) => { if (!(e instanceof UserError)) throw e; });
  const again = [...p.state.clips, ...p.state.overs].some((c) => c.steady) && looksAgain(ops);
  if (!curious(ops) && !again) return;
  const wanted = new Set(ops.filter((o) => o.nonsilent || o.op === 'over').map((o) => o.src));
  const songs = ops.some((o) => ['beat', 'fitmusic'].includes(o.op)) ? new Set([...p.state.music.filter((m) => m.hit === undefined), ...ops.filter((o) => o.op === 'music')].map((m) => m.src)) : [];
  for (const id of songs) if (p.sources[id]?.audio) { await ensureSource(p, id); beatsOf(p, id); }
  const pairs = ops.filter(sideBySide).flatMap((o) => [...new Set([...p.state.clips, ...ops.filter((x) => x.op === 'add')].map((c) => c.src))].filter((src) => src !== o.src).map((src) => [src, o.src]));
  await readySync(p, pairs.filter((pair) => pair.every((id) => p.sources[id]?.audio && !p.sources[id].made)));
  if (ops.some(listens)) for (const { src } of [...p.state.clips.map((c) => heardOf(c, 1)), ...p.state.overs]) if (p.sources[src]?.audio) wanted.add(src);
  if (ops.some(looks)) {
    for (const { src } of [...p.state.clips, ...p.state.overs, ...ops.filter((o) => o.op === 'add')]) wanted.add(src);
    if (ops.some((o) => o.op === 'photo')) for (const id of filmed(p)) if (p.sources[id].kind === 'image') wanted.add(id);
  }
  for (const id of wanted) if (Object.hasOwn(p.sources, id)) await ensureSource(p, id);
  // Done once for nothing, only to see what of the camera and which voices have to be measured and what has to be made. What is
  // wrong with it the edit itself says.
  const clearer = ops.some((o) => (o.op === 'voice' && o.by) || (o.op === 'level' && o.db));
  if (!again && !clearer && !ops.some(slow)) return;
  const after = await measured(() => { const now = openProject(dir); return applyOps(now.state, text, context(now)).state; }).catch(() => null);
  if (!after || !clearer) return;
  const now = openProject(dir);
  for (const id of new Set([...after.clips.map((c) => heardOf(c, 1)), ...after.overs, ...after.music].filter((x) => x.voice || x.level).map((x) => x.src))) {
    if (now.sources[id]?.audio) { await ensureSource(now, id); voiceOf(now, id); phrasesIn(now, id); }
  }
}

// Which stretches of a recording have to be looked at, or made into something else, only shows while the operations are done:
// they are done again from the beginning when that is there.
export async function measured(work) {
  const asked = new Set();
  for (;;) {
    try { return await work(); } catch (e) {
      if (!e.measure) throw e;
      // At another frame rate the recording is read in anew, and what was measured before is gone.
      if (asked.has(e.what)) fail('steady is measured at one frame rate; give canvas fps= by itself first');
      asked.add(e.what);
      await e.measure();
    }
  }
}

// base: the version these operations were meant for; on another one they are not done.
export async function edit(dir, text, { base } = {}) {
  await readySources(dir, text); // before locking
  return measured(() => apply(dir, text, base)); // it measures without the lock
}

function apply(dir, text, base) {
  return withLock(dir, 'project', () => {
    const p = openProject(dir, { locked: true });
    if (base !== undefined && p.version !== base) throw Object.assign(new UserError('the timeline has changed in the meantime'), { code: 'MOVED' });
    const before = p.state;
    const { state, lines, touched } = applyOps(before, text, context(p));
    const version = commit(p, state, { ops: text.trim(), lines });
    const known = new Set(musicNotes(p, before));
    return { p, version, lines: [...lines, ...textNotes(p, before.texts), ...framingNotes(p, before), ...steadyNotes(p, before), ...clearNotes(p, before), ...levelNotes(p, before), ...musicNotes(p).filter((n) => !known.has(n))], touched };
  });
}
