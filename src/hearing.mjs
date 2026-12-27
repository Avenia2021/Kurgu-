// What the timeline sounds like, as times and numbers, for agents that cannot hear it.
import { existsSync, readFileSync } from 'node:fs';
import { isSteady } from './audio.mjs';
import { findBeats } from './beat.mjs';
import { nameAll } from './framing.mjs';
import { metas, pcmFile, readLevels, readMeta } from './ingest.mjs';
import { along, gainFor, gainsOf, phrasesOf } from './level.mjs';
import { USUAL } from './ops.mjs';
import { paced } from './pace.mjs';
import { wasDrawn, writeAtomic } from './project.mjs';
import { duration, levelsIn, soundSpans } from './timeline.mjs';
import { fmt } from './timeparse.mjs';
import { profileOf } from './voice.mjs';

export const isOff = (x) => !!x.mute || (x.vol ?? 0) <= -50;

// What is heard besides music, as stretches of its source: every clip, and what lies over the clips
// if its sound is on.
const clipsOf = (state) => soundSpans(state).map(({ c, in: a, out: b, at }) => ({ c, in: a, out: b, at }));
function guests(state) {
  const end = duration(state);
  return state.overs.filter((o) => !isOff(o) && o.start < end).map((o) => ({ c: o, in: o.in, out: o.in + Math.min(o.end, end) - o.start, at: o.start }));
}

function songs(state) {
  const end = duration(state);
  return state.music.filter((m) => m.at < end).map((m) => ({ c: m, in: m.in, out: Math.min(m.out, m.in + end - m.at), at: m.at }));
}
// A narration lies among the music. It is told from it by not stepping back itself, and by its pauses.
const narrations = (state) => songs(state).filter(({ c }) => !c.duck && c.hit === undefined);
export const soundsOf = (state) => [...clipsOf(state), ...guests(state), ...songs(state)].filter(({ c }) => !isOff(c));

// Spans from every voice, on the timeline; those less than "gap" frames apart become one.
function collect(voices, gap, spansOf) {
  const out = [];
  const all = voices.flatMap((v) => spansOf(v).map(([p, q]) => [v.at + Math.max(v.in, p) - v.in, v.at + Math.min(v.out, q) - v.in]));
  for (const [a, b] of all.filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0])) {
    if (out.length && a - out.at(-1)[1] < gap) out.at(-1)[1] = Math.max(out.at(-1)[1], b);
    else out.push([a, b]);
  }
  return out;
}
const frames = (spans, fps) => spans.map(([a, b]) => [a * fps, b * fps]);
// What spans leave free between from and to.
function between(spans, from, to) {
  const out = [];
  for (const [a, b] of [...spans, [to, Infinity]]) {
    if (Math.min(a, to) > from) out.push([from, Math.min(a, to)]);
    from = Math.max(from, b);
  }
  return out;
}

// Where nothing but music makes a sound for as long as a pause in a source.
export function pauseSpans(state, metaOf) {
  const { fps } = state.canvas;
  const quiet = ({ c, ...v }) => {
    const meta = isOff(c) ? null : metaOf(c.src);
    return meta?.audio ? frames(meta.silences, fps) : [[v.in, v.out]];
  };
  const sounds = collect(guests(state), 1, (v) => between(quiet(v), v.in, v.out));
  return collect(clipsOf(state), 1, quiet).flatMap(([a, b]) => between(sounds, a, b)).filter(([a, b]) => b - a >= 0.35 * fps);
}

// Where someone speaks: the sound between the pauses. A click is not speech, and a breath between
// two sentences does not end it.
export function talkSpans(state, metaOf, { narrated = false } = {}) {
  const { fps } = state.canvas;
  return collect([...clipsOf(state), ...guests(state), ...(narrated ? narrations(state) : [])], 1.5 * fps, ({ c, ...v }) => {
    const meta = isOff(c) ? null : metaOf(c.src);
    if (!meta?.audio || isSteady(meta.audio)) return [];
    return between(frames(meta.silences, fps), v.in, v.out).filter(([a, b]) => b - a >= 0.3 * fps);
  });
}

// Noise is told from everything else by the pauses, so where there are none that can go wrong.
export function steadyNotes(p, before) {
  const cleaned = ({ clips, overs, music }) => [...clips, ...overs, ...music].filter((x) => x.denoise);
  const known = new Set(cleaned(before).map((x) => x.src));
  const steady = new Set(cleaned(p.state).map((x) => x.src).filter((id) => { const audio = !known.has(id) && readMeta(p, id)?.audio; return audio && isSteady(audio); }));
  return [...steady].map((id) => `note: the sound of ${id} never gets quiet, so denoise may take away more than its noise; compare both by ear`);
}
// Where nobody speaks nothing can be made clearer; and a noise would come up with the quiet words.
export function levelNotes(p, before) {
  const even = ({ clips, overs, music }) => new Set([...clips, ...overs, ...music].filter((x) => x.level).map((x) => x.src));
  const known = even(before);
  // Who says it of all clips does not mean those in which nobody speaks.
  const { clips } = p.state;
  if (clips.length > 1 && clips.every((c) => c.level || !p.sources[c.src].audio) && clips.some((c) => c.level && existsSync(pcmFile(p, c.src)) && phrasesIn(p, c.src).length)) return [];
  return [...even(p.state)].filter((id) => !known.has(id) && existsSync(pcmFile(p, id)) && !phrasesIn(p, id).length).map((id) => `note: nobody is heard to speak in ${id}; level leaves its sound as it is`);
}
export function clearNotes(p, before) {
  const clear = ({ clips, overs, music }) => [...clips, ...overs, ...music].filter((x) => x.voice);
  const known = new Set(clear(before).map((x) => x.src));
  const items = Map.groupBy(clear(p.state).filter((x) => !known.has(x.src)), (x) => x.src);
  return [...items].flatMap(([id, list]) => {
    if (!existsSync(pcmFile(p, id))) return [];
    const profile = voiceOf(p, id);
    if (!profile) return [`note: there is no voice to be heard in ${id}; voice leaves its sound as it is`];
    const { level, above, noisy } = profile;
    const loud = noisy !== null && level - noisy < 25 && list.filter((x) => !x.denoise);
    return loud.length ? [`note: the noise in ${id} lies only ${Math.round(level - noisy)} dB under the voice, and quiet words bring it up; denoise ${loud.slice(0, 8).map((x) => x.id).join(' ')} first takes it down`] : [];
  });
}

// ---- what is wrong with the voices

// The final is made as loud as others are, and noise that lies less than this under a voice is heard
// in it, dB. Voices may differ by so much before it catches the ear.
const [HEARD, UNEVEN] = [30, 6];

// What is left in the quietest moments of a recording is its noise. That can change, so it is taken
// for every ten seconds of it. The pauses count even where they are cut out of the video: what is
// left then holds nothing but voice.
const PART = 10 * 50;
function floors(levels) {
  const parts = Math.max(1, Math.round(levels.length / PART));
  return Array.from({ length: parts }, (_, k) => {
    const [a, b] = [k * PART, k === parts - 1 ? levels.length : (k + 1) * PART];
    const sound = levels.slice(a, b).filter((x) => x > -90).sort();
    // A voice whose pauses hold nothing at all has no noise.
    return { a, b, db: sound.length < (b - a) * 0.8 ? -Infinity : sound[Math.floor(sound.length * 0.02)] };
  });
}
// The noise under most of the readings from a to b.
function noiseAt(parts, a, b) {
  const under = parts.map((x) => ({ db: x.db, n: Math.min(b, x.b) - Math.max(a, x.a) })).filter((x) => x.n > 0).sort((x, y) => x.db - y.db);
  let half = under.reduce((n, x) => n + x.n, 0) / 2;
  return under.find((x) => (half -= x.n) <= 0)?.db ?? -Infinity;
}

// The readings of a stretch, louder or softer where everybody is made equally loud. from, to: frames of a source of paced().
function readingsIn(p, c, levels, from, to) {
  const { fps } = p.state.canvas;
  const first = Math.floor((from / fps) * 50);
  const part = levels.subarray(first, Math.ceil((to / fps) * 50));
  const phrases = c.level ? phrasesIn(p, c.of ?? c.src) : [];
  if (!phrases.length) return { levels: part, vol: c.vol ?? 0 };
  const [gain, speed] = [along(gainsOf(phrases, c.level)), p.sources[c.src].speed ?? 1];
  return { levels: part.map((v, i) => v + gain(((first + i) / 50) * speed)), vol: c.vol ?? 0 };
}

// Everything that is said on the timeline: [{ c, a, b, loud }], a and b in frames of the timeline, and how loud it was recorded.
// Among the music that was turned down nobody speaks: it lies under something. What was levelled is a voice, or was taken for one.
function sayings(p, metaOf) {
  const { state } = p;
  const { fps } = state.canvas;
  const told = narrations(state).filter(({ c }) => c.level || !(c.vol < 0));
  return [...clipsOf(state), ...guests(state), ...told].flatMap(({ c, in: from, out, at }) => {
    const audio = isOff(c) ? null : metaOf(c.src)?.audio;
    const phrases = audio && !isSteady(audio) ? phrasesIn(p, c.of ?? c.src) : [];
    const k = fps / (p.sources[c.src].speed ?? 1);
    return phrases.flatMap((x) => {
      const [a, b] = [Math.max(from, x.a * k), Math.min(out, x.b * k)];
      return b - a >= 0.3 * fps ? [{ c, a: at + a - from, b: at + b - from, loud: x.loud }] : [];
    });
  });
}

const heardAt = (x, { level, vol = 0 }) => x.loud + (level ? gainFor(x, level) : 0) + vol;
const long = (list) => list.reduce((n, x) => n + x.b - x.a, 0);

// How loud most of that is, and what is much louder or more quiet. set(c): the level and vol of a clip.
function apart(all, set, fps) {
  const list = all.map((x, i) => ({ x, i, at: heardAt(x, set(x.c)), n: x.b - x.a })).sort((a, b) => a.at - b.at);
  let [best, from, to, sum] = [{ sum: 0 }, 0, 0, 0];
  for (const { at, i } of list) {
    while (to < list.length && list[to].at <= at + UNEVEN / 2) sum += list[to++].n;
    while (list[from].at < at - UNEVEN / 2) sum -= list[from++].n;
    // Of two that speak equally long it is the first.
    if (sum > best.sum + 1e-6 || (sum > best.sum - 1e-6 && i < best.i)) best = { sum, i, from, to };
  }
  if (!best.sum) return { others: [] };
  const main = list.slice(best.from, best.to).reduce((s, y) => s + y.at * y.n, 0) / best.sum;
  const others = all.filter((x) => Math.abs(heardAt(x, set(x.c)) - main) >= UNEVEN);
  return { main, others: long(others) < 0.8 * fps ? [] : others };
}

// Whether somebody is much louder or more quiet than most of what is said, and what makes that go away.
function unevenNotes(p, metaOf) {
  const { fps } = p.state.canvas;
  const { clips } = p.state;
  const all = sayings(p, metaOf);
  const { main, others } = apart(all, (c) => c, fps);
  if (!others.length) return [];
  // Everybody gets the level that most of them have. What was set by hand comes on top of it; only where that is what
  // makes the difference it goes. Somebody so far away that level cannot bring them near stays there.
  const speakers = [...new Set(all.map((x) => x.c))];
  const levels = [...Map.groupBy(all.filter((x) => x.c.level), (x) => x.c.level)].sort((a, b) => long(b[1]) - long(a[1]));
  const level = levels[0]?.[0] ?? USUAL;
  const then = (reset) => (c) => ({ level, vol: reset.includes(c) ? 0 : c.vol });
  const near = (x) => Math.abs(heardAt(x, { level }) - level) < 1;
  const left = (reset) => apart(all, then(reset), fps).others;
  const byHand = speakers.filter((c) => c.vol);
  const reset = [[], byHand.filter((c) => left([]).some((x) => x.c === c)), byHand].find((some) => !left(some).some(near)) ?? byHand;
  const wanted = speakers.filter((c) => c.level !== level);
  const still = new Set(left(reset));
  const mended = others.filter((x) => !still.has(x) || Math.abs(heardAt(x, then(reset)(x.c)) - heardAt(x, x.c)) > 1);
  if (long(mended) < 0.8 * fps || !(wanted.length || reset.length)) return [];

  const told = [...Map.groupBy(mended, (x) => `${x.c.id} ${heardAt(x, x.c) > main}`).values()].map((list) => {
    const by = list.reduce((s, x) => s + heardAt(x, x.c) * (x.b - x.a), 0) / long(list) - main;
    const spans = list.sort((x, y) => x.a - y.a).slice(0, 4).map((x) => `${fmt(Math.round(x.a), fps)}-${fmt(Math.round(x.b), fps)}`);
    const maybe = p.state.music.includes(list[0].c) && !list[0].c.level ? ', if that is a voice' : '';
    return `${Math.round(Math.abs(by))} dB ${by > 0 ? 'louder' : 'more quiet'} in ${list[0].c.id} (${spans.join(' ')}${list.length > spans.length ? ` and ${list.length - spans.length} more` : ''})${maybe}`;
  });
  const places = (some) => clips.flatMap((c, i) => (some.includes(c) ? [i] : []));
  const named = (some, every) => [every ? 'all' : nameAll(clips, places(some)), ...some.filter((c) => !clips.includes(c)).map((c) => c.id)].filter(Boolean).join(' ');
  const every = places(wanted).length > 1 && places(wanted).length === places(speakers).length;
  const help = [...(wanted.length ? [`level ${named(wanted, every)}${levels.length || level !== USUAL ? ` ${level}` : ''}`] : []), ...(reset.length ? [`vol ${named(reset)} 0`] : [])];
  return [`note: not equally loud: most is said at ${Math.round(main)} dB, but ${told.slice(0, 5).join(', ')}${told.length > 5 ? ` and in ${told.length - 5} more` : ''}; ${help.join('; ')}`];
}

export function voiceNotes(project) {
  const p = paced(project);
  const { state } = p;
  const { fps } = state.canvas;
  const [recordings, noise] = [new Map(), new Map()];
  const [metaOf, own] = [metas(p), metas(project)];
  for (const { c, in: from, out } of [...clipsOf(state), ...guests(state)]) {
    // What a drawing sounds like was written: its wind is no noise.
    const audio = isOff(c) || c.denoise || wasDrawn(p, c.src) ? null : metaOf(c.src)?.audio;
    if (!audio || isSteady(audio)) continue;
    const name = c.of ?? c.src;
    const [parts, speed] = [recordings.get(name) ?? floors(readLevels(project, name)), p.sources[c.src].speed ?? 1];
    recordings.set(name, parts);
    const under = Math.round(own(name).audio.speech - noiseAt(parts, ((from * speed) / fps) * 50, ((out * speed) / fps) * 50));
    if (under < HEARD) noise.set(name, { under: Math.min(under, noise.get(name)?.under ?? under), items: [...(noise.get(name)?.items ?? []), c] });
  }
  const ids = (items) => (items.length > 8 ? `${items.slice(0, 8).map((c) => c.id).join(' ')} (and ${items.length - 8} more)` : items.map((c) => c.id).join(' '));
  const noisy = [...noise].map(([name, { under, items }]) => `note: the noise in ${name} lies only ${under} dB under the voice; denoise ${ids(items)} takes it down`);
  return [...noisy, ...unevenNotes(p, metaOf)];
}

// ---- how loud the music is next to the clips

const QUIET = -70;
// Under speech music should be this far down, dB; nearer than CLOSE it makes words hard to follow.
const [UNDER_TALK, CLOSE] = [17.5, 12];
// Between the words it may come up to just below the clips.
const UNDER_REST = 5;

// The level the loud parts reach, over all readings together.
function loud(readings) {
  const all = Float32Array.from(readings.flatMap(({ levels, vol }) => Array.from(levels, (x) => x + vol))).sort();
  return all.length ? all[Math.min(all.length - 1, Math.floor(0.95 * all.length))] : -Infinity;
}

// How far each piece of music lies under the clips. Both are measured the same way, and only where
// words are; a pause or a click would make any music look far too loud. Clips without a quiet
// moment may hold words in their noise, so without other words they are compared as a whole.
function balance(p, state, metaOf) {
  const [clips, all] = [talkSpans(state, metaOf), talkSpans(state, metaOf, { narrated: true })];
  const { fps } = state.canvas;
  const known = new Map();
  const readings = (x, from, to) => {
    if (isOff(x) || to <= from) return [];
    if (!known.has(x.src)) known.set(x.src, metaOf(x.src)?.audio ? readLevels(p, x.src) : null);
    if (!known.get(x.src)) return [];
    const got = readingsIn(p, x, known.get(x.src), from, to);
    return got.levels.length ? [got] : [];
  };
  const steady = (c) => { const audio = metaOf(c.src)?.audio; return !!audio && isSteady(audio); };
  const [voices, told] = [[...clipsOf(state), ...guests(state)], narrations(state)];
  const end = duration(state);
  return state.music.filter((m) => !isOff(m) && m.at < end && m.hit === undefined).map((m) => {
    const stop = Math.min(end, m.at + m.out - m.in);
    // Only what steps back for a narration is compared with it.
    const words = (m.duck ? all : clips).map(([a, b]) => [Math.max(a, m.at), Math.min(b, stop)]).filter(([a, b]) => b > a);
    const where = words.length ? words : [[m.at, stop]];
    const own = loud(where.flatMap(([a, b]) => levelsIn(m, a, b).flatMap((x) => readings({ ...m, vol: x.db }, m.in + x.a - m.at, m.in + x.b - m.at))));
    const heard = [...voices, ...(m.duck ? told : [])].filter(({ c }) => words.length || steady(c));
    const others = loud(where.flatMap(([a, b]) => heard.flatMap((v) => readings(v.c, v.in + Math.max(0, a - v.at), Math.min(v.out, v.in + b - v.at)))));
    return { m, words, under: own > QUIET && others > QUIET ? others - own : null };
  });
}

export function musicNotes(project, wanted = project.state) {
  const p = paced(project, wanted);
  const { state } = p;
  if (!state.music.length || !state.clips.length) return [];
  const { fps } = state.canvas;
  const metaOf = metas(p);
  const whose = narrations(state).some(({ c }) => !isOff(c) && metaOf(c.src)?.audio && !isSteady(metaOf(c.src).audio)) ? 'the voices' : 'the clips\' own sound';
  const level = (x) => `${Math.round(Math.abs(x))} dB ${x < 0 ? 'over' : 'under'}`;
  return balance(p, state, metaOf).flatMap(({ m, words, under }) => {
    const [vol, duck] = [m.vol ?? 0, m.duck ?? 0];
    if (duck && !words.length) return [`note: music ${m.id} is never lowered: no clip under it holds speech that stands out from its noise`];
    if (under === null) return [];
    if (!words.length) return [`note: music ${m.id} plays about ${level(under)} the clips' own sound`];
    const spans = words.slice(0, 6).map(([a, b]) => `${fmt(a, fps)}-${fmt(b, fps)}`).join(' ') + (words.length > 6 ? ` ... ${words.length - 6} more` : '');
    let note = `note: music ${m.id} plays about ${level(under + duck)} ${duck ? whose : 'the clips\' own sound'} while they speak (${spans})`;
    if (duck) note += `, ${level(under)} it otherwise`;
    if (under + duck < CLOSE) {
      const lower = under < UNDER_REST ? Math.max(-60, Math.round(vol + under - UNDER_REST)) : vol;
      note += `; 15 to 20 is usual: ${lower === vol ? '' : `vol ${m.id} ${lower}; `}duck ${m.id} ${Math.min(40, Math.round(UNDER_TALK - under - vol + lower))}`;
    }
    return [note];
  });
}

// What the voice of a source is like, null if nobody speaks there. Raise the version when that is measured in another way.
const VOICE = 1;
export function voiceOf(p, id) {
  const [sig, file] = [readMeta(p, id)?.sig, p.at('src', id, 'voice.json')];
  try {
    const known = JSON.parse(readFileSync(file, 'utf8'));
    if (known.version === VOICE && known.sig === sig) return known.profile;
  } catch { /* not measured yet */ }
  const profile = profileOf(pcmFile(p, id));
  writeAtomic(file, JSON.stringify({ version: VOICE, sig, profile }));
  return profile;
}

// Who speaks when in a source and how loud (level.mjs), looked for once. Raise the version when that is found in another way.
const PHRASES = 1;
const spoken = new WeakMap(); // many clips of one project ask for the same few recordings
export function phrasesIn(p, id) {
  if (!spoken.has(p)) spoken.set(p, new Map());
  const known = spoken.get(p);
  if (!known.has(id)) known.set(id, phrasesKept(p, id));
  return known.get(id);
}
function phrasesKept(p, id) {
  const [sig, file] = [readMeta(p, id)?.sig, p.at('src', id, 'phrases.json')];
  try {
    const known = JSON.parse(readFileSync(file, 'utf8'));
    if (known.version === PHRASES && known.sig === sig) return known.phrases;
  } catch { /* not looked for yet */ }
  const phrases = phrasesOf(pcmFile(p, id));
  writeAtomic(file, JSON.stringify({ version: PHRASES, sig, phrases }));
  return phrases;
}

// How much louder level makes most of what is said in a source, dB.
export function raisedBy(p, id, level) {
  const list = (level ? phrasesIn(p, id) : []).map((x) => ({ by: gainFor(x, level), n: x.b - x.a })).sort((x, y) => x.by - y.by);
  let half = list.reduce((n, x) => n + x.n, 0) / 2;
  return list.find((x) => (half -= x.n) <= 0)?.by ?? 0;
}

// The beats of a source, which are looked for once. Raise the version when they are found in another way.
const BEATS = 2;
export function beatsOf(p, id) {
  const meta = readMeta(p, id);
  if (!meta?.audio) return null;
  const file = p.at('src', id, 'beats.json');
  try {
    const known = JSON.parse(readFileSync(file, 'utf8'));
    if (known.version === BEATS && known.sig === meta.sig) return known;
  } catch { /* not looked for yet */ }
  const { sure, bpm, beats, accents, parts } = findBeats(pcmFile(p, id));
  const round = (v, n) => Math.round(v * n) / n;
  const found = { version: BEATS, sig: meta.sig, sure: round(sure, 100), bpm: round(bpm, 10), beats: beats.map((t) => round(t, 1000)), accents: accents.map((a) => round(a, 100)), parts: parts.map((x) => ({ from: x.from, bpm: round(x.bpm, 10) })) };
  writeAtomic(file, JSON.stringify(found));
  return found;
}
