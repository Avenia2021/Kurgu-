// Turning the timeline into a file: a quick preview by joining pieces, and the full-quality final.
import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { basename, extname } from 'node:path';
import { mixToWav, RATE, soundItems } from './audio.mjs';
import { prune, readJsonFile, rising, settle, tidy, writeConcat } from './cache.mjs';
import { between } from './crossing.mjs';
import { bring, finish, reach } from './draw.mjs';
import { fail, UserError } from './errors.mjs';
import { encode, ffmpeg, pool } from './ff.mjs';
import { talkSpans } from './hearing.mjs';
import { ensureSource, metas, pcmFile } from './ingest.mjs';
import { readInto, whole, withLayers } from './layers.mjs';
import { solid, TAGS, timescale } from './picture.mjs';
import { paced } from './pace.mjs';
import { pieces, planTimeline, sameHeaders, usedSources } from './pieces.mjs';
import { hash, inParts, pieceKey, roomFor, sidesOf, sourcesOf } from './plan.mjs';
import { doneName, isLost, missing, moveInto, recordOutput, replaceFile, safeOutput, withLock, writeAtomic } from './project.mjs';
import { fitInto, squeeze } from './small.mjs';
import { footage, quiet } from './spare.mjs';
import { tapes } from './stretch.mjs';
import { prepareText } from './text.mjs';
import { bleepsOf } from './speech.mjs';
import { duration, soundSpans } from './timeline.mjs';
import { fmt } from './timeparse.mjs';

const GB = 1024 ** 3;
const HOUR = 3_600_000;
// How the sound of each kind of file is made. Raise the version when this or the levelling changes.
const SOUND = {
  version: 2,
  seg: { args: ['-c:a', 'aac', '-aac_coder', 'fast', '-b:a', '128k'], level: false },
  final: { args: ['-c:a', 'aac', '-b:a', '192k'], level: true },
};

// Waits for every job even when one fails, so nothing keeps running behind an error message.
async function together(...jobs) {
  const all = await Promise.allSettled(jobs);
  for (const r of all) if (r.status === 'rejected') throw r.reason;
  return all.map((r) => r.value);
}

// Sounds of the timeline, with every source they need ready on disk. p comes from paced().
export async function timelineSound(p) {
  const { state } = p;
  const { fps } = state.canvas;
  for (const m of state.music) if (!m.mute) await ensureSource(p, m.src);
  for (const id of new Set([...soundSpans(state).map((x) => x.c), ...state.overs].filter((c) => !c.mute).map((c) => c.src))) if (p.sources[id].audio) await ensureSource(p, id);
  const ducks = state.music.some((m) => m.duck);
  const metaOf = metas(p);
  const talk = ducks || Object.keys(state.ends).length ? talkSpans(state, metaOf) : [];
  const heard = ducks ? talkSpans(state, metaOf, { narrated: true }) : [];
  const calm = (id, frame, way, n, beyond) => {
    const meta = metaOf(id);
    return Math.min(quiet(meta, frame, way, n, fps), beyond ? footage(meta, frame, way, n, fps) : n);
  };
  const pcmOf = (id, changed) => (p.sources[id].audio && existsSync(pcmFile(p, id)) ? (p.sources[id].of || changed ? id : pcmFile(p, id)) : null);
  const covered = bleepsOf(p);
  const items = await tapes(p, soundItems(state, pcmOf, talk, calm, heard, (x) => covered.filter((c) => c.id === x.id).map(({ a, b }) => [a, b])));
  return [...items, ...tones(p, covered)];
}

// The tone that covers a word: one long one lies in the cache, and as much of it as is needed is taken.
const TONE = { seconds: 30, hz: 1000, db: -19 };
function tones(p, spans) {
  if (!spans.length) return [];
  const file = p.at(`tone-${TONE.hz}.pcm`);
  if (!existsSync(file)) {
    const [n, high] = [TONE.seconds * RATE, 32767 * Math.SQRT2 * 10 ** (TONE.db / 20)];
    const s = new Int16Array(2 * n);
    for (let i = 0; i < n; i++) s[2 * i] = s[2 * i + 1] = Math.round(high * Math.sin((2 * Math.PI * TONE.hz * i) / RATE));
    writeAtomic(file, Buffer.from(s.buffer));
  }
  const most = TONE.seconds * p.state.canvas.fps;
  return spans.map(({ a, b }) => ({ pcm: file, in: 0, out: Math.min(most, b - a), at: a, gain: 0, gainFrom: undefined, fadeIn: RATE / 200, fadeOut: RATE / 200 }));
}

const measured = ({ stderr }) => JSON.parse(stderr.slice(stderr.lastIndexOf('{'), stderr.lastIndexOf('}') + 1));

// Measured first, then set to -14 LUFS. The peak target leaves room for what AAC adds. When
// loudnorm has to hold peaks down it keeps every sample but skips ahead in its timestamps, leaving
// the last seconds of sound up to 0.1 s behind the picture. So the timestamps are counted again.
async function levelling(cwd, wav, samples) {
  const goal = 'I=-14:TP=-1.5';
  const m = measured(await ffmpeg(['-i', wav, '-af', `loudnorm=${goal}:LRA=11:print_format=json`, '-f', 'null', '-'], { cwd, level: 'info', what: 'measuring the sound' }));
  if (!(Number(m.input_i) > -70)) return { filter: [], input: null };
  const range = Math.min(50, Math.max(11, Math.ceil(Number(m.input_lra))));
  // A sound without soft and loud parts has a range of 0, which loudnorm takes for "not measured".
  const spread = Math.max(0.01, Number(m.input_lra));
  // Nor does it take one for possible that is louder than 0, so such a one is brought down before.
  const over = Math.max(0, Number(m.input_i), Number(m.input_thresh));
  const less = (x) => (Number(x) - over).toFixed(2);
  return {
    input: Number(m.input_i),
    filter: ['-af', `${over ? `volume=${-over}dB,` : ''}loudnorm=${goal}:LRA=${range}:measured_I=${less(m.input_i)}:measured_TP=${less(m.input_tp)}:measured_LRA=${spread}:measured_thresh=${less(m.input_thresh)}:offset=${m.target_offset}:linear=true:print_format=json,asetpts=N/SR/TB,aresample=${RATE},apad=whole_len=${samples},atrim=end_sample=${samples}`],
  };
}

// The sound of the whole timeline as a finished track, made next to the pictures. It is kept, so
// a new title or another framing does not cost it again.
async function soundTrack(p, total, folder) {
  const { fps } = p.state.canvas;
  const { args, level: levelled } = SOUND[folder];
  const items = await timelineSound(p);
  const key = hash([SOUND.version, levelled, args, total, fps, items.map((s) => ({ ...s, pcm: `${s.pcm}:${statSync(s.pcm).mtimeMs}` }))], 24);
  const [file, facts] = [`${folder}/${key}.m4a`, `${folder}/${key}.json`];
  const known = existsSync(p.at(file)) && readJsonFile(p.at(facts));
  if (known) return { files: [file, facts], ...known };
  mkdirSync(p.at(folder), { recursive: true });
  const [wav, tmp] = [`${folder}.${process.pid}.wav`, `${folder}.${process.pid}.tmp.m4a`];
  try {
    const { clipped } = mixToWav({ fps, frames: total, items, out: p.at(wav) });
    const { filter, input: loudness } = levelled ? await levelling(p.cache, wav, (total * RATE) / fps) : { filter: [], input: null };
    const done = await ffmpeg(['-i', wav, ...filter, ...args, tmp], { cwd: p.cache, level: filter.length ? 'info' : 'error', what: 'encoding the sound' });
    // Peaks that must not be cut off can keep it below the goal, so what came out is told.
    const level = filter.length ? Math.round(Number(measured(done).output_i) * 10) / 10 : null;
    writeAtomic(p.at(facts), JSON.stringify({ clipped, loudness, level }));
    settle(p.at(tmp), p.at(file));
    return { files: [file, facts], clipped, loudness, level };
  } finally {
    for (const f of [wav, tmp]) rmSync(p.at(f), { force: true });
  }
}

// The sound of a part of the timeline as a file of its own, as loud as that of the final.
export async function soundFile(project, { from, frames, args, out }) {
  const p = paced(project);
  const { fps } = p.state.canvas;
  const wav = `alone.${process.pid}.wav`;
  try {
    const { clipped } = mixToWav({ fps, from, frames, items: await timelineSound(p), out: p.at(wav) });
    const { filter, input: loudness } = await levelling(p.cache, wav, Math.round((frames * RATE) / fps));
    if (loudness === null) return null;
    const done = await ffmpeg(['-y', '-i', wav, ...filter, ...args, out], { cwd: p.cache, level: 'info', what: 'saving the sound' });
    return { clipped, loudness, level: Math.round(Number(measured(done).output_i) * 10) / 10 };
  } finally { rmSync(p.at(wav), { force: true }); }
}

// Rewriting the timestamps from the frame number keeps the frame rate exact over any number of joins.
export const evenly = (fps) => ['-bsf:v', `setts=ts=N/(${fps}*TB):duration=1/(${fps}*TB)`, '-video_track_timescale', String(timescale(fps))];

// Pictures and sound are both ready; nothing is encoded here.
async function join(p, { list, sound, total, text, tmp, what }) {
  const { fps } = p.state.canvas;
  writeConcat(p.at(text), list, fps);
  const got = await encode([
    '-f', 'concat', '-safe', '0', '-i', text, '-i', sound.files[0], '-map', '0:v', '-map', '1:a',
    '-c', 'copy', ...evenly(fps), '-movflags', '+faststart', tmp,
  ], { cwd: p.cache, what });
  if (got !== total) fail(`${what} gave ${got} frames instead of ${total}`);
}

function place(p, tmp) {
  for (let i = 1; ; i++) {
    const file = p.at(i === 1 ? 'preview.mp4' : `preview-${i}.mp4`);
    try { replaceFile(tmp, file, { patience: 400 }); } catch (e) {
      if (i >= 9) throw e;
      continue;
    }
    for (const f of readdirSync(p.cache)) {
      if (/^preview(-\d+)?\.mp4$/.test(f) && f !== basename(file)) try { rmSync(p.at(f)); } catch { /* still open in a player */ }
    }
    return file;
  }
}

export function requireClips(p) {
  const total = duration(p.state);
  return total || fail('the timeline is empty; add something first, e.g. kurgu do "add <source> 0-5"');
}

export async function renderPreview(project, { force = false, progress } = {}) {
  const t0 = performance.now();
  const p = paced(project);
  const total = requireClips(p);
  const { fps } = p.state.canvas;
  const segments = await planTimeline(p);
  return withLock(p.dir, 'preview', async () => {
    const [{ list, count }, sound] = await together(pieces(p, segments, { progress: progress && rising(progress) }), soundTrack(p, total, 'seg'));
    const key = hash([list, fps, sound.files, list.map((x) => statSync(p.at(x.file)).mtimeMs)], 24);
    const done = (file, fresh) => ({ file, frames: total, ...count, pieces: list.length, clipped: sound.clipped, fresh, ms: Math.round(performance.now() - t0) });
    const last = readJsonFile(p.at('preview.json'));
    if (!force && last?.key === key && existsSync(p.at(last.file))) return done(p.at(last.file), true);

    const [text, tmp] = [`join.${process.pid}.ffconcat`, `preview.${process.pid}.tmp.mp4`];
    try {
      await join(p, { list, sound, total, text, tmp, what: 'joining the preview' });
      const file = place(p, p.at(tmp));
      writeAtomic(p.at('preview.json'), JSON.stringify({ key, file: basename(file), version: p.version }));
      prune(p.at('seg'), 2 * GB, [...list.map((x) => x.file), ...sound.files]);
      return done(file, false);
    } finally {
      for (const f of [text, tmp]) rmSync(p.at(f), { force: true });
    }
  }, { patience: HOUR });
}

// ---- final

// Constant quality with a ceiling. Without one, noisy footage comes out at 40 Mbit/s and more. The
// ceiling is about twice what video sites ask for: 16 Mbit/s for 1080p30, 64 for 4K.
function ceiling({ w, h, fps }) {
  const r = (w * h) / (1920 * 1080);
  return Math.round(16_000 * Math.max(r, r ** 0.75) * (fps > 30 ? 1.5 : 1));
}
const ENCODERS = {
  qsv: { format: 'nv12', args: (c) => ['-c:v', 'h264_qsv', '-preset', 'medium', '-global_quality', '20', '-b:v', `${ceiling(c)}k`, '-maxrate', `${Math.round(ceiling(c) * 1.5)}k`, '-bf', '0', '-g', String(c.fps * 2)] },
  x264: { format: 'yuv420p', args: (c) => ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-maxrate', `${ceiling(c)}k`, '-bufsize', `${ceiling(c)}k`, '-bf', '0', '-g', String(c.fps * 2)] },
};

// Intel's encoder is several times faster here but not on every machine, so it has to prove itself.
export async function pickEncoder(p, wish = 'auto') {
  if (wish !== 'auto') return ENCODERS[wish] ? wish : fail(`--encoder must be auto, ${Object.keys(ENCODERS).join(' or ')}`);
  const { w, h, fps } = p.state.canvas;
  const file = p.at('encoder.json');
  const known = readJsonFile(file) ?? {};
  const args = ENCODERS.qsv.args(p.state.canvas);
  const key = `${w}x${h}@${fps} ${hash(args)}`;
  if (known[key]) return known[key];
  let choice = 'x264';
  try {
    await ffmpeg(['-f', 'lavfi', '-i', `testsrc2=s=${w}x${h}:r=${fps}`, '-vf', 'format=nv12', '-frames:v', '8', ...args, '-f', 'null', '-']);
    choice = 'qsv';
  } catch (e) { if (!(e instanceof UserError)) throw e; }
  writeAtomic(file, JSON.stringify({ ...known, [key]: choice }));
  return choice;
}

// How long a piece of the final is at most, in frames. After a small change only the pieces it touches are made
// again; shorter ones would lose more by opening the recording for each than they save.
const FILM = 600;

// Covers a stretch with what is ready of it. A piece that is ready can be used from its first frame on and left at
// any frame, since none of its frames needs a later one. Gives what is to be used, and the gaps between that.
function cover(s, ready) {
  const parts = [];
  for (let a = s.in; a < s.out;) {
    const best = ready.filter((r) => r.a === a).sort((x, y) => y.b - x.b)[0];
    const b = Math.min(s.out, best ? best.b : Math.min(...ready.filter((r) => r.a > a).map((r) => r.a), s.out));
    parts.push({ s: { ...s, in: a, out: b, at: s.at + a - s.in }, have: best?.file });
    a = b;
  }
  return parts;
}

async function finalPieces(p, segments, metas, encoder, progress) {
  const { canvas } = p.state;
  const { fps, w, h } = canvas;
  const enc = ENCODERS[encoder];
  const args = [...enc.args(canvas), '-video_track_timescale', String(timescale(fps))];
  const drawn = new Map();
  const text = (t) => { if (!drawn.has(t)) drawn.set(t, prepareText(p, t)); return drawn.get(t); };
  mkdirSync(p.at('final'), { recursive: true });
  let cached = 0;
  const jobs = new Map();
  // Frames that are there, of every piece.
  const there = new Map();
  const ready = new Map();
  for (const f of readdirSync(p.at('final'))) {
    const m = /^([0-9a-f]+)_(\d+)-(\d+)\.mp4$/.exec(f);
    if (m) ready.set(m[1], [...(ready.get(m[1]) ?? []), { a: Number(m[2]), b: Number(m[3]), file: `final/${f}` }]);
  }
  // What is held still is drawn in shorter parts, or its lists would get too long.
  const long = (s) => ([...sidesOf(s), ...(s.overs ?? [])].some((x) => x.steady) ? roomFor({ w, h }) : FILM);
  const parts = segments.flatMap((whole) => {
    const key = pieceKey(whole, { w, h, fps, sigOf: (id) => metas[id].sig, texts: (t) => text(t).look, extra: args.join(' ') });
    return cover(whole, ready.get(key) ?? []).flatMap(({ s, have }) => (have ? [{ s, key, have }] : inParts(s, long(s)).map((x) => ({ s: x, key }))));
  });
  const total = parts.reduce((n, { s }) => n + s.out - s.in, 0);
  const tell = (piece, n) => { there.set(piece, n); progress?.([...there.values()].reduce((a, b) => a + b, 0) / total); };
  const list = parts.map(({ s, key, have }) => {
    const n = s.out - s.in;
    const file = have ?? `final/${key}_${s.in}-${s.out}.mp4`;
    if (have) cached++;
    else if (!jobs.has(file)) {
      jobs.set(file, async () => {
        await encodeFinal(p, s, { metas, file, n, text, args, format: enc.format, onFrame: (k) => tell(s, Math.min(k, n)) });
        tell(s, n);
      });
      return { file, start: 0, n };
    }
    there.set(s, n);
    return { file, start: 0, n };
  });
  await pool(2, [...jobs.values()]);
  return { list, cached, encoded: jobs.size };
}

// What a segment shows of one original, at the size of the canvas and for as long as the segment
// lasts, with more drawn on top or not.
function fromOriginal(p, s, side, { meta, top, args, out, onFrame }) {
  const { w, h } = p.state.canvas;
  const info = meta.probe;
  const n = s.out - s.in;
  const { first, n: some, wait } = s.mix ? reach(s, side) : { first: s.in, n, wait: 0 };
  const filter = `${solid(info)}${bring(s, side, { W: w, H: h }, { sw: info.w, sh: info.h, info })},${top}`;
  return readInto(p, side.src, { meta, at: first, n, some, wait, filter, args, out, onFrame });
}

// Both sides of a fade are read one after the other into files that lose nothing, because each may
// have to be looked for in its own way.
async function encodeFinal(p, s, { metas, file, n, text, args, format, onFrame }) {
  const { fps, w, h } = p.state.canvas;
  for (const t of s.texts) text(t).write();
  const tmp = `${file}.${process.pid}.tmp.mp4`;
  await withLayers(p, s, { w, h, metas, exact: true, file }, async (laid) => {
    const top = finish(s, { w, h, fps, text, format, laid });
    if (!s.mix) return fromOriginal(p, s, s, { meta: metas[s.src], top, args, out: tmp, onFrame });
    const sides = sidesOf(s).map((side, i) => ({ side, out: `${file}.${process.pid}.side${i}.mp4` }));
    try {
      for (const { side, out } of sides) await fromOriginal(p, s, side, { meta: metas[side.src], top: `format=yuv420p,${TAGS}`, args: whole(fps), out });
      const got = await between(p, s, { inputs: sides.flatMap(({ out }) => ['-i', out]), w, h, file }, (inputs, picture) => encode([
        ...inputs, '-filter_complex', `${picture},${top}[v]`, '-map', '[v]', '-frames:v', String(n), ...args, '-an', tmp,
      ], { cwd: p.cache, what: 'encoding a fade' }));
      if (got !== n) fail(`encoding the fade at ${fmt(s.at, fps)} gave ${got} frames instead of ${n}`);
    } finally { for (const { out } of sides) rmSync(p.at(out), { force: true }); }
  });
  settle(p.at(tmp), p.at(file));
}

// One frame of the final as a picture, drawn as the final would draw it. out: a .png or .jpg in the cache.
export async function drawFrame(project, f, out) {
  const p = paced(project);
  const { fps } = p.state.canvas;
  const all = (await planTimeline(p)).find((s) => f >= s.at && f < s.at + s.out - s.in);
  const s = { ...all, in: all.in + f - all.at, out: all.in + f - all.at + 1, at: f };
  for (const id of sourcesOf([s])) if (isLost(p, id)) fail(missing(p, id));
  const used = await usedSources(p, [s]);
  const drawn = new Map();
  const text = (t) => { if (!drawn.has(t)) drawn.set(t, prepareText(p, t)); return drawn.get(t); };
  mkdirSync(p.at('final'), { recursive: true });
  const file = `final/frame.${process.pid}.mp4`;
  try {
    await encodeFinal(p, s, { metas: used, file, n: 1, text, args: whole(fps), format: 'yuv420p' });
    const page = /\.png$/i.test(out) ? 'in_color_matrix=bt709:in_range=tv:out_range=pc:flags=accurate_rnd+full_chroma_int+full_chroma_inp,format=rgb24' : 'in_color_matrix=bt709:in_range=tv:out_color_matrix=bt601:out_range=pc:flags=accurate_rnd+full_chroma_int+full_chroma_inp,format=yuvj444p';
    await ffmpeg(['-y', '-i', file, '-vf', `scale=${page}`, '-frames:v', '1', '-update', '1', '-q:v', '2', out], { cwd: p.cache, what: 'saving the frame' });
  } finally { rmSync(p.at(file), { force: true }); }
}

const shape = ({ state: { canvas } }) => `${canvas.w}x${canvas.h}`;

// The final before is replaced only by one of the same shape: a vertical cut stands beside the wide one.
const freeName = (p) => doneName(p, '_final.mp4', shape(p));

// progress is told how much is done, from 0 to 1.
// tail: how its name ends when none is given.
export async function renderFinal(project, { out, tail, encoder = 'auto', force = false, max, progress } = {}) {
  const t0 = performance.now();
  // Making it smaller afterwards takes about as long as making it.
  const [tell, first] = [rising(progress ?? (() => {})), max ? 0.55 : 0.95];
  progress?.(0);
  const p = paced(project);
  const total = requireClips(p);
  if (out && extname(out).toLowerCase() !== '.mp4') fail('--out must end in .mp4');
  const where = (make) => safeOutput(p, out ?? (tail ? doneName(p, tail, shape(p)) : freeName(p)), { force, make });
  where(false); // told before the work, not after it
  const { fps } = p.state.canvas;
  if (max) fitInto({ bytes: max * 1e6, seconds: total / fps, canvas: p.state.canvas, sound: true });
  const segments = await planTimeline(p);
  for (const id of sourcesOf(segments)) if (isLost(p, id)) fail(missing(p, id));
  const metas = await usedSources(p, segments);
  const best = await pickEncoder(p, encoder);
  const pictures = async () => {
    try {
      const made = await finalPieces(p, segments, metas, best, (x) => tell(x * first));
      if (!sameHeaders(p, made.list)) fail('the encoded pieces do not fit together');
      return { ...made, used: best };
    } catch (e) {
      if (!(e instanceof UserError) || best === 'x264' || encoder !== 'auto') throw e;
      return { ...await finalPieces(p, segments, metas, 'x264', (x) => tell(x * first)), used: 'x264' };
    }
  };

  return withLock(p.dir, 'final', async () => {
    tidy(p.cache);
    const [{ list, cached, encoded, used }, sound] = await together(pictures(), soundTrack(p, total, 'final'));
    const [text, tmp, less] = [`final.${process.pid}.ffconcat`, `final.${process.pid}.tmp.mp4`, `final.${process.pid}.small.mp4`];
    try {
      await join(p, { list, sound, total, text, tmp, what: 'joining the final' });
      const small = max && statSync(p.at(tmp)).size > max * 1e6 ? await squeeze(p, tmp, less, { bytes: max * 1e6, total, sound: true, progress: (x) => tell(first + (0.97 - first) * x) }) : undefined;
      // Something else may have got this name while the video was made.
      const target = where(true);
      moveInto(p.at(small ? less : tmp), target);
      recordOutput(p, target, shape(p));
      prune(p.at('final'), 6 * GB, [...list.map((x) => x.file), ...sound.files]);
      progress?.(1);
      return { file: target, frames: total, small, encoder: used, cached, encoded, pieces: list.length, clipped: sound.clipped, loudness: sound.loudness, level: sound.level, ms: Math.round(performance.now() - t0) };
    } finally {
      for (const f of [text, tmp, less]) rmSync(p.at(f), { force: true });
    }
  }, { patience: HOUR });
}
