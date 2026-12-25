// The sound of a source without its noise, or with a voice that is easier to understand, for the clips that ask for it. What the noise is like is
// learned from the pauses around each moment, so it may change in the course of a recording. Work on
// a long one is shared out among several cores; every part of it comes out the same way, whichever
// stretch was asked for.
import { closeSync, ftruncateSync, openSync, writeSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { isMainThread, Worker, workerData } from 'node:worker_threads';
import { FRAME_BYTES, openSound, RATE } from './audio.mjs';
import { average, cleaner, HOP, readings, SIZE } from './denoise.mjs';
import { leveller } from './level.mjs';
import { speaker } from './voice.mjs';

// Everything is counted from the start of the source in steps the windows fit into: what is learned
// holds for one block, about five seconds, and work begins a second before the first sample it is for.
const BLOCK = HOP * 470;
const LEAD = HOP * 96;
// How far around a block its noise is looked for.
const AROUND = 15 * RATE;
// Blocks that are worth another core.
const SHARE = 2;

// Loudness of a reading, dB, going by the frequencies of a voice: a rumble would hide the pauses.
const [LOW, HIGH] = [200, 8000].map((f) => Math.round((f * SIZE) / RATE));
function loudness(r) {
  let sum = 0;
  for (let k = LOW; k <= HIGH; k++) sum += r[k];
  return 10 * Math.log10((4 * sum) / SIZE ** 2 + 1e-12);
}
// Below this there is no sound at all, and nothing to learn from.
const SILENT = -85;

// The quiet moments among some, and how loud those are.
function pauses(moments) {
  const all = [...moments].sort((x, y) => x.db - y.db);
  const at = (q) => all[Math.min(all.length - 1, Math.floor(q * all.length))]?.db ?? SILENT;
  const floor = at(0.1);
  const upTo = floor + Math.min(6, 0.35 * (at(0.95) - floor));
  return { floor, quiet: all.filter((m, i) => m.db <= upTo || i < 12) };
}

// The noise of a block, from the pauses around it. A noise may begin or end all at once, as when a
// door opens, so before and after are looked at apart. The louder one counts, unless the block has
// moments of its own that are more quiet: then it is not there yet, or no longer.
function learner({ read, length }) {
  const CHUNK = SIZE * 24;
  const known = new Map();
  const moments = (from, to) => {
    const out = [];
    for (let i = Math.floor(Math.max(0, from) / CHUNK); i * CHUNK < Math.min(length, to); i++) {
      if (!known.has(i)) known.set(i, readings(read(i * CHUNK, CHUNK)).map((r, k) => ({ r, db: loudness(r), at: i * CHUNK + k * SIZE })).filter((m) => m.db > SILENT));
      out.push(...known.get(i).filter((m) => m.at >= from && m.at < to));
    }
    return out;
  };
  return (block) => {
    const [a, b] = [block * BLOCK, (block + 1) * BLOCK];
    for (const i of known.keys()) if ((i + 1) * CHUNK < a - AROUND) known.delete(i);
    const own = moments(a, b);
    const [louder, softer] = [moments(a - AROUND, b), moments(a, b + AROUND)].map(pauses).sort((x, y) => y.floor - x.floor);
    const { quiet } = !own.length || pauses(own).floor > louder.floor - 2 ? louder : softer;
    return quiet.length ? average(quiet.map((m) => m.r)) : new Float64Array(SIZE / 2 + 1);
  };
}

// Below this the tops of the waves are as they are; above, they are bent so that they stay in.
const FREE = 0.85;
const inside = (v) => (Math.abs(v) <= FREE ? v : Math.sign(v) * (FREE + (1 - FREE) * Math.tanh((Math.abs(v) - FREE) / (1 - FREE))));

// Cleans samples from to "to" of a sound and writes them where they belong in a file that begins with
// sample "origin".
function work({ pcm, out, by, voice, gains, from, to, origin }) {
  const source = openSound(pcm);
  const target = openSync(out, 'r+');
  try {
    const noise = by && learner(source);
    let at = Math.max(0, Math.floor((from - LEAD) / HOP) * HOP);
    const move = gains?.length ? leveller(gains) : (x) => x;
    const { learn, give } = !by && !voice ? { give: (x) => x } : cleaner({ by, from: at, shape: voice && speaker({ ...voice, read: source.read, cleaned: by }) });
    let done = at;
    const write = (y) => {
      const x = move(y, done);
      const [a, b] = [Math.max(from, done), Math.min(to, done + x.length / 2)];
      if (b > a) {
        const s = new Int16Array(2 * (b - a));
        for (let i = 0, k = 2 * (a - done); i < s.length; i++, k++) s[i] = Math.max(-32768, Math.min(32767, Math.round((voice || gains ? inside(x[k]) : x[k]) * 32768)));
        writeSync(target, Buffer.from(s.buffer), 0, s.byteLength, (a - origin) * FRAME_BYTES);
      }
      done += x.length / 2;
    };
    while (done < to) {
      const block = Math.floor(at / BLOCK);
      const next = Math.min((block + 1) * BLOCK, at + RATE * 2);
      if (by) learn(noise(block));
      write(give(source.read(at, next - at)));
      at = next;
    }
  } finally {
    source.close();
    closeSync(target);
  }
}

if (!isMainThread && workerData?.job === 'clean') work(workerData);

// Writes samples from up to "to" of a sound file (48 kHz, 16-bit, stereo) into another one, with the
// noise by dB further down, the voice clearer: { by: how much, in percent, profile: from profileOf, aims: from aimsOf }, and
// louder or softer from moment to moment: gains, from gainsOf.
export async function cleanFile({ pcm, from, to, by = 0, voice, gains, out }) {
  const fd = openSync(out, 'w');
  ftruncateSync(fd, (to - from) * FRAME_BYTES);
  closeSync(fd);
  const [a, b] = [Math.floor(from / BLOCK), Math.ceil(to / BLOCK)];
  const n = Math.max(1, Math.min(4, Math.floor(availableParallelism() / 2), Math.floor((b - a) / SHARE)));
  const edges = Array.from({ length: n + 1 }, (_, i) => Math.min(to, Math.max(from, (a + Math.round(((b - a) * i) / n)) * BLOCK)));
  await Promise.all(edges.slice(1).map((end, i) => new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { job: 'clean', pcm, out, by, voice, gains, from: edges[i], to: end, origin: from } });
    worker.on('error', reject);
    worker.on('exit', (code) => (code ? reject(new Error(`cleaning the sound stopped with ${code}`)) : resolve()));
  })));
}
