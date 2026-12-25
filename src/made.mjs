// What kurgu makes itself. Marks and small sounds are made of nothing. The rest is footage made of other footage: a stretch
// backwards or at a speed that changes on the way, and one moment as a photo. In the project it is a source like any other
// that says in "made" of what and how (course.mjs), so the rest of the program needs to know nothing of it. Its file lies in the cache, at full size and nearly without loss. When that is gone,
// or what it was made of has changed, it is made anew (sourcePath in project.mjs names it by all of that).
import { closeSync, existsSync, mkdirSync, openSync, readSync, rmSync, writeFileSync } from 'node:fs';
import { extname } from 'node:path';
import { RATE } from './audio.mjs';
import { prune, settle, writeConcat } from './cache.mjs';
import { framesOf, manyOf as many, wayOf } from './course.mjs';
import { HOLD } from './draw.mjs';
import { fail } from './errors.mjs';
import { hexOf } from './colors.mjs';
import { foley, SOUNDS } from './foley.mjs';
import { drawCard, drawMark } from './marks.mjs';
import { encode, ffmpeg, ffprobeJson } from './ff.mjs';
import { isOther } from './hdr.mjs';
import { ensureSource, makeId, pcmFile } from './ingest.mjs';
import { readOriginal } from './original.mjs';
import { pacedMeta } from './pace.mjs';
import { evenly, NO_PROFILE, scaleTo, solid, TAGS, timescale } from './picture.mjs';
import { isLost, missing, namesOf, openProject, rateOf, removeFolder, saveProject, sourcePath, storedPath, withLock } from './project.mjs';
import { backwards, atCourse } from './tempo.mjs';
import { toSec } from './timeparse.mjs';

// What is not on the timeline any more is kept up to so much, for undo; it can be made again.
const KEPT = 4 * 1024 ** 3;
// Backwards is only possible with all pictures in memory at once, so it goes in parts of about so many bytes.
const HOLDS = 500 * 1024 ** 2;
const NAMES = { back: 'back', course: 'ramp', still: 'still' };
const even = (v) => 2 * Math.round(v / 2);

// ---- in the project

// A source that shows what is wanted already: { of, how, ... } for at least the seconds need, or the length need of a photo.
function madeBefore(p, want, need) {
  return Object.keys(p.sources).find((id) => {
    const { made, dur } = p.sources[id];
    if (!made || made.of !== want.of || made.how !== want.how) return false;
    if (want.how === 'back') return made.from <= need[0] + 1e-6 && made.to >= need[1] - 1e-6;
    if (want.how === 'card') return made.colour === want.colour && made.to === want.to && dur >= need - 1e-6;
    if (want.how === 'still') return made.at === want.at && made.speed === want.speed && dur >= need - 1e-6;
    return JSON.stringify(made) === JSON.stringify(want);
  });
}

// It is not there yet; measure() makes it, which takes a while.
export class Unmade extends Error {
  constructor(p, want, need) { super('it is not made yet'); this.what = JSON.stringify([want, need]); this.measure = (options) => addMade(p.dir, want, need, options); }
}
export const madeOf = (p, want, need) => madeBefore(p, want, need) ?? (() => { throw new Unmade(p, want, need); })();

async function addMade(dir, want, need, { progress } = {}) {
  const id = await withLock(dir, 'project', () => {
    const p = openProject(dir, { locked: true });
    const have = madeBefore(p, want, need);
    if (have) return have;
    const { fps } = p.state.canvas;
    const { w: wide, h: high, audio } = p.sources[want.of] ?? p.state.canvas;
    const [w, h] = want.smooth ?? [wide, high];
    const still = ['still', 'mark', 'card'].includes(want.how);
    const name = makeId(want.of ? `${want.of.slice(0, 16)}_${NAMES[want.how]}` : want.name ?? want.kind ?? want.how, namesOf(p));
    p.sources[name] = want.how === 'sound' ? { path: '', kind: 'audio', dur: SOUNDS[want.name].long, audio: true, made: want } : {
      path: '', kind: still ? 'image' : 'video', dur: still ? Math.max(10, need ?? 0) : toSec(framesOf(want, fps), fps), w: even(w), h: even(h),
      ...(still ? {} : { fps }), audio: !still && audio === true, made: want,
    };
    p.sources[name].path = storedPath(p, sourcePath(p, name));
    if (want.how === 'back') p.sources[name].fps = rateOf(p, name);
    saveProject(p);
    return name;
  });
  try { await ensureSource(openProject(dir), id, { progress }); } catch (e) {
    await withLock(dir, 'project', () => {
      const p = openProject(dir, { locked: true });
      if ([...p.state.clips, ...p.state.overs, ...p.state.music].some((c) => c.src === id)) return;
      delete p.sources[id];
      saveProject(p);
      removeFolder(p.at('src', id));
    });
    throw e;
  }
  const p = openProject(dir);
  prune(p.at('made'), KEPT, [...p.state.clips, ...p.state.overs, ...p.state.music].map((c) => c.src).filter((x) => p.sources[x].made).concat(id).map((x) => sourcePath(p, x)));
}

// ---- its file

// The file behind a source, made first if that is needed.
export async function wholeFile(p, id, { progress } = {}) {
  const file = sourcePath(p, id);
  const { made } = p.sources[id];
  if (!made || existsSync(file)) return file;
  if (isLost(p, id)) fail(missing(p, id));
  await withLock(p.dir, `made-${file}`, async () => { if (!existsSync(file)) await make(p, id, file, progress); }, { patience: 3_600_000 });
  return file;
}

let runs = 0;
async function make(p, id, file, progress = () => {}) {
  const { made } = p.sources[id];
  const meta = made.of && await ensureSource(p, made.of);
  mkdirSync(p.at('made'), { recursive: true });
  const part = `made/${id}.${process.pid}.${++runs}`;
  const ends = extname(file);
  try {
    if (made.how === 'mark') await mark(p, made, `${part}.pcm`, `${part}${ends}`);
    else if (made.how === 'card') await card(p, made, `${part}.pcm`, `${part}${ends}`);
    else if (made.how === 'sound') await sound(p, made, `${part}.pcm`, `${part}${ends}`);
    else if (made.how === 'still') await still(p, made, meta, `${part}${ends}`);
    else {
      const sound = p.sources[id].audio ? soundOf(p, made, meta) : null;
      if (sound) writeFileSync(p.at(`${part}.pcm`), Buffer.from(sound.buffer, sound.byteOffset, sound.byteLength));
      await (made.how === 'back' ? reversed : made.smooth ? smoothed : ramped)(p, made, meta, { part, out: `${part}${ends}`, sound: sound && `${part}.pcm`, progress });
      await complete(p.at(`${part}${ends}`), made, meta);
    }
    settle(p.at(`${part}${ends}`), file);
  } finally { for (const f of [ends, '.pcm', '.txt', '.0.mov', '.1.mov']) rmSync(p.at(`${part}${f}`), { force: true }); }
}

const keep = (p, raw, data) => writeFileSync(p.at(raw), Buffer.from(data.buffer, data.byteOffset, data.byteLength));
const numbers = (colour) => hexOf(colour).match(/../g).map((x) => parseInt(x, 16));
async function card(p, { colour, to }, raw, out) {
  const [w, h] = [p.state.canvas.w, p.state.canvas.h];
  keep(p, raw, drawCard({ colour: numbers(colour), ...(to ? { to: numbers(to) } : {}) }, { w, h }));
  await ffmpeg(['-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${w}x${h}`, '-i', raw, '-frames:v', '1', out], { cwd: p.cache, what: 'drawing a plain colour' });
}
async function mark(p, { how, colour, ...made }, raw, out) {
  const { w, h } = p.state.canvas;
  keep(p, raw, drawMark({ ...made, colour: numbers(colour) }, { w, h }));
  await ffmpeg(['-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${w}x${h}`, '-i', raw, '-frames:v', '1', out], { cwd: p.cache, what: 'drawing a mark' });
}
async function sound(p, { name }, raw, out) {
  keep(p, raw, foley(name));
  await ffmpeg(['-f', 's16le', '-ar', String(RATE), '-ac', '2', '-i', raw, out], { cwd: p.cache, what: `making the sound ${name}` });
}

const manyOf = ({ probe, fps }) => many(probe.fps, fps);
// The recording at such a speed that every frame of the canvas is one of its pictures.
function dense(p, of, meta, speed) {
  if (speed === 1) return { q: p, name: of, seen: meta };
  const name = `${of}@${speed}`;
  return { q: { ...p, sources: { ...p.sources, [name]: { ...p.sources[of], of, speed } } }, name, seen: pacedMeta(meta, speed) };
}

const CODEC = (rate, format) => ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '12', '-bf', '0', '-g', String(Math.max(1, Math.round(rate / 2))), '-pix_fmt', format, '-video_track_timescale', String(timescale(rate))];
// The picture at full size in the light and the colours of a normal screen, and in which numbers it is kept.
async function shapeOf(file, info, size = [info.w, info.h]) {
  const { streams } = await ffprobeJson(file, ['-show_entries', 'stream=index,pix_fmt']);
  const fine = isOther(info) || /1[0246](le|be)$/.test(streams.find((s) => s.index === info.video)?.pix_fmt ?? '');
  const format = fine ? 'yuv420p10le' : 'yuv420p';
  const [w, h] = size.map(even);
  return { format, bytes: w * h * 1.5 * (fine ? 2 : 1), filter: `${scaleTo(w, h, info)},format=${format},${TAGS}` };
}

// Reads n pictures from number "at" on, through a filter into a file. What readOriginal compares are the pictures as they come
// in; they go nowhere, in a branch of their own. The last one is held on both ways: a file may end a picture or two before
// the last frame of the canvas does.
const through = (q, name, { seen, at, n, filter, last, args, out, onFrame }) => readOriginal(q, name, { meta: seen, at, n }, ({ input, pick, notes, rest }) => encode([
  ...input, '-filter_complex', `[0:${seen.probe.video}]${pick},${HOLD},split[a][b];[a]${filter},trim=end_frame=${n},${last}[o]`,
  '-map', '[o]', ...args, out, '-map', '[b]', '-frames:v', String(n), ...notes, '-f', 'null', '-', ...rest,
], { cwd: q.cache, what: `reading ${q.sources[name].of ?? name}`, onFrame }));

async function reversed(p, made, meta, { part, out, sound, progress }) {
  const many = manyOf(meta);
  const rate = meta.fps * many;
  const { q, name, seen } = dense(p, made.of, meta, 1 / many);
  const { format, bytes, filter } = await shapeOf(await wholeFile(p, made.of), meta.probe);
  const [from, to] = [made.from, made.to].map((s) => Math.round(s * meta.fps) * many);
  const most = Math.max(8, Math.floor(HOLDS / bytes));
  const list = [];
  try {
    for (let end = to; end > from; end -= most) {
      const at = Math.max(from, end - most);
      const piece = `${part}.p${list.length}.mov`;
      list.push({ file: piece.replace('made/', ''), start: 0, n: end - at });
      await through(q, name, { seen, at, n: end - at, filter, last: `reverse,${evenly(rate)},fps=${rate}:start_time=0`, args: CODEC(rate, format), out: piece });
      progress(0.95 * ((to - at) / (to - from)));
    }
    writeConcat(p.at(`${part}.txt`), list, rate);
    await ffmpeg(['-f', 'concat', '-safe', '0', '-i', `${part}.txt`, ...hearing(sound), '-map', '0:v', '-c:v', 'copy', '-video_track_timescale', String(timescale(rate)), out], { cwd: p.cache, what: 'joining it backwards' });
  } finally { list.forEach((_, i) => rmSync(p.at(`${part}.p${i}.mov`), { force: true })); }
}
const hearing = (sound) => (sound ? ['-f', 's16le', '-ar', String(RATE), '-ac', '2', '-i', sound, '-map', '1:a', '-c:a', 'pcm_s16le'] : ['-an']);

// When each picture is to be seen, in seconds, as a tree of straight lines from picture a to b.
function linesOf(when, a, b) {
  const [x, y] = [when(a), when(b)];
  const straight = (t) => Math.abs(when(a + (b - a) * t) - (x + (y - x) * t)) < 5e-4;
  if (b - a < 2 || [0.25, 0.5, 0.75].every(straight)) return `${x.toFixed(6)}+${((y - x) / (b - a)).toFixed(9)}*(N-${a})`;
  const m = (a + b) >> 1;
  return `if(lt(N,${m}),${linesOf(when, a, m)},${linesOf(when, m, b)})`;
}

// The same with pictures drawn in between, so that something moves in every frame. ffmpeg finds out for every bit of the picture where it
// went, which takes about a second for each frame in full HD on one core; so a few parts of it are done at once. A picture
// that is there twice, from a camera that takes less than the canvas shows, is left out first.
const [ONCE, AROUND] = [3, 8];
async function smoothed(p, made, meta, { part, out, sound, progress }) {
  const many = manyOf(meta);
  const { fps } = meta;
  const { q, name, seen } = dense(p, made.of, meta, 1 / many);
  const { format, filter } = await shapeOf(await wholeFile(p, made.of), meta.probe, made.smooth);
  const way = wayOf(made);
  const first = Math.round((made.from - made.lead) * fps) * many;
  const n = Math.round((made.to + made.tail) * fps) * many - first;
  const total = framesOf(made, fps);
  const when = (k) => way.when((first + k) / (fps * many));
  const seenAt = (frame) => Math.round(way.at(frame / fps) * fps * many) - first;
  const parts = Math.max(1, Math.min(ONCE, Math.floor(total / (fps / 2))));
  const list = Array.from({ length: parts }, (_, i) => { const [a, b] = [i, i + 1].map((k) => Math.round((total * k) / parts)); return { a, n: b - a, piece: `${part}.p${i}.mov` }; });
  const done = list.map(() => 0);
  try {
    await Promise.all(list.map(async ({ a, n: long, piece }, i) => {
      const [lo, hi] = [Math.max(0, seenAt(a) - AROUND), Math.min(n, seenAt(a + long) + AROUND)];
      const early = Math.max(0, Math.ceil(a - when(lo) * fps - 1e-6));
      const shifted = (k) => when(lo + k) + (early - a) / fps;
      const last = `settb=1/1000000,setpts='max(0,${linesOf(shifted, 0, hi - lo)})*1000000',mpdecimate=hi=0:lo=0:frac=0:max=6,minterpolate=fps=${fps}:mi_mode=mci:mc_mode=aobmc:me_mode=bidir:vsbmc=1,`
        + `fps=${fps}:start_time=0,${HOLD},trim=start_frame=${early}:end_frame=${early + long},setpts=PTS-STARTPTS,${evenly(fps)}`;
      await through(q, name, { seen, at: first + lo, n: hi - lo, filter, last, args: CODEC(fps, format), out: piece, onFrame: (k) => { done[i] = Math.min(k, long); progress(0.95 * (done.reduce((x, y) => x + y, 0) / total)); } });
    }));
    writeConcat(p.at(`${part}.txt`), list.map((x) => ({ file: x.piece.replace('made/', ''), start: 0, n: x.n })), fps);
    await ffmpeg(['-f', 'concat', '-safe', '0', '-i', `${part}.txt`, ...hearing(sound), '-map', '0:v', '-c:v', 'copy', '-video_track_timescale', String(timescale(fps)), out], { cwd: p.cache, what: 'joining the smooth parts' });
  } finally { for (const x of list) rmSync(p.at(x.piece), { force: true }); }
}

async function ramped(p, made, meta, { part, out, sound, progress }) {
  const many = manyOf(meta);
  const { fps } = meta;
  const { q, name, seen } = dense(p, made.of, meta, 1 / many);
  const { format, filter } = await shapeOf(await wholeFile(p, made.of), meta.probe);
  const way = wayOf(made);
  const first = Math.round((made.from - made.lead) * fps) * many;
  const n = Math.round((made.to + made.tail) * fps) * many - first;
  const total = framesOf(made, fps);
  const when = (k) => way.when((first + k) / (fps * many));
  const silent = `${part}.0.mov`;
  // A hair earlier, or a picture that belongs exactly to a frame would come one too late by rounding.
  const last = `settb=1/1000000,setpts='max(0,${linesOf(when, 0, n)}-0.0005)*1000000',fps=${fps}:start_time=0:round=up,${HOLD},trim=end_frame=${total},${evenly(fps)}`;
  await through(q, name, { seen, at: first, n, filter, last, args: CODEC(fps, format), out: silent, onFrame: (k) => progress(Math.min(0.95, k / total)) });
  await ffmpeg(['-i', silent, ...hearing(sound), '-map', '0:v', '-c:v', 'copy', '-video_track_timescale', String(timescale(fps)), out], { cwd: p.cache, what: 'giving it its sound' });
}

async function still(p, made, meta, out) {
  const speed = made.speed ?? 1;
  const { q, name, seen } = dense(p, made.of, meta, speed);
  const { probe: info, fps } = meta;
  const at = Math.min(seen.frames - 1, Math.round((made.at * fps) / speed));
  await readOriginal(q, name, { meta: seen, at, n: 1 }, ({ input, pick, notes, rest }) => ffmpeg([
    ...input, '-map', `0:${info.video}`, '-vf', [pick, solid(info) + scaleTo(even(info.w), even(info.h), info), TAGS, HOLD, NO_PROFILE].join(','),
    '-frames:v', '1', '-update', '1', ...notes, out, ...rest,
  ], { cwd: p.cache, what: 'taking the picture' }));
}

// The sound as it was recorded, from sample a to b; silence where there is none.
export function heard(p, id, a, b) {
  const pcm = new Int16Array((b - a) * 2);
  const [from, skip] = [Math.max(0, a), Math.max(0, -a)];
  const fd = openSync(pcmFile(p, id), 'r');
  try { if (b > from) readSync(fd, pcm, skip * 4, (b - from) * 4, from * 4); } finally { closeSync(fd); }
  return pcm;
}
function soundOf(p, made, { fps, audio }) {
  if (!audio) return null;
  const n = Math.round((framesOf(made, fps) / fps) * RATE);
  if (made.how === 'back') { const from = Math.round(made.from * RATE); return backwards(heard(p, made.of, from, from + n)); }
  const way = wayOf(made);
  const [from, to] = [made.from - made.lead - 0.1, made.to + made.tail + 0.1].map((s) => Math.round(s * RATE));
  return atCourse(heard(p, made.of, from, to), (k) => way.at(k / RATE) * RATE - from, n);
}

// Better no file than one that is a picture short.
async function complete(file, made, meta) {
  const { streams: [s] } = await ffprobeJson(file, ['-select_streams', 'v', '-show_entries', 'stream=nb_frames']);
  const n = framesOf(made, meta.fps) * (made.how === 'back' ? manyOf(meta) : 1);
  if (Number(s?.nb_frames) !== n) fail(`making it gave ${s?.nb_frames ?? 'no'} pictures instead of ${n}`);
}
