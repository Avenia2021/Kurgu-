// Bringing media in: a small all-intra copy for looking and cutting, raw sound, and measurements.
import { existsSync, globSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { basename, extname, join, resolve } from 'node:path';
import { analysePcm, nonsilentSpans, RATE, silenceSpans, silenceThreshold } from './audio.mjs';
import { rising } from './cache.mjs';
import { editedFile, smallCopy } from './develop.mjs';
import { fail } from './errors.mjs';
import { checkLength } from './inside.mjs';
import { ffmpeg, ffprobeJson, follow, TOLD } from './ff.mjs';
import { writeTable } from './hdr.mjs';
import { pacedLevels, pacedMeta } from './pace.mjs';
import { edited, photoOf } from './photo.mjs';
import { INTRA, scaleTo, shortSide, solid, TAGS, withDecoder } from './picture.mjs';
import { inputFlags, probe } from './probe.mjs';
import { isLost, markOfFile, missing, namesOf, openProject, originOf, removed, removeFolder, replaceFile, saveProject, signature, sourcePath, storedPath, takeIn, unreadable, withLock, writeAtomic } from './project.mjs';
import { DEFAULT_CANVAS, deriveCanvas } from './timeline.mjs';
import { toSec } from './timeparse.mjs';
import { keepWords } from './transcript.mjs';
import { wholeFile } from './made.mjs';

// Raise when the proxy recipe changes, so old caches are rebuilt.
const VERSION = 7;
const STILL_SECONDS = 10;
// A cut changes the average brightness of the pixels by about a tenth or more.
const SCENE = 0.25;
export const MEDIA = new Set('.mp4 .mov .mkv .webm .avi .m4v .mts .m2ts .ts .wmv .flv .3gp .mpg .mpeg .gif .mp3 .wav .m4a .aac .flac .ogg .opus .wma .jpg .jpeg .png .webp .bmp .tif .tiff .avif .heic .heif'.split(' '));

// ---- names

const RESERVED = /^([ctmo]\d+|tl|all|end|start|at|before|after|nonsilent|con|prn|aux|nul|com\d|lpt\d)$/;

// Phones and screen recorders name files by date and time: VID_20260714_183012.
const DATE = /(^|_)(?:19|20)\d\d_?(?:0[1-9]|1[0-2])_?(?:0[1-9]|[12]\d|3[01])_(?:at_)?(?=\d{4}|\d\d_\d\d)/;
const CLOCK = /(^|_)([01]\d|2[0-3])_([0-5]\d)_([0-5]\d)(?=_|$)/;

export function makeId(file, used) {
  let s = basename(file, extname(file)).toLowerCase().replace(/ı/g, 'i').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_').replace(DATE, '$1').replace(CLOCK, '$1$2$3$4').slice(0, 24).replace(/^_+|_+$/g, '');
  if (!s) s = 'src';
  if (!/^[a-z]/.test(s)) s = `v${s}`.slice(0, 24);
  if (RESERVED.test(s)) s = `src_${s}`;
  let id = s;
  for (let n = 2; used.has(id); n++) id = `${s.slice(0, 20)}_${n}`;
  return id;
}

export const isId = (id) => /^[a-z][a-z0-9_]{0,23}$/.test(id) && !RESERVED.test(id);
function checkId(id) {
  if (!isId(id)) fail(`bad source name "${id}" (lowercase letters, digits and _, starting with a letter)`);
  return id;
}

// Files named one by one are taken as they are; for folders and patterns, skip says which to leave out.
export function expandInputs(inputs, skip = () => false) {
  const files = inputs.flatMap((input) => {
    if (existsSync(input)) {
      if (!statSync(input).isDirectory()) return [resolve(input)];
      const inside = readdirSync(input).filter((f) => MEDIA.has(extname(f).toLowerCase())).sort().map((f) => resolve(input, f)).filter((f) => !skip(f));
      return inside.length ? inside : fail(`no media files in ${input}`);
    }
    if (!/[*?]/.test(input)) fail(`no such file: ${input}`);
    const hits = globSync(input).filter((f) => MEDIA.has(extname(f).toLowerCase())).sort().map((f) => resolve(f)).filter((f) => !skip(f));
    return hits.length ? hits : fail(`no files match ${input}`);
  });
  return [...new Set(files)];
}

// What is made to lie on other pictures says nothing about the shape of the video.
export const isSticker = (file, clear) => /\.gif$/i.test(file) || !!clear;

// ---- cache

// A source of paced() is kept with the one it comes from.
const folder = (p, id) => p.at('src', p.sources[id]?.of ?? id);
export const plainFile = (id) => `src/${id}/proxy.mp4`;
// The same for an edited photo is another file; it is there once ensureSource has been called.
export const proxyFile = (p, id) => (photoOf(p, id) ? editedFile(id, readMeta(p, id)) : plainFile(id));
export const pcmFile = (p, id) => join(folder(p, id), 'audio.pcm');
// When in the source each frame of the proxy was, one line a frame, in the units of the source.
export const timesFile = (p, id) => join(folder(p, id), 'times.txt');
export const canvasFps = (p) => (p.state.canvas ?? DEFAULT_CANVAS).fps;

// Many files could have see-through parts and have none; they are as good as those that could not.
function solidly(meta) {
  if (meta.clear === false) meta.probe.alpha = false;
  return meta;
}

// What is known of a photo as it was taken, and of one with settings of its own as it is with them.
export function readPlain(p, id) {
  const { of, speed } = p.sources[id] ?? {};
  try {
    const meta = solidly(JSON.parse(readFileSync(join(folder(p, id), 'meta.json'), 'utf8')));
    return of ? pacedMeta(meta, speed) : meta;
  } catch { return null; }
}
export const readMeta = (p, id) => edited(p, id, readPlain(p, id));

// The same for as long as one question is looked into: a timeline has hundreds of clips of a few sources.
export function metas(p) {
  const known = new Map();
  return (id) => { if (!known.has(id)) known.set(id, readMeta(p, id)); return known.get(id); };
}

export function readLevels(p, id) {
  const buf = readFileSync(join(folder(p, id), 'levels.f32'));
  const levels = new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length));
  const { of, speed } = p.sources[id];
  return of ? pacedLevels(levels, speed) : levels;
}

function isFresh(p, id, meta, sig) {
  if (!meta || meta.version !== VERSION || (sig && meta.sig !== sig)) return false;
  if (meta.kind !== 'audio' && meta.fps !== canvasFps(p)) return false;
  // From an older version. Without its file it has to do as it is.
  if (meta.probe?.alpha && meta.clear === undefined) return false;
  if (sig && meta.kind === 'image' && meta.probe.icc === undefined) return false;
  if (meta.kind === 'image' && p.sources[id].dur && Math.abs(meta.dur - p.sources[id].dur) > 0.05) return false;
  return (!meta.proxy || [join(folder(p, id), 'proxy.mp4'), timesFile(p, id)].every(existsSync)) && (!meta.audio || existsSync(pcmFile(p, id)));
}

// The cache of a source, rebuilt when the file, the canvas rate or the cache itself changed.
export async function ensureSource(p, id, { force = false, progress } = {}) {
  const { of, speed } = p.sources[id];
  if (of) return pacedMeta(await ensureSource(p, of, { force }), speed);
  const meta = edited(p, id, await ensurePlain(p, id, { force, progress }));
  if (meta.photo) await smallCopy(p, id, meta);
  return meta;
}

async function ensurePlain(p, id, { force, progress }) {
  const file = sourcePath(p, id);
  const sig = markOfFile(p, id);
  let meta = readPlain(p, id);
  if (!force && isFresh(p, id, meta, sig)) return meta;
  if (!sig || isLost(p, id)) fail(missing(p, id));
  return withLock(p.dir, `src-${id}`, async () => {
    meta = readPlain(p, id);
    if (!force && isFresh(p, id, meta, sig)) return meta;
    // Most of the time goes into making it.
    if (p.sources[id].made) await wholeFile(p, id, { progress: progress && ((x) => progress(0.8 * x)) });
    return build(p, id, file, sig, p.sources[id].made ? progress && ((x) => progress(0.8 + 0.2 * x)) : progress);
  }, { patience: 3_600_000 });
}

async function build(p, id, file, sig, progress) {
  const dir = folder(p, id);
  mkdirSync(dir, { recursive: true });
  rmSync(join(dir, 'meta.json'), { force: true });
  for (const made of ['pace', 'edited', 'shake']) removeFolder(join(dir, made));
  const info = await probe(file);
  const fps = canvasFps(p);
  const size = info.kind === 'audio' ? null : shortSide(info.w, info.h, 540);
  const still = info.kind === 'image' ? Math.round((p.sources[id].dur || STILL_SECONDS) * fps) : 0;

  const graph = [];
  const outs = [];
  const at = (name) => `src/${id}/${name}`;
  writeTable(p, info);
  if (size) {
    const base = `[0:${info.video}]fps=${fps}:start_time=0,${solid(info)}${scaleTo(size.w, size.h, info)},format=yuv420p,${TAGS}`;
    if (still) graph.push(`${base},tpad=stop=-1:stop_mode=clone[p]`);
    else graph.push(`${base},split=3[p][s][l]`, `[s]select='eq(n,0)+gt(scene,${SCENE})',metadata=print:file=${at('scenes.txt')}[so]`, `[l]scale=64:36:flags=area,signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=${at('light.txt')}[lo]`);
    outs.push('-map', '[p]', ...INTRA(fps), ...(still ? ['-frames:v', String(still)] : []), '-stats_enc_pre:v', at('times.new.txt'), '-stats_enc_pre_fmt:v', '{ptsi}', '-an', at('proxy.new.mp4'));
    if (!still) outs.push('-map', '[so]', '-f', 'null', '-', '-map', '[lo]', '-f', 'null', '-');
  }
  if (info.audio !== null) {
    graph.push(`[0:${info.audio}]aresample=${RATE}:async=1:first_pts=0,aformat=sample_fmts=s16:channel_layouts=stereo[a]`);
    outs.push('-map', '[a]', '-f', 's16le', at('audio.new.pcm'));
  }
  await withDecoder(info, (hw) => ffmpeg([...(size ? hw : []), ...inputFlags(file), '-i', file, '-filter_complex', graph.join(';'), ...(progress ? TOLD : []), ...outs], {
    cwd: p.cache, what: `reading ${basename(file)}`, onOut: follow('out_time_us', progress && ((us) => progress(Math.min(0.97, us / 1e6 / (info.dur || Infinity))))),
  }));

  const meta = { version: VERSION, sig, kind: info.kind, fps, dur: info.dur, frames: 0, proxy: null, audio: null, scenes: [], dark: [], silences: [], probe: info };
  if (info.alpha) meta.clear = await isSeeThrough(file, info);
  if (size) {
    const { streams: [s] } = await ffprobeJson(join(dir, 'proxy.new.mp4'), ['-select_streams', 'v', '-show_entries', 'stream=nb_frames']);
    meta.frames = Number(s?.nb_frames) || 0;
    if (!meta.frames) fail(`${basename(file)} has no readable frames`);
    meta.dur = toSec(meta.frames, fps);
    replaceFile(join(dir, 'proxy.new.mp4'), join(dir, 'proxy.mp4'));
    replaceFile(join(dir, 'times.new.txt'), timesFile(p, id));
    meta.proxy = { ...size, bytes: statSync(join(dir, 'proxy.mp4')).size };
    if (!still) {
      meta.scenes = readScenes(join(dir, 'scenes.txt'), fps).filter((t) => t < meta.dur);
      meta.dark = darkSpans(readLight(join(dir, 'light.txt')).slice(0, meta.frames), fps);
    }
    for (const f of ['scenes.txt', 'light.txt']) rmSync(join(dir, f), { force: true });
  }
  if (info.audio !== null) {
    replaceFile(join(dir, 'audio.new.pcm'), pcmFile(p, id));
    const { samples, peak, levels } = analysePcm(pcmFile(p, id));
    // Never over what is there: a film of the studio may have the same file (film.mjs).
    writeAtomic(join(dir, 'levels.f32'), Buffer.from(levels.buffer, levels.byteOffset, levels.byteLength));
    const round = (x) => Math.round(x * 10) / 10;
    const { thr, floor, speech } = silenceThreshold(levels);
    if (info.kind === 'audio') meta.dur = Math.floor((samples / RATE) * 1e4) / 1e4;
    const inside = Math.ceil(meta.dur * 50);
    meta.audio = { samples, peak: round(peak), floor: round(floor), speech: round(speech), thr: round(thr) };
    meta.silences = silenceSpans(levels.subarray(0, inside)).spans;
  } else rmSync(pcmFile(p, id), { force: true });
  writeAtomic(join(dir, 'meta.json'), JSON.stringify(meta));
  return solidly(meta);
}

// Screenshots and many exports could have see-through parts and have none.
async function isSeeThrough(file, info) {
  const { stdout } = await ffmpeg([...inputFlags(file), '-i', file, '-map', `0:${info.video}`, '-vf', 'format=gbrap,alphaextract,signalstats,metadata=print:key=lavfi.signalstats.YMIN:file=-', '-f', 'null', '-'], { what: `reading ${basename(file)}` });
  return [...stdout.toString().matchAll(/YMIN=([\d.]+)/g)].some((m) => Number(m[1]) < 250);
}

// The seconds ffmpeg writes have six digits; after some hours that is no longer one certain frame.
export function readScenes(file, fps) {
  if (!existsSync(file)) return [];
  return [...readFileSync(file, 'utf8').matchAll(/\bpts:(\d+)/g)].map((m) => Math.round((Number(m[1]) / fps) * 1e6) / 1e6).filter((t) => t > 0);
}

const readLight = (file) => (existsSync(file) ? [...readFileSync(file, 'utf8').matchAll(/YAVG=([\d.]+)/g)].map((m) => Number(m[1])) : []);

// Where the lens was covered or the camera was in a pocket: nearly black, or far darker than the
// rest of the file. A scene filmed at night is dark all along and stays out of this.
export function darkSpans(light, fps) {
  if (!light.length) return [];
  const usual = Float64Array.from(light).sort()[light.length >> 1];
  const limit = Math.max(30, Math.min(64, 16 + 0.4 * (usual - 16)));
  const spans = [];
  light.forEach((y, i) => {
    if (y >= limit) return;
    if (spans.length && i - spans.at(-1)[1] <= 0.1 * fps) spans.at(-1)[1] = i + 1;
    else spans.push([i, i + 1]);
  });
  return spans.filter(([a, b]) => b - a >= 0.3 * fps).map((s) => s.map((f) => toSec(f, fps)));
}

// Frame ranges with sound in them, for "add <source> nonsilent".
export function nonsilentFrames(p, id, { a, b, fps, pad, min, db }) {
  const meta = readMeta(p, id);
  if (!meta?.audio) fail(`"${id}" has no sound, so silence cannot be told apart`);
  const spans = nonsilentSpans(readLevels(p, id).subarray(0, Math.ceil(meta.dur * 50)), { a: a / fps, b: b / fps, pad, min, db });
  const out = [];
  for (const [x, y] of spans) {
    const r = [Math.max(a, Math.floor(x * fps + 1e-6)), Math.min(b, Math.ceil(y * fps - 1e-6))];
    if (out.length && r[0] <= out.at(-1)[1]) out.at(-1)[1] = Math.max(out.at(-1)[1], r[1]);
    else if (r[1] > r[0]) out.push(r);
  }
  return out;
}

// What could not be read does not stay, unless someone has put it to use in the meantime.
const takeOut = (dir, id, gaveCanvas) => withLock(dir, 'project', () => {
  const p = openProject(dir, { locked: true });
  const { clips, overs, music } = p.state;
  if ([...clips, ...overs, ...music].some((x) => x.src === id)) return;
  delete p.sources[id];
  const back = gaveCanvas && p.version === 0 && !clips.length;
  if (back) p.state.canvas = null;
  saveProject(p, { amend: back });
  removeFolder(p.at('src', id));
});

// progress is told how much is done, from 0 to 1.
// own: kurgu made this file itself, under this name; then it takes its place again also after it was taken out and has changed.
export async function ingestFile(dir, path, { id, own = false, force = false, dur, started, progress } = {}) {
  const t0 = performance.now();
  const file = resolve(path);
  if (!existsSync(file)) fail(`no such file: ${path}`);
  checkLength(dir);
  const info = await probe(file);
  const sig = signature(file);
  const same = (p, k) => resolve(sourcePath(p, k)) === file;

  const sticker = isSticker(file, !isSticker(file) && info.kind === 'video' && info.alpha && await isSeeThrough(file, info));
  const { p, name, first, added } = await withLock(dir, 'project', () => {
    const proj = openProject(dir, { create: true, locked: true });
    const have = Object.keys(proj.sources).find((k) => same(proj, k));
    if (id && have && have !== id) fail(`${basename(file)} is already here as "${have}"`);
    // A name whose file is gone can be given to the place the file moved to.
    if (id && !have && proj.sources[checkId(id)] && existsSync(sourcePath(proj, id))) fail(`the name "${id}" belongs to ${proj.sources[id].path}`);
    // A file that was taken out of the project and is here again is what it was.
    const aside = removed(proj);
    const again = have ? undefined : Object.keys(aside).find((k) => !proj.sources[k] && !aside[k].made && aside[k].sig === sig && resolve(sourcePath({ ...proj, sources: aside }, k)) === file);
    if (id && !have && !proj.sources[id] && aside[id] && id !== again && !own) fail(`the name "${id}" belonged to a file that was taken out; take another one`);
    const key = have ?? id ?? again ?? makeId(file, namesOf(proj));
    const old = proj.sources[key];
    if (old?.made) fail(have ? `${basename(file)} is no file to read in: kurgu made it itself, as "${key}", and makes it again when it is needed` : `the name "${key}" belongs to what kurgu made itself; take another one`);
    // What was made of it follows the new file, if that can be.
    const theirs = Object.keys(proj.sources).filter((k) => proj.sources[k].made && originOf(proj, k) === key);
    const shows = info.kind !== 'video' && [...proj.state.clips, ...proj.state.overs].find((c) => theirs.includes(c.src));
    if (shows) fail(`${basename(file)} is no video, and ${shows.id} is made of "${key}"`);
    const was = old && sourcePath(proj, key);
    if (info.kind === 'audio' && [...proj.state.clips, ...proj.state.overs].some((c) => c.src === key)) fail(`${basename(file)} has no picture, but the timeline shows "${key}"`);
    if (info.audio === null && proj.state.music.some((m) => m.src === key)) fail(`${basename(file)} has no sound, but "${key}" plays as music`);
    proj.sources[key] = {
      path: storedPath(proj, file),
      kind: info.kind,
      dur: info.kind === 'image' ? dur ?? old?.dur ?? STILL_SECONDS : old?.sig === sig ? old.dur : Math.round(info.dur * 1e4) / 1e4,
      ...(info.kind === 'audio' ? {} : { w: info.w, h: info.h }),
      ...(info.kind === 'video' ? { fps: Math.round(info.fps * 1000) / 1000 } : {}),
      audio: info.audio !== null,
      ...(old?.words ? { words: old.words } : {}),
      sig,
    };
    if (info.kind === 'video') for (const k of theirs) Object.assign(proj.sources[k], { w: 2 * Math.round(info.w / 2), h: 2 * Math.round(info.h / 2), ...(proj.sources[k].kind === 'image' ? {} : { audio: info.audio !== null }) });
    if (info.kind !== 'image' && proj.state.photos[key]) fail(`${basename(file)} is no photo, but "${key}" has settings of a photo; take them off first (photo ${key} off)`);
    takeIn(proj, key);
    const why = old && unreadable(proj);
    if (why) fail(`${basename(file)} cannot take the place of "${key}": ${why}`);
    if (old && !have) keepWords(proj, key, was);
    const first = !proj.state.canvas && info.kind === 'video' && !sticker;
    if (first) proj.state.canvas = deriveCanvas(info);
    saveProject(proj, { amend: first });
    return { p: proj, name: key, first, added: !old };
  });

  const before = readPlain(p, name);
  if (force || before?.sig !== sig) started?.(info);
  progress?.(0);
  let now;
  try { now = await ensureSource(p, name, { force, progress: progress && rising(progress) }); } catch (e) {
    if (added) await takeOut(dir, name, first);
    throw e;
  }
  const meta = now.plain ?? now;
  progress?.(1);
  if (p.sources[name].dur !== meta.dur || p.sources[name].sig !== meta.sig) {
    await withLock(dir, 'project', () => {
      const q = openProject(dir, { locked: true });
      if (q.sources[name]) Object.assign(q.sources[name], { dur: meta.dur, sig: meta.sig });
      saveProject(q);
    });
  }
  const reused = !force && !!before && JSON.stringify(before) === JSON.stringify(meta);
  return { id: name, meta, source: p.sources[name], gaveCanvas: first, reused, ms: Math.round(performance.now() - t0) };
}
