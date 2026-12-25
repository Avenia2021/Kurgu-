// Scenes that are drawn and music that is written, as code. The code lies in cizim/<name>.js beside the recordings and runs in the
// closed area (closed.mjs); what comes of it lies next to it and is a source like any other.
import { createHash } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { readJsonFile } from './cache.mjs';
import { runCode, SOUND_RATE } from './closed.mjs';
import { HOLD } from './draw.mjs';
import { fail, UserError } from './errors.mjs';
import { ffmpeg, feed } from './ff.mjs';
import { ensureSource, ingestFile, isId } from './ingest.mjs';
import { deliver, drawSheet, profile, sheetLayout, sizeLine } from './look.mjs';
import { heard, wholeFile } from './made.mjs';
import { readOriginal } from './original.mjs';
import { NO_PROFILE, resizeClear, scaleTo, TAGS, timescale } from './picture.mjs';
import { DRAWN, isLost, isOwnOutput, missing, moveInto, openProject, originOf, recordOutput, removed, signature, sourcePath, withLock, writeAtomic } from './project.mjs';
import { parseSize } from './ops.mjs';
import { readHear } from './pace.mjs';
import { DEFAULT_CANVAS } from './timeline.mjs';
import { parseRange, parseTime } from './timeparse.mjs';

const MAKES = 2; // raise it when the same code gives another file
const LARGE = 400_000;
const mark = (...x) => createHash('sha1').update(JSON.stringify(x)).digest('hex').slice(0, 16);
const place = (p, name, ending) => join(p.dir, DRAWN, `${name}${ending}`);
const notes = (p) => readJsonFile(p.at('drawn.json')) ?? {};
// Only one at a time writes them, or the last one would forget what the others noted.
const noting = (dir, fn) => withLock(dir, 'drawn', fn);
const note = (p, name, change) => { const all = notes(p); writeAtomic(p.at('drawn.json'), JSON.stringify({ ...all, [name]: { ...all[name], ...change } }, null, 1)); };
const canvasOf = (p) => p.state.canvas ?? DEFAULT_CANVAS;
// How large it is drawn: a second shape of another one has a size of its own, whatever its code says.
const sizeOf = (p, name) => { const { w, h } = canvasOf(p); const own = notes(p)[name]?.size; return { size: own ?? [w, h], fixed: !!own }; };
// What a source shows: the file as it lies there now, and what kurgu made of it.
function shows(p, id) {
  const of = originOf(p, id);
  const file = p.sources[of] && !p.sources[of].made && sourcePath(p, of);
  return [p.sources[id]?.made, file, file && existsSync(file) ? signature(file) : null];
}
// What the film comes from: the code, the canvas unless the code has a size of its own, and all that it uses, as it is now.
const madeFrom = (p, name, code, { ownSize, used = [] }) => mark(MAKES, code, ownSize ? null : sizeOf(p, name).size, canvasOf(p).fps,
  used.map((id) => [id, shows(p, id), p.state.photos?.[id]]));
const isMade = (p, name, code) => { const { made, from = {} } = notes(p)[name] ?? {}; return !!made && made === madeFrom(p, name, code, from); };
// Also when it was taken out of the project.
const isMine = (p, name) => {
  const sources = p.sources[name] ? p.sources : removed(p);
  return !!sources[name]?.path && resolve(sourcePath({ ...p, sources }, name)).startsWith(resolve(p.dir, DRAWN) + sep);
};

const canBe = (name) => isId(name) && name !== 'photos' && !(name in {});
// A name that the film could not have as a source is refused before anything is drawn.
function checkName(p, given) {
  const name = String(given ?? '').toLowerCase();
  if (!canBe(name)) fail(/^[a-z][a-z0-9_]{0,23}$/.test(name) ? `"${name}" is a word of kurgu; give the drawing another name` : `"${given ?? ''}" is no name for a drawing: at most 24 letters, digits and _, a letter first, e.g. masal`);
  if ((p.sources[name] || removed(p)[name]) && !isMine(p, name)) fail(`"${name}" is the name of a file of the project; give the drawing another name`);
  return name;
}
export function codeOf(p, name) {
  const file = place(p, checkName(p, name), '.js');
  if (!existsSync(file)) { const all = drawings(p).map((d) => d.name); fail(`there is no drawing "${name}"${all.length ? ` (drawings: ${all.join(', ')})` : ''}`); }
  return readFileSync(file, 'utf8');
}

export function drawings(p) {
  let names = [];
  // Whoever put a file there by hand may have written it in capitals.
  try { names = readdirSync(join(p.dir, DRAWN)).filter((f) => /\.js$/i.test(f)).map((f) => f.slice(0, -3).toLowerCase()).filter((name) => canBe(name) && existsSync(place(p, name, '.js'))).sort(); } catch { return []; }
  return names.map((name) => {
    const there = p.sources[name] && !isLost(p, name);
    return { name, state: !there || !notes(p)[name]?.made ? 'not made' : isMade(p, name, readFileSync(place(p, name, '.js'), 'utf8')) ? 'made' : 'changed', ...(there ? { seconds: p.sources[name].dur } : {}) };
  });
}
export const formatDrawings = (p) => {
  const all = drawings(p);
  const say = { 'not made': (d) => `not made yet: kurgu draw ${d.name} make`, made: (d) => `${d.seconds.toFixed(2)}s, made`, changed: (d) => `changed since it was made: kurgu draw ${d.name} make` };
  return all.length ? all.map((d) => `${d.name}  ${say[d.state](d)}`) : ['no drawing yet; kurgu help draw tells how one is written'];
};

// ---- the code

// text: the code, or what makes it of the one that is there. What was changed by hand and read by nobody is not written over.
const put = (dir, given, text, more = {}) => noting(dir, () => {
  const p = openProject(dir, { create: true });
  const name = checkName(p, given);
  const code = typeof text === 'function' ? text(p) : text;
  if (!code?.trim()) fail('the code is empty');
  if (code.length > LARGE) fail(`the code has ${code.length} letters; at most ${LARGE}`);
  const file = place(p, name, '.js');
  if (existsSync(file)) {
    const there = readFileSync(file, 'utf8');
    const known = notes(p)[name]?.code;
    if (!known) fail(`${DRAWN}/${name}.js is there already and was not written by kurgu; give the drawing another name`);
    if (known !== mark(there) && there !== code && code === text) fail(`${DRAWN}/${name}.js was changed, and not by kurgu: read it with kurgu draw ${name} code and change it with swap, or give the drawing another name`);
  }
  mkdirSync(join(p.dir, DRAWN), { recursive: true });
  mkdirSync(p.at(), { recursive: true });
  writeAtomic(file, code);
  note(p, name, { code: mark(code), ...more });
  return name;
});
export const write = (dir, name, code) => put(dir, name, code);
// Whoever changes it from memory gets the spaces and line ends wrong first of all: they are not looked at if nothing fits exactly.
const loosely = (old) => new RegExp(old.trim().split(/\s+/).map((v) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+'), 'g');
export async function swap(dir, name, old, now) {
  codeOf(openProject(dir), name);
  // Read and written in one go: others may change another place of it at the same moment.
  return put(dir, name, (p) => {
    const code = codeOf(p, name);
    let times = old ? code.split(old).length - 1 : 0;
    if (!times && old?.trim()) {
      const found = [...code.matchAll(loosely(old))];
      if (found.length === 1) return code.slice(0, found[0].index) + (now ?? '') + code.slice(found[0].index + found[0][0].length);
      times = found.length;
    }
    if (times !== 1) fail(times ? `that stands ${times} times in the code; give more of what is around it` : 'that is not in the code; kurgu draw <name> code shows it. To change much, write the whole code anew: kurgu draw <name> \'<code>\'');
    return code.replace(old, () => now ?? '');
  });
}

// Changes a place and shows it. A change that breaks code which ran before is not kept: a film would be finished with the scene as it was, and
// nobody would notice. show(): look, or something like it.
export async function swapSeen(dir, name, old, now, show) {
  const before = codeOf(openProject(dir), name);
  await swap(dir, name, old, now);
  try { return await show(); } catch (e) {
    if (!(e instanceof UserError)) throw e;
    const after = codeOf(openProject(dir), name);
    await put(dir, name, () => before);
    try { await look(dir, name, { times: ['0'] }); } catch { await put(dir, name, () => after); throw e; }
    fail(`${e.message}\nThis change was not kept, the code is as it was before it. Look at the place (kurgu draw ${name} code) and try again, or write the whole code anew: kurgu draw ${name} '<code>'`);
  }
}

// The same scene in another shape, as a drawing of its own: the one that is in the video stays as it is.
export async function like(dir, given, other, size) {
  const p = openProject(dir);
  const name = checkName(p, given);
  const from = checkName(p, other);
  if (name === from) fail('give the one in the other shape another name, e.g. masal_dik');
  const code = codeOf(p, from);
  const kept = notes(p)[name]?.size;
  let to = kept && [...kept];
  if (size !== undefined) { try { const { w, h } = parseSize(size); to = [w, h]; } catch { to = null; } }
  if (!to) fail(`which size is "${name}" to have? e.g. kurgu draw ${name} like ${from} 1080x1920`);
  return put(dir, name, code, { size: to });
}

// ---- what the code uses

const FORM = 'uses names what the drawing takes from the project: "foto", "cekim 3.5" for one picture, "cekim 3-5 sound" for what is heard';
// used: gets the names of the sources.
async function fetchUses(p, want, used = []) {
  const out = {};
  const entries = Object.entries(want);
  if (entries.length > 40) fail('uses names at most 40 things');
  for (const [i, [name, text]] of entries.entries()) {
    const [id, ...rest] = String(text).trim().split(/\s+/);
    const isSound = rest.at(-1) === 'sound';
    if (isSound) rest.pop();
    const source = Object.hasOwn(p.sources, id) && p.sources[id];
    if (!source || rest.length > 1) fail(`uses.${name}: ${source ? `"${text}" cannot be understood` : `there is no "${id}" here`}; ${FORM}`);
    if (isLost(p, id)) fail(missing(p, id));
    if (!used.includes(id)) used.push(id);
    const meta = await ensureSource(p, id);
    const { fps } = canvasOf(p);
    if (isSound) {
      if (!meta.audio) fail(`uses.${name}: "${id}" has no sound`);
      const end = Math.round(meta.dur * fps);
      const { a, b } = rest.length ? parseRange(rest[0], { fps, end }) : { a: 0, b: end };
      const pcm = heard(p, id, Math.round((a / fps) * SOUND_RATE), Math.round((b / fps) * SOUND_RATE));
      out[name] = { kind: 'sound', data: Buffer.from(Float32Array.from(pcm, (v) => v / 32768).buffer) };
      continue;
    }
    if (meta.kind === 'audio') fail(`uses.${name}: "${id}" has no picture; for its sound write "${id} sound"`);
    if (meta.kind === 'video' && !rest.length) fail(`uses.${name}: which moment of "${id}"? e.g. "${id} 3.5"`);
    const at = meta.kind === 'image' ? 0 : Math.min(meta.frames - 1, Math.max(0, parseTime(rest[0], fps)));
    const file = `draw-${i}.${process.pid}.png`;
    const info = meta.probe;
    const less = Math.min(1, 3840 / Math.max(info.w, info.h));
    const [w, h] = [info.w, info.h].map((v) => Math.max(2, 2 * Math.round((v * less) / 2)));
    try {
      await readOriginal(p, id, { meta, at, n: 1 }, ({ input, pick, notes: told, rest: more }) => ffmpeg([
        ...input, '-map', `0:${info.video}`, '-vf', [pick, ...(info.alpha ? [resizeClear(w, h, info), 'format=rgba'] : [scaleTo(w, h, info), TAGS, 'scale=in_color_matrix=bt709:in_range=tv:out_range=pc', 'format=rgb24']), HOLD, NO_PROFILE].join(','),
        '-frames:v', '1', '-update', '1', ...told, file, ...more,
      ], { cwd: p.cache, what: `reading "${id}"` }));
      out[name] = { kind: 'picture', data: readFileSync(p.at(file)) };
    } finally { rmSync(p.at(file), { force: true }); }
  }
  return out;
}

// ---- seeing it

// See-through places are shown over small squares.
function overSquares(data, w) {
  const out = Buffer.from(data);
  for (let i = 0; i < out.length; i += 4) {
    const a = out[i + 3] / 255;
    if (a === 1) continue;
    const n = i >> 2;
    const ground = (((n % w) >> 4) + (Math.floor(n / w) >> 4)) & 1 ? 96 : 140;
    for (let k = 0; k < 3; k++) out[i + k] = out[i + k] * a + ground * (1 - a);
    out[i + 3] = 255;
  }
  return out;
}

// times: like everywhere, 1.5 or 45f.
export async function look(dir, given, { times, w, signal } = {}) {
  const p = openProject(dir);
  const name = checkName(p, given);
  const code = codeOf(p, name);
  const { fps } = canvasOf(p);
  const wanted = times?.map((t) => parseTime(t, fps));
  const raw = p.at(`draw.${process.pid}.raw`);
  let frames = [];
  let shape = null;
  try {
    writeFileSync(raw, '');
    // How long it is, only the code knows; so five moments are asked for as parts of it.
    const r = await runCode({
      code, ...sizeOf(p, name), fps, frames: wanted ?? [0, 0.25, 0.5, 0.75, 1], share: !times, wantSound: false, uses: (want) => fetchUses(p, want), signal,
      begin: async (s) => { shape = s; },
      each: async (f, data) => { frames.push(f); writeFileSync(raw, shape.clear ? overSquares(data, shape.w) : data, { flag: 'a' }); },
    });
    if (!r.pictures) return { lines: [`${name}  ${r.seconds.toFixed(2)}s  sound alone; hear it with make, then kurgu look ${name} --sound`] };
    const layout = sheetLayout(frames.length, r.w / r.h, { maxW: w ?? profile().maxW });
    const { file } = await deliver(p, 'look', `${name}-drawn-${mark(code, frames)}.jpg`, { types: ['.jpg'] }, (out) => drawSheet(p, {
      input: ['-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${r.w}x${r.h}`, '-r', '1', '-i', raw], cells: frames.map((f) => ({ label: `${(f / fps).toFixed(2)}` })), fps, layout, out,
    }));
    return { frames, lines: [`${name}  ${r.seconds.toFixed(2)}s  ${r.w}x${r.h}@${fps}${r.clear ? '  see-through' : ''}`, file, `${sizeLine(layout.W, layout.H)} | ${times ? 'the moments asked for' : 'five moments of it, from the first to the last picture'}`] };
  } finally { rmSync(raw, { force: true }); }
}

// ---- making it

export async function make(dir, name, { progress = () => {}, signal } = {}) {
  return withLock(dir, `draw-${String(name).toLowerCase()}`, () => makeNow(dir, name, { progress, signal }), { patience: 3_600_000 });
}
// Loses nothing, like qtrle, but fine grain that moves takes a tenth of the room.
const SEE_THROUGH = ['-c:v', 'png', '-pred', 'mixed', '-pix_fmt', 'rgba'];
async function makeNow(dir, given, { progress, signal }) {
  const p = openProject(dir);
  const code = codeOf(p, given);
  const name = checkName(p, given);
  if (isMade(p, name, code) && p.sources[name] && !isLost(p, name)) return { lines: [`${name}  made already, nothing changed`] };
  const { fps } = canvasOf(p);
  for (const e of ['.mp4', '.mov', '.wav']) {
    const file = place(p, name, e);
    if (!existsSync(file)) continue;
    if (!isOwnOutput(p, file)) fail(`${DRAWN}/${name}${e} is there already and was not made by kurgu; give the drawing another name`);
    try { closeSync(openSync(file, 'r+')); } catch { fail(`cannot write ${file}: it is open in another program, or the folder is read-only`); }
  }
  mkdirSync(p.at('drawn'), { recursive: true });
  const part = `drawn/${name}.${process.pid}`;
  const parts = [`${part}.p.mov`, `${part}.p.mp4`, `${part}.f32`, `${part}.mp4`, `${part}.mov`, `${part}.wav`];
  let [writer, done, count] = [null, 0, 1];
  const [lines, used] = [[], []];
  // Also where something is shown that was made of it, like its way backwards.
  const isOf = (id) => !!id && originOf(p, id) === name;
  const seen = [...p.state.clips, ...p.state.overs];
  const shown = seen.filter((c) => isOf(c.src));
  const heardIn = [...p.state.music.filter((m) => isOf(m.src)), ...seen.filter((c) => isOf(readHear(c.hear)?.src))];
  const aside = [];
  try {
    const r = await runCode({
      code, ...sizeOf(p, name), fps, uses: (want) => fetchUses(p, want, used), signal,
      begin: async (s) => {
        ({ count } = s);
        if (!s.pictures && shown.length) fail(`"${name}" would have no picture any more, but ${shown[0].id} shows it; take that out first, or give the music another name`);
        if (!s.sound && heardIn.length) fail(`"${name}" would have no sound any more, but ${heardIn[0].id} plays it; take that out first`);
        if (!s.pictures) return;
        // "fast" at 12 took longer to write than the pictures to draw, and looks the same (45.9 against 45.6 dB).
        const input = ['-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${s.w}x${s.h}`, '-r', String(fps), '-i', '-'];
        writer = feed([...input, ...(s.clear ? SEE_THROUGH : ['-vf', `scale=out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int,format=yuv420p,${TAGS}`, '-c:v', 'libx264', '-preset', 'superfast', '-crf', '11', '-bf', '0', '-g', String(Math.round(fps))]),
          '-video_track_timescale', String(timescale(fps)), `${part}.p.${s.clear ? 'mov' : 'mp4'}`], { cwd: p.cache, what: `writing "${name}"` });
      },
      each: async (f, data) => { await writer.write(data); progress((0.95 * ++done) / count); },
    });
    await writer?.end();
    writer = null;
    const ending = !r.pictures ? 'wav' : r.clear ? 'mov' : 'mp4';
    let peak = 0;
    if (r.sound) {
      const v = new Float32Array(r.sound.buffer.slice(r.sound.byteOffset, r.sound.byteOffset + r.sound.length));
      for (let i = 0; i < v.length; i++) { if (!Number.isFinite(v[i])) v[i] = 0; peak = Math.max(peak, Math.abs(v[i])); }
      if (peak > 0.98) { for (let i = 0; i < v.length; i++) v[i] *= 0.9 / peak; lines.push(`  the sound was too loud (${(20 * Math.log10(peak)).toFixed(1)} dB over the top) and was taken down`); }
      if (peak < 1e-4) lines.push('  there is nothing to be heard in it');
      writeFileSync(p.at(`${part}.f32`), Buffer.from(v.buffer));
    }
    const sound = r.sound ? ['-f', 'f32le', '-ar', String(SOUND_RATE), '-ac', '2', '-i', `${part}.f32`] : [];
    if (r.pictures) await ffmpeg(['-i', `${part}.p.${ending}`, ...sound, '-map', '0:v', ...(r.sound ? ['-map', '1:a', ...(r.clear ? ['-c:a', 'pcm_s16le'] : ['-c:a', 'aac', '-b:a', '320k'])] : []), '-c:v', 'copy', '-video_track_timescale', String(timescale(fps)), `${part}.${ending}`], { cwd: p.cache, what: `writing "${name}"` });
    else await ffmpeg([...sound, '-c:a', 'pcm_s16le', `${part}.wav`], { cwd: p.cache, what: `writing "${name}"` });
    const file = place(p, name, `.${ending}`);
    // What it was before comes back if the project cannot take the new one.
    for (const e of ['.mp4', '.mov', '.wav']) if (existsSync(place(p, name, e))) { moveInto(place(p, name, e), p.at(`${part}.old${e}`)); aside.push(e); }
    try {
      moveInto(p.at(`${part}.${ending}`), file);
      recordOutput(p, file);
      await ingestFile(dir, file, { id: name, own: true });
    } catch (e) {
      rmSync(file, { force: true });
      for (const was of aside) { moveInto(p.at(`${part}.old${was}`), place(p, name, was)); recordOutput(p, place(p, name, was)); }
      throw e;
    }
    const from = { ownSize: r.ownSize, used };
    await noting(dir, () => note(openProject(dir), name, { made: madeFrom(p, name, code, from), from }));
    for (const c of [...shown, ...heardIn].filter((x) => x.src === name)) {
      const end = (c.out * (c.speed ?? 1)) / fps;
      if (end > r.seconds + 0.5 / fps) lines.push(`  ${c.id} goes on to ${end.toFixed(2)}s of it, but it ends at ${r.seconds.toFixed(2)}s now: make that one shorter`);
    }
    progress(1);
    const { size } = statSync(file);
    return { lines: [`${name}  ${r.seconds.toFixed(2)}s  ${r.pictures ? `${r.w}x${r.h}@${fps}${r.clear ? '  see-through' : ''}${r.sound ? '' : '  no sound'}` : 'sound alone'}  ${Math.max(1, Math.round(size / 1e6))} MB`, ...lines, `  a source now: kurgu do "add ${name} 0-${+r.seconds.toFixed(2)}"`] };
  } finally {
    await writer?.stop();
    for (const f of [...parts, ...aside.map((e) => `${part}.old${e}`)]) rmSync(p.at(f), { force: true });
  }
}
