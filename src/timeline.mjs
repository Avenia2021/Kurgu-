// The edit itself: pure functions over a state whose times are whole canvas frames.
import { areaSettings, areaWhere, laidAreas, placeOf, ROWS, rowsOf, SOFT } from './area.mjs';
import { beatsUnder, hasBeat, tempoAt, tempoText } from './beat.mjs';
import { fail } from './errors.mjs';
import { SOUNDS } from './foley.mjs';
import { markText } from './marks.mjs';
import { MUCH, shown } from './framing.mjs';
import { wayOf } from './course.mjs';
import { developedPlace, developedSize, insideFrame, shapedPlace, shapedSize, shapeOf, SHAPES, undevelopedPlace, unshapedPlace } from './geometry.mjs';
import { CALM, closerThan, steadiness } from './judge.mjs';
import { during, moves, standsStill, tidy, views } from './motion.mjs';
import { CAPTIONS, clearer, COLOURS, evenly, FITS, FPS, FRAMING, framing, inOp, LEADS, noise, OVER, parseOps, PHOTO, readArea, readSteady, SHAPE, TEXT, TITLE, TONE } from './ops.mjs';
import { checkEnds, lingers, readFormula } from './formula.mjs';
import { isStyle, noStyle, STYLES } from './ways.mjs';
import { healOf, healText } from './heal.mjs';
import { isMeasured, wallIn } from './key.mjs';
import { boxOf, covers as hides, fitOf, spot } from './over.mjs';
import { heardOf, lasts, NEAR, readHear, secondIn, SPEEDS, speedOf } from './pace.mjs';
import { fitRange, fmt, isRange, parseRange, parseTime, toFrames, toSec } from './timeparse.mjs';
import { balance, BALANCED, EFFECTS, grade, lookOf, match, neutral, PLAIN, toneOf } from './tone.mjs';
import { fillersIn } from './fillers.mjs';
import { counted } from './moving.mjs';
import { nearestTo, passages, plainly } from './words.mjs';
import { readSounding, readTones, SOUNDING, tonesOf } from './sounding.mjs';
import { after, closer, lookAt, pathText, readPath, rideKnots, viewOf as viewWhen } from './sweep.mjs';

export const DEFAULT_CANVAS = { w: 1920, h: 1080, fps: 30, fit: 'cover' };
export const emptyState = () => ({ canvas: null, clips: [], overs: [], texts: [], music: [], ends: {}, photos: {}, seq: { c: 0, o: 0, t: 0, m: 0 } });

const len = (clip) => clip.out - clip.in;
export const duration = (state) => state.clips.reduce((n, c) => n + len(c), 0);

export function clipStarts(state) {
  let at = 0;
  return state.clips.map((c) => { const s = at; at += len(c); return s; });
}

// True when b carries on exactly where a stopped, so the join is not a cut. At another speed it can
// do so only as near as the frames of both allow.
export function isContinuous(a, b) {
  if (!a || !b || (a.of ?? a.src) !== (b.of ?? b.src)) return false;
  const [p, q] = [speedOf(a), speedOf(b)];
  return p === q ? a.out === b.in : Math.abs(a.out * p - b.in * q) <= (p + q) / 2;
}

// Fades from clip to clip as they come out: across which cut, and how many frames of each side they
// take. A clip gives at most half of itself, so two fades never meet in it.
export function joins(state) {
  const starts = clipStarts(state);
  return state.clips.flatMap((right, i) => {
    const left = state.clips[i - 1];
    if (!right.fade || !left || isContinuous(left, right)) return [];
    const want = Math.round(right.fade * state.canvas.fps);
    const before = Math.min(Math.floor(want / 2), Math.floor(len(left) / 2));
    const after = Math.min(want - Math.floor(want / 2), Math.floor(len(right) / 2));
    return before + after < 2 ? [] : [{ at: starts[i], left, right, before, after, via: right.via ?? 'dissolve', short: before + after < want }];
  });
}
// Where the sound of every clip begins and ends, [{ c, in, out, at }]: like its picture, unless one of two clips is heard
// into the other. lead at a cut: how many frames the sound changes before the picture, or after it if that is below 0.
// c is the clip as it is heard (see pace.mjs), clip the one of the timeline.
export function soundSpans(state) {
  const starts = clipStarts(state);
  const fps = state.canvas?.fps;
  const leads = state.clips.map((c, i) => leadOf(state.clips[i - 1], c, fps));
  return state.clips.map((clip, i) => {
    const c = heardOf(clip, fps);
    const [first, last] = [leads[i], leads[i + 1] ?? 0];
    // The other recording may have begun later than the clip does.
    const from = Math.max(0, c.in - first);
    return { c, clip, in: from, out: Math.max(from, c.out - last), at: starts[i] + from - c.in, lead: first, trail: last };
  });
}
function leadOf(left, right, fps) {
  if (!right.lead || !left || isContinuous(left, right)) return 0;
  const n = Math.round(right.lead * fps);
  // One of them is heard for a moment at least.
  return n > 0 ? Math.min(n, Math.max(0, heardOf(right, fps).in), len(left) - 1) : Math.max(n, 1 - len(right));
}
// The others go through a colour and need nothing but the two clips themselves.
export const mixes = (via) => !COLOURS.includes(via);

// Such a fade shows more of its clips than they last: how many frames before and behind each.
export function handles(state) {
  const all = joins(state).filter((j) => mixes(j.via));
  return (clip) => ({ lead: all.find((j) => j.right === clip)?.before ?? 0, tail: all.find((j) => j.left === clip)?.after ?? 0 });
}

// How many frames a title or a picture over the clips takes to come and to go, at most half of its
// time each.
export const softness = (t, fps) => Math.min(Math.floor((t.end - t.start) / 2), Math.round((t.fade ?? 0) * fps));
// The same for each end of a picture over the clips: it may come and go in some way of its own.
const SLIDE = { pop: 0.35 };
export const softEnds = (o, fps) => [o.enter, o.leave].map((way) => {
  const [by, long = SLIDE[by] ?? 0.5] = way?.split(':') ?? [];
  return Math.min(Math.floor((o.end - o.start) / 2), Math.round((way ? long : o.fade ?? 0) * fps));
});
// Where one picture melts into the next, so that nothing jumps there: in fades, and at the soft edges of what is laid over
// all of the frame.
export const melting = (state, overs = state.overs) => new Set([...joins(state).map((j) => j.at), ...overs.filter((o) => !o.pos).flatMap((o) => { const [a, b] = softEnds(o, state.canvas.fps); return [...(a > 1 ? [o.start] : []), ...(b > 1 ? [o.end] : [])]; })]);

// How many frames the video takes to come and to go, at most half of it each.
export function rims(state) {
  const half = Math.floor(duration(state) / 2);
  return Object.fromEntries(Object.entries(state.ends).map(([side, { fade, via = 'black' }]) => [side, { n: Math.min(half, Math.round(fade * state.canvas.fps)), via }]).filter(([, r]) => r.n > 1));
}

// What fills the frame, one after the other: { c, at, from, to }, a clip or a picture that hides the clips, where it begins,
// and from when to when it is seen. What lies hidden or behind the end is not among them.
export function seenParts(state) {
  const [end, starts] = [duration(state), clipStarts(state)];
  const covers = state.overs.filter((o) => hides(o) && o.start < end);
  const edges = [...new Set([...starts, ...covers.flatMap((o) => [o.start, o.end])])].filter((f) => f < end).sort((a, b) => a - b);
  const parts = [];
  edges.forEach((from, i) => {
    const over = covers.findLast((o) => o.start <= from && from < o.end);
    const k = starts.findLastIndex((s) => s <= from);
    const [c, at] = over ? [over, over.start] : [state.clips[k], starts[k]];
    const to = edges[i + 1] ?? end;
    if (parts.at(-1)?.c === c) parts.at(-1).to = to; else parts.push({ c, at, from, to });
  });
  return parts;
}

export function clipAt(state, frame) {
  const starts = clipStarts(state);
  const i = state.clips.findIndex((c, k) => frame >= starts[k] && frame < starts[k] + len(c));
  return i < 0 ? null : { index: i, clip: state.clips[i], start: starts[i], offset: frame - starts[i] };
}

// ---- reading and writing kurgu.json

const TIMES = { clips: ['in', 'out'], overs: ['start', 'end', 'in'], texts: ['start', 'end'], music: ['in', 'out', 'at'] };
const NAMES = { clips: 'clip', overs: 'overlay', texts: 'text', music: 'music' };

export function toJson(state) {
  const { fps } = state.canvas ?? DEFAULT_CANVAS;
  const out = { canvas: state.canvas };
  for (const [list, keys] of Object.entries(TIMES)) {
    out[list] = state[list].map((item) => {
      const written = { ...item };
      // What stays to the end of the video, however long that gets, has no end of its own.
      for (const k of keys) if (item[k] === Infinity) delete written[k]; else written[k] = toSec(item[k] * (list === 'clips' ? speedOf(item) : 1), fps);
      if (item.hit !== undefined) written.hit = toSec(item.hit, fps);
      if (item.quiet) written.quiet = item.quiet.map(({ start, end, db }) => [toSec(start, fps), toSec(end, fps), db]);
      return written;
    });
  }
  if (state.notes?.length) out.notes = state.notes.map(({ id, start, text }) => ({ id, at: toSec(start, fps), text }));
  if (state.captions) out.captions = { ...state.captions };
  if (state.said?.length) out.said = structuredClone(state.said);
  if (state.bleeps?.length) out.bleeps = [...state.bleeps];
  if (Object.keys(state.ends).length) out.ends = structuredClone(state.ends);
  if (Object.keys(state.photos).length) out.photos = structuredClone(state.photos);
  if (state.transitions) out.transitions = { ...state.transitions };
  return { ...out, seq: { ...state.seq } };
}

const isFade = (v) => typeof v === 'number' && v > 0 && v <= 10;

export function fromJson(json, sources) {
  const bad = (where, why) => fail(`kurgu.json: ${where}: ${why}`);
  const state = emptyState();
  if (json.canvas) {
    const { w, h, fps, fit = 'cover' } = json.canvas;
    if (![w, h].every((v) => Number.isInteger(v) && v >= 64 && v % 2 === 0)) bad('canvas', 'w and h must be even whole numbers');
    if (!FPS.includes(fps)) bad('canvas', `fps must be one of ${FPS.join(', ')}`);
    if (!FITS.includes(fit)) bad('canvas', `fit must be ${FITS.join(', ')}`);
    state.canvas = { w, h, fps, fit };
  }
  if (json.ends !== undefined) {
    if (!json.ends || typeof json.ends !== 'object' || Object.keys(json.ends).some((k) => k !== 'start' && k !== 'end')) fail('kurgu.json: "ends" must hold "start", "end" or both');
    for (const [side, r] of Object.entries(json.ends)) {
      if (!isFade(r?.fade)) bad('ends', `"${side}" needs "fade", a number of seconds from 0 to 10`);
      if (r.via !== undefined && !COLOURS.includes(r.via)) bad('ends', `"via" must be ${COLOURS.join(' or ')}`);
    }
    state.ends = json.ends;
  }
  if (json.transitions !== undefined) {
    if (!json.transitions || typeof json.transitions !== 'object' || Array.isArray(json.transitions)) bad('transitions', 'must hold formulas by their names');
    state.transitions = {};
    for (const [name, formula] of Object.entries(json.transitions)) {
      if (!/^[a-z]{2,24}$/.test(name) || STYLES.includes(name)) bad('transitions', `"${name}" cannot be the name of one: 2 to 24 letters from a to z, and none that kurgu brings along`);
      try { readFormula(formula); } catch (e) { bad(`transition ${name}`, e.message); }
      state.transitions[name] = formula;
    }
  }
  if (json.said !== undefined) {
    const isPair = (x) => Array.isArray(x) && x.length === 2 && x.every((t) => typeof t === 'string' && t.length <= 200) && x[0].trim();
    if (!Array.isArray(json.said) || !json.said.every(isPair)) bad('said', 'must hold pairs of what was heard and what was said, e.g. [["norvan", "Morvan"]]');
    if (json.said.length) state.said = structuredClone(json.said);
  }
  if (json.bleeps !== undefined) {
    if (!Array.isArray(json.bleeps) || !json.bleeps.every((x) => typeof x === 'string' && x.length <= 200 && plainly(x).length)) bad('bleeps', 'must hold the words that are covered, e.g. ["lanet"]');
    if (json.bleeps.length) state.bleeps = [...json.bleeps];
  }
  if (json.captions !== undefined) {
    if (!json.captions || typeof json.captions !== 'object' || Array.isArray(json.captions)) bad('captions', 'must hold how they look, e.g. {"pos": "bottom"}');
    state.captions = {};
    for (const [k, v] of Object.entries(json.captions)) {
      if (!Object.hasOwn(CAPTIONS, k)) bad('captions', `unknown "${k}" (allowed: ${Object.keys(CAPTIONS).join(', ')})`);
      try { state.captions[k] = CAPTIONS[k](String(v)); } catch (e) { bad('captions', e.message); }
    }
  }
  const areasIn = (areas, name) => {
    if (!Array.isArray(areas)) bad(name, '"areas" must be a list');
    try { return areas.length > 0 && areas.map(readArea); } catch (e) { return bad(name, e.message); }
  };
  for (const [id, raw] of Object.entries(json.photos ?? {})) {
    const name = `photo ${id}`;
    if (sources[id]?.kind !== 'image') bad(name, sources[id] ? 'this is not a photo' : `no source "${id}"`);
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) bad(name, 'its settings must be written as {"light": 10}');
    const photo = {};
    for (const [k, v] of Object.entries(raw)) {
      if (k !== 'areas' && !Object.hasOwn(PHOTO, k)) bad(name, `unknown "${k}"`);
      try { const is = k === 'areas' ? areasIn(v, name) : PHOTO[k](String(v)); if (is) photo[k] = is; } catch (e) { if (k === 'areas') throw e; bad(name, e.message); }
    }
    if (Object.keys(photo).length) state.photos[id] = photo;
  }
  const { fps } = state.canvas ?? DEFAULT_CANVAS;
  if (json.notes !== undefined) {
    if (!Array.isArray(json.notes)) bad('notes', 'must be a list');
    const notes = json.notes.map((n) => {
      const name = `note ${n?.id ?? '?'}`;
      if (!/^n\d+$/.test(n?.id) || json.notes.filter((x) => x.id === n.id).length > 1) bad(name, 'needs an id of its own, such as n1');
      if (typeof n.at !== 'number' || !(n.at >= 0) || !Number.isFinite(n.at)) bad(name, '"at" must be a number of seconds');
      if (typeof n.text !== 'string' || !n.text.trim() || n.text.length > 500) bad(name, '"text" must be words, 500 letters at most');
      const start = toFrames(n.at, fps);
      return { id: n.id, start, end: start + 1, text: n.text };
    });
    if (notes.length) state.notes = notes;
  }
  for (const [list, keys] of Object.entries(TIMES)) {
    const items = json[list] ?? [];
    if (!Array.isArray(items)) fail(`kurgu.json: "${list}" must be a list`);
    const seen = new Set();
    for (const raw of items) {
      const name = `${NAMES[list]} ${raw?.id ?? '?'}`;
      if (!new RegExp(`^${list[0]}\\d+$`).test(raw?.id)) bad(name, `id must look like ${list[0]}1`);
      if (seen.has(raw.id)) bad(name, 'duplicate id');
      seen.add(raw.id);
      const item = { ...raw };
      const speed = list === 'clips' ? raw.speed ?? 1 : 1;
      if (!(typeof speed === 'number' && speed >= SPEEDS[0] && speed <= SPEEDS[1])) bad(name, `"speed" must be a number from ${SPEEDS.join(' to ')}`);
      if (list === 'clips' && speed === 1) delete item.speed;
      if (![raw.asked?.in, raw.asked?.out].every(Number.isFinite)) delete item.asked;
      for (const k of keys) {
        const stays = list === 'overs' && k === 'end' && raw.end === undefined && raw.pos && sources[raw.src]?.kind === 'image';
        if (stays) { item.end = Infinity; continue; }
        const v = raw[k] ?? (k === 'at' || (list === 'overs' && k === 'in') ? 0 : undefined);
        if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) bad(name, `"${k}" must be a number of seconds`);
        item[k] = toFrames(v, fps / speed);
      }
      if (item[keys[0]] >= item[keys[1]]) bad(name, `"${keys[0]}" must be before "${keys[1]}"`);
      if (list === 'texts') {
        if (typeof raw.text !== 'string' || !raw.text.trim()) bad(name, '"text" must be words');
        item.pos ??= 'bottom';
        for (const k of LETTERS) if (item[k] !== undefined) try { item[k] = TITLE[k](String(item[k])); } catch (e) { bad(name, e.message); }
        for (const [k, key] of Object.entries(WAYS)) if (item[key] !== undefined) try { item[key] = TEXT[k](String(item[key])); } catch (e) { bad(name, e.message.replace(k, `"${key}"`)); }
      } else {
        if (!Object.hasOwn(sources, raw.src)) bad(name, `no source "${raw.src}"`);
        if (raw.vol !== undefined && !Number.isFinite(raw.vol)) bad(name, '"vol" must be a number of dB');
        if (raw.denoise !== undefined) try { item.denoise = noise(String(raw.denoise)); } catch (e) { bad(name, e.message); }
        if (raw.voice !== undefined) try { item.voice = clearer(String(raw.voice)); } catch (e) { bad(name, e.message); }
        if (raw.level !== undefined) try { item.level = evenly(String(raw.level)); } catch (e) { bad(name, e.message); }
        for (const k of SOUNDING) if (raw[k] !== undefined) try { item[k] = readSounding(k, raw[k]); if (!item[k]) delete item[k]; } catch (e) { bad(name, e.message); }
        if (raw.quiet !== undefined) {
          const isPart = (q) => Array.isArray(q) && q.length === 3 && q.every(Number.isFinite) && q[0] >= 0 && q[1] > q[0] && q[2] >= -60 && q[2] <= 24;
          if (list === 'clips' || !Array.isArray(raw.quiet) || !raw.quiet.every(isPart)) bad(name, '"quiet" must hold parts of the timeline with their level, e.g. [[4, 8, -20]], and belongs to music and overlays');
          item.quiet = raw.quiet.map(([a, b, db]) => ({ start: toFrames(a, fps), end: toFrames(b, fps), db })).filter((q) => q.end > q.start);
          if (!item.quiet.length) delete item.quiet;
        }
        if (list === 'music' && raw.rest !== undefined && !(typeof raw.rest === 'string' && json.music.some((x) => x.id === raw.rest && x.rest === undefined))) bad(name, '"rest" must name the beginning of the song, e.g. "m1"');
        if (list === 'music' && raw.nudge !== undefined && !(typeof raw.nudge === 'number' && Math.abs(raw.nudge) <= 0.1)) bad(name, '"nudge" must be a part of a frame, in seconds');
        if (raw.duck !== undefined && !(raw.duck >= 0 && raw.duck <= 40)) bad(name, '"duck" must be a number of dB from 0 to 40');
        if (list === 'clips') {
          if (raw.path !== undefined) try { readPath(raw.path); } catch (e) { bad(name, e.message); }
          if (raw.lead !== undefined && !(typeof raw.lead === 'number' && raw.lead && raw.lead >= LEADS[0] && raw.lead <= LEADS[1])) bad(name, `"lead" must be a number of seconds from ${LEADS.join(' to ')}`);
          if (raw.hear !== undefined && !(typeof raw.hear === 'string' && readHear(raw.hear) && sources[readHear(raw.hear).src]?.audio)) bad(name, '"hear" must name a recording with sound and by how many seconds more it counts, e.g. "telefon@-3.42"');
          if (raw.fade !== undefined && !isFade(raw.fade)) bad(name, '"fade" must be a number of seconds from 0 to 10');
          if (raw.via !== undefined && !isStyle(state, raw.via)) bad(name, `"via": ${noStyle(state, raw.via)}`);
        } else if (list === 'overs') {
          for (const k of ['pos', 'size', 'opacity', 'fade', 'key', 'round', 'border', 'shadow', 'blend']) if (raw[k] !== undefined) try { item[k] = OVER[k](String(raw[k])); } catch (e) { bad(name, e.message); }
          for (const [k, key] of Object.entries(WAYS)) if (raw[key] !== undefined) try { item[key] = OVER[k](String(raw[key])); } catch (e) { bad(name, e.message.replace(k, `"${key}"`)); }
        } else if (raw.hit !== undefined && !(typeof raw.hit === 'number' && raw.hit >= 0 && sources[raw.src].audio)) bad(name, '"hit" must be the seconds from its beginning to its loudest moment');
        if (list === 'music' && raw.hit !== undefined) item.hit = toFrames(raw.hit, fps);
        if (list === 'music') for (const k of ['fade', 'fadein']) if (raw[k] !== undefined && !(raw[k] >= 0)) bad(name, `"${k}" must be a number of seconds`);
        if (list !== 'music') for (const [k, read] of Object.entries({ ...TONE, ...SHAPE })) if (raw[k] !== undefined) try { item[k] = read(String(raw[k])); } catch (e) { bad(name, e.message); }
        if (list !== 'music' && raw.steady !== undefined) {
          try { item.steady = readSteady(raw.steady); } catch (e) { bad(name, e.message); }
          if (sources[raw.src].kind === 'image' && !item.steady.at) bad(name, 'a photo does not tremble, take "steady" out');
        }
        if (list !== 'music' && raw.flicker !== undefined && !(raw.flicker === true ? sources[raw.src].kind !== 'image' : raw.flicker >= 0.5 && raw.flicker <= 2)) bad(name, '"flicker" must be true, or how much brighter a moment that stands still is made');
        if (list !== 'music' && raw.areas !== undefined) { item.areas = areasIn(raw.areas, name); if (!item.areas) delete item.areas; }
        if (list !== 'music' && sources[raw.src].kind === 'audio') bad(name, `"${raw.src}" has no picture`);
        if (item.speed && sources[raw.src].kind === 'image') bad(name, 'a photo has no speed');
        if (list === 'music' && sources[raw.src].audio === false) bad(name, `"${raw.src}" has no sound`);
      }
      if (raw.key !== undefined && !isMeasured(String(item.key))) bad(name, '"key" must be the colour of the wall and how much of it goes, such as "#2f9a4a:40"');
      if (raw.part !== undefined) try { item.part = FRAMING.part(String(raw.part)); } catch (e) { bad(name, e.message); }
      if (raw.fit !== undefined && !FITS.includes(raw.fit)) bad(name, `fit must be ${FITS.join(', ')}`);
      for (const [k, lo, hi, or] of [['zoom', 1, 5, ''], ['x', -1, 1, ', or a percentage such as 60%'], ['y', -1, 1, ', or a percentage such as 60%']]) {
        if (raw[k] === undefined || (typeof raw[k] === 'number' && raw[k] >= lo && raw[k] <= hi)) continue;
        try { item[k] = FRAMING[k](typeof raw[k] === 'string' ? raw[k] : ''); } catch { bad(name, `${k} must be between ${lo} and ${hi}${or}; two with .. between them move the view`); }
      }
      state[list].push(item);
      state.seq[list[0]] = Math.max(state.seq[list[0]], Number(raw.id.slice(1)));
    }
    state.seq[list[0]] = Math.max(state.seq[list[0]], json.seq?.[list[0]] || 0);
  }
  return state;
}

// ---- what sits on the timeline: texts, pictures and music

// Background music starts at 0 and stays there; anything placed later belongs to the picture.
// The rest of a song that was made as long as the video goes where its beginning goes.
const rides = (m) => !m.rest && (m.at > 0 || m.hit !== undefined);
// A small sound belongs to the moment at which it is loudest, "hit" frames after it begins. If that is too early in the video, its
// head is left out.
const momentOf = (m) => m.at + (m.hit ?? 0);
function moveTo(m, f) {
  // Its whole head is in + hit; it comes back when there is room for it again.
  if (m.hit !== undefined) { const head = m.in + m.hit; m.hit = Math.min(head, f); m.in = head - m.hit; }
  m.at = Math.max(0, f - (m.hit ?? 0));
}
// So does a logo that is there from the first to the last moment.
const stays = (o) => o.start === 0 && o.end === Infinity;
// And so do the parts of a piece of music that were made softer or louder: they are about what is seen there.
// A note, one frame long, stays with the moment it is about.
const quiets = (s) => [...[...s.overs, ...s.music].flatMap((x) => x.quiet ?? []), ...(s.notes ?? [])];
const laid = (s) => [...s.overs.filter((o) => !stays(o)), ...s.texts, ...quiets(s)];

function shiftForInsert(s, at, n) {
  for (const t of laid(s)) if (t.start >= at) { t.start += n; t.end += n; }
  for (const m of s.music) if (rides(m) && momentOf(m) >= at) moveTo(m, momentOf(m) + n);
}

function removeFromOverlays(s, ranges) {
  const map = (x) => x - ranges.reduce((n, [a, b]) => n + Math.max(0, Math.min(x, b) - a), 0);
  const gone = (a, b) => ranges.some(([p, q]) => a >= p && b <= q);
  for (const list of ['overs', 'texts']) s[list] = s[list].filter((t) => !gone(t.start, t.end));
  for (const x of [...s.overs, ...s.music]) if (x.quiet) keepQuiet(x, x.quiet.filter((q) => !gone(q.start, q.end)));
  for (const t of laid(s)) { t.start = map(t.start); t.end = map(t.end); }
  s.music = s.music.filter((m) => !rides(m) || !(m.hit === undefined ? gone(m.at, m.at + len(m)) : gone(momentOf(m), momentOf(m) + 1)));
  for (const m of s.music) if (rides(m)) moveTo(m, map(momentOf(m)));
}

function keepQuiet(x, parts) {
  if (parts.length) x.quiet = parts.sort((a, b) => a.start - b.start); else delete x.quiet;
}
// Gives a part of a piece of music or an overlay a level of its own; what stood there before goes. Where that is its usual one
// nothing is noted.
function setQuiet(x, { a, b }, db) {
  const rest = (x.quiet ?? []).flatMap((q) => [{ ...q, end: Math.min(q.end, a) }, { ...q, start: Math.max(q.start, b) }].filter((r) => r.end > r.start));
  keepQuiet(x, db === (x.vol ?? 0) ? rest : [...rest, { start: a, end: b, db }]);
}
// Its levels from frame a to frame b of the timeline, [{ a, b, db }].
export function levelsIn(x, a, b) {
  const own = x.vol ?? 0;
  const out = [];
  for (const q of (x.quiet ?? []).filter((r) => r.start < b && r.end > a)) {
    if (q.start > a) out.push({ a, b: q.start, db: own });
    out.push({ a: Math.max(a, q.start), b: Math.min(b, q.end), db: q.db });
    a = q.end;
  }
  if (a < b) out.push({ a, b, db: own });
  return out;
}

function mergeRanges(ranges) {
  const out = [];
  for (const [a, b] of [...ranges].sort((p, q) => p[0] - q[0])) {
    if (out.length && a <= out.at(-1)[1]) out.at(-1)[1] = Math.max(out.at(-1)[1], b);
    else out.push([a, b]);
  }
  return out;
}

const newId = (s, kind) => `${kind}${++s.seq[kind]}`;
// A fade leads into the first part of a clip; what is split off behind it comes in plainly.
const later = ({ fade, via, lead, ...clip }) => clip;
// Whether anything can be heard of it: by itself, or from the recording that its sound comes from.
const hasSound = (ctx, x) => source(ctx, readHear(x.hear)?.src ?? x.src).audio;

// The framing of parts of a clip, given by the frames where they begin and end in it: a view that
// moves goes on where it was.
function framer(s, clip, ctx) {
  // One that goes its own way goes by the seconds of its source, so nothing changes.
  if (!moves(clip) || clip.path) return () => ({});
  const { lead, tail } = handles(s)(clip);
  const n = lead + len(clip) + tail;
  const whole = len(clip);
  return (from, to) => (from || to < whole ? during(sizeOf(s, clip, ctx), { ...clip, fit: fitOf(clip, s.canvas) }, from ? (lead + from) / n : 0, to < whole ? (lead + to) / n : 1) : {});
}
const sizeOf = (s, clip, ctx) => { const { w, h } = shapedSize(developedSize(source(ctx, clip.src), s.photos[clip.src]), clip); const box = boxOf(clip, s.canvas); return { sw: w, sh: h, W: box.w, H: box.h }; };
// Clips as they are measured: with the settings of the photo that they show, and the frame that takes in a part of them.
export const asShown = (s, clips) => clips.map((c) => ({
  ...c, ...(s.photos[c.src] ? { photo: s.photos[c.src] } : {}), ...(s.canvas && !c.pos ? { view: viewOf(c, s.canvas) } : {}),
}));
const viewOf = (c, canvas) => { const { w: W, h: H } = boxOf(c, canvas); return { W, H, fit: fitOf(c, canvas) }; };
// Writes a framing down, without what is normal.
function frame(clip, set) {
  Object.assign(clip, set);
  for (const k of ['x', 'y', 'zoom']) if (isNormal(k, clip[k])) delete clip[k];
  for (const k of [...SHAPES, 'part']) if (!clip[k]) delete clip[k];
  return clip;
}

function removeRanges(s, rawRanges, touched, ctx) {
  const ranges = mergeRanges(rawRanges);
  const starts = clipStarts(s);
  const framings = s.clips.map((c) => framer(s, c, ctx));
  s.clips = s.clips.flatMap((clip, i) => {
    let pieces = [[starts[i], starts[i] + len(clip)]];
    for (const [a, b] of ranges) {
      pieces = pieces.flatMap(([p, q]) => (b <= p || a >= q ? [[p, q]] : [[p, a], [b, q]].filter(([x, y]) => y > x)));
    }
    return pieces.map(([p, q], k) => {
      const [from, to] = [p - starts[i], q - starts[i]];
      const piece = frame({ ...(k ? later(clip) : clip), id: k ? newId(s, 'c') : clip.id, in: clip.in + from, out: clip.in + to }, framings[i](from, to));
      if (len(piece) !== len(clip)) touched.add(piece.id);
      return piece;
    });
  });
  removeFromOverlays(s, ranges);
}

// ---- operations

const LISTS = { c: 'clips', o: 'overs', t: 'texts', m: 'music' };

// Every kind has its own operations; who takes one for another is told which.
const KINDS = { c: ['a clip', 'trim', 'rm'], o: ['an overlay', 'setover', 'rmover'], t: ['a text', 'settext', 'rmtext'], m: ['music', 'setmusic', 'rmmusic'] };

function find(s, id, kind = 'c') {
  const list = LISTS[kind];
  const name = NAMES[list];
  const found = s[list].find((x) => x.id === id);
  if (found) return found;
  if (id[0] !== kind && s[LISTS[id[0]]]?.some((x) => x.id === id)) {
    const [what, change, remove] = KINDS[id[0]];
    fail(`${id} is ${what}, not ${KINDS[kind][0]}; change it with "${change} ${id} ...", take it away with "${remove} ${id}"`);
  }
  return fail(`no ${name} "${id}" (${kind === 'm' ? 'music' : `${name}s`}: ${s[list].map((x) => x.id).join(' ') || 'none'})`);
}
// "c2..c5" stands for everything from c2 to c5 as the timeline shows them.
export function findAll(s, ids, kind) {
  const found = ids.flatMap((id) => {
    const range = /^([ctmo]\d+)(?:\.{2,3}|-)([ctmo]\d+)$/.exec(id);
    const of = kind ?? (/^[mo]/.test(id) ? id[0] : 'c');
    if (!range) return [find(s, id, of)];
    const list = s[LISTS[of]];
    const [a, b] = range.slice(1).map((x) => list.indexOf(find(s, x, of))).sort((p, q) => p - q);
    return list.slice(a, b + 1);
  });
  return [...new Set(found)];
}
// Everything, if that is said, and whatever else is named.
function named(s, ids, kind, all) {
  const others = findAll(s, ids.filter((id) => id !== 'all'), kind);
  return ids.includes('all') ? [...new Set([...all, ...others])] : others;
}
const everyClip = (ids) => (ids.includes('all') ? ['all clips', ...ids.filter((id) => id !== 'all')].join(' and ') : ids.join(' '));
const span = (a, b, fps) => `${fmt(a, fps)}-${b === Infinity ? 'end' : fmt(b, fps)}`;
// The part of its source a clip shows.
const partOf = (c, fps) => span(c.in * speedOf(c), c.out * speedOf(c), fps);

// Frames a to b of a source with "end" frames, as in and out of a clip that plays them at a speed.
function atSpeed({ a, b }, speed, end) {
  const out = Math.max(1, Math.min(Math.round(b / speed), Math.floor(end / speed + NEAR)));
  return { in: Math.min(Math.round(a / speed), out - 1), out };
}

// Whole frames at another speed, or of another length, are seldom exactly what was asked for. So that is
// noted in seconds of the source, and an edge no one has moved since is back in its place when the
// speed or the frame rate changes again.
function setEdges(clip, { a, b }, speed, end, fps) {
  Object.assign(clip, atSpeed({ a, b }, speed, end), { speed });
  delete clip.asked;
  if (speed === 1) delete clip.speed;
  if (Math.abs(clip.in * speed - a) > NEAR || Math.abs(clip.out * speed - b) > NEAR) clip.asked = { in: toSec(a, fps), out: toSec(b, fps) };
  return clip;
}
// Seconds are written down with four decimals; what lies so near to a whole frame is one.
const snap = (x) => (Math.abs(x - Math.round(x)) < 0.01 ? Math.round(x) : x);
// The same part of the source in frames of another length.
function reclock(clip, framesOf, from, to) {
  const { a, b } = meant(clip, framesOf(from), from);
  setEdges(clip, { a: snap((a * to) / from), b: snap((b * to) / from) }, speedOf(clip), framesOf(to), to);
}
// The part of its source a clip is meant to show, in frames.
export function meant(clip, end, fps) {
  const speed = speedOf(clip);
  const asked = clip.asked && { a: snap(clip.asked.in * fps), b: snap(clip.asked.out * fps) };
  const made = asked && atSpeed(asked, speed, end);
  // What lies in the middle between two frames may have been rounded either way.
  const holds = (edge, again, wanted) => again === edge || Math.abs(edge - wanted / speed) < 0.51;
  return {
    a: made && holds(clip.in, made.in, asked.a) ? asked.a : clip.in * speed,
    b: made && holds(clip.out, made.out, asked.b) ? asked.b : clip.out * speed,
  };
}

function source(ctx, id) {
  return ctx.source(id) || fail(`no source "${id}" (sources: ${ctx.sourceIds.join(', ') || 'none; add one with: kurgu ingest <file>'})`);
}

function placeIndex(s, at) {
  if (at.where === 'start') return 0;
  if (at.where === 'end') return s.clips.length;
  const i = s.clips.indexOf(find(s, at.clip));
  return at.where === 'before' ? i : i + 1;
}

const APPLY = {
  add(s, op, { ctx, fps, touched }) {
    const src = source(ctx, op.src);
    const { speed = 1 } = op.set;
    if (src.kind === 'audio') fail(`"${op.src}" has no picture; lay it under the timeline with: music ${op.src}`);
    if (src.kind === 'image' && speed !== 1) fail(`${op.src} is a photo, which has no speed; how long it shows is the range, e.g. add ${op.src} 0-3`);
    const end = src.frames(fps);
    let ranges;
    let note = '';
    if (op.saying) {
      const words = ctx.wordsIn(op.src) ?? fail(src.audio ? `the words of ${op.src} are not written down; kurgu listen ${op.src} does that` : `${op.src} has no sound, so nothing is said in it`);
      const within = op.ranges.map((r) => fitRange(parseRange(r, { fps, end }), end, op.src, fps));
      const { spans, told } = saidIn(words, op.saying, { fps, second: fps, within, end, where: `in ${op.src}`, more: `kurgu words ${op.src}`, first: true });
      ranges = spans.map(({ a, b }) => ({ a: Math.min(a, end - 1), b: Math.min(b, end) }));
      note = `: ${told}`;
    } else if (op.nonsilent) {
      const { range, ...rest } = op.nonsilent;
      const lim = range ? fitRange(parseRange(range, { fps, end }), end, op.src, fps) : { a: 0, b: end };
      ranges = ctx.nonsilent(op.src, { ...rest, a: lim.a, b: lim.b, fps }).map(([a, b]) => ({ a, b }));
      if (!ranges.length) fail(`${op.src} is silent there; nothing to add`);
      const kept = ranges.reduce((n, r) => n + r.b - r.a, 0);
      note = `: ${ranges.length} clips, ${fmt(kept, fps)}s kept, ${fmt(lim.b - lim.a - kept, fps)}s of silence dropped${speed === 1 ? '' : `; at ${speed}x they last ${fmt(kept / speed, fps)}s`}`;
    } else {
      ranges = op.ranges.length ? op.ranges.map((r) => fitRange(parseRange(r, { fps, end }), end, op.src, fps)) : [{ a: 0, b: end }];
      if (ranges.some((r) => r.clamped)) note = ` (${op.src} ends at ${fmt(end, fps)})`;
    }
    const index = placeIndex(s, op.place);
    const at = index < s.clips.length ? clipStarts(s)[index] : duration(s);
    const set = Object.fromEntries(Object.entries(op.set).filter(([k, v]) => v && !isNormal(k, v)));
    const added = ranges.map((r) => ({ ...setEdges({ id: newId(s, 'c'), src: op.src }, r, speed, end, fps), ...set }));
    if (index < s.clips.length) shiftForInsert(s, at, added.reduce((n, c) => n + len(c), 0));
    s.clips.splice(index, 0, ...added);
    for (const c of added) touched.add(c.id);
    const ids = added.length > 1 ? `${added[0].id}..${added.at(-1).id}` : added[0].id;
    return `added ${ids} from ${op.src} at ${fmt(at, fps)}${note}${oddities(s, added, ctx)}`;
  },
  rm(s, op, { ctx, touched }) {
    const starts = clipStarts(s);
    const gone = findAll(s, op.ids, 'c');
    removeRanges(s, gone.map((c) => { const at = starts[s.clips.indexOf(c)]; return [at, at + len(c)]; }), touched, ctx);
    return `removed ${gone.map((c) => c.id).join(' ')}`;
  },
  trim(s, op, { ctx, fps, touched }) {
    const clips = findAll(s, op.ids, 'c');
    if (clips.length > 1 && [op.in, op.out].some((e) => e?.how === '=')) fail('in= and out= set one clip; for several use in+= in-= out+= out-=');
    const total = duration(s);
    const was = partOf(clips[0], fps);
    for (const c of clips) trimClip(s, c, op, { ctx, fps, name: clips.length > 1 ? `${c.id}: ` : '' });
    for (const c of clips) touched.add(c.id);
    if (clips.length > 1) return `trimmed ${op.ids.join(' ')}: the timeline ${fmt(total, fps)}s -> ${fmt(duration(s), fps)}s`;
    return `trimmed ${clips[0].id} ${was} -> ${partOf(clips[0], fps)}`;
  },
  split(s, op, { ctx, fps, touched }) {
    const made = [];
    const already = [];
    for (const t of op.times.map((x) => parseTime(x, fps)).sort((p, q) => p - q)) {
      if (t >= duration(s)) fail(`the timeline is ${fmt(duration(s), fps)}s long; cannot split at ${fmt(t, fps)}`);
      const { index, clip, offset } = clipAt(s, t);
      if (!offset) { already.push(fmt(t, fps)); continue; }
      const framing = framer(s, clip, ctx);
      const right = frame({ ...later(clip), id: newId(s, 'c'), in: clip.in + offset }, framing(offset, len(clip)));
      frame(clip, framing(0, offset));
      clip.out = right.in;
      s.clips.splice(index + 1, 0, right);
      touched.add(clip.id).add(right.id);
      made.push(`${clip.id}|${right.id} at ${fmt(t, fps)}`);
    }
    return [made.length ? `split ${made.join(', ')}` : '', already.length ? `already a cut at ${already.join(', ')}` : ''].filter(Boolean).join('; ');
  },
  cut(s, op, { ctx, fps, touched }) {
    const end = duration(s);
    if (!end) fail('the timeline is empty');
    const parts = op.ranges.map((r) => fitRange(parseRange(r, { fps, end }), end, 'the timeline', fps));
    if (op.saying) {
      const { spans, told } = saidIn(ctx.said(s), op.saying, { fps, second: 1, within: parts, end, where: 'on the timeline', more: 'kurgu words' });
      const gone = spans.map(({ a, b }) => [a, Math.min(b, end)]);
      removeRanges(s, gone, touched, ctx);
      return `cut ${gone.map(([a, b]) => span(a, b, fps)).join(' ')}, ${told}: ${fmt(end, fps)}s -> ${fmt(duration(s), fps)}s`;
    }
    const ranges = parts.map(({ a, b }) => [a, b]);
    removeRanges(s, ranges, touched, ctx);
    return `cut ${ranges.map(([a, b]) => span(a, b, fps)).join(' ')}: ${fmt(end, fps)}s -> ${fmt(duration(s), fps)}s`;
  },
  replace(s, op, { ctx, fps, touched }) {
    const clip = find(s, op.id);
    const src = source(ctx, op.src);
    const { speed = 1, ...set } = op.set;
    if (src.kind === 'audio') fail(`"${op.src}" has no picture; lay it under the timeline with: music ${op.src}`);
    if (src.kind === 'image' && speed !== 1) fail(`${op.src} is a photo, which has no speed`);
    const [end, was, n] = [src.frames(fps), `${clip.src} ${partOf(clip, fps)}`, len(clip)];
    const wanted = op.from ? parseTime(op.from, fps) : 0;
    const need = Math.min(end, Math.round(n * speed));
    if (n > Math.floor(end / speed + NEAR)) fail(`${op.src} is ${fmt(end, fps)}s long and ${clip.id} shows ${fmt(Math.round(n * speed), fps)}s; trim ${clip.id} first${src.kind === 'image' || end / n < SPEEDS[0] ? '' : `, or play it slower, speed=${(Math.floor((100 * end) / n) / 100).toFixed(2)}`}`);
    if (wanted >= end) fail(`${op.src} ends at ${fmt(end, fps)}`);
    const from = Math.min(wanted, end - need);
    // What was set for the other recording would be wrong for this one; how loud it is belongs to the place.
    const gone = inWords(clip);
    const own = [...Object.keys(TONE), 'speed', 'fit', 'x', 'y', 'zoom', 'part', 'path', ...SHAPES, 'steady', 'flicker', 'areas', 'hear', 'denoise', 'voice', 'level', ...SOUNDING].filter((k) => clip[k] !== undefined);
    for (const k of own) delete clip[k];
    delete clip.asked;
    clip.src = op.src;
    sameLength(clip, { a: from, b: from + n * speed }, speed, end, fps);
    Object.assign(clip, Object.fromEntries(Object.entries(set).filter(([k, v]) => v && !isNormal(k, v))));
    touched.add(clip.id);
    const lost = own.map((k) => (k === 'areas' ? 'its areas' : gone[k] === true ? k : `${k}=${gone[k]}`)).join(' ');
    return `${clip.id} shows ${op.src} ${partOf(clip, fps)} instead of ${was}${from < wanted ? `; from ${fmt(from, fps)} on, as ${op.src} ends at ${fmt(end, fps)}` : ''}${lost ? `; ${lost} belonged to that picture and went with it` : ''}${oddities(s, [clip], ctx)}`;
  },
  same(s, op, { ctx, touched }) {
    const kind = 'ot'.includes(op.as[0]) ? op.as[0] : 'c';
    const other = find(s, op.as, kind);
    const items = named(s, op.ids, kind, s[LISTS[kind]]).filter((x) => x !== other);
    if (!items.length) fail(`${other.id} cannot be made like itself`);
    const all = likes()[kind];
    const groups = kind === 't' ? ['look'] : op.only ?? Object.keys(all);
    const keys = groups.flatMap((g) => all[g]);
    const own = inWords(other);
    const less = [];
    for (const c of items) {
      const before = { ...c };
      for (const k of keys) if (other[k] === undefined) delete c[k]; else c[k] = structuredClone(other[k]);
      if (kind === 't') { if (other.bar) for (const k of ['fade', 'count']) delete c[k]; continue; }
      if (kind === 'o' && groups.includes('frame') && !c.pos) {
        // Without a place it would count as something that covers all below it.
        if (c.end === Infinity) { Object.assign(c, { pos: before.pos, size: before.size }); less.push(`${c.id} stays small, as it has no end`); } else if (source(ctx, c.src).alpha && !c.part) Object.assign(c, { pos: 'center', size: 100 });
        if (c.size === undefined) delete c.size;
        if (c.pos) for (const k of Object.keys(FRAMING)) delete c[k];
        else if (c.key && fitOf(c, s.canvas) !== 'cover') delete c.fit;
      }
      if (c.path && groups.includes('frame')) { delete c.path; less.push(`${c.id} has no way of its own any more (punch, follow)`); }
      // At its edges effects would bring out colours that were never meant to be seen, and a rim goes around whole pictures.
      if (seeThrough(c, ctx)) for (const k of [...EFFECTS, 'round', 'border', 'shadow']) if (c[k] !== undefined) { delete c[k]; less.push(`${c.id} without ${k}`); }
      if (source(ctx, c.src).kind === 'image') for (const k of ['flicker']) delete c[k];
      touched.add(c.id);
    }
    let told = '';
    if (groups.includes('frame') && other.steady) {
      const films = items.filter((c) => source(ctx, c.src).kind !== 'image' && !(!c.key && seeThrough(c, ctx)));
      if (films.length) told = `; steady ${heldStill(s, films, ctx, other.steady.most)}`;
    } else if (groups.includes('frame')) for (const c of items) if (c.steady && !c.steady.at) delete c.steady;
    if (kind !== 't') stillToo(s, ctx, touched);
    const list = keys.filter((k) => own[k] !== undefined && k !== 'steady').map((k) => (own[k] === true ? k : `${({ enter: 'in', leave: 'out' })[k] ?? k}=${own[k]}`)).join(' ');
    return `${items.map((c) => c.id).join(' ')} same as ${other.id}${op.only ? ` in ${op.only.join(' and ')}` : ''}: ${list || 'nothing set'}${less.length ? `; ${less.join(', ')}` : ''}${told}`;
  },
  note(s, op, { fps }) {
    const clip = /^c/.test(op.at) && find(s, op.at);
    const start = clip ? clipStarts(s)[s.clips.indexOf(clip)] : parseTime(op.at, fps);
    if (start > duration(s) || !s.clips.length) fail(s.clips.length ? `the timeline is ${fmt(duration(s), fps)}s long; there is nothing at ${fmt(start, fps)}` : 'the timeline is empty; a note is about a moment of it');
    const id = `n${Math.max(0, ...(s.notes ?? []).map((n) => Number(n.id.slice(1)))) + 1}`;
    s.notes = [...(s.notes ?? []), { id, start, end: start + 1, text: op.text }].sort((x, y) => x.start - y.start);
    return `noted ${id} at ${fmt(start, fps)}: "${brief(op.text)}"`;
  },
  rmnote(s, op) {
    const notes = s.notes ?? [];
    if (!op.ids.includes('all')) for (const id of op.ids) if (!notes.some((n) => n.id === id)) fail(`no note "${id}" (notes: ${notes.map((n) => n.id).join(' ') || 'none'})`);
    const gone = op.ids.includes('all') ? notes : notes.filter((n) => op.ids.includes(n.id));
    s.notes = notes.filter((n) => !gone.includes(n));
    if (!s.notes.length) delete s.notes;
    return gone.length ? `took off ${gone.map((n) => n.id).join(' ')}` : 'there are no notes';
  },
  move(s, op, { touched }) {
    const moved = findAll(s, op.ids, 'c');
    const target = op.place.clip && find(s, op.place.clip);
    if (moved.includes(target)) fail(`cannot place ${op.place.clip} next to itself`);
    const anchor = (at) => { const hit = clipAt(s, at); return hit && { clip: hit.clip, offset: hit.offset }; };
    const riders = [
      ...laid(s).map((t) => ({ hit: anchor(t.start), set: (at) => { t.end += at - t.start; t.start = at; } })),
      ...s.music.filter(rides).map((m) => ({ hit: anchor(momentOf(m)), set: (at) => moveTo(m, at) })),
    ].filter((r) => r.hit);
    const rest = s.clips.filter((c) => !moved.includes(c));
    const i = op.place.where === 'start' ? 0 : op.place.where === 'end' ? rest.length : rest.indexOf(target) + (op.place.where === 'after');
    rest.splice(i, 0, ...moved);
    s.clips = rest;
    const starts = clipStarts(s);
    for (const r of riders) r.set(starts[s.clips.indexOf(r.hit.clip)] + r.hit.offset);
    for (const c of moved) touched.add(c.id);
    return `moved ${moved.map((c) => c.id).join(' ')}; order is now ${s.clips.length > 24 ? `${s.clips.length} clips` : s.clips.map((c) => c.id).join(' ')}`;
  },
  card(s, op, about) {
    const src = about.ctx.made({ how: 'card', ...op.card }, op.long);
    const told = APPLY.add(s, { src, ranges: [`0-${op.long}`], place: op.place, set: {} }, about);
    return `${told.replace(/^added (\S+) from \S+/, `$1 is plain ${op.card.colour}${op.card.to ? ` to ${op.card.to}` : ''} for ${op.long.toFixed(2)}s,`)}`;
  },
  speed(s, op, about) {
    const { ctx, fps, touched } = about;
    const { ids, times, smooth } = op;
    const isPhoto = (c) => source(ctx, c.src).kind === 'image';
    const clips = named(s, ids, 'c', s.clips.filter((c) => !isPhoto(c)));
    const photo = clips.find(isPhoto);
    if (photo) fail(`${photo.id} shows a photo, which has no speed; to show it longer or shorter: trim ${photo.id} out=<t>`);
    if (!clips.length) fail('there is no clip whose speed could change');
    const [total, was] = [duration(s), len(clips[0])];
    // One with pictures drawn in between is footage of its own; its speed is that of what was filmed.
    const drawn = (c) => { const { made } = source(ctx, c.src); return made?.smooth && new Set(made.speeds).size === 1 ? made.speeds[0] : 0; };
    const wanted = (c) => (times ? tidy(speedOf(c) * (drawn(c) || 1) * times, 3) : op.speed);
    const beyond = clips.find((c) => wanted(c) < SPEEDS[0] || wanted(c) > SPEEDS[1]);
    if (beyond) fail(`${beyond.id} would play at ${wanted(beyond)}x; the speed must be between ${SPEEDS.join(' and ')}`);
    const fast = smooth && clips.find((c) => wanted(c) >= 1);
    if (fast) fail(`smooth draws pictures in between for what is slower than it was filmed; ${wanted(fast)}x needs none`);
    const enough = [];
    const speeds = new Map(clips.map((c) => [c, wanted(c)]));
    for (const c of clips) {
      const speed = speeds.get(c);
      if (drawn(c)) APPLY.ramp(s, { id: c.id, off: true }, about);
      play(s, c, 1, source(ctx, c.src).frames(fps));
      if (smooth && source(ctx, c.src).fps * speed < 0.98 * fps) APPLY.ramp(s, { id: c.id, speeds: [speed, speed], smooth }, about);
      else { play(s, c, speed, source(ctx, c.src).frames(fps)); if (smooth) enough.push(c.id); }
      touched.add(c.id);
    }
    const told = clips.length > 1 ? `${ids.includes('all') ? 'all clips' : ids.join(' ')} play ${times ? `${times} times as fast as before` : `at ${op.speed}x`}: the timeline ${fmt(total, fps)}s -> ${fmt(duration(s), fps)}s`
      : `${clips[0].id} plays at ${speeds.get(clips[0])}x: ${fmt(was, fps)}s -> ${fmt(len(clips[0]), fps)}s`;
    return told + (smooth && enough.length < clips.length ? DRAWN : '') + (enough.length ? `; ${enough.join(' ')}: the camera took enough pictures, none had to be drawn` : '') + heldAgain(s, clips, ctx, touched) + oddities(s, clips, ctx);
  },
  reverse(s, op, { ctx, fps, touched }) {
    const isPhoto = (c) => source(ctx, c.src).kind === 'image';
    const items = [...new Set(op.ids.flatMap((id) => named(s, [id], id[0] === 'o' ? 'o' : 'c', s.clips.filter((c) => !isPhoto(c)))))];
    if (!items.length) fail('there is no clip with a video');
    const photo = items.find(isPhoto);
    if (photo) fail(`${photo.id} shows a photo, which looks the same backwards`);
    for (const c of items) solidOnly(c, ctx);
    const told = items.map((c) => {
      const { made, ...src } = source(ctx, c.src);
      const [speed, end] = [speedOf(c), src.frames(fps)];
      const clip = c.out !== undefined;
      const { a, b } = clip ? meant(c, end, fps) : { a: c.in, b: Math.min(end, c.in + Math.min(c.end, duration(s)) - c.start) };
      if (b - a > LONGEST * fps) fail(`${c.id} shows ${fmt(b - a, fps)}s; backwards ${LONGEST}s at a time are possible, so split it first`);
      const again = made?.how === 'back'; // then forwards is where it came from
      let [to, from, id] = again ? [Math.round(made.to * fps), 0, made.of] : [Math.min(end, Math.ceil(b) + SPARE * fps), Math.max(0, Math.floor(a) - SPARE * fps)];
      if (!again) {
        id = ctx.made({ of: c.src, how: 'back', from: tidy(from / fps, 6), to: tidy(to / fps, 6) }, [a / fps, b / fps]);
        [from, to] = ['from', 'to'].map((k) => Math.round(source(ctx, id).made[k] * fps));
      }
      const all = source(ctx, id).frames(fps);
      if (c.areas) c.areas = c.areas.map((x) => (x.path ? { ...x, path: rideAlong(x.path, (t) => to / fps - t - 1 / fps, [0, (all - 1) / fps]) } : x));
      if (c.path) c.path = rideKnots(c.path, (t) => to / fps - t - 1 / fps);
      const was = c.src;
      c.src = id;
      if (clip) sameLength(c, { a: to - b, b: to - a }, speed, all, fps); else c.in = Math.max(0, Math.round(to - b));
      touched.add(c.id);
      return again ? `${c.id} runs forwards again: ${id} ${span(to - b, to - a, fps)}` : `${c.id} runs backwards: ${was} ${span(a, b, fps)}`;
    });
    return told.join('; ') + heldAgain(s, items, ctx, touched);
  },
  ramp(s, op, about) {
    const { ctx, fps, touched } = about;
    let c;
    if (op.range) {
      const total = duration(s);
      if (!total) fail('the timeline is empty');
      const { a, b } = fitRange(parseRange(op.range, { fps, end: total }), total, 'the timeline', fps);
      const [p, q] = [clipAt(s, a), clipAt(s, b - 1)];
      if (p.clip !== q.clip) fail(`${op.range} lies over ${s.clips.slice(p.index, q.index + 1).map((x) => x.id).join(' and ')}; one ramp is for one clip, so give each its own`);
      solidOnly(p.clip, ctx);
      const times = [...(p.offset ? [`${a}f`] : []), ...(b < p.start + len(p.clip) ? [`${b}f`] : [])];
      if (times.length) APPLY.split(s, { times }, about);
      c = clipAt(s, a).clip;
    } else c = find(s, op.id);
    const { made, kind, ...src } = source(ctx, c.src);
    if (kind === 'image') fail(`${c.id} shows a photo, which has no speed; a photo that moves: fit ${c.id} zoom=1..1.15`);
    solidOnly(c, ctx);
    const before = made?.how === 'course' ? wayOf(made) : null;
    if (op.off && !before) fail(`${c.id} has no ramp`);
    const [speed, end, was] = [speedOf(c), src.frames(fps), len(c)];
    // Which second of what was filmed frame k of the clip shows.
    const filmed = (k) => { const t = ((c0.in + k) * speed) / fps; return before ? before.at(t) : t; };
    const c0 = { in: c.in, out: c.out };
    const of = before ? made.of : c.src;
    const whole = source(ctx, of).frames(fps);
    // Where its edges were not moved they are those it had: a frame of what runs fast is a long way in what was filmed.
    const edge = (k, s) => (c.speed === undefined && c0[k] === Math.round(before.when(s) * fps) ? s : filmed(k === 'in' ? 0 : was));
    const { a, b } = before ? { a: edge('in', made.from) * fps, b: edge('out', made.to) * fps } : meant(c, end, fps);
    const [from, to] = [Math.max(0, Math.round(a)), Math.min(whole, Math.max(Math.round(a) + 1, Math.round(b)))].map((k) => tidy(k / fps, 6));
    let [id, at] = [of, (t) => t];
    if (!op.off) {
      const want = { of, how: 'course', from, to, lead: tidy(Math.min(SPARE, from), 6), tail: tidy(Math.max(0, Math.min(SPARE, Math.floor((whole / fps - to) * fps + 1e-6) / fps)), 6), speeds: op.speeds, ...(op.smooth ? { smooth: largeEnough(source(ctx, of), s.canvas) } : {}) };
      const way = wayOf(want);
      if (op.smooth && way.when(to) - way.when(from) > SMOOTHEST) fail(`${c.id} would last ${(way.when(to) - way.when(from)).toFixed(0)}s; drawing pictures in between takes long, so ${SMOOTHEST}s at a time are possible: split it, or leave out smooth`);
      if (way.when(to) - way.when(from) > LONGEST) fail(`${c.id} would last ${(way.when(to) - way.when(from)).toFixed(0)}s; a ramp may last ${LONGEST}s, so take a shorter part, e.g. ramp <from-to> ${op.speeds.join(' ')}`);
      [id, at] = [ctx.made(want), way.when];
    }
    const all = source(ctx, id).frames(fps);
    const start = Math.min(all - 1, Math.round(at(from) * fps));
    const own = (t) => at(before ? before.at(t) : t);
    if (c.path) c.path = rideKnots(c.path, own);
    if (c.areas) {
      c.areas = c.areas.map((x) => (x.path ? { ...x, path: rideAlong(x.path, own, [0, (all - 1) / fps], true) } : x));
    }
    become(s, c, () => {
      Object.assign(c, { src: id, in: start, out: Math.max(start + 1, Math.min(all, Math.round(at(to) * fps))) });
      delete c.speed;
      delete c.asked;
    }, (k) => at(filmed(k)) * fps - start);
    touched.add(c.id);
    const least = Math.min(...(op.speeds ?? [1]));
    const shows = fps / (source(ctx, of).fps * least);
    return `${c.id} goes ${op.off ? 'as filmed again' : `at ${op.speeds.map((v) => `${v}x`).join(', ')}`}: ${fmt(was, fps)}s -> ${fmt(len(c), fps)}s${heldAgain(s, [c], ctx, touched)}`
      + (op.smooth ? DRAWN : shows >= 1.5 ? `; where it is slowest every picture shows ${tidy(shows, 1)} times, as the camera took no more` : '');
  },
  freeze(s, op, { ctx, fps, touched }) {
    const total = duration(s);
    if (!total) fail('the timeline is empty');
    const n = Math.max(1, parseTime(op.long, fps));
    const at = op.at === 'end' ? total : parseTime(op.at, fps);
    if (at > total) fail(`the timeline is ${fmt(total, fps)}s long; nothing can stand still at ${fmt(at, fps)}`);
    const last = at === total;
    const { index, clip, offset } = last ? { index: s.clips.length - 1, clip: s.clips.at(-1), offset: len(s.clips.at(-1)) } : clipAt(s, at);
    if (source(ctx, clip.src).kind === 'image') fail(`${clip.id} shows a photo, which stands still; to show it longer: trim ${clip.id} out+=${op.long}`);
    const k = last ? len(clip) - 1 : offset;
    const above = s.overs.findLast((o) => !o.pos && !o.opacity && o.start <= at && o.end > at);
    const speed = speedOf(clip);
    const second = tidy(((clip.in + k) * speed) / fps, 6);
    const id = ctx.made({ of: clip.src, how: 'still', at: second, ...(speed === 1 ? {} : { speed }) }, n / fps);

    const { fade, via, path, lead: _lead, hear, speed: _speed, asked, vol, mute, denoise, voice, level, eq, air, pitch, steady, flicker, areas, in: _in, out: _out, ...look } = clip;
    const { lead, tail } = handles(s)(clip);
    const u = (lead + k) / Math.max(1, lead + len(clip) + tail - 1);
    const photo = frame({
      ...look, id: newId(s, 'c'), src: id, in: 0, out: n, ...(areas ? { areas: areas.map((x) => standing(x, second)) } : {}), ...(offset || last || fade === undefined ? {} : { fade, ...(via ? { via } : {}) }),
    }, path ? lookAt(path, second) : moves(clip) ? during(sizeOf(s, clip, ctx), { ...clip, fit: fitOf(clip, s.canvas) }, u, u) : {});
    if (last) s.clips.push(photo);
    else if (!offset) {
      delete clip.fade;
      delete clip.via;
      s.clips.splice(index, 0, photo);
    } else {
      const framing = framer(s, clip, ctx);
      const right = frame({ ...later(clip), id: newId(s, 'c'), in: clip.in + offset }, framing(offset, len(clip)));
      frame(clip, framing(0, offset));
      clip.out = right.in;
      s.clips.splice(index + 1, 0, photo, right);
      touched.add(right.id);
    }
    touched.add(clip.id).add(photo.id);
    // What begins with the moment that stands still, or lies over it, stays with it.
    const carry = (f) => (f <= at ? f : f + n);
    for (const t of [...s.texts, ...quiets(s)]) { t.start = carry(t.start); t.end = carry(t.end); }
    for (const o of laid(s).filter((x) => x.id?.[0] === 'o')) { const long = o.end - o.start; o.start = carry(o.start); o.end = source(ctx, o.src).kind === 'image' ? carry(o.end) : o.start + long; }
    for (const m of s.music) if (rides(m)) moveTo(m, carry(momentOf(m)));
    stillToo(s, ctx, touched);
    const next = s.clips[s.clips.indexOf(photo) + 1];
    return `${clip.id} stands still at ${fmt(at, fps)} for ${fmt(n, fps)}s: ${photo.id} is the still picture${next && !last ? `, ${next.id} goes on` : ''}`
      + (above ? `; but ${above.id} hides it there and goes on moving, so nobody sees that; give ${above.id} another time (setover ${above.id} at=) or put ${above.src} on the timeline as a clip and freeze that` : '');
  },
  vol(s, op, about) {
    if (op.range) return volIn(s, op, about);
    const { touched } = about;
    for (const item of audible(s, op.ids, touched)) {
      // The sound of a picture over the clips is off at first; who sets its level wants to hear it.
      if (s.overs.includes(item)) delete item.mute;
      if (op.db === 0) delete item.vol;
      else item.vol = op.db;
    }
    return `level ${op.ids.join(' ')} ${op.db > 0 ? '+' : ''}${op.db} dB`;
  },
  lead(s, op, { ctx, fps, touched }) {
    const clips = named(s, op.ids, 'c', s.clips);
    const told = [];
    for (const c of clips) {
      const [i, before] = [s.clips.indexOf(c), s.clips[s.clips.indexOf(c) - 1]];
      delete c.lead;
      if (!op.seconds) { touched.add(c.id); continue; }
      const why = !i ? `${c.id} is the first clip; nothing is heard before it` : isContinuous(before, c) ? `${c.id} carries on where ${before.id} stops, so there is no cut in the sound`
        : [before, c].find((x) => !hasSound(ctx, x) || x.mute) ? `${[before, c].find((x) => !hasSound(ctx, x) || x.mute).id} is not heard` : '';
      if (why) { if (op.ids.includes(c.id)) fail(why); continue; }
      c.lead = op.seconds;
      touched.add(c.id);
      const n = leadOf(before, c, fps);
      const more = n < 0 ? Math.min(-n, Math.max(0, Math.floor(source(ctx, heardOf(before, fps).src).frames(fps) / speedOf(before)) - heardOf(before, fps).out)) : n;
      if (!more) { delete c.lead; fail(n < 0 || op.seconds < 0 ? `${before.id} ends with its recording; there is no more of its sound` : `${c.id} begins with its recording; there is no sound before that`); }
      if (n < 0 && more < -n) c.lead = -toSec(more, fps);
      const at = clipStarts(s)[i];
      const less = more < Math.round(Math.abs(op.seconds) * fps) ? ' (there is no more)' : '';
      told.push(n > 0 ? `${c.id} is heard from ${fmt(at - more, fps)} on, ${fmt(more, fps)}s before it is seen${less}, and ${before.id} until then`
        : `${before.id} is heard until ${fmt(at + more, fps)}, ${fmt(more, fps)}s into ${c.id}${less}, and ${c.id} from then on`);
    }
    if (!op.seconds) return `lead ${op.ids.join(' ')} off: the sound changes with the picture`;
    if (!told.length) fail('there is no cut between two clips that are heard');
    return told.slice(0, 6).join('; ') + (told.length > 6 ? `; and ${told.length - 6} more` : '');
  },
  eq(s, op, about) {
    const { items, ids } = withSound(s, op, about);
    for (const x of items) {
      const tones = op.off ? '' : tonesOf({ ...Object.fromEntries((x.eq ?? '').split(',').filter(Boolean).map((t) => [t.split('=')[0], Number(t.split('=')[1])])), ...op.set });
      if (tones) x.eq = readTones(tones); else delete x.eq;
    }
    return `eq of ${ids} ${items[0].eq?.replaceAll(',', ' ') ?? 'as recorded'}`;
  },
  air(s, op, about) {
    const { items, ids } = withSound(s, op, about);
    for (const x of items) if (op.air) x.air = op.air; else delete x.air;
    return op.air ? `${ids} sound${items.length > 1 ? '' : 's'} like ${{ phone: 'through a phone', radio: 'out of a radio', megaphone: 'through a megaphone', wall: 'from behind a wall', room: 'in a room', hall: 'in a hall', echo: 'with an echo' }[op.air.split(':')[0]]}${op.air.includes(':') ? `, ${op.air.split(':')[1]}%` : ''}` : `${ids} as recorded`;
  },
  pitch(s, op, about) {
    const { items, ids } = withSound(s, op, about);
    for (const x of items) if (op.by) x.pitch = op.by; else delete x.pitch;
    return op.by ? `${ids} ${Math.abs(op.by)} half steps ${op.by > 0 ? 'higher' : 'deeper'}` : `${ids} as high as recorded`;
  },
  pauses(s, op, { ctx, fps, touched }) {
    const clips = named(s, op.ids, 'c', s.clips);
    const total = duration(s);
    const keep = op.keep * fps;
    const { heard, silent } = soundsOn(s, clips, ctx);
    if (silent.length === clips.length) fail(`nothing is heard in ${clips.length > 3 ? 'these clips' : clips.map((c) => c.id).join(' ')}, so nothing is a pause`);
    // More of a pause stays behind what was said than before the next word: words end more softly than they begin.
    const edges = [0, ...heard.flat(), total];
    const out = edges.flatMap((t, i) => (i % 2 ? [] : [[t, edges[i + 1]]])).filter(([a, b]) => b - a > keep + PAUSE * fps).map(([a, b]) => [a ? Math.round(a + keep * (b === total ? 1 : 0.6)) : 0, b === total ? total : Math.round(b - keep * (a ? 0.4 : 1))]).filter(([a, b]) => b > a);
    const rest = silent.length ? `; ${silent.slice(0, 6).map((c) => c.id).join(' ')}${silent.length > 6 ? ' ...' : ''} ${silent.length > 1 ? 'are' : 'is'} silent from beginning to end and stay${silent.length > 1 ? '' : 's'} as long` : '';
    if (!out.length) return `no pause is longer than ${fmt(Math.round(keep + PAUSE * fps), fps)}s${rest}`;
    removeRanges(s, out, touched, ctx);
    return `${out.length} pause${out.length > 1 ? 's' : ''} shortened to ${tidy(op.keep, 2)}s: ${fmt(total, fps)}s -> ${fmt(duration(s), fps)}s${rest}`;
  },
  fillers(s, op, { ctx, fps, touched }) {
    const clips = named(s, op.ids, 'c', s.clips);
    const total = duration(s);
    const all = Map.groupBy(ctx.said(s), (w) => w.id);
    const known = clips.filter((c) => all.has(c.id));
    if (!known.length) fail(`it is not written down what is said in ${clips.length > 3 ? 'these clips' : clips.map((c) => c.id).join(' ')}: kurgu listen ${[...new Set(clips.map((c) => heardOf(c, fps).src))].slice(0, 3).join(' ')}`);
    const guessed = [...new Set(known.map((c) => heardOf(c, fps).src))].filter((id) => !ctx.isExact(id));
    if (guessed.length) fail(`when each word of ${guessed.join(', ')} is said is only guessed from its subtitles, so no single word can be cut out: kurgu listen ${guessed.join(' ')} --fresh`);
    const [out, told, wordless] = [[], [], []];
    const side = 0.12 * fps;
    for (const v of soundSpans(s).filter((x) => known.includes(x.clip))) {
      const words = all.get(v.c.id);
      // The most quiet moment between two frames of the timeline, as near as possible to the one that is wished for.
      const calm = (a, b, want) => v.at + ctx.calmest(v.c, v.in + Math.min(a, b) - v.at - 0.04 * fps, v.in + Math.max(a, b) - v.at + 0.04 * fps, v.in + want - v.at, fps) - v.in;
      for (const { from, to, what } of fillersIn(words, fps)) {
        const [w, last] = [words[from], words[to]];
        const [before, after] = [words[from - 1]?.b ?? v.at, words[to + 1]?.a ?? v.at + v.out - v.in];
        const a = words[from - 1] ? Math.round(calm(before, w.a, Math.min(w.a, before + side))) : v.at;
        const b = words[to + 1] ? Math.round(calm(last.b, after, Math.max(last.b, after - side))) : v.at + v.out - v.in;
        if (b <= a) continue;
        out.push([a, b]);
        told.push(`${what} at ${fmt(Math.round(w.a), fps)}`);
      }
      // What is written down leaves such sounds out more often than not. Something is heard there, and nobody wrote a word.
      const isGone = (a, b) => out.some(([p, q]) => p < b && q > a);
      for (const [a, b] of voiced(v, ctx, fps, 0, 0.1)) {
        let from = a;
        for (const [p, q] of [...words.map((w) => [w.a - 0.06 * fps, w.b + 0.06 * fps]).filter(([p, q]) => q > a && p < b), [b, b]]) {
          if (p - from >= 0.3 * fps && !isGone(from, p)) wordless.push([from, p]);
          from = Math.max(from, q);
        }
      }
    }
    // Told as the timeline is when the others are gone.
    const now = (f) => Math.round(f - out.reduce((n, [a, b]) => n + (b <= f ? b - a : 0), 0));
    const rest = wordless.length ? `; something is heard at ${wordless.slice(0, 8).map(([a, b]) => span(now(a), now(b), fps)).join(' ')}${wordless.length > 8 ? ' ...' : ''} that is not written down as a word: an "eee", a breath or a noise; what is one can go with cut` : '';
    if (!out.length) return `no "eee" and no word said twice is written down${rest}`;
    removeRanges(s, out, touched, ctx);
    return `took out ${out.length}: ${told.slice(0, 8).join(', ')}${told.length > 8 ? ' ...' : ''}; ${fmt(total, fps)}s -> ${fmt(duration(s), fps)}s${rest}`;
  },
  bleep(s, op, { ctx }) {
    const same = (x) => plainly(x).join(' ') === plainly(op.text).join(' ');
    const [others, was] = [(s.bleeps ?? []).filter((x) => !same(x)), (s.bleeps ?? []).some(same)];
    if (op.off) {
      if (!was) fail(`"${op.text}" is not covered${others.length ? ` (covered: ${others.map((x) => `"${x}"`).join(', ')})` : ''}`);
      if (others.length) s.bleeps = others; else delete s.bleeps;
      return `"${op.text}" is heard again`;
    }
    const at = ctx.saidAt(s, op.text);
    if (!at.length) fail(`"${op.text}" is not said on the timeline as the words are written; kurgu words <source> shows them`);
    s.bleeps = [...others, op.text];
    return `a tone covers "${op.text}" ${at.length === 1 ? 'once' : `${at.length} times`}: ${at.slice(0, 8).map(([a, b]) => span(a, b, s.canvas.fps)).join(' ')}${at.length > 8 ? ' ...' : ''}`;
  },
  denoise(s, op, about) {
    const { items, ids } = withSound(s, op, about);
    for (const x of items) if (op.db) x.denoise = op.db; else delete x.denoise;
    return op.db ? `noise of ${ids} ${op.db} dB down` : `noise of ${ids} as recorded`;
  },
  voice(s, op, about) {
    const { items, ids } = withSound(s, op, about);
    for (const x of items) if (op.by) x.voice = op.by; else delete x.voice;
    return op.by ? `voice of ${ids} clearer, ${op.by}%` : `voice of ${ids} as recorded`;
  },
  level(s, op, about) {
    const { items, ids } = withSound(s, op, about);
    for (const x of items) if (op.db) x.level = op.db; else delete x.level;
    return op.db ? `everybody who speaks in ${ids} equally loud, ${op.db} dB` : `voices of ${ids} as loud as recorded`;
  },
  flicker(s, op, { ctx, touched }) {
    const films = filmsOf(s, op, ctx, 'flickers');
    for (const c of films) touched.add(c.id);
    if (op.off) {
      for (const c of films) delete c.flicker;
      stillToo(s, ctx, touched);
      return `flicker ${op.ids.join(' ')} off: as filmed`;
    }
    const found = films.map((c) => ({ c, ...ctx.flicker(s, c) }));
    const some = found.filter(({ was }) => was >= FLICKERS);
    for (const { c, was } of found) if (was >= FLICKERS) c.flicker = true; else delete c.flicker;
    stillToo(s, ctx, touched);
    const by = (v) => `${tidy(v, 1)}%`;
    const calm = op.ids.includes('all') ? [] : found.filter(({ was }) => was < FLICKERS).map(({ c }) => c.id);
    return [
      ...some.map(({ c, was, is }) => `flicker ${c.id}: it went up and down by ${by(was)}, now by ${by(is)}`),
      ...(calm.length && some.length ? [`${calm.join(' ')} ${calm.length > 1 ? 'do' : 'does'} not flicker`] : []),
      ...(some.length ? [] : ['nothing flickers there, so nothing is changed; stripes that wander over the picture stay, too']),
    ].join('; ');
  },
  steady(s, op, { ctx, touched }) {
    const films = filmsOf(s, op, ctx, 'trembles');
    for (const c of films) touched.add(c.id);
    if (!op.off) { const told = `steady ${heldStill(s, films, ctx, op.most)}`; stillToo(s, ctx, touched); return told; }
    for (const c of films) delete c.steady;
    stillToo(s, ctx, touched);
    return `steady ${op.ids.join(' ')} off: as filmed`;
  },
  beat(s, op, { ctx, fps, touched }) {
    if (!s.clips.length) fail('the timeline is empty');
    const clips = named(s, op.ids, 'c', s.clips);
    const music = s.music.filter((m) => m.hit === undefined);
    if (!music.length) fail('there is no music whose beat the cuts could follow; lay it under the clips first: music <source>');
    const songs = music.map((m) => ({ m, found: ctx.beats(m.src) })).filter(({ found }) => found && hasBeat(found));
    if (!songs.length) fail(`${[...new Set(music.map((m) => `"${m.src}"`))].join(' and ')} has no clear beat the cuts could follow; set the lengths yourself (trim), or take other music`);
    const total = duration(s);
    const [moved, stays] = [[], []];
    for (const c of clips) {
      const i = s.clips.indexOf(c);
      const from = clipStarts(s)[i];
      const end = from + len(c);
      // Changes of the clips before may have moved the music, too. What starts where this clip ends
      // moves along with that end, so its beats are never reached.
      const under = songs.filter(({ m: x }) => x.at < end || !rides(x));
      const { m, found } = under.find(({ m: x }) => end <= x.at + len(x)) ?? under.at(-1) ?? {};
      if (!m) { stays.push(c.id); continue; }
      // A take that was only split goes on in the next clip, which has to begin where this one ends then.
      const next = isContinuous(c, s.clips[i + 1]) ? s.clips[i + 1] : null;
      const begin = (f) => Math.round(((c.in + f - from) * speedOf(c)) / speedOf(next));
      const room = (f) => !next || (begin(f) >= 0 && next.out - begin(f) >= Math.min(len(next), 0.25 * fps));
      const [step, most] = [(60 / tempoAt(found, (end - m.at + m.in) / fps)) * fps * op.every, footageOf(c, ctx, fps)];
      const near = beatsUnder(found, m, fps, op.every).filter((f) => f - from >= 0.25 * fps && c.in + f - from <= most && Math.abs(f - end) <= step + 1 && room(f));
      const to = near.reduce((best, f) => (Math.abs(f - end) < Math.abs(best - end) ? f : best), Infinity);
      if (to === Infinity) { stays.push(c.id); continue; }
      if (to === end) continue;
      const head = next && begin(to);
      if (next && speedOf(c) === speedOf(next)) [c.out, next.in] = [c.in + to - from, head];
      else {
        setEnds(s, c, c.in, c.in + to - from);
        if (next) setEnds(s, next, head, next.out);
      }
      if (next) touched.add(next.id);
      moved.push(Math.abs(to - end));
      touched.add(c.id);
    }
    const [{ m, found }] = songs;
    const beat = `the beat of ${m.id} (${tempoText(found)}${op.every > 1 ? `, every ${op.every}${{ 2: 'nd', 3: 'rd', 22: 'nd', 23: 'rd', 21: 'st', 31: 'st', 32: 'nd' }[op.every] ?? 'th'}` : ''})`;
    const left = stays.length ? `; ${stays.slice(0, 8).join(' ')}${stays.length > 8 ? ` and ${stays.length - 8} more` : ''} ${stays.length === 1 ? 'stays, no beat is near its end' : 'stay, no beat is near their ends'}` : '';
    if (!moved.length) return stays.length ? `no cut moved to ${beat}${left}` : `${clips.length === 1 ? 'the cut lies' : 'all cuts lie'} on ${beat} already`;
    return `${moved.length} cut${moved.length === 1 ? '' : 's'} moved to ${beat}, by ${fmt(Math.max(...moved), fps)}s at most: the timeline ${fmt(total, fps)}s -> ${fmt(duration(s), fps)}s${left}`;
  },
  duck(s, op) {
    const small = s.music.find((m) => m.hit !== undefined && op.ids.includes(m.id));
    if (small) fail(`${small.id} is a small sound, which is over before anybody speaks; it takes vol=`);
    for (const m of named(s, op.ids, 'm', s.music.filter((x) => x.hit === undefined))) {
      if (op.db) m.duck = op.db;
      else delete m.duck;
    }
    return `${op.ids.join(' ')} ${op.db ? `steps back by ${op.db} dB` : 'keeps its level'} while the clips speak`;
  },
  mute(s, op, { touched }) {
    for (const item of audible(s, op.ids, touched)) item.mute = true;
    return `muted ${everyClip(op.ids)}`;
  },
  unmute(s, op, { touched }) {
    for (const item of audible(s, op.ids, touched)) delete item.mute;
    return `unmuted ${everyClip(op.ids)}`;
  },
  fit(s, op, { ctx, touched }) {
    const clips = named(s, op.ids, 'c', s.clips);
    if (op.follow) return pursue(s, clips[0], op, ctx, touched);
    const { fit, x, y, zoom, part } = op;
    const gone = clips.filter((c) => c.path && (op.follow === 0 || [fit, x, y, zoom, ...SHAPES.map((k) => op[k])].some((v) => v !== undefined))).map((c) => { delete c.path; touched.add(c.id); return c.id; });
    if (op.follow === 0 && !gone.length) fail(`${op.ids.join(' ')} follows nothing`);
    const shape = Object.fromEntries(SHAPES.filter((k) => op[k] !== undefined).map((k) => [k, op[k]]));
    for (const c of clips) {
      if (fit) Object.assign(c, { fit, x: 0, y: 0, zoom: 1 });
      const set = Object.fromEntries(Object.entries({ x, y, zoom, part }).filter(([, v]) => v !== undefined));
      Object.assign(set, withoutPart(c, set, s.canvas));
      framing({ ...c, ...set, fit: fitOf({ ...c, ...set }, s.canvas) });
      frame(c, { ...set, ...shape });
      touched.add(c.id);
    }
    const held = SHAPES.some((k) => op[k] !== undefined) ? heldAgain(s, clips, ctx, touched) : '';
    const stuck = moves(op) ? clips.filter((c) => standsStill(views(sizeOf(s, c, ctx), { ...c, fit: fitOf(c, s.canvas) }))).map((c) => c.id) : [];
    return `fit ${op.ids.join(' ')}${fit ? ` ${fit}` : ''}${Object.entries({ part, x, y, zoom, ...shape }).map(([k, v]) => (v === undefined ? '' : ` ${k}=${v || (k === 'part' ? 'off' : v)}`)).join('')}`
      + held + (stuck.length ? `; ${stuck.join(' ')} cannot move that way, the picture is seen from edge to edge; zoom in for some room, e.g. zoom=1.3` : '')
      + (gone.length ? `${op.follow === 0 ? ' follow=off' : ''}; ${gone.join(' ')} ${gone.length > 1 ? 'have' : 'has'} no way of ${gone.length > 1 ? 'their' : 'its'} own any more (punch, follow)` : '');
  },
  punch(s, op, { ctx, fps, touched }) {
    if (op.off) {
      const some = named(s, op.ids, 'c', s.clips).filter((c) => c.path);
      if (!some.length) fail(`${op.ids.join(' ')} has no way of its own (punch, follow)`);
      for (const c of some) { delete c.path; touched.add(c.id); }
      return `${some.map((c) => c.id).join(' ')} framed as before`;
    }
    const starts = clipStarts(s);
    const one = op.id && find(s, op.id, 'c');
    const { a, b } = one ? { a: starts[s.clips.indexOf(one)], b: starts[s.clips.indexOf(one)] + len(one) } : parseRange(op.range, { fps, end: duration(s) });
    const hit = s.clips.filter((c, i) => starts[i] < b && starts[i] + len(c) > a);
    if (!hit.length) fail(`nothing is on the timeline from ${fmt(a, fps)} to ${fmt(b, fps)}`);
    const zoom = op.zoom;
    for (const c of hit) {
      const start = starts[s.clips.indexOf(c)];
      if (fitOf(c, s.canvas) !== 'cover') fail(`${c.id} shows its whole picture (fit=${fitOf(c, s.canvas)}); coming closer needs one that fills the frame: fit ${c.id} cover`);
      const [from, to] = [Math.max(0, a - start), Math.min(len(c), b - start)];
      const step = speedOf(c) / fps;
      const second = (k) => (c.in + k) * step;
      const size = sizeOf(s, c, ctx);
      const [across, down] = Object.values(views(size, { fit: 'cover', zoom })[0]).map((v) => v.part / 2);
      const box = boxOf(c, s.canvas);
      const seen = framedAt(s, c, ctx);
      // Where that is in the picture is told by the moment at which the view sets out.
      const view = views(size, { fit: 'cover', ...seen(second(from)) })[0];
      const [px, py] = [((op.place[0] / 100) * s.canvas.w - box.x) / box.w, ((op.place[1] / 100) * s.canvas.h - box.y) / box.h];
      if ([px, py].some((v) => v < 0 || v > 1)) fail(`${c.id} is not at ${op.place.map((v) => `${v}%`).join(',')}; it has a part of the frame for itself`);
      const inside = (v, half) => 100 * Math.max(half, Math.min(1 - half, v));
      c.path = closer(c.path, [second(from), second(to)], [inside(view.x.at + px * view.x.part, across), inside(view.y.at + py * view.y.part, down), zoom], { base: seen, ease: op.ease * speedOf(c), from: from > 0 || start === a, to: to < len(c) || start + len(c) === b, step });
      touched.add(c.id);
    }
    return `punch ${hit.map((c) => c.id).join(' ')} to ${op.place.map((v) => `${v}%`).join(',')} ${zoom}x from ${fmt(a, fps)} to ${fmt(b, fps)}${op.ease ? '' : ', at once'}`;
  },
  color(s, op, { ctx, touched }) {
    const items = [...new Set(op.ids.flatMap((id) => named(s, [id], id[0] === 'o' ? 'o' : 'c', s.clips)))];
    for (const c of items) touched.add(c.id);
    const another = (id) => find(s, id, id[0] === 'o' ? 'o' : 'c');
    const pixels = (list) => ctx.pixels(asShown(s, list), s.canvas?.fps);
    if (op.like) return `color like ${op.like}: ${alike(items, another(op.like), pixels, ctx)}`;
    if (op.same) return `color ${asOther(items, another(op.same), Object.keys(TONE), ctx)}`;
    if (op.auto) return `color auto: ${balanced(items, pixels)}`;
    if (op.grey) return items.map((c) => greyAt(s, c, op, ctx)).join('; ');
    if (op.set.look) ctx.checkLook(lookOf(op.set.look).name);
    const clear = EFFECTS.some((k) => op.set[k]) && items.find((c) => seeThrough(c, ctx));
    if (clear) fail(`${clear.id} shows ${clear.src}, which has see-through parts; ${EFFECTS.join(', ')} are for pictures without`);
    for (const c of items) tint(c, op.off ? Object.fromEntries(Object.keys(TONE).map((k) => [k, 0])) : op.set);
    return `color ${op.ids.join(' ')} ${op.off ? 'off' : settings(op.set)}`;
  },
  photo(s, op, { ctx }) {
    const [all, photo] = photosOf(s, ctx);
    if (!all.length) photo('');
    const items = [...new Set(op.ids.flatMap((id) => (id === 'all' ? all : [id])))].map(photo);
    const said = retouch(s, op, items, photo, ctx);
    for (const item of items) {
      const before = s.photos[item.id];
      keepPhoto(s, item);
      carryAreas(s, item.id, before, ctx);
    }
    const { w, h } = items.length === 1 && !op.auto && !op.grey ? developedSize(source(ctx, items[0].id), s.photos[items[0].id]) : {};
    return `photo ${said}${w ? `: ${w}x${h}` : ''}`;
  },
  area(s, op, { ctx, touched }) {
    return op.ids.flatMap((name) => {
      const [, id, n] = /^(.*?)(?:#(\d+))?$/.exec(name);
      const isClip = /^([ctmo]\d+([.-].*)?|all)$/.test(id);
      const items = isClip ? named(s, [id], id[0] === 'o' ? 'o' : 'c', s.clips) : [photosOf(s, ctx)[1](id)];
      return items.map((c) => {
        const said = mark(s, c, n && Number(n), op, ctx);
        if (isClip) { touched.add(c.id); return said; }
        const before = s.photos[c.id];
        keepPhoto(s, c);
        carryAreas(s, c.id, before, ctx);
        return said;
      });
    }).map((line) => `area ${line}`).join('; ');
  },
  fade(s, op, { fps, touched }) {
    const { ids, seconds, via } = op;
    if (via && !isStyle(s, via)) fail(noStyle(s, via));
    const [rest, said] = [ids.filter((x) => x !== 'start' && x !== 'end' && x !== 'all'), []];
    if (ids.includes('all') || rest.length) {
      const clips = named(s, ids.filter((x) => x !== 'start' && x !== 'end'), 'c', s.clips);
      for (const c of clips) {
        const i = s.clips.indexOf(c);
        const why = i === 0 ? `${c.id} is the first clip; to come from black: fade start ${seconds}`
          : isContinuous(s.clips[i - 1], c) ? `${c.id} carries on where ${s.clips[i - 1].id} stops, so there is no cut to fade` : '';
        if (why && seconds && rest.includes(c.id)) fail(why);
        delete c.fade;
        delete c.via;
        if (seconds && !why) Object.assign(c, { fade: seconds }, via && via !== 'dissolve' ? { via } : {});
        touched.add(c.id);
      }
      said.push(fadeLine(s, clips, op, fps));
    }
    for (const side of ['start', 'end']) {
      if (!ids.includes(side)) continue;
      if (seconds) s.ends[side] = { fade: seconds, ...(via && via !== 'black' ? { via } : {}) };
      else delete s.ends[side];
      const short = s.clips.length && seconds && (rims(s)[side]?.n ?? 0) < Math.round(seconds * fps);
      const what = side === 'start' ? (seconds ? 'comes from' : 'starts') : seconds ? 'goes to' : 'ends';
      said.push(`${said.length ? 'it' : 'the video'} ${what} ${seconds ? `${via ?? 'black'} in ${fmt(short ? rims(s)[side]?.n ?? 0 : Math.round(seconds * fps), fps)}s${short ? ' (at most half of it)' : ''}` : 'without a fade'}`);
    }
    return said.join('; ');
  },
  transition(s, { name, formula }, { touched }) {
    const users = s.clips.filter((c) => c.via === name).map((c) => c.id);
    if (STYLES.includes(name)) fail(`"${name}" is one that kurgu brings along; take another name`);
    if (formula === null) {
      if (!isStyle(s, name)) fail(`there is no transition "${name}" of your own`);
      if (users.length) fail(`${users.join(' ')} come${users.length > 1 ? '' : 's'} in with ${name}; give ${users.length > 1 ? 'them' : 'it'} another style first: fade ${users.join(' ')} 0.5 dissolve`);
      delete s.transitions[name];
      if (!Object.keys(s.transitions).length) delete s.transitions;
      return `transition ${name} removed`;
    }
    checkEnds(readFormula(formula));
    const odd = lingers(readFormula(formula));
    const was = s.transitions?.[name];
    s.transitions = { ...s.transitions, [name]: formula.trim().replace(/\s+/g, ' ') };
    for (const id of users) touched.add(id);
    return `transition ${name} ${was ? 'written anew' : 'written'}${users.length ? `, seen at ${users.join(' ')}` : `; use it: fade <clip> 0.6 ${name}`}${odd ? `; ${odd}` : ''}`;
  },
  text(s, op, { ctx, fps }) {
    const { a, b } = parseRange(op.range, { fps, end: duration(s) });
    if (op.set.font) ctx.checkFont(op.set.font);
    const t = { id: newId(s, 't'), text: op.text, start: a, end: b, pos: 'bottom' };
    style(t, op.set);
    s.texts.push(t);
    return textLine(s, t, fps);
  },
  name: (s, op, about) => APPLY.text(s, op, about),
  settext(s, op, { ctx, fps }) {
    const t = find(s, op.id, 't');
    const { text, range, ...rest } = op.set;
    if (rest.font) ctx.checkFont(rest.font);
    if (text) t.text = text;
    if (range) { const r = parseRange(range, { fps, end: duration(s) }); t.start = r.a; t.end = r.b; }
    style(t, rest);
    return textLine(s, t, fps);
  },
  rmtext: (s, op) => drop(s, 'texts', 't', op.ids),
  say(s, op, { ctx }) {
    const same = ([heard]) => plainly(heard).join(' ') === plainly(op.heard).join(' ');
    const [others, was] = [(s.said ?? []).filter((x) => !same(x)), (s.said ?? []).some(same)];
    if (op.is === null) {
      if (!was) fail(`nothing was put in the place of "${op.heard}"${others.length ? ` (put right: ${others.map(([h]) => `"${h}"`).join(', ')})` : ''}`);
      if (others.length) s.said = others; else delete s.said;
      return `"${op.heard}" stands as it was heard`;
    }
    // What was put there before counts as if it had never been.
    const n = ctx.timesHeard({ ...s, said: others }, op.heard);
    if (!n) fail(`nobody says "${op.heard}" as the words are written now; kurgu words <source> shows them`);
    s.said = [...others, [op.heard, op.is]];
    return `${n === 1 ? 'once' : `${n} times`} ${op.is ? `"${op.is}" in the place of` : 'without'} "${op.heard}"`;
  },
  captions(s, op, { ctx }) {
    if (op.off) { delete s.captions; return 'captions are off'; }
    if (op.set.font) ctx.checkFont(op.set.font);
    s.captions = { ...s.captions, ...op.set };
    for (const k of ['box', 'in', 'word', 'words', 'shadow', 'outline']) if (!s.captions[k]) delete s.captions[k];
    for (const k of ['bold', 'italic']) if (s.captions[k] === '') delete s.captions[k];
    if (!s.clips.length) return 'captions: none yet, nothing is said on the timeline';
    const all = ctx.captions(s);
    return all.length ? `captions: ${all.length} at the ${s.captions.pos ?? 'bottom'}, the words of ${[...new Set(all.map((c) => c.of))].join(', ')}` : 'captions: none yet, nobody speaks in these clips';
  },
  over(s, op, { ctx, fps }) {
    const src = source(ctx, op.src);
    if (src.kind === 'audio') fail(`"${op.src}" has no picture; lay it under the timeline with: music ${op.src}`);
    const at = op.at ? parseTime(op.at, fps) : 0;
    const o = { id: '', src: op.src, in: 0, start: at, end: at + (src.kind === 'image' ? Infinity : src.frames(fps)), ...(src.audio ? { mute: true } : {}) };
    dress(s, o, op.set, src);
    if (op.range) stretchOver(o, op.range, src, fps);
    else if (src.kind === 'image' && !o.pos) fail(`say how long ${op.src} fills the frame, e.g. over ${op.src} 0-3 at=12; or give it a place: over ${op.src} pos=topright size=20%`);
    findWall(s, o, src, ctx);
    o.id = newId(s, 'o');
    s.overs.push(o);
    return overLine(s, o, src, fps);
  },
  angle(s, op, { ctx, fps }) {
    const src = source(ctx, op.src);
    if (src.kind !== 'video') fail(`"${op.src}" has no moving picture; the sound of another recording is taken with: hear <clip> ${op.src}`);
    const total = duration(s);
    if (!total) fail('the timeline is empty');
    const starts = clipStarts(s);
    const clip = isRange(op.range) ? null : find(s, op.range, 'c');
    const i = s.clips.indexOf(clip);
    const { a, b } = clip ? { a: starts[i], b: starts[i] + len(clip) } : fitRange(parseRange(op.range, { fps, end: total }), total, 'the timeline', fps);
    // One take that was only split stays one piece.
    const parts = [];
    s.clips.forEach((c, k) => {
      const [from, to] = [Math.max(a, starts[k]), Math.min(b, starts[k] + len(c))];
      if (to <= from) return;
      if (parts.length && isContinuous(s.clips[k - 1], c) && parts.at(-1).to === from) parts.at(-1).to = to;
      else parts.push({ c, from, to, first: c.in + from - starts[k] });
    });
    const [laid, not] = [[], []];
    for (const { c, from, to, first } of parts) {
      if (c.src === op.src) { not.push(`${c.id} shows ${op.src} itself`); continue; }
      if (speedOf(c) !== 1) { not.push(`${c.id} does not play as fast as it was filmed`); continue; }
      const found = ctx.sync(c.src, op.src);
      if (!found.sure) { not.push(`nothing is heard in both ${c.src} (${c.id}) and ${op.src}`); continue; }
      const at = Math.round(secondIn(found, first / fps) * fps);
      const [start, end] = [Math.max(from, from - at), Math.min(to, from - at + src.frames(fps))];
      if (end <= start) { not.push(`${op.src} was not running during ${c.id}`); continue; }
      const o = { id: newId(s, 'o'), src: op.src, in: at + start - from, start, end, ...(src.audio ? { mute: true } : {}) };
      dress(s, o, op.set, src);
      findWall(s, o, src, ctx);
      s.overs.push(o);
      laid.push(o);
      if (start > from || end < to) not.push(`${op.src} was not running at ${[...(start > from ? [span(from, start, fps)] : []), ...(end < to ? [span(end, to, fps)] : [])].join(' ')}`);
    }
    if (!laid.length) fail(not.join('; '));
    return [`${op.src} in the same moment: ${laid.map((o) => `${o.id} ${span(o.start, o.end, fps)}`).join(', ')}`, ...not].join('; ');
  },
  hear(s, op, { ctx, fps, touched }) {
    const clips = named(s, op.ids, 'c', s.clips);
    for (const c of clips) touched.add(c.id);
    if (op.off) { for (const c of clips) delete c.hear; return `${op.ids.join(' ')} with ${clips.length > 1 ? 'their' : 'its'} own sound`; }
    const src = source(ctx, op.src);
    if (!src.audio) fail(`"${op.src}" has no sound`);
    const [done, not] = [[], []];
    for (const c of clips) {
      if (c.src === op.src) { not.push(`${c.id} is ${op.src} itself`); continue; }
      const before = s.clips[s.clips.indexOf(c) - 1];
      let hear = before && isContinuous(before, c) && readHear(before.hear)?.src === op.src ? before.hear : null;
      if (!hear) {
        const found = ctx.sync(c.src, op.src);
        if (!found.sure) { not.push(`nothing is heard in both ${c.src} (${c.id}) and ${op.src}`); continue; }
        const middle = ((c.in + c.out) / 2 / fps) * speedOf(c);
        hear = `${op.src}@${tidy(secondIn(found, middle) - middle, 3)}`;
      }
      const there = heardOf({ ...c, hear }, fps);
      if (there.in < 0 || there.out > src.frames(fps) / speedOf(c) + 1) { not.push(`${op.src} was not running during all of ${c.id}`); continue; }
      c.hear = hear;
      delete c.mute;
      done.push(c.id);
    }
    if (!done.length || (not.length && !op.ids.includes('all'))) fail(not.join('; '));
    return [`${done.slice(0, 8).join(' ')}${done.length > 8 ? ` and ${done.length - 8} more` : ''} with the sound of ${op.src}`, ...not].join('; ');
  },
  mark(s, op, { ctx, fps }) {
    if (!s.clips.length) fail('the timeline is empty; a mark needs a picture under it');
    const clip = isRange(op.range) ? null : find(s, op.range, 'c');
    const start = clip && clipStarts(s)[s.clips.indexOf(clip)];
    const { a, b } = clip ? { a: start, b: start + len(clip) } : parseRange(op.range, { fps, end: duration(s) });
    const src = ctx.made({ how: 'mark', ...op.mark });
    const o = { id: newId(s, 'o'), src, in: 0, start: a, end: b, pos: 'center', size: 100, ...(op.set.fade ? { fade: op.set.fade } : {}) };
    s.overs.push(o);
    return `${o.id} ${markText(op.mark)} over ${span(a, b, fps)}${late(s, a, fps)}`;
  },
  sound(s, op, { ctx, fps }) {
    if (!s.clips.length) fail('the timeline is empty; put the clips there first, and then the small sounds');
    const at = op.at.map((t) => (/^c\d+$/.test(t) ? clipStarts(s)[s.clips.indexOf(find(s, t, 'c'))] : parseTime(t, fps)));
    const src = ctx.made({ how: 'sound', name: op.name });
    const laid = at.map((f) => {
      const m = { id: newId(s, 'm'), src, in: 0, out: source(ctx, src).frames(fps), at: 0, hit: Math.round(SOUNDS[op.name].hit * fps) };
      moveTo(m, f);
      tune(m, { vol: op.vol });
      s.music.push(m);
      return m;
    });
    const last = Math.max(...at);
    return `${laid.map((m) => m.id).join(' ')} ${op.name} at ${at.map((f) => fmt(f, fps)).join(' ')}${late(s, last, fps)}`;
  },
  setover(s, op, { ctx, fps }) {
    const o = find(s, op.id, 'o');
    const src = source(ctx, o.src);
    const { range, at, ...set } = op.set;
    dress(s, o, set, src);
    if (range) stretchOver(o, range, src, fps);
    if (at) { const t = parseTime(at, fps); o.end += t - o.start; o.start = t; }
    if (o.end === Infinity && !o.pos) fail(`say how long ${o.src} fills the frame, e.g. setover ${o.id} 0-3 pos=full`);
    findWall(s, o, src, ctx);
    return overLine(s, o, src, fps) + (SHAPES.some((k) => set[k] !== undefined) ? heldAgain(s, [o], ctx) : '');
  },
  rmover: (s, op) => drop(s, 'overs', 'o', op.ids),
  music(s, op, { ctx, fps }) {
    const src = source(ctx, op.src);
    if (!src.audio) fail(`"${op.src}" has no sound`);
    const end = src.frames(fps);
    const { a, b } = op.range ? fitRange(parseRange(op.range, { fps, end }), end, op.src, fps) : { a: 0, b: end };
    const m = { id: newId(s, 'm'), src: op.src, in: a, out: b, at: op.at ? parseTime(op.at, fps) : 0 };
    tune(m, op);
    s.music.push(m);
    return musicLine(s, m, fps);
  },
  setmusic(s, op, { ctx, fps }) {
    const m = find(s, op.id, 'm');
    const { range, at, ...rest } = op.set;
    if (m.hit !== undefined && (range || rest.duck)) fail(`${m.id} is a small sound; it takes at= and vol=, or rmmusic ${m.id}`);
    if (range) { const end = source(ctx, m.src).frames(fps); const r = fitRange(parseRange(range, { fps, end }), end, m.src, fps); m.in = r.a; m.out = r.b; }
    if (at) moveTo(m, parseTime(at, fps));
    tune(m, rest);
    return musicLine(s, m, fps);
  },
  fitmusic(s, op, { ctx, fps }) {
    const m = find(s, op.id, 'm');
    if (m.rest) fail(`${m.id} is the rest of ${m.rest}: fitmusic ${m.rest}`);
    if (m.hit !== undefined) fail(`${m.id} is a small sound`);
    const total = duration(s);
    if (!total) fail('the timeline is empty; the music is made as long as the video');
    const [end, want] = [ctx.songEnd(m.src), (total - m.at) / fps];
    if (want < 1) fail(`${m.id} begins at ${fmt(m.at, fps)}, where the video is almost over`);
    if (m.in / fps >= end) fail(`${m.id} begins behind the end of the song`);
    const found = ctx.beats(m.src);
    const long = end - m.in / fps;
    // Without a beat, and for a video of a few seconds, nothing can be joined; it can only stop in time.
    const way = Math.abs(long - want) < 0.15 ? { pieces: [[m.in / fps, end]] } : found && hasBeat(found) && ctx.throughSong(m.src, found, { from: m.in / fps, end, want });
    if (!way) {
      const why = found && hasBeat(found) ? `the ${long < want ? 'song' : 'video'} is too short for that` : `"${m.src}" has no clear beat on which it could be joined`;
      fail(`${why}; ${long < want ? `the song lasts ${tidy(long, 1)}s and the video ${tidy(want, 1)}s: take a longer one, or lay it there twice` : `let it fade at the end: setmusic ${m.id} fade=3`}`);
    }
    s.music = s.music.filter((x) => x.rest !== m.id);
    const { id, in: _in, out: _out, at, nudge, rest, ...same } = m;
    let t = 0; // seconds of it that were played
    way.pieces.forEach(([a, b], i) => {
      const last = i === way.pieces.length - 1;
      const from = Math.round(a * fps);
      // Where it begins on the timeline to a part of a frame: a beat that comes a hundredth of a second late is heard.
      const exact = m.at + (t - a) * fps + from;
      const x = i ? { ...structuredClone(same), id: newId(s, 'm'), rest: m.id, at: Math.round(exact) } : m;
      Object.assign(x, { in: i ? from : m.in, out: Math.min(Math.round(b * fps) + (last ? 0 : JOINT), source(ctx, m.src).frames(fps)) });
      if (i) {
        const off = tidy((exact - x.at) / fps, 5);
        if (off) x.nudge = off;
        x.fadein = JOINT / fps;
        s.music.splice(s.music.indexOf(m) + i, 0, x);
      }
      if (last) { if (i && m.fade !== undefined && m.fade !== JOINT / fps) x.fade = m.fade; else x.fade = 0.3; }
      t += b - a;
    });
    if (way.pieces.length > 1) m.fade = JOINT / fps;
    const parts = s.music.filter((x) => x === m || x.rest === m.id);
    const over = parts.at(-1).at + len(parts.at(-1));
    const how = way.pieces.length === 1 ? 'as it is' : long > want ? `${fmt(Math.round((way.pieces[1][0] - way.pieces[0][1]) * fps), fps)}s of its middle left out` : `${way.pieces.length - 1 > 1 ? `${way.pieces.length - 1} times ` : ''}${fmt(Math.round((way.pieces[0][1] - way.pieces[1][0]) * fps), fps)}s of its middle played again`;
    return `${parts.map((x) => x.id).join(' ')}: ${m.src}, ${how}, ends at ${fmt(Math.min(over, total), fps)} of ${fmt(total, fps)}${way.unlike > 1.2 ? '; the music is not quite the same where it is joined, listen there: ' + parts.slice(1).map((x) => fmt(x.at, fps)).join(' ') : ''}`;
  },
  rmmusic: (s, op) => drop(s, 'music', 'm', op.ids),
  canvas(s, op, { ctx }) {
    const was = s.canvas;
    s.canvas = { w: op.w ?? was.w, h: op.h ?? was.h, fps: op.fps ?? was.fps, fit: op.fit ?? was.fit };
    if (s.canvas.fps !== was.fps) {
      const k = (f) => Math.round((f * s.canvas.fps) / was.fps);
      const [starts, end] = [clipStarts(s), duration(s)];
      const convert = (list, [from, to], way) => {
        for (const item of s[list]) {
          [item[from], item[to]] = [way(item[from]), way(item[to])];
          if (item[to] <= item[from]) item[to] = item[from] + 1;
        }
      };
      for (const c of s.clips) reclock(c, source(ctx, c.src).frames, was.fps, s.canvas.fps);
      convert('music', TIMES.music, k);
      for (const o of s.overs) o.in = k(o.in);
      // Every clip was rounded on its own, so what lies on the timeline goes along with its clip.
      const [now, stop] = [clipStarts(s), duration(s)];
      const carry = (f) => {
        if (f >= end) return stop + k(f - end);
        const i = starts.findLastIndex((x) => x <= f);
        return now[i] + Math.min(k(f - starts[i]), len(s.clips[i]));
      };
      convert('overs', TIMES.overs, carry);
      convert('texts', TIMES.texts, carry);
      for (const q of quiets(s)) { q.start = carry(q.start); q.end = Math.max(q.start + 1, carry(q.end)); }
      for (const m of s.music) { const at = carry(momentOf(m)); if (m.hit !== undefined) m.hit = k(m.hit); moveTo(m, at); }
    }
    return `canvas ${s.canvas.w}x${s.canvas.h}@${s.canvas.fps} ${s.canvas.fit}`;
  },
  clear(s) {
    s.clips = [];
    s.overs = [];
    s.texts = [];
    s.music = [];
    s.ends = {};
    delete s.notes;
    // Nothing is left that has a name, and who lays the film out anew counts from one.
    const had = s.seq.c;
    s.seq = { c: 0, o: 0, t: 0, m: 0 };
    return `cleared the timeline${had ? '; names begin again at c1' : ''}`;
  },
};

// What `same` takes over. Speed, fades, and what belongs to one place of one picture stay: they are not a look.
const FRAMED = ['fit', 'x', 'y', 'zoom', ...SHAPES, 'flicker'];
const HEARD = ['vol', 'denoise', 'voice', 'level', 'mute', ...SOUNDING];
// Asked for when it is needed: ops.mjs and this file load each other.
const likes = () => ({
  c: { color: Object.keys(TONE), frame: [...FRAMED, 'part'], sound: HEARD },
  o: { color: Object.keys(TONE), frame: [...FRAMED, 'part', 'pos', 'size', 'opacity', 'round', 'border', 'shadow', 'blend', 'enter', 'leave', 'fade'], sound: HEARD },
  t: { look: ['pos', 'size', 'color', 'font', 'bold', 'italic', 'box', 'outline', 'shadow', 'fade', 'bar', 'side', 'enter', 'leave'] },
});

// Where something is said, in frames with a little air around it, but never into the word before or after. second: how many frames
// the times of the words count for one of theirs. within: only what is said there is meant, { a, b } in frames; what lies beside it
// is not cut into all the same. first: one of several is taken if nothing else is wished.
const AIR = [0.15, 0.25]; // seconds before and after
function saidIn(words, { text, which, pad }, { fps, second, within, end, where, more, first }) {
  const found = (some) => passages(some.map((i) => words[i]), text).map(([i, j]) => [some[i], some[j]]);
  // Words may be written down as ending a little after the file does.
  const inside = ({ a, b }) => words.flatMap((w, i) => (w.a * second >= a && (b >= end || w.b * second <= b) ? [i] : []));
  const all = within.length ? [...new Map(within.flatMap((r) => found(inside(r))).map((x) => [x[0], x])).values()].sort((x, y) => x[0] - y[0]) : passages(words, text);
  const at = (i) => fmt(Math.round(words[i].a * second), fps);
  const quote = ([i, j]) => `"${brief(words.slice(i, j + 1).map((w) => w.text).join(' '))}"`;
  if (!all.length) {
    const near = nearestTo(words, text);
    fail(`nobody says that ${where}${near ? `; the nearest is at ${at(near[0])}: ${quote(near)}` : `; ${more} prints what is said`}`);
  }
  if (Number(which) > all.length) fail(`it is said only ${all.length === 1 ? 'once' : `${all.length} times`} ${where}`);
  const list = `said ${all.length} times: ${all.slice(0, 12).map(([i], k) => `${k + 1} at ${at(i)}`).join(', ')}${all.length > 12 ? ', ...' : ''}`;
  if (all.length > 1 && !which && !first) fail(`${list}; say which one: which=1, or which=all`);
  const taken = which === 'all' ? all : [all[(which ?? 1) - 1]];
  const [before, after] = (pad === undefined ? AIR : [pad, pad]).map((v) => v * fps);
  const spans = taken.map(([i, j]) => {
    const [a, b] = [words[i].a * second, words[j].b * second];
    const [prev, next] = [i ? words[i - 1].b * second : 0, words[j + 1] ? words[j + 1].a * second : Infinity];
    const from = Math.max(0, Math.round(a - Math.min(before, Math.max(0, a - prev) / (i ? 2 : 1))));
    return { a: from, b: Math.max(from + 1, Math.round(b + Math.min(after, Math.max(0, next - b) / 2))) };
  });
  return { spans, told: `${taken.slice(0, 3).map(quote).join(', ')}${taken.length > 3 ? ' ...' : ''}${all.length > 1 && !which ? `; ${list}; this is the first, which=2 takes the other` : ''}` };
}

// Lets a clip play at another speed. What lies on it stays with the pictures it was on.
function play(s, clip, speed, end) {
  const was = len(clip);
  const { fps } = s.canvas;
  become(s, clip, () => setEdges(clip, meant(clip, end, fps), speed, end, fps), (k) => (k * len(clip)) / was);
}
// Changes how a clip plays what it shows; frame k of it is frame where(k) afterwards.
function become(s, clip, change, where) {
  const at = clipStarts(s)[s.clips.indexOf(clip)];
  const was = len(clip);
  change();
  const now = len(clip);
  const carry = (f) => (f <= at ? f : f >= at + was ? f + now - was : at + Math.max(0, Math.min(now, Math.round(where(f - at)))));
  for (const t of [...s.texts, ...quiets(s)]) { t.start = carry(t.start); t.end = Math.max(t.start + 1, carry(t.end)); }
  // Of other footage there is no more than was asked for.
  for (const o of s.overs) if (!stays(o)) { const n = o.end - o.start; o.start = carry(o.start); o.end = Math.min(Math.max(o.start + 1, carry(o.end)), o.start + n); }
  for (const m of s.music) if (rides(m)) moveTo(m, carry(momentOf(m)));
}

// ---- footage that is made of other footage

const SMOOTHEST = 20;
const DRAWN = '; the pictures in between are drawn (kurgu look shows whether it went well; quick and crossing things may smear)';
// Pictures that are drawn in between are no larger than the frame needs them: it takes long.
const largeEnough = ({ w, h }, canvas) => { const k = Math.min(1, Math.max(canvas.w / w, canvas.h / h, canvas.w / h, canvas.h / w)); return [w, h].map((v) => 2 * Math.round((v * k) / 2)); };
const SPARE = 2; // seconds that are made on both sides of what is shown, for fades and for moving an edge
const LONGEST = 180; // seconds; at full size a minute takes minutes
const solidOnly = (c, ctx) => { if (source(ctx, c.src).kind === 'video' && source(ctx, c.src).alpha) fail(`${c.id} shows ${c.src}, which is see-through in places, and that would be lost`); };

// Lets a clip show another part, as long as before to the frame.
function sameLength(clip, { a, b }, speed, end, fps) {
  const n = len(clip);
  setEdges(clip, { a, b }, speed, end, fps);
  if (len(clip) === n) return;
  clip.out = Math.min(Math.floor(end / speed + NEAR), clip.in + n);
  clip.in = Math.max(0, clip.out - n);
  delete clip.asked;
}

// The way of a place that is followed when its times are others: to(t) tells the new one of second t. Only what lies between
// from and end is kept. Where the time runs unevenly there are more points, as between two of them it is a straight line.
function rideAlong(path, to, [from, end], uneven = false) {
  const step = 0.2;
  const dense = !uneven ? path : path.flatMap((p, i) => {
    const q = path[i + 1];
    const n = q ? Math.max(1, Math.ceil((q[0] - p[0]) / step)) : 1;
    return Array.from({ length: n }, (_, k) => (k ? p.map((v, j) => v + ((q[j] - v) * k) / n) : p));
  });
  const moved = dense.map(([t, ...rest]) => [to(t), ...rest]).sort((p, q) => p[0] - q[0]);
  const inside = moved.filter(([t]) => t > from && t < end);
  const all = [placeWhen(moved, from), ...inside, placeWhen(moved, end)].filter(([t], i, list) => !i || t > list[i - 1][0]);
  const [first, last] = [moved[0][0], moved.at(-1)[0]];
  // Beyond its ends nothing is known of it.
  const known = all.filter(([t]) => t >= first - 1e-6 && t <= last + 1e-6);
  return (known.length ? known : [placeWhen(moved, from)]).map(([t, x, y, k]) => [tidy(t, 4), tidy(x, 2), tidy(y, 2), tidy(k, 3)]);
}
// Where it is at a second: [t, x, y, times the size].
function placeWhen(path, t) {
  const i = path.findIndex((p) => p[0] >= t);
  if (i <= 0) return [t, ...(i < 0 ? path.at(-1) : path[0]).slice(1)];
  const [p, q] = [path[i - 1], path[i]];
  return p.map((v, j) => (j ? v + ((q[j] - v) * (t - p[0])) / (q[0] - p[0]) : t));
}
// A place as it is at one second, for a picture that stands still.
function standing({ path, seen, ...area }, second) {
  if (!path) return area;
  const [, x, y, k] = placeWhen(path, second);
  const heal = area.heal && healOf(area.heal);
  const [px, py] = placeOf(area);
  return { ...area, at: [x, y].map((v) => `${tidy(v, 2)}%`).join(','), ...(heal ? { heal: healText([x / 100 + (heal.from[0] - px) * k, y / 100 + (heal.from[1] - py) * k], heal.add) } : {}), size: area.size.split(',').map((v) => `${tidy(parseFloat(v) * k, 2)}%`).join(',') };
}

// The clips and overlays an operation on what was filmed is about; never is what a photo does not do.
function filmsOf(s, op, ctx, never) {
  const items = [...new Set(op.ids.flatMap((id) => named(s, [id], id[0] === 'o' ? 'o' : 'c', s.clips)))];
  const isPhoto = (c) => source(ctx, c.src).kind === 'image';
  // Taking a wall away comes after that, so it does not matter.
  const odd = items.find((c) => (isPhoto(c) || (!c.key && seeThrough(c, ctx))) && (op.ids.includes(c.id) || !op.ids.includes('all')));
  if (odd) fail(isPhoto(odd) ? `${odd.id} shows a photo; nothing ${never} in it` : `${odd.id} shows ${odd.src}, which has see-through parts; it was drawn, not filmed`);
  const films = items.filter((c) => !isPhoto(c));
  return films.length ? films : fail('there is no clip with a video');
}

// A moment that stands still between parts of a clip that is held still has to be held as they are, or the picture would jump.
function stillToo(s, ctx, touched) {
  s.clips.forEach((c, i) => {
    const { made } = source(ctx, c.src);
    if (made?.how !== 'still') return;
    const next = [1, -1].map((way) => beside(s, i, way, made.of, ctx)).find((x) => x?.src === made.of && speedOf(x) === (made.speed ?? 1));
    if (!next) return;
    const frame = () => Math.round((made.at * s.canvas.fps) / speedOf(next));
    const light = next.flicker ? ctx.evenedAt(s, next, frame()) : undefined;
    if (light !== c.flicker) { if (light) c.flicker = light; else delete c.flicker; touched.add(c.id); }
    if (next.steady) c.steady = { ...next.steady, at: ctx.heldAt(s, { ...next, ...Object.fromEntries(SHAPES.map((k) => [k, c[k]])) }, frame()) }; else if (c.steady) delete c.steady; else return;
    touched.add(c.id);
  });
}

// The next clip or the one before that, past the frozen moments of a recording.
function beside(s, i, way, of, ctx) {
  let k = i + way;
  while (s.clips[k] && source(ctx, s.clips[k].src).made?.how === 'still' && source(ctx, s.clips[k].src).made.of === of) k += way;
  return s.clips[k];
}

// ---- a hand that trembled

// Holds clips and overlays still, and tells what came of it in the numbers that shots gives. Parts of one recording that
// follow each other get the same, or the picture would jump in size at each cut between them. A frozen moment does not part them.
const nearer = ({ zoom }) => `${tidy((zoom - 1) * 100, 1)}%`;
// A clip or overlay with its settings as they are written in a line.
const said = (x) => Object.fromEntries(['bold', 'italic'].filter((k) => x[k] !== undefined).map((k) => [k, x[k] ? 1 : 0]));
export const inWords = (x) => ({ ...x, ...said(x), ...(x.steady ? { steady: nearer(x.steady) } : {}), ...(x.path ? { path: pathText(x.path) } : {}), ...(x.enter ? { in: x.enter } : {}), ...(x.leave ? { out: x.leave } : {}) });
function heldStill(s, items, ctx, wish) {
  const groups = [];
  const alike = (a, b) => a.src === b.src && speedOf(a) === speedOf(b) && a.steady?.most === b.steady?.most && SHAPES.every((k) => a[k] === b[k]);
  for (const c of [...s.clips, ...s.overs].filter((x) => items.includes(x))) {
    const before = c.id[0] === 'c' && beside(s, s.clips.indexOf(c), -1, c.src, ctx);
    if (before && groups.at(-1)?.at(-1) === before && (wish ? alike({ ...before, steady: 0 }, { ...c, steady: 0 }) : alike(before, c))) groups.at(-1).push(c);
    else groups.push([c]);
  }
  const score = (v) => Math.round(steadiness(v));
  const lines = groups.map((group) => {
    const most = wish ?? group[0].steady.most;
    const found = ctx.steadied(s, group, most);
    const calm = found && wish && steadiness(found.was) >= CALM;
    for (const c of group) if (!found || calm) delete c.steady; else c.steady = { most, over: found.over, zoom: found.zoom };
    const who = group.map((c) => c.id).join(' ');
    if (!found) return `${who}: nothing in it to hold on to, left as filmed`;
    if (calm) return `${who}: calm already, left as filmed`;
    const more = closerThan(most);
    const less = more && steadiness(found.is) < 75 ? `; calmer only if more of the edge may go: steady ${who} ${more}` : '';
    return `${who}: ${score(found.was)} -> ${score(found.is)} of 100, shown ${nearer(found)} closer${less}`;
  });
  return lines.slice(0, 8).join('; ') + (lines.length > 8 ? `; and ${lines.length - 8} more` : '');
}
// The same for those that are held still already, after a change on which that depends.
function heldAgain(s, items, ctx, touched = new Set()) {
  const held = items.filter((c) => c.steady && !c.steady.at);
  const told = held.length ? `; steady ${heldStill(s, held, ctx)}` : '';
  if (items.some((c) => c.steady)) stillToo(s, ctx, touched);
  return told;
}

// ---- pictures over the clips

// Which part of its source is seen, from where it starts on. A small photo can stand for any time.
function stretchOver(o, range, src, fps) {
  const end = src.frames(fps);
  const { a, b } = parseRange(range, { fps, end });
  const free = src.kind === 'image' && o.pos;
  const part = free ? { a: 0, b: b - a } : fitRange({ a, b }, end, o.src, fps);
  o.in = part.a;
  o.end = o.start + part.b - part.a;
}

// Writes down how it is to look and sound, without what is normal. One without a place fills the
// frame like a clip; a small one shows all of itself. So does a see-through one, which hides nothing
// by itself, however large it is.
function dress(s, o, { pos, vol, in: enter = o.enter, out: leave = o.leave, ...set }, src) {
  Object.assign(o, { enter, leave });
  const framed = Object.keys(FRAMING).filter((k) => set[k] !== undefined && !(k === 'part' && !set.part));
  if (src.alpha && set.key) fail(`${o.src} has see-through parts already; key= takes a wall away from a film or photo without`);
  if (src.alpha && (pos === 'full' || !(pos || o.pos || set.size || (set.part ?? o.part)))) Object.assign(o, { pos: 'center', size: 100 });
  else if (pos === 'full') { delete o.pos; delete o.size; } else if (pos) o.pos = pos;
  if (set.size && !o.pos) o.pos = 'topright';
  if (o.pos && !pos && !set.size && set.part) { delete o.pos; delete o.size; }
  if (o.pos && framed.length) fail(`${framed[0]} belongs to a picture that fills the frame; ${src.alpha ? 'one with see-through parts' : 'a small one'} shows all of itself at pos=, size= wide`);
  if (o.pos) for (const k of Object.keys(FRAMING)) delete o[k];
  Object.assign(o, set, withoutPart(o, set, s.canvas));
  const whole = set.key && EFFECTS.filter((k) => o[k]);
  if (whole?.length) fail(`${o.id} has ${settings(Object.fromEntries(whole.map((k) => [k, o[k]])))}, which is for whole pictures only; take it off first: color ${o.id} ${whole.map((k) => `${k}=0`).join(' ')}`);
  if (o.key && !o.pos && fitOf(o, s.canvas) !== 'cover') fail('without its wall a picture either fills the frame, fit=cover, or it has a place, e.g. pos=bottom size=60');
  framing({ ...o, fit: fitOf(o, s.canvas) });
  if (set.fit === fitOf({ part: o.part, key: o.key }, s.canvas)) delete o.fit;
  for (const k of ['x', 'y', 'zoom']) if (isNormal(k, o[k])) delete o[k];
  for (const k of SHAPES) if (!o[k]) delete o[k];
  if (o.opacity === 100) delete o.opacity;
  for (const k of ['part', 'key']) if (!o[k]) delete o[k];
  for (const k of ['fade', 'enter', 'leave', 'round', 'border', 'shadow', 'blend']) if (!o[k]) delete o[k];
  const rim = ['round', 'border', 'shadow'].find((k) => o[k]);
  if (rim && !o.pos) {
    if (set[rim]) fail(`${rim}= belongs to a small picture, one with a place or a size, e.g. pos=topright size=30%`);
    for (const k of ['round', 'border', 'shadow']) delete o[k];
  }
  if (rim && o.pos && (src.alpha || o.key)) fail(`${rim}= goes around a whole picture; ${src.alpha ? `${o.src} has see-through parts` : 'this one has its wall taken away'}`);
  if (vol !== undefined) { delete o.mute; tune(o, { vol }); }
}

// The place of a part in percent means nothing for a picture that is shown whole once the part is given up.
function withoutPart(c, set, canvas) {
  const next = { ...c, ...set };
  if (set.part !== 0 || !c.part || fitOf(next, canvas) === 'cover') return {};
  return Object.fromEntries(['x', 'y'].filter((k) => set[k] === undefined && /%/.test(c[k])).map((k) => [k, 0]));
}

// Which green a wall is, light or dark, more yellow or more blue, the film itself says.
function findWall(s, o, src, ctx) {
  if (!o.key || isMeasured(o.key)) return;
  const [which, much] = o.key.split(':');
  const out = src.kind === 'image' ? o.in + 1 : o.in + o.end - o.start;
  const wall = wallIn(ctx.pixels(asShown(s, [{ ...o, out }]), s.canvas.fps), which);
  o.key = `${wall ?? fail(`no ${which} wall is seen in ${src.kind === 'image' ? '' : `${span(o.in, out, s.canvas.fps)} of `}"${o.src}"; look at it and name the colour of the wall, e.g. key=#2f9a4a`)}:${much}`;
}

function overLine(s, o, { ...src }, fps) {
  Object.assign(src, src.w ? shapedSize(developedSize(src, s.photos[o.src]), o) : {});
  const what = src.kind === 'image' ? o.src : `${o.src} ${span(o.in, o.in + o.end - o.start, fps)}`;
  const { w, h } = s.canvas;
  let look = o.part ? `part ${o.part} of the frame` : 'fills the frame';
  if (o.pos) {
    const box = spot({ sw: src.w, sh: src.h, W: w, H: h }, o);
    look = `${o.pos} ${box.w}x${box.h}`;
  } else {
    const { side, part } = shown(src, boxOf(o, s.canvas), fitOf(o, s.canvas));
    if (part < MUCH && !o.x && !o.y) look += ` with ${Math.round(part * 100)}% of its ${side}, the middle; if that is not the right part: setover ${o.id} ${side === 'width' ? 'x' : 'y'}=30%, or to show all of it: setover ${o.id} fit=blur`;
  }
  if (o.key) look += `, without what is ${o.key.split(':')[0]} in it (key=${o.key}; a higher number takes more away, a lower one less)`;
  return `${o.id} ${what} over ${span(o.start, o.end, fps)}, ${look}${o.mute ? `; without its sound (unmute ${o.id} brings it in)` : ''}${late(s, o.start, fps)}`;
}

// What an agent cannot see in a listing: that such a speed leaves a sound no one can follow, or
// that the camera did not take enough pictures for it.
function oddities(s, clips, ctx) {
  const names = (list) => `${list.slice(0, 8).map((c) => c.id).join(' ')}${list.length > 8 ? ' ...' : ''}`;
  const heard = clips.filter((c) => (speedOf(c) > 2 || speedOf(c) < 0.5) && !c.mute && (c.vol ?? 0) > -50 && source(ctx, c.src).audio);
  const rate = (c) => source(ctx, c.src).fps * speedOf(c);
  const few = clips.find((c) => speedOf(c) < 1 && rate(c) * 1.5 <= s.canvas.fps);
  return (heard.length ? `; ${heard.length > 1 ? 'their' : 'its'} sound is hard to follow at that speed, silence it with: mute ${names(heard)}` : '')
    + (few ? `; every picture shows ${Math.round((s.canvas.fps / rate(few)) * 10) / 10} times, ${few.src} has only ${Math.round(source(ctx, few.src).fps)} a second` : '');
}

// The edges are times in the source, whatever the speed.
function trimClip(s, clip, { in: head, out: tail }, { ctx, fps, name }) {
  const speed = speedOf(clip);
  const { kind, frames } = source(ctx, clip.src);
  const end = frames(fps);
  const before = meant(clip, end, fps);
  const edge = (now, e) => {
    if (!e) return now;
    const t = parseTime(e.t, fps);
    return e.how === '=' ? t : e.how === '+=' ? now + t : now - t;
  };
  const range = { a: edge(before.a, head), b: edge(before.b, tail) };
  // Every moment of a photo is the same, so it can grow at either end until it is as long as it can be.
  if (kind === 'image' && (range.a < 0 || (range.b > end && tail.how !== '='))) {
    const n = range.b - range.a;
    if (n > end) fail(`${name}a photo is shown for ${fmt(end, fps)}s at most, not ${fmt(n, fps)}`);
    setEnds(s, clip, range.a, range.b);
    const a = range.a < 0 ? 0 : end - n;
    setEdges(clip, { a, b: a + n }, 1, end, fps);
    return;
  }
  if (range.a < 0) fail(`${name}in would be ${fmt(range.a, fps)}, before the start of ${clip.src}`);
  if (range.a >= range.b) fail(`${name}in (${fmt(range.a, fps)}) must be before out (${fmt(range.b, fps)})`);
  const wanted = fitRange(range, end, clip.src, fps);
  const next = atSpeed(wanted, speed, end);
  // At a high speed less than a frame may be left of it; one stays.
  const b = tail ? Math.max(next.out, head ? 1 : clip.in + 1) : Math.min(clip.out, atSpeed({ a: 0, b: end }, speed, end).out);
  const a = head ? Math.min(next.in, b - 1) : clip.in;
  setEnds(s, clip, a, b);
  // What was asked for is noted; the edges themselves stay the ones found above.
  setEdges(clip, { a: head ? wanted.a : before.a, b: tail ? wanted.b : before.b }, speed, end, fps);
  clip.in = a;
  clip.out = b;
}

// How far a clip can go on: to the end of its scene, or of its file.
function footageOf(clip, ctx, fps) {
  const speed = speedOf(clip);
  const scenes = (ctx.scenes?.(clip.src) ?? []).map((t) => lasts(Math.round(t * fps), speed)).filter((f) => f >= clip.out);
  return Math.max(clip.out, Math.min(lasts(source(ctx, clip.src).frames(fps), speed), ...scenes));
}

// Gives a clip other edges. What lies on the timeline behind it moves along.
function setEnds(s, clip, a, b) {
  const at = clipStarts(s)[s.clips.indexOf(clip)];
  const oldEnd = at + len(clip);
  if (a >= clip.out || b <= clip.in) {
    removeFromOverlays(s, [[at, oldEnd]]);
    shiftForInsert(s, at, b - a);
  } else {
    // The tail goes first, while positions at the head are still valid.
    if (b > clip.out) shiftForInsert(s, oldEnd, b - clip.out);
    else if (b < clip.out) removeFromOverlays(s, [[at + b - clip.in, oldEnd]]);
    // What starts together with the clip keeps doing so: a title at 0 stays at 0.
    if (a < clip.in) shiftForInsert(s, at + 1, clip.in - a);
    else if (a > clip.in) removeFromOverlays(s, [[at, at + a - clip.in]]);
  }
  clip.in = a;
  clip.out = b;
}

const HALF = '(a clip gives at most half of itself)';
function fadeLine(s, clips, { seconds, via = 'dissolve' }, fps) {
  const real = clips.filter((c) => { const i = s.clips.indexOf(c); return i > 0 && !isContinuous(s.clips[i - 1], c); });
  const cuts = `${real.length} cut${real.length === 1 ? '' : 's'}`;
  if (!seconds) return `no fade at ${cuts}`;
  if (!real.length) return 'no cuts to fade yet';
  const made = joins(s).filter((j) => real.includes(j.right));
  if (clips.length === 1 && made.length) {
    const [j] = made;
    return `${j.left.id} > ${j.right.id}: ${via} of ${fmt(j.before + j.after, fps)}s at ${span(j.at - j.before, j.at + j.after, fps)}${j.short ? ` ${HALF}` : ''}`;
  }
  const less = real.filter((c) => !made.some((j) => j.right === c && !j.short)).map((c) => c.id);
  return `${via} of ${seconds.toFixed(2)}s at ${cuts}${less.length ? `; less at ${less.slice(0, 8).join(' ')}${less.length > 8 ? ` and ${less.length - 8} more` : ''} ${HALF}` : ''}`;
}

// What a clip looks like when nothing was asked for; it is not written down.
const isNormal = (k, v) => v === { x: 0, y: 0, zoom: 1, speed: 1 }[k];

// Below this nobody sees it flicker, percent.
const FLICKERS = 1;
const JOINT = 3; // frames in which one piece of a song goes over into the next
// How much longer than what is to be left of it a pause has to be, so that a cut is worth it, seconds.
const PAUSE = 0.15;
// Where something is heard of the sound of a clip or an overlay, in frames of the timeline.
const voiced = ({ c, in: from, out, at }, ctx, fps, pad, min) => {
  const k = speedOf(c);
  return ctx.nonsilent(c.src, { a: from, b: out, fps: fps / k, pad: pad * k, min: min * k }).map(([a, b]) => [at + a - from, at + b - from]);
};
// Where anything is heard on the timeline, music and small sounds aside. What is not among these clips counts as if it were
// heard all the time, and so does a clip that is silent from beginning to end: that is a picture and no pause.
function soundsOn(s, clips, ctx) {
  const { fps } = s.canvas;
  const [spans, silent] = [[], []];
  const isHeard = (x) => hasSound(ctx, x) && !x.mute;
  const starts = clipStarts(s);
  soundSpans(s).forEach((v, i) => {
    const own = [starts[i], starts[i] + len(v.clip)];
    const is = isHeard(v.clip) ? voiced(v, ctx, fps, 0, 0.12) : [];
    if (!is.length && clips.includes(v.clip)) silent.push(v.clip);
    spans.push(...(is.length && clips.includes(v.clip) ? is : [own]));
  });
  const total = duration(s);
  for (const o of s.overs) if (isHeard(o)) spans.push(...voiced({ c: o, in: o.in, out: o.in + Math.min(o.end, total) - o.start, at: o.start }, ctx, fps, 0, 0.12));
  return { silent, heard: mergeRanges(spans.map(([a, b]) => [Math.max(0, a), Math.min(total, b)]).filter(([a, b]) => b > a)) };
}

// The rest of a song that was fitted to the video goes where its beginning goes, and away with it.
function restsAlong(s, began, lasted, op) {
  const lines = [];
  const lost = s.music.filter((x) => x.rest && !s.music.some((m) => m.id === x.rest));
  if (lost.length) { s.music = s.music.filter((x) => !lost.includes(x)); lines.push(`${lost.map((x) => x.id).join(' ')} went with it, the rest of that song`); }
  const firsts = s.music.filter((m) => s.music.some((x) => x.rest === m.id));
  if (op === 'canvas' || op === 'fitmusic') return lines;
  for (const m of firsts) if (began.has(m.id)) for (const x of s.music) if (x.rest === m.id) x.at += m.at - began.get(m.id);
  if (firsts.length && duration(s) !== lasted) lines.push(`note: ${firsts.map((m) => m.id).join(' ')} was made as long as the video, which is another length now: ${firsts.map((m) => `fitmusic ${m.id}`).join('; ')} when the pictures are done`);
  return lines;
}

// A level for a part of the timeline: music and overlays note it, a clip is divided there.
function volIn(s, op, about) {
  const { fps, touched } = about;
  const total = duration(s);
  if (!total) fail('the timeline is empty');
  const { a, b } = fitRange(parseRange(op.range, { fps, end: total }), total, 'the timeline', fps);
  const items = audible(s, op.ids, touched);
  const [clips, others] = [items.filter((x) => s.clips.includes(x)), items.filter((x) => !s.clips.includes(x))];
  const under = new Set(clips);
  const made = [];
  for (const t of [a, b]) {
    const hit = under.size && t < total ? clipAt(s, t) : null;
    if (!hit?.offset || !under.has(hit.clip)) continue;
    made.push(APPLY.split(s, { times: [`${t}f`] }, about));
    under.add(s.clips[hit.index + 1]);
  }
  const starts = clipStarts(s);
  const inside = s.clips.filter((c, i) => under.has(c) && starts[i] < b && starts[i] + len(c) > a);
  for (const c of inside) { if (op.db) c.vol = op.db; else delete c.vol; }
  if (clips.length && !inside.length) fail(`${clips.map((c) => c.id).join(' ')} ${clips.length > 1 ? 'are' : 'is'} not at ${op.range}`);
  for (const x of others) {
    const [from, to] = x.at === undefined ? [x.start, x.end] : [x.at, x.at + len(x)];
    if (x.hit !== undefined) fail(`${x.id} is a small sound; it takes one level: vol ${x.id} ${op.db}`);
    if (from >= b || to <= a) fail(`${x.id} is not heard at ${op.range}, only from ${fmt(from, fps)} to ${to === Infinity ? 'the end' : fmt(to, fps)}`);
    if (x.start !== undefined) delete x.mute;
    setQuiet(x, { a, b }, op.db);
  }
  return `level ${[...inside, ...others].map((x) => x.id).join(' ')} ${op.db > 0 ? '+' : ''}${op.db} dB over ${span(a, b, fps)}${made.length ? `; ${made.join('; ')}` : ''}`;
}

// What can be heard of them, and how they are named in a line.
function withSound(s, { ids }, { ctx, touched }) {
  const heard = (x) => hasSound(ctx, x);
  const all = audible(s, ids, touched);
  const silent = !ids.includes('all') && all.find((x) => !heard(x));
  if (silent) fail(`${silent.id} has no sound`);
  const items = all.filter(heard);
  if (!items.length) fail('there is no clip with sound');
  return { items, ids: `${items.slice(0, 8).map((x) => x.id).join(' ')}${items.length > 8 ? ` and ${items.length - 8} more` : ''}` };
}
function audible(s, ids, touched) {
  const items = named(s, ids, undefined, s.clips);
  for (const x of items) touched.add(x.id);
  return items;
}

function drop(s, list, kind, ids) {
  const gone = named(s, ids, kind, s[list]);
  s[list] = s[list].filter((x) => !gone.includes(x));
  return `removed ${gone.map((x) => x.id).join(' ') || 'nothing'}`;
}

// ---- light and colour

export const settings = (set) => Object.entries(set).map(([k, v]) => `${k}=${v}`).join(' ');
function tint(c, set) {
  for (const [k, v] of Object.entries(set)) if (v) c[k] = v; else delete c[k];
}

// Everything from one recording gets the same, or the colours would jump at every cut inside it.
const bySource = (items, toneFor) => [...Map.groupBy(items, (c) => c.src).values()].map((list) => {
  const { tone, more = '' } = toneFor(list);
  for (const c of list) tint(c, tone);
  return `${list.map((c) => c.id).join(' ')} ${settings(Object.fromEntries(Object.entries(tone).filter(([, v]) => v))) || (list[0].id === list[0].src ? 'as taken' : 'as filmed')}${more}`;
}).join('; ');

// Light and contrast by what the pictures show, for the clips of each source together.
const balanced = (items, pixels) => bySource(items, (list) => {
  const { tone, cast } = balance(pixels(list));
  return { tone: { ...Object.fromEntries(BALANCED.map((k) => [k, 0])), ...tone }, more: cast && ` (what is nearly grey in it leans to ${leaning(cast)}; if that is not meant, ${settings(cast)} takes it out)` };
});

// A photo by itself or a small picture that shows what is behind it. Effects are not for them: at the
// edges they would bring out colours that were never meant to be seen.
const seeThrough = (c, ctx) => c.key || ((c.pos || c.id === c.src) && source(ctx, c.src).alpha);
const noEffects = Object.fromEntries(EFFECTS.map((k) => [k, 0]));

// The very settings of another one.
function asOther(items, other, keys, ctx) {
  const rest = items.filter((c) => c.id !== other.id);
  if (!rest.length) fail(`${other.id} cannot be made like itself`);
  const set = Object.fromEntries(keys.map((k) => [k, other[k] ?? 0]));
  const clear = EFFECTS.some((k) => set[k]) ? rest.filter((c) => seeThrough(c, ctx)) : [];
  for (const c of rest) tint(c, clear.includes(c) ? { ...set, ...noEffects } : set);
  return `${rest.map((c) => c.id).join(' ')} same as ${other.id}: ${settings(Object.fromEntries(Object.entries(set).filter(([, v]) => v))) || 'nothing set'}${clear.length ? `; ${clear.map((c) => c.id).join(' ')} without ${EFFECTS.filter((k) => set[k]).join(', ')}, because of the see-through parts` : ''}`;
}

// The photos there are, and what gives the settings of one, as if it were a clip.
function photosOf(s, ctx) {
  const all = ctx.sourceIds.filter((id) => ctx.source(id).kind === 'image' && !ctx.source(id).made);
  return [all, (id) => {
    if (all.includes(id)) return { ...s.photos[id], id, src: id, in: 0, out: 1 };
    const { kind } = ctx.source(id) || {};
    if (kind === 'video') fail(`"${id}" is a video; what it shows is set for each clip, with color, fit and area`);
    if (kind) fail(`"${id}" is a sound`);
    return fail(all.length ? `no photo "${id}" (photos: ${all.join(', ')})` : 'there is no photo here; bring one in with: kurgu ingest <photo>');
  }];
}
function keepPhoto(s, { id, src, in: _, out, ...set }) {
  if (Object.keys(set).length) s.photos[id] = set; else delete s.photos[id];
}

// What is done to photos; items are their settings, and photo gives those of any other.
function retouch(s, op, items, photo, ctx) {
  const names = items.map((c) => c.id).join(' ');
  if (op.like) return `like ${op.like}: ${alike(items, photo(op.like), ctx.pixels, ctx)}`;
  if (op.same) return asOther(items, photo(op.same), Object.keys(PHOTO), ctx);
  if (op.auto) return `auto: ${balanced(items, ctx.pixels)}`;
  if (op.grey) {
    return items.map((c) => {
      const place = insideFrame(source(ctx, c.id), c, op.grey.map((v) => v / 100));
      if (place.some((v) => v < 0 || v > 1)) fail(`there is only the frame at ${op.grey.join('%,')}% of ${c.id}`);
      return greyBy(c, op.grey, ctx.spot(c, 0, place));
    }).join('; ');
  }
  if (op.set.look) ctx.checkLook(lookOf(op.set.look).name);
  const clear = EFFECTS.some((k) => op.set[k]) && items.find((c) => seeThrough(c, ctx));
  if (clear) fail(`${clear.id} has see-through parts; ${EFFECTS.join(', ')} are for photos without`);
  for (const c of items) tint(c, op.off ? Object.fromEntries([...Object.keys(PHOTO), 'areas'].map((k) => [k, 0])) : op.set);
  return `${names} ${op.off ? 'as taken' : settings(op.set)}`;
}

// The colour a picture has too much of, by what would take it out.
export const leaning = ({ warmth = 0, tint: t = 0 }) => (Math.abs(warmth) >= Math.abs(t) ? (warmth < 0 ? 'yellow' : 'blue') : t < 0 ? 'pink' : 'green');

// Takes the colour of the light out of a clip by a place in the frame that should be grey or white.
function greyAt(s, c, { grey: [x, y], at }, ctx) {
  if (c.id[0] !== 'c') fail('grey= is for clips; set warmth and tint of an overlay by hand');
  const moment = momentIn(s, c, at);
  return `color ${greyBy(c, [x, y], ctx.spot(...asShown(s, [c]), c.in + moment.k, seenAt(s, c, [x, y], moment, ctx).place, s.canvas.fps))}`;
}
// A time on the timeline as a frame of the clip or overlay that is there, by default the middle of it.
function momentIn(s, c, at) {
  const { fps } = s.canvas;
  const [start, n] = lieOf(s, c);
  // One that stays to the end has no middle.
  const k = at !== undefined ? parseTime(at, fps) - start : n === Infinity ? 0 : Math.floor(n / 2);
  if (k < 0 || k >= n) fail(`${c.id} runs from ${fmt(start, fps)} to ${fmt(start + n, fps)}, so at=${at} is not in it`);
  return { start, n, k };
}
// The same place in a picture that is held still, as it was before that.
const asFilmed = (s, c, k, ctx, { place, of }) => (c.steady ? { place: ctx.heldPlace(s, c, c.in + k, place), of: of.map((v) => v / c.steady.zoom) } : { place, of });
// The place in the picture, as it was turned and cut, that is seen at a place in the frame then; from 0
// to 1. of tells how much of the picture the frame takes in.
const share = (s, a, b) => `${tidy((a / s.canvas.w) * 100, 1)}%,${tidy((b / s.canvas.h) * 100, 1)}%`;
function seenAt(s, c, [x, y], { n, k }, ctx) {
  if (c.pos) {
    const { w: W, h: H } = s.canvas;
    const { w, h, ...at } = spot(sizeOf(s, c, ctx), c);
    const place = [((x / 100) * W - at.x) / w, ((y / 100) * H - at.y) / h];
    if (place.some((v) => v < 0 || v > 1)) fail(`${c.id} is not at ${x}%,${y}%: it lies from ${share(s, at.x, at.y)} to ${share(s, at.x + w, at.y + h)}`);
    return asFilmed(s, c, k, ctx, { place, of: [W / w, H / h] });
  }
  const box = boxOf(c, s.canvas);
  const view = viewWhen(sizeOf(s, c, ctx), { ...c, fit: fitOf(c, s.canvas) }, n > 1 ? k / (n - 1) : 0, s.canvas.fps);
  const [across, down] = c.part ? [((x / 100) * s.canvas.w - box.x) / box.w, ((y / 100) * s.canvas.h - box.y) / box.h] : [x / 100, y / 100];
  if ([across, down].some((v) => v < 0 || v > 1)) fail(`${c.id} is not at ${x}%,${y}%: it lies from ${share(s, box.x, box.y)} to ${share(s, box.x + box.w, box.y + box.h)}`);
  const place = [view.x.at + across * view.x.part, view.y.at + down * view.y.part];
  if (place.some((v) => v < 0 || v > 1)) fail(`the frame is empty at ${x}%,${y}%: ${c.id} does not fill it`);
  return asFilmed(s, c, k, ctx, { place, of: [(view.x.part * s.canvas.w) / box.w, (view.y.part * s.canvas.h) / box.h] });
}

// How a clip is framed at a second of its source, with places in percent of its picture.
function framedAt(s, c, ctx) {
  const { fps } = s.canvas;
  const size = sizeOf(s, c, ctx);
  const n = len(c);
  return (second) => {
    if (c.path) return lookAt(c.path, second);
    const v = viewWhen(size, { ...c, fit: 'cover' }, n > 1 ? Math.max(0, Math.min(1, ((second * fps) / speedOf(c) - c.in) / (n - 1))) : 0, fps);
    return { x: `${tidy((v.x.at + v.x.part / 2) * 100, 2)}%`, y: `${tidy((v.y.at + v.y.part / 2) * 100, 2)}%`, zoom: tidy(Math.min(size.W / size.sw / v.x.part, size.H / size.sh / v.y.part) / Math.max(size.W / size.sw, size.H / size.sh), 3) };
  };
}
// The frame goes along with something in the picture.
function pursue(s, c, op, ctx, touched) {
  const { fps } = s.canvas;
  if (source(ctx, c.src).kind === 'image') fail(`${c.id} shows a photo; nothing moves in it that could be followed`);
  if (fitOf(c, s.canvas) !== 'cover') fail(`${c.id} shows its whole picture (fit=${fitOf(c, s.canvas)}); following needs one that fills the frame: fit ${c.id} cover`);
  const moment = momentIn(s, c, op.at);
  const [x, y, w, h] = op.follow;
  const { place, of } = seenAt(s, c, [x, y], moment, ctx);
  const side = 0.2 * Math.min(s.canvas.w, s.canvas.h);
  const extent = [w === undefined ? side / s.canvas.w : w / 100, h === undefined ? side / s.canvas.h : h / 100].map((v, i) => v * of[i]);
  const file = developedSize(source(ctx, c.src), s.photos[c.src]);
  const { path, lost } = ctx.follow(c, c.in + moment.k, unshapedPlace(file, shapeOf(c), [...place, ...extent]), fps);
  const places = path.map(([t, px, py]) => [t, ...shapedPlace(file, shapeOf(c), [px / 100, py / 100, 0.1, 0.1]).slice(0, 2)]);
  const size = sizeOf(s, c, ctx);
  let zoom = op.zoom ?? framedAt(s, c, ctx)(((c.in + moment.k) * speedOf(c)) / fps).zoom;
  const half = () => Object.values(views(size, { fit: 'cover', zoom })[0]).map((v) => v.part / 2);
  const tight = op.zoom === undefined && half().every((v) => v > 0.49);
  if (tight) zoom = 1.3;
  if (half().every((v) => v > 0.49)) fail(`${c.id} is seen from edge to edge, so the frame cannot go along; come closer, e.g. zoom=1.3`);
  const step = speedOf(c) / fps;
  c.path = after(places, half(), zoom, [Math.max(0, c.in * step - 1), (c.out - 1) * step + 1]);
  touched.add(c.id);
  return `${c.id} follows what is at ${x}%,${y}%${op.at === undefined ? '' : ` at ${op.at}`}${tight ? '; for that it is shown 1.3x closer, as there was no room at the sides' : ''}${lostIn(s, c, lost)}`;
}

// Sets an area of a clip or photo, changes number n of them or takes them away.
function mark(s, c, n, op, ctx) {
  const list = c.areas ?? [];
  const old = n && (list[n - 1] ?? fail(`${c.id} has no area ${n}${list.length ? `; it has ${list.length}` : ''}`));
  const keep = (areas) => { if (areas.length) c.areas = areas; else delete c.areas; };
  if (op.off) {
    keep(n ? list.filter((a) => a !== old) : []);
    return `${c.id}${n ? `#${n}` : ''} off${n && n < list.length ? ` (${c.id}#${n + 1} is ${c.id}#${n} now)` : ''}`;
  }
  const still = source(ctx, c.src).kind === 'image';
  if (op.follow && still) fail(`${c.id} ${c.id === c.src ? 'is' : 'shows'} a photo; nothing moves in it that could be followed`);
  const { soft, heal: from, ...set } = op.set;
  const a = { ...old };
  if (from === 0) delete a.heal;
  // What covered a spot does not fit another one.
  const heal = op.heal || from || (a.heal && (op.place || soft !== undefined));
  tint(a, set);
  if (soft !== undefined) { if (soft === SOFT) delete a.soft; else a.soft = soft; }
  for (const [k, normal] of [['shape', 'oval'], ['outside', false]]) if (op[k] === normal) delete a[k]; else if (op[k] !== undefined) a[k] = op[k];
  if (heal && a.outside) fail('heal covers one place with what lies beside it, so it does not go with outside');
  if (!heal && !areaDoes(a)) fail(`${n ? `nothing is left that is done there; take it away with: area ${c.id}#${n} off` : 'say what is to be done there, e.g. blur=60'}`);

  const photo = c.id === c.src;
  const moment = !photo && (op.place || op.follow || heal) && momentIn(s, c, op.at);
  // What was followed so far is followed from its new place, too.
  const follow = op.follow || (op.place && a.path);
  // From the frame into the picture, and from there to where that is in the file.
  const inFile = (at, size = [0, 0]) => {
    const plain = source(ctx, c.src);
    const { place, of } = photo ? inPhoto(plain, c, at) : seenAt(s, c, at, moment, ctx);
    return unshapedPlace(photo ? plain : developedSize(plain, s.photos[c.src]), shapeOf(c), [...place, ...size.map((v, i) => (v / 100) * of[i])]);
  };
  if (op.place) {
    const { at, size } = written(inFile(op.place, op.size));
    Object.assign(a, { at }, op.size && { size });
  }
  if (heal) {
    // What is followed was at its place at one moment only.
    const second = photo ? 0 : a.path && !op.place && !op.at && a.seen !== undefined ? a.seen : ((c.in + moment.k) * speedOf(c)) / s.canvas.fps;
    a.heal = ctx.patch(photo ? { id: c.id, src: c.src } : { id: c.id, src: c.src, photo: s.photos[c.src] }, second, placeOf(a), a.soft ?? SOFT, from ? inFile(from.split(':')[0].split(',').map(parseFloat)).slice(0, 2) : undefined);
  }
  let more = '';
  if (follow) {
    const { path, lost, seen } = ctx.follow(c, c.in + moment.k, placeOf(a), s.canvas.fps);
    delete a.path;
    Object.assign(a, { path }, seen === undefined ? {} : { seen });
    const [first, last] = [path[0], path.at(-1)].map(([, x, y]) => `${x}%,${y}%`);
    more = `, follows what is there: from ${first} to ${last}${lostIn(s, c, lost)}`;
  }
  const all = n ? list.map((x) => (x === old ? a : x)) : [...list, a];
  const rows = rowsOf(laidAreas({ ...c, areas: all }, s.canvas.fps)).length;
  if (rows > ROWS) fail(`${rows} areas of ${c.id} lie over each other, and no more than ${ROWS} can be drawn; let one large one take the place of some of them`);
  keep(all);
  return `${c.id}#${n ?? list.length + 1} ${areaWhere(a)} ${areaSettings(a)}${more}`;
}
// Where a clip or overlay lies on the timeline: its first frame and how many.
const lieOf = (s, c) => (c.id[0] === 'c' ? [clipStarts(s)[s.clips.indexOf(c)], len(c)] : [c.start, c.end - c.start]);
// From when to when something was not found, told in seconds of the source, as times of the timeline.
function lostIn(s, c, lost) {
  const { fps } = s.canvas;
  const [start, n] = lieOf(s, c);
  const time = (t) => start + Math.max(0, Math.min(n, Math.round((t * fps) / speedOf(c)) - c.in));
  const gone = lost.map((r) => r.map(time)).filter(([p, q]) => q > p).map(([p, q]) => span(p, q, fps).replace('-', ' to '));
  return gone.length ? `; lost from ${gone.join(', ')}: look there, and if it is wrong split ${c.id} and name the place again` : '';
}

// When more of a clip is seen than something in it was followed for, it is followed on: what was hidden
// must not come out because someone made the clip longer.
function followOn(s, ctx, touched) {
  const { fps } = s.canvas;
  const spare = handles(s);
  return [...s.clips, ...s.overs].flatMap((c) => (c.areas ?? []).flatMap((a, i) => {
    if (!a.path) return [];
    const { fps: own, frames } = source(ctx, c.src);
    const { lead, tail } = c.id[0] === 'c' ? spare(c) : { lead: 0, tail: 0 };
    const second = (k) => Math.max(0, Math.min(frames(fps) - 1, k * speedOf(c)) / fps);
    const [from, to] = [second(c.in - lead), second(c.in + lieOf(s, c)[1] - 1 + tail)];
    const near = 2 / Math.min(fps, own ?? fps);
    if (from >= a.path[0][0] - near && to <= a.path.at(-1)[0] + near) return [];
    const { path, lost } = ctx.followOn(c, a, [from, to]);
    a.path = path;
    touched.add(c.id);
    return [`${c.id}#${i + 1} was followed on, as more of ${c.id} is seen now${lostIn(s, c, lost)}`];
  }));
}

// What was marked in clips that show a photo stays where it is when the photo is cut, turned or framed.
function carryAreas(s, id, before, ctx) {
  const now = s.photos[id];
  const as = (photo) => JSON.stringify([photo ? shapeOf(photo) : null, photo?.frame]);
  const moved = as(before) !== as(now);
  if (JSON.stringify(before) === JSON.stringify(now)) return;
  const size = source(ctx, id);
  const carried = (place) => (moved ? developedPlace(size, now, undevelopedPlace(size, before, place)) : place);
  const inside = (place) => place.every((v) => v >= 0 && v <= 1);
  for (const c of [...s.clips, ...s.overs].filter((x) => x.src === id)) for (const a of c.areas ?? []) {
    const heal = a.heal && healOf(a.heal);
    if (moved) Object.assign(a, written(carried(placeOf(a))));
    if (!heal) continue;
    const from = carried([...heal.from, 0, 0]).slice(0, 2);
    a.heal = healText(from, heal.add);
    // What covers a spot has to fit the photo as it is now; what was cut away covers nothing.
    if (inside(placeOf(a).slice(0, 2))) a.heal = ctx.patch({ id: c.id, src: id, photo: now }, 0, placeOf(a), a.soft ?? SOFT, inside(from) ? from : undefined);
  }
}
// A place from 0 to 1 as an area keeps it.
const written = (place) => Object.fromEntries([['at', place.slice(0, 2)], ['size', place.slice(2).map((v) => Math.max(v, 1e-4))]].map(([k, pair]) => [k, pair.map((v) => `${tidy(v * 100, 2)}%`).join(',')]));
const areaDoes = (a) => a.pixels || a.heal || toneOf(a);
// The same for a photo by itself, with its frame around it.
function inPhoto(size, photo, [x, y]) {
  const [low, high] = [[0, 0], [1, 1]].map((p) => insideFrame(size, photo, p));
  const of = low.map((v, i) => high[i] - v);
  const place = [low[0] + (x / 100) * of[0], low[1] + (y / 100) * of[1]];
  if (place.some((v) => v < 0 || v > 1)) fail(`there is only the frame at ${x}%,${y}% of ${photo.id}`);
  return { place, of };
}
function greyBy(c, [x, y], colour) {
  const most = Math.max(...colour);
  if (most < 0.08) fail(`what is at ${x}%,${y}% of ${c.id} is too dark to tell its colour; name a place that is grey or white`);
  if ((most - Math.min(...colour)) / most > 0.55) fail(`what is at ${x}%,${y}% of ${c.id} is clearly coloured; name a place that is grey or white`);
  const set = Object.fromEntries(Object.entries(neutral(colour)).map(([key, v]) => [key, Math.round(Math.max(-100, Math.min(100, v)))]));
  tint(c, set);
  return `${c.id} ${settings(set)}: what is at ${x}%,${y}% is grey now`;
}

// Clips and photos get the settings that make them look like another one.
function alike(items, other, pixels, ctx) {
  const rest = items.filter((c) => c.id !== other.id);
  if (!rest.length) fail(`${other.id} cannot be made like itself`);
  const [none, look] = [Object.fromEntries(Object.keys(TONE).map((k) => [k, 0])), toneOf(other) ?? {}];
  let goal;
  return bySource(rest, (list) => {
    const [{ src }] = list;
    // What was done to it beyond the plain settings can be done to the others just the same.
    if (src !== other.src) goal ??= pixels([other]).map(grade(Object.fromEntries(Object.entries(look).filter(([k]) => PLAIN.includes(k)))));
    const tone = src === other.src ? look : { ...match(pixels(list), goal), ...Object.fromEntries(Object.entries(look).filter(([k]) => !PLAIN.includes(k))) };
    return { tone: { ...none, ...tone, ...(seeThrough(list[0], ctx) ? noEffects : {}) } };
  });
}

// Levels of 0 are the normal state and are not written down; a fade of 0 is a wish of its own.
function tune(m, set) {
  for (const k of ['vol', 'duck']) {
    if (set[k]) m[k] = set[k];
    else if (set[k] === 0) delete m[k];
  }
  for (const k of ['fade', 'fadein']) if (set[k] !== undefined) m[k] = set[k];
}
const musicLine = (s, m, fps) => `${m.id} ${m.src}${m.hit === undefined ? ` ${span(m.in, m.out, fps)}` : ''} at ${fmt(momentOf(m), fps)}${late(s, momentOf(m), fps)}`;

// How a text comes and goes has other names than the edges of a clip.
const WAYS = { in: 'enter', out: 'leave' };
const LETTERS = ['pos', 'size', 'color', 'font', 'bold', 'italic', 'box', 'outline', 'shadow', 'count', 'fade', 'bar', 'side'];
function style(t, set) {
  for (const k of [...LETTERS, 'in', 'out']) {
    if (set[k] === undefined) continue;
    const key = WAYS[k] ?? k;
    if ((['box', 'fade', 'in', 'out', 'shadow'].includes(k) && !set[k]) || set[k] === '' || (k === 'side' && set[k] === 'left')) delete t[key];
    else t[key] = set[k];
  }
  if (!t.bar) delete t.side;
  if (t.bar && (t.enter || t.leave || t.fade || t.count)) fail('a name comes out of its bar and goes back by itself; in, out, fade and count are for other texts');
  if (t.count && !t.text.includes('#')) fail(`write a # where the number is to stand, e.g. text '# parça' 3-6 count=0..1200`);
}

const brief = (text) => { const s = text.replace(/\s*\n\s*/g, ' / '); return s.length > 40 ? `${s.slice(0, 37)}...` : s; };
const late = (s, at, fps) => (s.clips.length && at >= duration(s) ? ` (starts after the timeline ends at ${fmt(duration(s), fps)})` : '');

function textLine(s, t, fps) {
  const soft = softness(t, fps);
  const less = soft < Math.round((t.fade ?? 0) * fps) ? ` (comes and goes in ${fmt(soft, fps)}s each, half of its time)` : '';
  const runs = t.count ? ` counts from ${counted(t.count, 0)} to ${counted(t.count, 1)}` : '';
  return `${t.id} ${span(t.start, t.end, fps)} "${brief(t.text)}"${runs}${less}${late(s, t.start, fps)}`;
}

// Says which texts, pictures and music moved because the clips under them did.
function overlayNotes(before, after, op, fps) {
  if (/^(over|setover|rmover|text|name|settext|rmtext|captions|say|music|setmusic|rmmusic|duck|canvas|clear|fade)$/.test(op)) return [];
  const notes = [];
  const show = (x) => (x.at === undefined ? span(x.start, x.end, fps) : `at ${fmt(x.at, fps)}`);
  for (const list of ['overs', 'texts', 'music']) {
    for (const [id, was] of before[list]) {
      const now = after[list].find((x) => x.id === id);
      if (!now) notes.push(`${id} removed (it sat on the removed part)`);
      else if (show(now) !== was) notes.push(`${id} ${was} -> ${show(now)}`);
    }
  }
  if (!notes.length) return [];
  const shown = notes.slice(0, 6).join('; ');
  return [`  followed the picture: ${shown}${notes.length > 6 ? `; and ${notes.length - 6} more` : ''}`];
}

export function deriveCanvas({ w, h, fps }) {
  const even = (n) => 2 * Math.round(n / 2 + 1e-9);
  const rate = fps < 23 ? 30 : [24, 25, 30, 50, 60].find((r) => r >= fps - 0.5) ?? 60;
  return { w: even(w), h: even(h), fps: rate, fit: 'cover' };
}
// The first video that was read in has given the timeline its shape. Where that was taken back, or only
// photos had been there, the first one that is added does.
function firstShape(ops, ctx) {
  for (const o of ops) {
    if (o.op === 'canvas') return null;
    const source = o.op === 'add' && ctx.source(o.src);
    if (source?.kind === 'video' && source.w && !source.sticker) return { ...deriveCanvas(source), from: o.src };
  }
  return null;
}

export function applyOps(state, text, ctx) {
  const ops = parseOps(text);
  const s = structuredClone(state);
  const lines = [];
  if (!s.canvas) {
    const { from, ...canvas } = firstShape(ops, ctx) ?? DEFAULT_CANVAS;
    s.canvas = canvas;
    if (from) lines.push(`canvas ${canvas.w}x${canvas.h}@${canvas.fps}, the shape of ${from}`);
  }
  const touched = new Set();
  ops.forEach((op, i) => inOp(i, op.raw, () => {
    const fps = s.canvas.fps;
    const show = (x) => (x.at === undefined ? span(x.start, x.end, fps) : `at ${fmt(x.at, fps)}`);
    const before = Object.fromEntries(['overs', 'texts', 'music'].map((list) => [list, s[list].map((x) => [x.id, show(x)])]));
    const began = new Map(s.music.map((m) => [m.id, m.at]));
    const lasted = duration(s);
    lines.push(APPLY[op.op](s, op, { ctx, fps, touched }), ...overlayNotes(before, s, op.op, fps), ...restsAlong(s, began, lasted, op.op));
  }));
  for (const n of s.notes ?? []) n.end = n.start + 1;
  lines.push(...followOn(s, ctx, touched));
  return { state: s, lines, touched };
}
