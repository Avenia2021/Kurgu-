// Stretches of a source at another speed, with less noise or a clearer voice: pictures ready to be joined and sound
// ready to be mixed. They are made when they are needed and lie next to the small copy of the source
// until that is made anew. Everything here goes by the sources of paced(), "cekim@2"; for others it
// only names the files, unless their sound is to be cleaned.
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, rmSync, statSync, truncateSync } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { RATE } from './audio.mjs';
import { prune, settle, writeConcat } from './cache.mjs';
import { cleanFile } from './clean.mjs';
import { HOLD } from './draw.mjs';
import { fail } from './errors.mjs';
import { encode, ffmpeg, pool } from './ff.mjs';
import { phrasesIn, voiceOf } from './hearing.mjs';
import { ensureSource, pcmFile, proxyFile } from './ingest.mjs';
import { readOriginal } from './original.mjs';
import { frameAt, isShown } from './pace.mjs';
import { INTRA, scaleTo, solid, TAGS, timescale } from './picture.mjs';
import { aimsOf, gainsOf } from './level.mjs';
import { isLost, missing, withLock } from './project.mjs';
import { filterOf } from './sounding.mjs';

// Raise when the way they are made changes.
const VERSION = 1;
// How much of each source is kept, pictures and sound each.
export const keep = { bytes: 1024 ** 3 };
const HOUR = 3_600_000;
// Seconds of the timeline that are made on both sides of what is asked for, so that moving an edge
// needs nothing new. A faster stretch costs next to nothing, a slower one is read from the original,
// and cleaning takes a second for a minute.
const spare = ({ speed, ...how }) => (changes(how) ? 5 : speed > 1 ? 30 : 3);
// What is done to a sound besides its speed.
const HOW = ['clean', 'voice', 'level', 'sounding'];
const howOf = (x) => Object.fromEntries(HOW.map((k) => [k, x[k]]));

// Faster: the small copy with frames left out. Its frames do not lean on each other, so the others
// can stay as they are, and nothing is encoded.
async function fasterFilm(p, id, meta, { a, b, tmp }) {
  const { of, speed } = p.sources[id];
  const { fps } = meta;
  const first = frameAt(a, speed);
  const list = `${tmp}.ffconcat`;
  try {
    // Paths in such a list count from where it lies.
    writeConcat(p.at(list), [{ file: `../../../${proxyFile(p, of)}`, start: first, n: frameAt(b - 1, speed) - first + 1 }], fps);
    return await encode([
      '-f', 'concat', '-safe', '0', '-i', list, '-map', '0:v', '-c', 'copy',
      '-bsf:v', `noise=drop='not(${isShown(speed, first)})',setts=ts=N/(${fps}*TB):duration=1/(${fps}*TB)`, '-video_track_timescale', String(timescale(fps)), tmp,
    ], { cwd: p.cache, what: `speeding up ${of}` });
  } finally { rmSync(p.at(list), { force: true }); }
}

// Slower: from the original, because that may have more pictures than the small copy.
async function slowerFilm(p, id, meta, { a, b, tmp }) {
  const { of } = p.sources[id];
  const { probe: info, proxy, fps } = meta;
  if (isLost(p, id)) fail(`${missing(p, id)}; slow motion needs it`);
  return readOriginal(p, id, { meta, at: a, n: b - a }, ({ input, pick, notes, rest }) => encode([
    ...input, '-map', `0:${info.video}`, '-vf', `${pick},${solid(info)}${scaleTo(proxy.w, proxy.h, info)},format=yuv420p,${TAGS},${HOLD}`,
    '-frames:v', String(b - a), ...INTRA(fps), '-an', ...notes, tmp, ...rest,
  ], { cwd: p.cache, what: `slowing down ${of}` }));
}

const BEFORE = 2; // seconds
// One step of atempo reaches from half to twice the speed without leaving anything out.
const tempo = (speed) => {
  const steps = Math.ceil(Math.abs(Math.log2(speed)) - 1e-9);
  return Array(steps).fill(`atempo=${(speed ** (1 / steps)).toFixed(9)}`).join(',');
};

// The sound at another speed but at the same pitch, and without its noise or with a clearer voice if that is wanted.
async function tape(p, id, meta, { a, b, clean, voice, level, sounding, tmp }) {
  const { of, speed } = aboutSound(p, id);
  const samples = (frames) => Math.round((frames * RATE) / meta.fps);
  // A room answers what was said before; so what is heard in it begins earlier, and that is cut off again.
  const early = sounding ? Math.min(a, Math.round(BEFORE * meta.fps)) : 0;
  const [from, to, want] = [samples((a - early) * speed), samples(b * speed), samples(b - a)];
  const last = speed === 1 && !sounding;
  const plain = last ? tmp : `${tmp}.clean`;
  // Where nobody speaks there is no voice to make clearer, and the sound stays as it is.
  const profile = voice ? voiceOf(p, of) : null;
  const phrases = level ? phrasesIn(p, of) : [];
  const changed = clean || profile || phrases.length;
  if (changed) {
    await cleanFile({
      pcm: pcmFile(p, id), from, to, by: clean, out: p.at(plain),
      ...(profile ? { voice: { by: voice, profile, ...(phrases.length ? { aims: aimsOf(phrases) } : {}) } } : {}), ...(phrases.length ? { gains: gainsOf(phrases, level) } : {}),
    });
  }
  if (last) {
    if (changed) return;
    await pipeline(createReadStream(pcmFile(p, id), { start: from * 4, end: to * 4 - 1 }), createWriteStream(p.at(tmp)));
    truncateSync(p.at(tmp), (to - from) * 4); // its last frame may be cut short
    return;
  }
  try {
    await ffmpeg([
      '-f', 's16le', '-ar', String(RATE), '-ac', '2', '-skip_initial_bytes', String(changed ? 0 : from * 4), '-t', ((to - from) / RATE).toFixed(6), '-i', changed ? plain : pcmFile(p, id),
      '-af', [...(speed === 1 ? [] : [tempo(speed)]), ...(sounding ? [filterOf(sounding)] : []), ...(early ? [`atrim=start_sample=${samples(early)}`] : []), `apad=whole_len=${want}`, `atrim=end_sample=${want}`].join(','),
      '-f', 's16le', '-ac', '2', '-ar', String(RATE), tmp,
    ], { cwd: p.cache, what: `changing the sound of ${of}` });
  } finally { rmSync(p.at(plain), { force: true }); }
}
const aboutSound = (p, id) => ({ of: p.sources[id].of ?? id, speed: p.sources[id].speed ?? 1 });

// Sound without pictures has no frames to count, and it is not read in again when the canvas gets
// another rate. So its length is counted in frames of the canvas, and what is made of it lies apart for each rate.
function timed(p, id, meta) {
  const dir = `src/${p.sources[id].of ?? id}/pace`;
  if (meta.frames) return { ...meta, dir };
  const { fps } = p.state.canvas;
  return { ...meta, fps, frames: Math.ceil((statSync(pcmFile(p, id)).size / 4 / RATE) * fps), dir: `${dir}/${fps}` };
}

// 1-2n12v70l-20_0-900.pcm: version, speed, dB less noise, percent of a clearer voice, how loud everybody is, frames. What it is
// to sound like stands there as s and a number made of it.
const NAME = /^(\d+)-([\d.]+)((?:n[\d.]+)?(?:v[\d.]+)?(?:l-[\d.]+)?(?:s[\da-f]{8})?)_(\d+)-(\d+)\.(\w+)$/;
const changes = ({ clean, voice, level, sounding }) => `${clean ? `n${clean}` : ''}${voice ? `v${voice}` : ''}${level ? `l${level}` : ''}${sounding ? `s${createHash('sha256').update(filterOf(sounding)).digest('hex').slice(0, 8)}` : ''}`;
function ready(p, { dir, speed, ...how }, kind) {
  const like = changes(how);
  if (!existsSync(p.at(dir))) return [];
  return readdirSync(p.at(dir)).map((f) => NAME.exec(f)).filter((m) => m && Number(m[1]) === VERSION && Number(m[2]) === speed && m[3] === like && m[6] === kind)
    .map((m) => ({ a: Number(m[4]), b: Number(m[5]), file: `${dir}/${m[0]}` })).sort((x, y) => y.b - y.a - (x.b - x.a));
}

// Has all of reads ready, [{ src, a, b, clean, voice, level, sounding }] in frames of the sources of paced(), and returns
// which file holds one of them, all of it: files overlap. Reads that lie close together get one
// file, so that sound runs on from clip to clip.
async function stretches(p, kind, reads, make) {
  const found = new Map();
  const keyOf = (id, how) => [id, kind, changes(how)].filter(Boolean).join('-');
  const wanted = new Map(reads.map((r) => [keyOf(r.src, r), { id: r.src, how: howOf(r) }]));
  await pool(3, [...wanted].map(([key, { id, how }]) => async () => {
    const meta = timed(p, id, await ensureSource(p, id));
    const { dir } = meta;
    const { of, speed } = aboutSound(p, id);
    const more = Math.round(spare({ speed, ...how }) * meta.fps);
    const groups = [];
    for (const { a, b } of reads.filter((r) => keyOf(r.src, r) === key).map((r) => ({ a: Math.max(0, r.a), b: Math.min(meta.frames, r.b) })).sort((x, y) => x.a - y.a)) {
      if (groups.length && a <= groups.at(-1).b + 2 * more) groups.at(-1).b = Math.max(groups.at(-1).b, b);
      else if (b > a) groups.push({ a, b });
    }
    const held = await withLock(p.dir, key, async () => {
      const files = [];
      for (const { a, b } of groups) {
        const have = ready(p, { dir, speed, ...how }, kind).find((x) => x.a <= a && x.b >= b);
        if (have) { files.push(have); continue; }
        const x = { a: Math.max(0, a - more), b: Math.min(meta.frames, b + more) };
        x.file = `${dir}/${VERSION}-${speed}${changes(how)}_${x.a}-${x.b}.${kind}`;
        const tmp = `${x.file}.${process.pid}.tmp.${kind}`;
        mkdirSync(p.at(dir), { recursive: true });
        try {
          const got = await make(p, id, meta, { ...x, ...how, tmp });
          if (got !== undefined && got !== x.b - x.a) fail(`${of} at ${speed}x gave ${got} frames instead of ${x.b - x.a}`);
          settle(p.at(tmp), p.at(x.file));
        } finally { rmSync(p.at(tmp), { force: true }); }
        files.push(x);
      }
      return files;
    }, { patience: HOUR });
    found.set(key, { dir, held, frames: meta.frames });
  }));
  // Not before all are there: a file that one of them can do without may be what another one needs.
  const used = [...found.values()].flatMap((x) => x.held.map((h) => h.file));
  for (const dir of new Set([...found.values()].map((x) => x.dir))) prune(p.at(dir), keep.bytes, used, `.${kind}`);
  return (id, from, to, how = {}) => {
    const { held = [], frames } = found.get(keyOf(id, how)) ?? {};
    const [a, b] = [Math.max(0, from), Math.min(frames, to)];
    return held.find((x) => a < b && a >= x.a && b <= x.b);
  };
}

// Where the pictures of segments are: film(src, frame, n) gives a file and the first of n frames in it.
export async function films(p, reads) {
  const find = await stretches(p, 'mp4', reads.filter((r) => p.sources[r.src].of), (q, id, ...rest) => (q.sources[id].speed > 1 ? fasterFilm : slowerFilm)(q, id, ...rest));
  return (id, frame, n) => {
    if (!p.sources[id].of) return { file: proxyFile(p, id), start: frame };
    const x = find(id, frame, frame + n);
    return { file: x.file, start: frame - x.a };
  };
}

// The same sounds with those at another speed, without their noise or with a clearer voice read from where they are; for
// these pcm names the source.
export async function tapes(p, items) {
  const isMade = (it) => Object.hasOwn(p.sources, it.pcm);
  const find = await stretches(p, 'pcm', items.filter(isMade).map((it) => ({ src: it.pcm, a: it.in, b: it.out, ...howOf(it) })), tape);
  return items.flatMap(({ clean, voice, level, sounding, ...it }) => {
    if (!isMade(it)) return [it];
    const x = find(it.pcm, it.in, it.out, { clean, voice, level, sounding });
    return x ? [{ ...it, pcm: p.at(x.file), in: it.in - x.a, out: it.out - x.a }] : [];
  });
}
