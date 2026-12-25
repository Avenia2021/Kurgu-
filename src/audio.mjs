// Sound as raw samples: 48 kHz, 16-bit, stereo. Measuring and mixing happen here, not in ffmpeg,
// so a timeline with hundreds of cuts stays sample-exact.
import { closeSync, fstatSync, openSync, readSync, writeSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { soundingOf } from './sounding.mjs';
import { joins, mixes, rims, softness, soundSpans } from './timeline.mjs';

export const RATE = 48_000;
export const FRAME_BYTES = 4;
const WINDOW = RATE / 50;
const FLOOR = -100;
export const toDb = (x) => (x > 0 ? Math.max(FLOOR, 20 * Math.log10(x)) : FLOOR);

export const samplesOf = (buf, bytes = buf.length) => new Int16Array(buf.buffer, buf.byteOffset, bytes >> 1);

// Peak and loudness of every 20 ms. skip: how many bytes stand before the sound.
export function analysePcm(file, { skip = 0 } = {}) {
  const fd = openSync(file, 'r');
  const buf = Buffer.alloc(WINDOW * FRAME_BYTES * 512);
  if (skip) readSync(fd, buf, 0, skip, null);
  const levels = [];
  let peak = 0;
  let total = 0;
  try {
    for (let n; (n = readSync(fd, buf, 0, buf.length, null)) > 0;) {
      const s = samplesOf(buf, n);
      total += s.length / 2;
      for (let i = 0; i < s.length; i += WINDOW * 2) {
        const end = Math.min(i + WINDOW * 2, s.length);
        let sum = 0;
        for (let k = i; k < end; k++) {
          const x = s[k];
          sum += x * x;
          if (x > peak) peak = x;
          else if (-x > peak) peak = -x;
        }
        levels.push(toDb(Math.sqrt(sum / (end - i)) / 32768));
      }
    }
  } finally { closeSync(fd); }
  return { samples: total, peak: toDb(peak / 32768), levels: Float32Array.from(levels) };
}

// The level under which this recording counts as silent, from its own noise and speech levels.
export function silenceThreshold(levels) {
  if (!levels.length) return { thr: -50, floor: FLOOR, speech: FLOOR };
  const sorted = Float32Array.from(levels).sort();
  const at = (q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
  const [floor, speech] = [at(0.1), at(0.95)];
  const thr = Math.min(Math.max(floor + 0.35 * (speech - floor), -50), -30, Math.max(speech - 12, -70));
  return { thr, floor, speech };
}

// A recording that never gets quiet is music, wind or a machine: it holds no words and no pauses.
export const isSteady = ({ speech, floor }) => speech - floor < 12;

export function silenceSpans(levels, { min = 0.35, db } = {}) {
  const thr = db ?? silenceThreshold(levels).thr;
  const runs = [];
  for (let i = 0; i < levels.length; i++) {
    const quiet = levels[i] < thr;
    if (runs.length && runs.at(-1).quiet === quiet) runs.at(-1).b = i + 1;
    else runs.push({ quiet, a: i, b: i + 1 });
  }
  // Up to 60 ms of noise inside a pause is a click, not a word.
  const spans = [];
  runs.forEach((r, i) => {
    if (!r.quiet) return;
    const gap = runs[i - 1];
    if (spans.length && gap && gap.b - gap.a <= 3) spans.at(-1)[1] = r.b;
    else spans.push([r.a, r.b]);
  });
  return { thr, spans: spans.map(([a, b]) => [a / 50, b / 50]).filter(([a, b]) => b - a >= min - 1e-9) };
}

export function nonsilentSpans(levels, { a = 0, b = levels.length / 50, pad = 0.1, min, db } = {}) {
  const kept = [];
  let from = a;
  const end = levels.length / 50;
  for (const [p, q] of silenceSpans(levels, { min, db }).spans) {
    // The recording's own start and end need no padding; every other edge sits next to sound.
    const s = p <= 0 ? p : p + pad;
    const e = q >= end - 1e-9 ? Math.max(q, b) : q - pad;
    if (e <= s || e <= a || s >= b) continue;
    if (s > from) kept.push([from, s]);
    from = Math.max(from, e);
  }
  if (from < b) kept.push([from, b]);
  return kept.map(([x, y]) => [Math.max(x, a), Math.min(y, b)]).filter(([x, y]) => y > x);
}

// Samples from anywhere in a sound file, as numbers up to 1, left and right in turn; outside of it there is silence.
export function openSound(pcm) {
  const fd = openSync(pcm, 'r');
  const length = Math.floor(fstatSync(fd).size / FRAME_BYTES);
  const read = (at, n) => {
    const x = new Float64Array(2 * n);
    const [a, b] = [Math.max(0, at), Math.min(length, at + n)];
    if (b <= a) return x;
    const buf = Buffer.alloc((b - a) * FRAME_BYTES);
    readSync(fd, buf, 0, buf.length, a * FRAME_BYTES);
    const s = samplesOf(buf);
    for (let i = 0, k = 2 * (a - at); i < s.length; i++, k++) x[k] = s[i] / 32768;
    return x;
  };
  return { length, read, close: () => closeSync(fd) };
}

// ---- mixing

const SOFT = RATE / 50; // 20 ms, enough to hide the click of a cut
// Music is down when the first word comes, stays a moment after the last and rises slowly. Seconds.
const [DOWN, STAY, UP] = [0.4, 0.2, 0.8];
const linear = (db) => 10 ** (db / 20);

// The sounds of a timeline: one per audible clip, then those of the pictures over them, then music.
// pcmOf(id, whether it is changed) is null for silent sources;
// talk lists where the clips speak, for music that steps back there. calm(id, frame, way, n, beyond)
// tells how many of n frames from there on hold no word, beyond a clip only while its scene lasts.
// covered tells where something else is to be heard instead of a clip, an overlay or a piece of music, in frames of the timeline.
export function soundItems(state, pcmOf, talk = [], calm = () => 0, heard = talk, covered = () => []) {
  const { fps } = state.canvas;
  const items = [];
  const spf = RATE / fps;
  const spans = soundSpans(state);
  const holes = (x) => { const list = covered(x); return list.length ? { holes: list } : {}; };
  const over = Math.max(1, Math.round(0.06 * fps)); // where the sound changes apart from the picture, both are heard for so many frames
  const into = new Map(joins(state).map((j) => [j.right, j]));
  let at = 0;
  const clips = spans.map((x) => x.c);
  const audible = (c) => c && !c.mute;
  // One take that goes on in the next clip. Where that changes the sound in another way, both are heard for one frame, or it would click.
  const onward = (a, b) => audible(a) && audible(b) && a.src === b.src && a.out === b.in;
  const melts = (a, b) => onward(a, b) && !isDeepStrictEqual(cleaned(a), cleaned(b));
  clips.forEach((c, i) => {
    const [prev, next] = [clips[i - 1], clips[i + 1]];
    const [own, after] = [state.clips[i], state.clips[i + 1]];
    const pcm = audible(c) && pcmOf(c.src, isChanged(c));
    if (pcm) {
      const [came, goes, soft, softly] = [onward(prev, c), onward(c, next), melts(prev, c), melts(c, next)];
      const { in: from, out: to, at: when, lead, trail } = spans[i];
      const head = lead ? { more: Math.min(over, from), fade: 2 * over } : softEdge(!came && into.get(own), 'after', 'before', (way, n, beyond) => calm(c.src, c.in, way, n, beyond));
      const tail = trail ? { more: over, fade: 2 * over } : softEdge(!goes && into.get(after), 'before', 'after', (way, n, beyond) => calm(c.src, c.out, -way, n, beyond));
      items.push({
        pcm, ...holes(c), ...cleaned(c), in: from - head.more, out: to + tail.more + (softly ? 1 : 0), at: when - head.more, gain: c.vol ?? 0,
        // One unbroken take with two levels glides between them instead of dipping.
        gainFrom: came && !soft && (prev.vol ?? 0) !== (c.vol ?? 0) ? prev.vol ?? 0 : undefined,
        fadeIn: soft ? spf : came ? 0 : Math.max(SOFT, head.fade * spf),
        fadeOut: softly ? spf : goes ? 0 : Math.max(SOFT, tail.fade * spf),
        ...(head.more || tail.more ? { power: true } : {}),
      });
    }
    at += c.out - c.in;
  });
  const total = at;
  for (const o of state.overs) {
    const pcm = audible(o) && pcmOf(o.src, isChanged(o));
    const n = Math.min(o.end, total) - o.start;
    const fade = Math.max(SOFT, softness(o, fps) * spf);
    if (pcm && n > 0) items.push({ pcm, ...holes(o), ...swells(o), ...cleaned(o), in: o.in, out: o.in + n, at: o.start, gain: o.vol ?? 0, gainFrom: undefined, fadeIn: fade, fadeOut: fade });
  }
  for (const m of state.music) {
    const pcm = !m.mute && pcmOf(m.src, isChanged(m));
    const out = Math.min(m.out, m.in + total - m.at);
    if (!pcm || out <= m.in) continue;
    const seconds = (out - m.in) / fps;
    const fade = m.fade ?? (m.hit === undefined ? Math.min(1, seconds * 0.1) : 0.02);
    const dips = !m.duck ? [] : heard.map(([a, b]) => [a - DOWN * fps, a, b + STAY * fps, b + (STAY + UP) * fps])
      .filter((d) => d[3] > m.at && d[0] < m.at + out - m.in);
    items.push({ music: true, ...(m.nudge ? { late: Math.round(m.nudge * RATE) } : {}), ...holes(m), ...swells(m), ...(dips.length ? { dips, low: linear(-m.duck) } : {}), pcm, ...cleaned(m), in: m.in, out, at: m.at, gain: m.vol ?? 0, gainFrom: undefined, fadeIn: m.fadein === undefined ? (m.in ? SOFT : 0) : Math.round(Math.min(m.fadein, seconds) * RATE), fadeOut: Math.round(Math.min(fade, seconds) * RATE) });
  }
  return veiled(items, state, talk, total);
}

// The parts of the timeline with a level of their own, as what that makes of the usual one.
const swells = ({ quiet, vol = 0 }) => (quiet ? { parts: quiet.map(({ start, end, db }) => [start, end, linear(db - vol)]) } : {});
// What is to be done to a sound before it is mixed: less noise, a clearer voice, everybody equally loud, and what it is to sound like.
export const cleaned = ({ denoise, voice, level, ...x }) => {
  const sounding = soundingOf(x);
  return { ...(denoise ? { clean: denoise } : {}), ...(voice ? { voice } : {}), ...(level ? { level } : {}), ...(sounding ? { sounding } : {}) };
};
export const isChanged = (x) => Object.keys(cleaned(x)).length > 0;

// How a clip's sound meets that of its neighbour in a fade: with frames from beyond its edge and
// across the cut, or through silence, but never over a word. calm looks inwards with way 1.
function softEdge(join, own, other, calm) {
  if (!join) return { more: 0, fade: 0 };
  if (!mixes(join.via)) return { more: 0, fade: calm(1, join[own], false) };
  const more = calm(-1, join[other], true);
  return { more, fade: more && more + (more === join[other] ? join[own] : Math.min(more, join[own])) };
}

// When the video comes from black or goes to it, everything heard does so too, around the words.
function veiled(items, state, talk, total) {
  const { start, end } = rims(state);
  const coming = start ? Math.min(start.n, talk[0]?.[0] ?? Infinity) : 0;
  const going = end ? Math.max(total - end.n, talk.at(-1)?.[1] ?? 0) : total;
  const veils = [...(coming > 0 ? [[-2, -1, 0, coming]] : []), ...(going < total ? [[going, total, total + 1, total + 2]] : [])];
  return items.map((it) => {
    const near = veils.filter((v) => v[3] > it.at && v[0] < it.at + it.out - it.in);
    return near.length ? { ...it, veils: near } : it;
  });
}

export const WAV_HEAD = 44;
function wavHeader(bytes) {
  const h = Buffer.alloc(WAV_HEAD);
  h.write('RIFF', 0, 'latin1');
  h.writeUInt32LE(36 + bytes, 4);
  h.write('WAVEfmt ', 8, 'latin1');
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(2, 22);
  h.writeUInt32LE(RATE, 24);
  h.writeUInt32LE(RATE * FRAME_BYTES, 28);
  h.writeUInt16LE(FRAME_BYTES, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36, 'latin1');
  h.writeUInt32LE(bytes, 40);
  return h;
}

// A level that goes down to "low" and up again: each dip begins, is down, begins to rise, is over.
// Asked for one sample after the other.
function lowered(dips, low, spf) {
  const rest = dips.map((d) => d.map((f) => f * spf));
  let dip = rest.shift();
  return (i) => {
    while (dip && i >= dip[3]) dip = rest.shift();
    if (!dip || i <= dip[0]) return 1;
    const [p, q, r, s] = dip;
    return 1 + (low - 1) * (i < q ? (i - p) / (q - p) : i < r ? 1 : (s - i) / (s - r));
  };
}

// Parts [a, b, times] in order; everywhere else it is 1 time. From one level to the next it glides around the edge, for a
// moment that the parts beside it leave.
const [GLIDE, SNAP] = [0.12, 0.005]; // seconds, before the edge and after it
function gliding(parts, spf, most = GLIDE) {
  const edges = [];
  parts.forEach(([a, b, by], i) => {
    const next = parts[i + 1];
    if (parts[i - 1]?.[1] !== a) edges.push([a * spf, 1, by]);
    edges.push([b * spf, by, next?.[0] === b ? next[2] : 1]);
  });
  const points = edges.flatMap(([at, from, to], i) => {
    const room = Math.min(most * RATE, ((edges[i + 1]?.[0] ?? Infinity) - at) / 2, (at - (edges[i - 1]?.[0] ?? -Infinity)) / 2);
    return [[at - room, from], [at + room, to]];
  });
  let k = 0;
  return (i) => {
    while (k < points.length && points[k][0] <= i) k++;
    if (!k) return points[0][1];
    if (k === points.length) return points[k - 1][1];
    const [[p, g], [q, h]] = [points[k - 1], points[k]];
    return q === p ? h : g + ((h - g) * (i - p)) / (q - p);
  };
}

// What goes over the top by less nobody hears, nor a few samples of it: 20 ms count from that many on. A pause of so many
// seconds between two such places does not divide them.
const [HEARD, MANY, GAP] = [32768 * linear(0.5), 8, 0.3];
function gathered(hot) {
  const spans = [];
  for (const [i, n] of hot) {
    if (n < MANY) continue;
    if (spans.length && i / 50 - spans.at(-1)[1] <= GAP) spans.at(-1)[1] = (i + 1) / 50;
    else spans.push([i / 50, (i + 1) / 50]);
  }
  return spans;
}

// Writes timeline frames [from, from + frames) of the items as a WAV file. Told is how many samples were cut off, where
// that is heard, [[a, b]] in seconds of the file, and by how many dB the loudest of them is too loud.
export function mixToWav({ fps, from = 0, frames, items, out }) {
  const spf = RATE / fps;
  const total = frames * spf;
  const origin = from * spf;
  const CHUNK = RATE * 2;
  const acc = new Float32Array(CHUNK * 2);
  const pcm = Buffer.alloc(CHUNK * FRAME_BYTES);
  const wav = Buffer.alloc(CHUNK * FRAME_BYTES);
  const files = new Map();
  const open = (f) => { if (!files.has(f)) files.set(f, openSync(f, 'r')); return files.get(f); };
  const fd = openSync(out, 'w');
  let [clipped, most] = [0, 32768];
  const hot = new Map();
  try {
    writeSync(fd, wavHeader(total * FRAME_BYTES));
    for (let done = 0; done < total; done += CHUNK) {
      const n = Math.min(CHUNK, total - done);
      const a = origin + done;
      acc.fill(0);
      for (const it of items) {
        const start = it.at * spf + (it.late ?? 0);
        const end = start + (it.out - it.in) * spf;
        const s0 = Math.max(a, start);
        const s1 = Math.min(a + n, end);
        if (s1 <= s0) continue;
        const want = (s1 - s0) * FRAME_BYTES;
        const got = readSync(open(it.pcm), pcm, 0, want, (it.in * spf + s0 - start) * FRAME_BYTES);
        const src = samplesOf(pcm, got - (got % FRAME_BYTES));
        const gain = linear(it.gain);
        const first = it.gainFrom === undefined ? gain : linear(it.gainFrom);
        const ducked = it.dips && lowered(it.dips, it.low, spf);
        const veiled = it.veils && lowered(it.veils, 0, spf);
        const swelling = it.parts && gliding(it.parts, spf);
        const covered = it.holes && gliding(it.holes.map(([a, b]) => [a, b, 0]), spf, SNAP);
        const shape = it.power ? (x) => Math.sin((x * Math.PI) / 2) : (x) => x;
        for (let k = 0, i = s0; k < src.length; k += 2, i++) {
          let g = gain;
          const since = i - start;
          const left = end - i;
          if (first !== gain && since < SOFT) g = first + ((gain - first) * since) / SOFT;
          if (since < it.fadeIn) g *= shape(since / it.fadeIn);
          if (left < it.fadeOut) g *= shape(left / it.fadeOut);
          if (ducked) g *= ducked(i);
          if (veiled) g *= veiled(i);
          if (swelling) g *= swelling(i);
          if (covered) g *= covered(i);
          const at = (i - a) * 2;
          acc[at] += src[k] * g;
          acc[at + 1] += src[k + 1] * g;
        }
      }
      const o = samplesOf(wav, n * FRAME_BYTES);
      for (let k = 0; k < n * 2; k++) {
        let x = Math.round(acc[k]);
        if (x > 32767 || x < -32768) {
          clipped++;
          const size = Math.abs(x);
          if (size > most) most = size;
          if (size > HEARD) { const i = Math.floor((done + (k >> 1)) / WINDOW); hot.set(i, (hot.get(i) ?? 0) + 1); }
          x = x > 0 ? 32767 : -32768;
        }
        o[k] = x;
      }
      writeSync(fd, wav, 0, n * FRAME_BYTES);
    }
  } finally {
    closeSync(fd);
    for (const f of files.values()) closeSync(f);
  }
  return { clipped, over: gathered(hot), most: toDb(most / 32768) };
}
