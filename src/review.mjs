// Looks at the whole video as somebody does who sees it for the first time: how it begins, how fast it goes, whether the
// titles can be read, what jumps, what comes twice, how it sounds. All of that is measured. Whether it tells what it should
// nobody can measure.
import { analysePcm, mixToWav, silenceSpans, WAV_HEAD } from './audio.mjs';
import { examine } from './check.mjs';
import { lightsOf, untouched } from './exposure.mjs';
import { faultNotes } from './faults.mjs';
import { framingNotes, nameAll } from './framing.mjs';
import { developedSize, shapedSize, SHAPES } from './geometry.mjs';
import { isOff, musicNotes, talkSpans, voiceNotes } from './hearing.mjs';
import { CALM as STILL, closerThan, liveliness, middle as typical, SHAKY, steadiness, troublesIn } from './judge.mjs';
import { deliver, drawSheet, labelRoom, profile, sheetLayout, sizeLine, withFiles } from './look.mjs';
import { baseScale, ends, moves } from './motion.mjs';
import { boxOf, covers, fitOf } from './over.mjs';
import { twice } from './repeats.mjs';
import { momentsIn } from './shots.mjs';
import { alike, sightOf } from './sight.mjs';
import { untold } from './speech.mjs';
import { steadiedOf, Unmeasured } from './steady.mjs';
import { bandOf, meet, prepareText } from './text.mjs';
import { clipStarts, isContinuous, melting, seenParts } from './timeline.mjs';
import { UserError } from './errors.mjs';
import { readFrames } from './ff.mjs';
import { proxyFile } from './ingest.mjs';
import { isDrawn, originOf } from './project.mjs';
import { fmt } from './timeparse.mjs';
import { toneOf } from './tone.mjs';

// So many frames are drawn, and so many lines told of what is to be mended and of what is to be thought about.
const [FRAMES, MENDS, THOUGHTS] = [24, 8, 12];
// Quieter than this nothing is heard, dB.
const SILENT = -55;
// So much of a video may be silent in short pieces before it sounds as if it broke off.
const BROKEN = 0.3;
// And so long a hole is heard in a drawn film, in seconds.
const HOLE = 0.6;
// What is seen for less than so many seconds flashes by, and is told as that.
const FLASH = 0.3;

const seconds = (n) => n.toFixed(1);
const some = (list, n) => `${list.slice(0, n).join(' ')}${list.length > n ? ` (+${list.length - n} more)` : ''}`;
// Clips and pictures that lie over them, by their names: c1..c4 o2.
const nameThem = ({ clips }, list) => [nameAll(clips, list.map((c) => clips.indexOf(c)).filter((i) => i >= 0)), ...list.filter((c) => !clips.includes(c)).map((c) => c.id)].filter(Boolean).join(' ');
const middle = (list) => list.toSorted((a, b) => a - b)[list.length >> 1];

// ---- what is seen and heard

const PLAIN = { zoom: 1 };
// What was drawn has the colours and the movement somebody wrote: no advice for a camera.
const wasDrawn = (p, id) => { const of = originOf(p, id); return !!p.sources[of] && isDrawn(p, of); };
const framed = (a, b) => ['fit', 'x', 'y', 'zoom', ...SHAPES].every((k) => (a[k] ?? PLAIN[k] ?? 0) === (b[k] ?? PLAIN[k] ?? 0));

// The timeline cut up where the picture changes: shots, each made of parts { c, s, a, b, from, to }, a clip or a picture
// that hides the clips, its source, which frames of that are seen, and when.
function shotsIn({ state, fps, sources }) {
  const parts = seenParts(state).flatMap(({ c, at, from, to }) => {
    const s = sources.get(c.src);
    const [a, b] = [from, to].map((f) => c.in + f - at);
    const all = s.meta.scenes.map((t) => Math.round(t * fps));
    const scenes = all.filter((f) => f > a && f < b);
    return [a, ...scenes].map((f, k) => ({ c, s, a: f, b: scenes[k] ?? b, from: from + f - a, to: from + (scenes[k] ?? b) - a, scene: k > 0 || all.includes(a) }));
  });
  const shots = [];
  for (const x of parts) {
    const last = shots.at(-1)?.parts.at(-1);
    const goesOn = last && !x.scene && isContinuous(last.c, x.c) && (framed(last.c, x.c) || moves(last.c) || moves(x.c));
    if (goesOn) shots.at(-1).parts.push(x); else shots.push({ parts: [x] });
  }
  return shots.map((shot) => ({ ...shot, from: shot.parts[0].from, to: shot.parts.at(-1).to }));
}

// The moments of a shot, a quarter of a second each, and whether nothing at all moves in them.
const momentsOf = ({ parts }, fps) => parts.flatMap(({ c, s: { sight, meta }, a, b, from, to }) => {
  if (meta.kind === 'image') return [{ from, to, calm: !moves(c) }];
  const [k0, k1] = momentsIn(sight, fps, a, b);
  return Array.from({ length: k1 - k0 }, (_, i) => k0 + i).map((k) => {
    const calm = !moves(c) && liveliness(sight.change[k]) < 8 && Math.hypot(sight.dx[k], sight.dy[k]) < 0.3 && Math.abs(sight.grow[k]) < 0.3;
    const [x, y] = [k, k + 1].map((n) => Math.min(to, Math.max(from, from + n * sight.every * fps - a)));
    return { from: x, to: k === k1 - 1 ? to : y, calm };
  });
});

async function watch(p, x) {
  const { view, played, metaOf, end } = x;
  const { state } = played;
  const { fps } = view;
  const sources = new Map();
  for (const id of new Set([...state.clips, ...state.overs.filter((o) => !o.pos)].map((c) => c.src))) sources.set(id, { id, meta: metaOf(id), sight: await sightOf(played, id) });
  const shots = shotsIn({ state, fps, sources });
  for (const shot of shots) shot.moments = momentsOf(shot, fps);

  const { own, music, sounds } = await view.wave();
  const items = [...own, ...music];
  const heard = await withFiles(played, ['review.wav'], async (wav) => {
    if (!items.length) return null;
    const { over, most } = mixToWav({ fps, from: 0, frames: end, items, out: played.at(wav) });
    return { over, most, levels: analysePcm(played.at(wav), { skip: WAV_HEAD }).levels };
  });
  const silent = heard ? silenceSpans(heard.levels, { min: 0.3, db: SILENT }).spans.map((s) => s.map((t) => Math.min(end, Math.round(t * fps)))) : [[0, end]];
  // The second of its source that is seen at a frame of the timeline.
  const sourceTime = ({ c, a, from }, f) => fmt((a + f - from) * (played.sources[c.src].speed ?? 1), fps);
  return { ...x, p, state, fps, shots, soft: melting(state), sounds, heard, silent, mute: silent.some(([a, b]) => a === 0 && b >= end - 1), talk: talkSpans(state, metaOf, { narrated: true }), sourceTime };
}

// ---- what there is to say about it; each thing is { at, text }, at the frame or the frames from where to where, and all
// the places if there are several

const beside = (f) => [f - 1, f + 1];

// Of what is wrong in the same way at more than so many places there is one line; kurgu check has them all.
const MANY = 3;
const KINDS = {
  word: (n) => [`${n} edges of clips lie inside a word`, 'where to cut instead'],
  sound: (n) => [`${n} edges of clips lie inside sound, maybe mid-word`, 'where the next pause is'],
  short: (n) => [`${n} clips are shorter than 0.25s`, 'which they are'],
  flash: (n) => [`a few frames of another scene flash by ${n} times`, 'how to lose them'],
};
function gathered(list, fps) {
  const kinds = Map.groupBy(list, (n) => n.kind);
  return list.flatMap((note) => {
    const all = kinds.get(note.kind);
    if (!note.kind || all.length <= MANY) return [note];
    if (note !== all[0]) return [];
    const [what, more] = KINDS[note.kind](all.length);
    return [{ at: note.at, all: all.map((n) => beside(n.at)), text: `${what}, at ${some([...new Set(all.map((n) => fmt(n.at, fps)))], 6)}; kurgu check tells ${more}` }];
  });
}

// Whoever sees nothing happen goes on to the next video.
function beginning({ state, shots: [first], silent, fps, sourceTime }) {
  const moving = first.moments.find((m) => !m.calm);
  const quiet = silent[0]?.[0] <= 0.1 * fps ? silent[0][1] : 0;
  const n = Math.round(Math.min(moving?.from ?? first.to, quiet, ...[...state.texts, ...state.overs].map((x) => x.start)));
  if (n < 1.5 * fps) return [];
  const part = first.parts[0];
  const rest = first.to - n;
  const help = part.s.meta.kind === 'video' && first.parts.length === 1 && rest >= fps ? `trim ${part.c.id} in=${sourceTime(part, n)}` : 'a title, a sound or another picture first would hold who watches';
  return [{ at: [0, n], text: `nothing moves and nothing is heard for the first ${seconds(n / fps)}s; ${help}` }];
}

function silences({ played, shots, state, silent, mute, end, fps }, begun) {
  if (mute) return [{ text: 'there is no sound at all; music or a voice would help: kurgu ingest <file>, then music <name>' }];
  const from = begun[0]?.at[1] ?? 0;
  const holes = silent.map(([a, b]) => [Math.max(a, from), b]).filter(([a, b]) => b - a >= 2 * fps);
  const t = (f) => fmt(f, fps);
  if (!holes.length) {
    // None is long, but together they are much of the video. Pauses in what is said are less than that.
    const short = silent.map(([a, b]) => [Math.max(a, from), b]).filter(([a, b]) => b - a >= 0.45 * fps);
    const sum = short.reduce((n, [a, b]) => n + b - a, 0);
    if (short.length < 3 || sum < BROKEN * end) {
      // In a drawn film nothing is heard but what somebody has written; a hole in it is one that was forgotten.
      const holes = !shots.every((s) => s.parts.every(({ c }) => wasDrawn(played, c.src))) ? [] : short.filter(([a, b]) => b - a >= HOLE * fps);
      return holes.length ? [{ at: holes[0], all: holes, text: `nothing is heard at ${some(holes.map(([a, b]) => `${t(a)}-${t(b)}`), 5)}; the sound of the place (k.bed) would carry over that, unless the silence is the point` }] : [];
    }
    return [{ at: short[0], all: short, text: `the sound breaks off again and again: nothing is heard for ${seconds(sum / fps)}s of ${seconds(end / fps)}s (${some(short.map(([a, b]) => `${t(a)}-${t(b)}`), 6)}); music, or the sound of the place (in a drawing k.bed), would lie under all of it` }];
  }
  const last = state.music.filter((m) => !isOff(m)).map((m) => ({ id: m.id, at: m.at + m.out - m.in })).find((m) => holes.at(-1)[1] >= end - 1 && Math.abs(m.at - holes.at(-1)[0]) <= fps);
  return [{ at: holes[0], text: `nothing is heard at ${some(holes.map(([a, b]) => `${t(a)}-${t(b)}`), 5)}${last ? `; ${last.id} ends at ${t(last.at)}, before the video does` : ''}; music, or the sound of the place, would carry over that` }];
}

// Whoever reads and looks at a picture at the same time takes in so many letters a second, after half a second to begin with.
const LETTERS = 15;
const DARK = new Set('black navy maroon indigo midnightblue darkblue darkgreen darkred darkslategray darkslateblue darkolivegreen darkmagenta purple blue mediumblue brown saddlebrown'.split(' '));
const isDark = (color = 'white') => (color[0] === '#' ? [0.2126, 0.7152, 0.0722].reduce((n, k, i) => n + (k * parseInt(color.slice(1 + 2 * i, 3 + 2 * i), 16)) / 255, 0) < 0.35 : DARK.has(color.toLowerCase()));

// How bright it is behind a title, from 0 to 1: the part of the small copy where it stands.
function behind({ shots, fps }, t) {
  const shot = shots.find((s) => t.start < s.to) ?? shots.at(-1);
  const { s: { sight, meta }, a, from } = shot.parts[0];
  const print = sight.print(meta.kind === 'image' ? 0 : momentsIn(sight, fps, a + t.start - from, a + t.start - from + 1)[0]);
  const [r0, r1] = { top: [1, 3], center: [3, 6], bottom: [6, 8] }[bandOf(t.pos)];
  let sum = 0;
  for (let i = r0 * 16; i < r1 * 16; i++) sum += (print[i * 3] - 16) / 219;
  return sum / (16 * (r1 - r0));
}

function titles(x) {
  const { p, state, shots, fps, end } = x;
  const { canvas, texts } = state;
  const t = (f) => fmt(f, fps);
  const usual = Math.min(canvas.w * 0.06, canvas.h * 0.05);
  const edges = shots.slice(1).map((s) => s.from).filter((f) => !x.soft.has(f));
  return texts.filter((x) => x.start < end).flatMap((title) => {
    const { id, start } = title;
    const stop = Math.min(title.end, end);
    const said = [];
    const tell = (text) => said.push({ at: [start, stop], text });

    // It has to stay long enough, and a title that comes or goes a few frames beside a cut looks like a mistake, unless it
    // fades. One range mends both.
    const need = 0.5 + title.text.length / LETTERS;
    const readable = (n) => n >= 0.7 * need * fps;
    const few = Math.floor(0.2 * fps);
    const near = (f) => (title.fade || edges.includes(f) ? undefined : edges.find((e) => Math.abs(e - f) <= few));
    const [a, b] = [near(start), near(stop)];
    let [from, to] = [a ?? start, b ?? stop];
    if (!readable(to - from)) {
      const room = Math.min(end, ...texts.filter((o) => o !== title && o.start >= title.end && meet(p, o, title)).map((o) => o.start));
      to = from + Math.ceil(need * fps);
      const cut = near(to);
      if (cut !== undefined) to = readable(cut - from) ? cut : cut + few + 1;
      to = Math.min(room, to);
    }
    const fits = readable(to - from);
    const words = title.text.split(/\s+/).filter(Boolean).length;
    const short = !readable(stop - start) && `is there for ${seconds((stop - start) / fps)}s, but its ${words} ${words === 1 ? 'word takes' : 'words take'} about ${seconds(need)}s to read`;
    const how = (f, e, verb) => `${verb} ${fmt(Math.abs(e - f), fps)}s ${e > f ? 'before' : 'after'} the cut at ${t(e)}`;
    const beside = [a !== undefined && how(start, a, 'comes'), b !== undefined && how(stop, b, 'goes')].filter(Boolean).join(' and ');
    if (short && !fits) tell(`${id} ${short}; say it in fewer words`);
    if (fits && (short || beside)) tell(`${id} ${[short, beside].filter(Boolean).join(', and ')}; settext ${id} range=${t(from)}-${t(to)}`);
    else if (beside && (b ?? stop) > (a ?? start)) tell(`${id} ${beside}; settext ${id} range=${t(a ?? start)}-${t(b ?? stop)}`);

    const { size } = prepareText(p, title);
    if (size < 0.6 * usual) {
      const small = `the letters of ${id} are ${size} pixels high, ${seconds((100 * size) / canvas.h)}% of the picture; on a phone nobody can read that`;
      tell((title.size ?? 0.06 * canvas.h) < 0.6 * usual ? `${small}; settext ${id} size=${Math.round(usual)}` : `${small}, because there are so many; divide it into several titles`);
    }

    if (isDark(title.color) && (title.box || behind(x, title) < 0.35)) tell(`${id} has dark letters ${title.box ? 'in a dark box' : 'on a dark picture'}; settext ${id} color=white`);
    return said;
  });
}

// How alike the pictures are on both sides of the cut at which shot i begins.
function alikeAt({ shots, fps }, i) {
  const [l, r] = [shots[i - 1].parts.at(-1), shots[i].parts[0]];
  const [u, v] = [[l, l.b - 1], [r, r.a]].map(([{ s }, f]) => s.sight.print(s.meta.kind === 'image' ? 0 : momentsIn(s.sight, fps, f, f + 1)[0]));
  return alike(u, v);
}

// How large the picture of a clip is without its zoom: the pixels that are left of it, how many times they are enlarged to
// fill the frame, and how many times they would be if nothing was cut off.
function fullSize({ p, state: { canvas }, played }, c) {
  const [source, photo] = [played.sources[c.src], p.state.photos[c.src]];
  const { w: W, h: H } = boxOf(c, canvas);
  const of = (x, y) => { const { w, h } = shapedSize(developedSize(source, x), y); return { w, h, base: baseScale({ sw: w, sh: h, W, H }, fitOf(c, canvas)) }; };
  return { source, ...of(photo, c), uncut: of(photo && { ...photo, crop: undefined }, { ...c, crop: undefined }).base };
}
// From here on, of the pixels a picture has, it looks soft.
const SOFT = 2;
const down = (v) => Math.floor(100 * v + 1e-6) / 100;
// How far a clip can come closer before it looks soft. One that is soft as it is does not get worse by a little.
const closest = (x, c) => { const { base } = fullSize(x, c); return base > SOFT ? 5 : Math.min(5, down(SOFT / base)); };

// Two pieces of one take side by side: somebody jumps from one place to the other.
function jumps(x) {
  const { state, shots, soft, fps } = x;
  const found = shots.slice(1).flatMap((right, i) => {
    const [l, r] = [shots[i].parts.at(-1), right.parts[0]];
    if (soft.has(r.from) || l.c === r.c || isContinuous(l.c, r.c) || l.s.meta.kind === 'image' || (l.c.of ?? l.c.src) !== (r.c.of ?? r.c.src) || !framed(l.c, r.c) || moves(l.c) || moves(r.c)) return [];
    return alikeAt(x, i + 1) >= 0.85 ? [{ at: r.from, left: l.c, right: r.c }] : [];
  });
  if (!found.length) return [];
  // Every second one of those that follow each other comes closer.
  const near = new Set();
  for (const { left, right } of found) if (!near.has(left)) near.add(right);
  const now = near.values().next().value.zoom ?? 1;
  const zoom = Math.min(Number((now * 1.2).toFixed(2)), ...[...near].map((c) => closest(x, c)));
  const places = [...near].filter((c) => state.clips.includes(c)).map((c) => state.clips.indexOf(c));
  const more = found.length > 1;
  return [{ at: found[0].at, all: found.map((f) => beside(f.at)), text: `the picture jumps at ${some(found.map((f) => fmt(f.at, fps)), 6)}: one view with a piece missing. In talk that is usual; to make it look meant come closer ${more ? 'in every second piece' : 'in one of them'}${places.length && zoom >= 1.08 * now ? `; fit ${nameAll(state.clips, places)} zoom=${zoom}` : ''}` }];
}

// How long one picture may stay before who watches gets tired of it, in seconds: a photo that does not move, a film in which
// nothing moves, one in which nobody speaks, and somebody who speaks.
const [PHOTO, CALM, WORDLESS, TALK] = [5, 8, 15, 30];
// So much of a picture in which nothing moves is left, in seconds.
const LEFT = 4;
// The longest part of a shot over which nothing lies that would hold who watches: no title, no other picture. What lies
// over more than the shot is a sign in a corner.
function bareIn({ texts, overs }, { from, to }) {
  const held = [...texts, ...overs.filter((o) => !covers(o))].filter((x) => x.start < to && x.end > from && !(x.start < from && x.end > to)).sort((x, y) => x.start - y.start);
  let [best, last] = [[from, from], from];
  for (const { start, end } of [...held, { start: to, end: to }]) {
    if (start - last > best[1] - best[0]) best = [last, start];
    last = Math.max(last, end);
  }
  return best;
}
// How a photo may move: closer, as far as it has the pixels for it, or else away.
function drift(x, c) {
  const [now, most] = [Math.max(...ends(c.zoom ?? 1)), closest(x, c)];
  const to = Math.min(now * 1.15, most);
  if (to >= 1.05 * now) return `${now}..${down(to)}`;
  return now > 1.05 ? `${now}..${Math.max(1, Number((now / 1.15).toFixed(2)))}` : null;
}
function pace(x) {
  const { state, shots, talk, fps, sourceTime } = x;
  const found = [];
  const photos = [];
  for (const shot of shots) {
    const { parts, from, to, moments } = shot;
    const long = (to - from) / fps;
    const [{ c, s }] = parts;
    const ids = some([...new Set(parts.map((x) => x.c.id))], 6);
    const spoken = talk.reduce((n, [a, b]) => n + Math.max(0, Math.min(b, to) - Math.max(a, from)), 0) / (to - from);
    const calm = moments.every((m) => m.calm);
    if (s.meta.kind === 'image') {
      if (calm && long >= PHOTO && spoken < 0.5) photos.push({ c, at: [from, to], long });
      continue;
    }
    if (spoken >= 0.4) { if (long >= TALK) found.push({ at: [from, to], long, text: `somebody speaks for ${seconds(long)}s and ${ids} shows${parts.length > 1 ? ' all the time' : ''} the same picture; lay other pictures over it (over), or split it and come closer in every second part` }); continue; }
    const best = `kurgu best ${c.of ?? c.src} ${sourceTime(parts[0], from)}-${sourceTime(parts.at(-1), to)} 5`;
    const [a, b] = calm ? bareIn(state, shot) : [0, 0];
    if (b - a >= CALM * fps) {
      const left = a + LEFT * fps;
      const isClip = parts.every((y) => state.clips.includes(y.c));
      const alone = !isClip && parts.length === 1 && c.start === from && a === from && b === to;
      found.push({ at: [from, to], long, text: `nothing moves in ${ids} for ${seconds(long)}s and nobody speaks, which is long${isClip ? `; cut ${fmt(left, fps)}-${fmt(b, fps)}` : alone ? `; setover ${c.id} ${fmt(c.in, fps)}-${fmt(c.in + LEFT * fps, fps)}` : ''}` });
    }
    else if (long >= WORDLESS) found.push({ at: [from, to], long, text: `${ids} goes on for ${seconds(long)}s without a cut and nobody speaks; 3 to 8 are usual; its best part: ${best}` });
  }
  if (photos.length) {
    const clips = photos.map((x) => x.c);
    const names = nameThem(state, clips);
    // Those that move in the same way are one operation; pictures over the clips have one each.
    const ways = Map.groupBy(clips.flatMap((c) => { const zoom = drift(x, c); return zoom ? [{ c, zoom }] : []; }), ({ c, zoom }) => (state.clips.includes(c) ? zoom : c.id));
    const ops = [...ways.values()].map((list) => `${state.clips.includes(list[0].c) ? 'fit' : 'setover'} ${nameThem(state, list.map((y) => y.c))} zoom=${list[0].zoom}`);
    found.push({ at: photos[0].at, all: photos.map((x) => x.at), long: 0, text: `${names} ${clips.length > 1 ? 'are photos that stand' : 'is a photo that stands'} still for ${seconds(Math.min(...photos.map((x) => x.long)))}s${clips.length > 1 ? ' and more' : ''}; let ${clips.length > 1 ? 'them' : 'it'} move${ops.length ? `; ${ops.slice(0, 6).join('; ')}` : ''}` });
  }
  return found.sort((x, y) => y.long - x.long);
}

// Whether a clip that is held still trembles all the same, because it may not come closer.
function trembles(p, clip) {
  try { const found = steadiedOf(p, p.state, [clip], clip.steady.most); return !!found && steadiness(found.is) < SHAKY; } catch (e) { if (e instanceof Unmeasured) return false; throw e; }
}

// Whether steady was tried on a clip and found nothing to do: water, or a wall with nothing on it, gives nothing to hold on to.
function futile(p, clip) {
  try { const found = steadiedOf(p, p.state, [clip], 10); return !found || steadiness(found.was) >= STILL; } catch (e) { if (e instanceof Unmeasured) return false; throw e; }
}

function faults({ p, played, shots, fps }) {
  const [bad, seen] = [new Map([['blurred', new Map()], ['shaky', new Map()]]), new Map()];
  for (const { c, s: { sight, meta }, a, b, from, to } of shots.filter((x) => x.to - x.from >= FLASH * fps).flatMap((x) => x.parts)) {
    if (wasDrawn(played, c.src)) continue;
    seen.set(c, (seen.get(c) ?? 0) + to - from);
    const still = meta.kind === 'image';
    for (const { name, all, spans } of troublesIn(sight, ...(still ? [0, 1] : momentsIn(sight, fps, a, b)))) {
      // What is held still already mostly does not shake any more.
      if (!bad.has(name) || (name === 'shaky' && c.steady && !trembles(p, c))) continue;
      const of = bad.get(name);
      if (!of.has(c)) of.set(c, { id: c.id, src: !still && (c.of ?? c.src), spans: [] });
      for (const span of all ? [[from, to]] : spans.map((x) => x.map((k) => Math.round(Math.min(to, Math.max(from, from + k * sight.every * fps - a)))))) {
        const last = of.get(c).spans.at(-1);
        if (last?.[1] === span[0]) last[1] = span[1]; else of.get(c).spans.push([...span]);
      }
    }
  }
  const all = [...bad.values()].flatMap((of) => [...of.values()]);
  if (!all.length) return [];
  const mend = [];
  const said = [...bad].flatMap(([name, of]) => {
    const isWhole = ([c, { spans }]) => spans.reduce((n, [a, b]) => n + b - a, 0) >= 0.8 * seen.get(c);
    const ids = [...of].filter(isWhole).map(([, x]) => x.id);
    const parts = [...of].filter((x) => !isWhole(x)).map(([, { id, spans }]) => `${id} is ${name} at ${some(spans.map((s) => s.map((f) => fmt(f, fps)).join('-')), 3)}`);
    const told = [...(ids.length ? [`${some(ids, 8)} ${ids.length > 1 ? 'are' : 'is'} ${name}`] : []), ...parts.slice(0, 4), ...(parts.length > 4 ? [`${parts.length - 4} more are ${name} for a while`] : [])];
    if (name === 'shaky') for (const [more, list] of Map.groupBy([...of.keys()].filter((c) => c.steady || !futile(p, c)), (c) => (c.steady ? closerThan(c.steady.most) : ''))) {
      if (more !== undefined) mend.push(`; steady ${list.slice(0, 8).map((c) => c.id).join(' ')}${more && ` ${more}`}`);
    }
    return told;
  });
  const films = [...new Set(all.flatMap((x) => x.src || []))];
  const spans = all.flatMap((x) => x.spans).sort((a, b) => a[0] - b[0]);
  return [{ at: spans[0], all: spans, text: `${said.join(', ')}${mend.join('')}${films.length ? `; what else there is: kurgu shots ${films.slice(0, 4).join(' ')}` : ''}` }];
}

// Clips that were held in the hand: not so bad that it hurts, but it is seen, and it can be taken out.
// A camera on a gimbal has 96 and more, one that lies quietly in two hands 85 to 90.
const TREMBLING = 80;
function handheld({ p, played, shots, fps }) {
  const seen = new Map();
  for (const { c, s: { sight, meta }, a, b, from, to } of shots.filter((x) => x.to - x.from >= FLASH * fps).flatMap((x) => x.parts)) {
    if (meta.kind === 'image' || c.steady || wasDrawn(played, c.src)) continue;
    const it = seen.get(c) ?? seen.set(c, { spans: [], shake: [] }).get(c);
    const moments = momentsIn(sight, fps, a, b);
    it.spans.push([from, to]);
    it.shake.push(...sight.shake.subarray(...moments));
    it.told ||= troublesIn(sight, ...moments).some((x) => x.name === 'shaky');
  }
  const found = [...seen].filter(([, { shake, told }]) => !told && steadiness(typical(shake)) < TREMBLING).filter(([c]) => !futile(p, c));
  if (!found.length) return [];
  const ids = found.map(([c]) => c.id);
  const spans = found.flatMap(([, x]) => x.spans).sort((x, y) => x[0] - y[0]);
  return [{ at: spans[0], all: spans, text: `${some(ids, 8)} tremble${ids.length > 1 ? '' : 's'} a little, as if held in the hand; steady ${ids.slice(0, 8).join(' ')}` }];
}

// A picture with fewer pixels than the frame it fills is soft.
function enlarged(x) {
  const { state, shots } = x;
  const { canvas } = state;
  const [seen, found] = [new Set(), new Map()];
  for (const { c, from, to } of shots.flatMap((x) => x.parts)) {
    if (seen.has(c)) continue;
    seen.add(c);
    const { source, w, h, base, uncut } = fullSize(x, c);
    const zoom = Math.max(...ends(c.zoom ?? 1));
    if (base * zoom < SOFT + 0.05) continue;
    const name = c.of ?? c.src;
    // Too small as it was filmed, by what was cut off, or because it comes so close.
    const [own, cropped] = [uncut > SOFT, base > SOFT];
    const key = own ? name : c.id;
    if (!found.has(key)) found.set(key, { at: [from, to], text: own ? `${name} has only ${source.w}x${source.h} pixels and is enlarged ${seconds(uncut)} times; it looks soft in a video of ${canvas.w}x${canvas.h}` : cropped ? `${c.id} shows only ${Math.round(w)}x${Math.round(h)} pixels of ${name} because of its crop, enlarged ${seconds(base)} times; it looks soft` : `${c.id} is enlarged ${seconds(base * zoom)} times and looks soft; ${state.clips.includes(c) ? 'fit' : 'setover'} ${c.id} zoom=${[...new Set(ends(c.zoom ?? 1).map((v) => Math.min(v, down(SOFT / base))))].join('..')}` });
  }
  return [...found.values()];
}

async function light(x, doubled) {
  const { p, state, shots, fps, end, sourceTime } = x;
  const { shown: rows, jumps: meets } = await lightsOf(p, { all: true });
  const starts = clipStarts(state);
  const at = (id) => { const i = state.clips.findIndex((c) => c.id === id); if (i >= 0) return [starts[i], starts[i] + state.clips[i].out - state.clips[i].in]; const o = state.overs.find((x) => x.id === id); return o && [o.start, Math.min(o.end, end)]; };
  // What nobody can help is not worth a line, and one recording has one: the operation is for all that comes from it.
  const own = rows.filter((r) => r.about.includes(`: ${r.op} `) && !wasDrawn(x.played, r.src)).map((r) => ({ src: r.src, at: at(r.id), text: `${r.id}: ${r.about}` }));
  const things = [...state.clips, ...state.overs];
  for (const same of Map.groupBy(rows.filter((r) => r.about === 'black'), (r) => r.src).values()) {
    const list = same.map((r) => things.find((c) => c.id === r.id));
    own.push({ src: same[0].src, at: at(same[0].id), all: same.map((r) => at(r.id)), text: `${nameThem(state, list)} ${list.length > 1 ? 'are' : 'is'} black` });
  }

  // Dark parts of a file, of clips whose light nobody has set yet.
  const dark = new Map();
  for (const part of shots.flatMap((s) => s.parts)) {
    const { c, s: { meta }, a, b, from } = part;
    if (!untouched(toneOf(c)) || own.some((n) => n.src === c.src)) continue;
    if (!dark.has(c)) dark.set(c, { parts: [], spans: [] });
    dark.get(c).parts.push(part);
    for (const [u, v] of meta.dark ?? []) { const [k, n] = [Math.max(a, Math.round(u * fps)), Math.min(b, Math.round(v * fps))]; if (k < n) dark.get(c).spans.push([from + k - a, from + n - a]); }
  }
  const over = [...state.texts, ...state.overs];
  for (const list of Map.groupBy([...dark].filter(([, { spans }]) => spans.length), ([c]) => c.src).values()) {
    const isWhole = ([, { parts, spans }]) => spans.reduce((sum, [u, v]) => sum + v - u, 0) >= 0.8 * parts.reduce((sum, y) => sum + y.to - y.from, 0);
    for (const [whole, those] of [[true, list.filter(isWhole)], [false, list.filter((x) => !isWhole(x))]]) {
      if (!those.length) continue;
      const [names, spans] = [nameThem(state, those.map(([c]) => c)), those.flatMap(([, x]) => x.spans)];
      const [many, [k, n]] = [those.length > 1, spans[0]];
      const [c, { parts }] = those[0];
      const [first, last] = [parts[0], parts.at(-1)];
      // The dark edge of a clip can go, unless something lies there that would go with it.
      const goes = spans.length === 1 && state.clips.includes(c) && last.to - first.from - (n - k) >= fps && !over.some((y) => y.start < n && y.end > k);
      const rest = !goes ? '' : k === first.from && first.a === c.in ? `; trim ${c.id} in=${sourceTime(first, n)}` : n === last.to && last.b === c.out ? `; trim ${c.id} out=${sourceTime(last, k)}` : '';
      own.push({ at: spans[0], all: spans, text: whole ? `${names} ${many ? 'are' : 'is'} dark; if that is not meant: color ${names} auto` : `${names} ${many ? 'are' : 'is'} dark at ${some(spans.map((v) => v.map((f) => fmt(f, fps)).join('-')), 4)}${rest}` });
    }
  }

  // The same view in another light looks like a mistake. That another place is lighter or darker does not.
  const isTwice = (names) => doubled.some(({ ids }) => ids && names.every((id) => ids.includes(id)));
  const same = meets.filter((j) => { const i = shots.findIndex((s) => s.from === j.at); return i > 0 && (isTwice(j.names) || alikeAt(x, i) >= 0.6); });
  const other = meets.filter((j) => !same.includes(j));
  return [
    ...own, ...same.slice(0, 3).map((j) => ({ at: j.at, all: [beside(j.at)], text: `${j.names.join(' and ')} show the same view, but the second is ${j.much}${j.op && `; ${j.op}`}` })),
    ...(other.length ? [{ at: other[0].at, all: other.map((j) => beside(j.at)), text: `light or colours change much at ${some(other.map((j) => `${fmt(j.at, fps)} (${j.much})`), 4)}; where both sides are the same place: kurgu measure tells what makes them alike` }] : []),
  ];
}

async function again({ p, fps }) {
  const { shown, said } = await twice(p);
  const times = ({ a, b, word }) => `${word.id} ${a.toFixed(2)}-${b.toFixed(2)}`;
  return [
    ...said.map(({ text, at }) => ({ at: [Math.round(at.at(-1).a * fps), Math.round(at.at(-1).b * fps)], text: `"${text.length > 60 ? `${text.slice(0, 57)}...` : text}" is said ${at.length === 2 ? 'twice' : `${at.length} times`}: ${some(at.map(times), 4)}` })),
    ...shown.filter((x) => !x.usual),
  ];
}

// ---- together

// Where a drawn film stands still: nobody who films holds a picture so still, and whoever draws one often forgets a second here and there, and the
// last ones. Two pictures are the same if hardly a point of their small copies differs by more than the coding does.
const [FROZEN, DIFFERS, POINTS] = [1, 12, 6];
async function frozen({ played, state, shots, silent, fps, end }, begun) {
  const [W, H] = [180, 320];
  const isSame = (d, e) => { let n = 0; for (let i = 0; i < d.length; i++) if (Math.abs(d[i] - e[i]) > DIFFERS && ++n > POINTS) return false; return true; };
  // A title that comes or goes is something that happens.
  const happens = state.texts.flatMap((t) => [t.start, t.end]);
  const found = [];
  for (const { c, a, b, from } of shots.flatMap((s) => s.parts)) {
    if (!wasDrawn(played, c.src) || moves(c) || c.path || b - a < FROZEN * fps) continue;
    let [n, first, was] = [0, 0, null];
    const over = () => { if (n - first >= FROZEN * fps) found.push([from + first, from + n]); };
    await readFrames(['-ss', String(a / fps), '-i', played.at(proxyFile(played, c.src)), '-frames:v', String(b - a), '-vf', `scale=${W}:${H},format=gray`], { size: W * H, what: 'review', each: (d) => {
      if (!was || happens.includes(from + n) || !isSame(d, was)) { over(); first = n; was = Buffer.from(d); }
      n++;
    } });
    over();
  }
  // What lies over it moves by itself, and of a beginning in which nothing happens it was said already.
  const still = found.filter(([x, y]) => !(begun.length && x === 0) && !state.overs.some((o) => o.pos && o.start < y && o.end > x));
  const last = still.at(-1)?.[1] >= end - 1 ? still.pop() : null;
  const t = (f) => fmt(f, fps);
  const notes = still.length ? [{ at: still[0], all: still, text: `the picture stands still at ${some(still.map(([x, y]) => `${t(x)}-${t(y)}`), 5)}; let something small go on there, or make it shorter` }] : [];
  if (!last) return notes;
  const mute = silent.reduce((sum, [x, y]) => sum + Math.max(0, Math.min(y, end) - Math.max(x, last[0])), 0) / fps;
  return [{ at: last, text: `the last ${seconds((last[1] - last[0]) / fps)}s are one and the same picture${mute >= 0.5 ? `, and nothing is heard for ${seconds(mute)}s of it` : ''}; let something small go on to the end, seen and heard (steam, a light that breathes, a blink), or end as soon as the words were read twice` }, ...notes];
}

const plain = (text) => text.replace(/^note: /, '');

export async function review(p, options = {}) {
  const seen = await examine(p);
  try { return await judged(p, seen, options); } catch (e) {
    // A clip that lies past the end of its source is among the warnings; they are worth more than the rest.
    if (!(e instanceof UserError) || !seen.lacking.length || options.out) throw e;
    const mend = gathered(seen.warnings, seen.view.fps).map((n) => plain(n.text));
    return { mend, think: [], lines: [`${fmt(seen.end, seen.view.fps)}s: ${mend.length} thing${mend.length === 1 ? '' : 's'} to mend`, 'to mend:', ...mend.slice(0, MENDS).map((l) => `  ${l}`), ...(mend.length > MENDS ? [`  ... ${mend.length - MENDS} more, see them all with kurgu check`] : []), `the rest could not be looked at: ${e.message}`] };
  }
}

async function judged(p, seen, { w, out, force }) {
  const x = await watch(p, seen);
  const { view, state, shots, sounds, heard, played, fps, end } = x;
  const list = (texts) => texts.map((text) => ({ text: plain(text) }));
  const { over = [], most } = heard ?? {};
  const sound = heard ? await faultNotes(played, { sounds, a: 0, b: end, fps, over, most }) : [];
  const [loud, music] = [sound.filter((s) => s.startsWith('too loud')), musicNotes(p).filter((s) => /is usual|is never lowered/.test(s))];
  const begun = beginning(x);
  const doubled = await again(x);
  const lit = await light(x, doubled);
  const still = await frozen(x, begun);

  const mend = gathered([...x.warnings, ...x.flash.map((n) => ({ ...n, kind: 'flash' })), ...list([...loud, ...music])], fps).map((n) => ({ ...n, text: plain(n.text) }));
  const think = [
    ...begun, ...still, ...silences(x, begun), ...titles(x), ...lit, ...doubled, ...jumps(x), ...pace(x), ...faults(x), ...handheld(x), ...enlarged(x), ...x.still,
    ...list([...voiceNotes(p), ...sound.filter((s) => !loud.includes(s)), ...framingNotes(p), ...untold(p), ...x.blind.map((id) => `the sound of "${id}" never gets quiet, so it cannot be told whether a cut in it falls inside a word`)]),
  ].map((n) => ({ ...n, text: plain(n.text) }));

  const lengths = shots.map((s) => (s.to - s.from) / fps);
  const [short, long] = [Math.min(...lengths), Math.max(...lengths)].map((v) => v.toFixed(2));
  const rhythm = shots.length === 1 ? '1 shot' : `${shots.length} shots of ${short === long ? long : `${short} to ${long}`}s${shots.length > 4 && long >= 1.5 * middle(lengths) ? `, half of them under ${middle(lengths).toFixed(1)}s` : ''}`;
  const count = [mend.length && `${mend.length} thing${mend.length === 1 ? '' : 's'} to mend`, think.length && `${think.length} to think about`].filter(Boolean).join(', ');
  const lines = [`${fmt(end, fps)}s, ${rhythm}: ${count || 'nothing stands out; whether it tells what it should only you can judge'}`];
  const when = ({ at }) => (at === undefined ? '' : `${fmt(Array.isArray(at) ? at[0] : at, fps)} `);
  // What is told has a number, by which it is found on the page.
  const told = [];
  const say = (title, all, n, rest) => {
    if (!all.length) return;
    lines.push(title);
    for (const f of all.slice(0, n)) { told.push(f); lines.push(`  ${`#${told.length}`.padEnd(3)} ${f.text.startsWith(when(f)) ? '' : when(f)}${f.text}`); }
    if (all.length > n) lines.push(`  ... ${all.length - n} more${rest}`);
  };
  say('to mend:', mend, MENDS, '; mend these and ask again, or see them all with kurgu check');
  say('to think about:', think, THOUGHTS, '; ask again when these are settled');

  // The whole video on one page, with the numbers of what was said of each place.
  const spans = told.map(({ at, all }) => all ?? (at === undefined ? [] : [Array.isArray(at) ? at : [at, at + 1]]));
  const n = Math.min(FRAMES, end);
  const cells = Array.from({ length: n }, (_, i) => [i, i + 1].map((k) => Math.floor((k * end) / n)));
  const at = cells.map(([a, b]) => Math.floor((a + b) / 2));
  const layout = sheetLayout(n, view.size.w / view.size.h, { maxW: Math.min(w ?? profile().maxW, 2576), maxCell: view.size.w });
  const isIn = (list, [from, to]) => list.some(([a, b]) => a < to && b > from);
  const shown = (await view.locate(at)).map((c, i) => {
    const on = told.flatMap((_, k) => (isIn(spans[k], cells[i]) ? [k] : []));
    let label = view.label(at[i]);
    for (const [j, k] of on.entries()) {
      const next = `${label}${j ? ' ' : '  '}#${k + 1}`;
      if (next.length + (j < on.length - 1 ? 2 : 0) > labelRoom(layout.cw)) { label += ' +'; break; }
      label = next;
    }
    return { ...c, label, mark: on.some((k) => mend.includes(told[k])) ? 'red' : null };
  });
  const [marked, red] = [shown.some((c) => / #/.test(c.label)), shown.some((c) => c.mark)];
  const r = await deliver(p, 'look', `${view.file}_review.jpg`, { out, force, types: ['.jpg', '.jpeg', '.png'] }, async (tmp) => {
    await drawSheet(p, { cells: shown, fps, layout, out: tmp });
    return { w: layout.W, h: layout.H, layout };
  });
  lines.push(r.file, `${sizeLine(r.w, r.h)} | the whole video in ${n} frames${marked ? '; #: what is said of that place' : ''}${red ? ', red: to mend' : ''}`);
  return { ...r, lines, mend, think, cells: shown };
}
