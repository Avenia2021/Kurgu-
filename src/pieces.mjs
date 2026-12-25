// The picture of a timeline as ready all-intra pieces: stretches of proxies wherever nothing is
// drawn on them, small cached encodes everywhere else.
import { closeSync, fstatSync, mkdirSync, openSync, readSync, readdirSync, rmSync } from 'node:fs';
import { settle } from './cache.mjs';
import { between } from './crossing.mjs';
import { bring, finish, pick, reach } from './draw.mjs';
import { fail } from './errors.mjs';
import { encode, pool } from './ff.mjs';
import { writeTables } from './grading.mjs';
import { ensureSource } from './ingest.mjs';
import { withLayers } from './layers.mjs';
import { writeMasks } from './mask.mjs';
import { INTRA, previewSize } from './picture.mjs';
import { hash, inParts, pieceKey, planSegments, sidesOf, sourcesOf } from './plan.mjs';
import { captionsOf } from './speech.mjs';
import { evenOut } from './flicker.mjs';
import { holdStill } from './steady.mjs';
import { films } from './stretch.mjs';
import { prepareText } from './text.mjs';
import { joins, mixes } from './timeline.mjs';
import { fmt } from './timeparse.mjs';

// The segments of the timeline. A fade shows more of its sources than the clips do, so these are
// read in first. Captions are texts like any other here, made anew of what the clips say now.
export async function planTimeline(p) {
  const metas = {};
  for (const { left, right, via } of joins(p.state)) if (mixes(via)) for (const { src } of [left, right]) metas[src] ??= await ensureSource(p, src);
  const state = { ...p.state, texts: [...p.state.texts, ...captionsOf(p)] };
  const segments = planSegments(state, metas, (id) => p.sources[id].kind === 'image');
  const shown = segments.flatMap((s) => [...sidesOf(s), ...(s.overs ?? [])]);
  const areas = shown.flatMap((x) => x.areas ?? []);
  writeTables(p, [...shown, ...areas].map((x) => x.tone));
  writeMasks(p, areas);
  await holdStill(p, segments);
  await evenOut(p, segments);
  return segments;
}

export async function usedSources(p, segments) {
  const metas = {};
  for (const id of sourcesOf(segments)) metas[id] = await ensureSource(p, id);
  const { fps } = p.state.canvas;
  const lost = segments.flatMap((s) => [
    ...sidesOf(s).map((x) => ({ src: x.src, in: s.mix ? x.lo : s.in, at: s.at })),
    ...(s.overs ?? []).filter((o) => o.delta !== undefined).map((o) => ({ src: o.src, in: s.in + o.delta, at: s.at })),
  ]).find((s) => s.in >= metas[s.src].frames);
  if (lost) {
    const { of = lost.src, speed = 1 } = p.sources[lost.src];
    const who = [...p.state.clips, ...p.state.overs].find((x) => x.src === lost.src && x.in <= lost.in && lost.in < x.in + (x.out ? x.out - x.in : x.end - x.start));
    fail(`${who?.id ?? `the picture at ${fmt(lost.at, fps)}`} shows "${of}" from ${fmt(lost.in * speed, fps)} on, but that is only ${(metas[lost.src].dur * speed).toFixed(2)}s long; ${who?.id[0] === 'o' ? 'change it with setover or remove it with rmover' : 'trim or remove it'}`);
  }
  return metas;
}

export const seekFrame = (frame, fps) => ['-noaccurate_seek', '-ss', (frame / fps).toFixed(6)];

// progress is told which part of what has to be drawn is there.
export async function pieces(p, segments, { again = false, progress } = {}) {
  const { canvas } = p.state;
  const { fps } = canvas;
  const size = previewSize(canvas);
  const metas = await usedSources(p, segments);
  const drawn = new Map();
  const text = (t) => { if (!drawn.has(t)) drawn.set(t, prepareText(p, t)); return drawn.get(t); };

  mkdirSync(p.at('seg'), { recursive: true });
  const ready = new Map();
  const remember = (key, a, b, file) => ready.set(key, [...(ready.get(key) ?? []), { a, b, file }]);
  for (const f of readdirSync(p.at('seg'))) {
    const m = /^([0-9a-f]+)_(\d+)-(\d+)\.mp4$/.exec(f);
    if (m) remember(m[1], Number(m[2]), Number(m[3]), `seg/${f}`);
  }

  // Every segment is a stretch of a ready picture, a piece that was drawn before, or a new one.
  const count = { copied: 0, cached: 0, encoded: 0 };
  const plain = (s) => !s.mix && !s.dip && !s.veil && !s.move?.way && !s.overs && !s.tone && !s.shape && !s.areas && !s.steady && !s.flicker && !s.part && !s.texts.length && s.zoom === 1
    && metas[s.src].proxy.w === size.w && metas[s.src].proxy.h === size.h && s.out <= metas[s.src].frames;
  const plans = segments.flatMap((s) => (plain(s) ? [s] : inParts(s))).map((s) => {
    const n = s.out - s.in;
    if (plain(s)) {
      count.copied++;
      return { s, n };
    }
    const key = pieceKey(s, { ...size, fps, sigOf: (id) => metas[id].sig, texts: (t) => text(t).look });
    const have = ready.get(key)?.find((r) => r.a <= s.in && r.b >= s.out);
    if (have) {
      count.cached++;
      return { s, n, have: { file: have.file, start: s.in - have.a } };
    }
    const file = `seg/${key}_${s.in}-${s.out}.mp4`;
    remember(key, s.in, s.out, file);
    count.encoded++;
    return { s, n, make: file };
  });
  const reads = (s) => sidesOf(s).map((x) => ({ src: x.src, ...(s.mix ? reach(s, x) : { first: s.in, n: s.out - s.in }) }));
  const film = await films(p, plans.filter((x) => !x.have).flatMap(({ s }) => reads(s)).map(({ src, first, n }) => ({ src, a: first, b: first + n })));
  const from = ({ src, first, n }) => { const { file, start } = film(src, first, n); return [...seekFrame(start, fps), '-i', file]; };
  const all = plans.reduce((sum, x) => sum + (x.make ? x.n : 0), 0);
  const there = new Map(); // frames that are drawn, of every piece
  const drew = (file, n) => { there.set(file, n); progress?.([...there.values()].reduce((a, b) => a + b, 0) / all); };
  const jobs = [];
  // A long segment is made in parts, so each piece names the segment, or the part of one, that it shows.
  const list = plans.map(({ s, n, have, make: file }) => {
    if (have) return { ...have, n, seg: s };
    if (!file) return { ...film(s.src, s.in, n), n, seg: s };
    jobs.push(async () => {
      for (const t of s.texts) text(t).write();
      const tmp = `${file}.${process.pid}.tmp.mp4`;
      const ready = (x, tag) => bring(s, x, { W: size.w, H: size.h }, { sw: metas[x.src].proxy.w, sh: metas[x.src].proxy.h }, tag);
      const got = await withLayers(p, s, { ...size, metas, file }, (laid) => {
        const top = finish(s, { ...size, fps, text, format: 'yuv420p', laid });
        const draw = (source) => encode([...source, '-frames:v', String(n), ...INTRA(fps), '-an', tmp], { cwd: p.cache, what: 'drawing the preview', onFrame: (f) => drew(file, Math.min(f, n)) });
        if (!s.mix) return draw([...from(reads(s)[0]), '-vf', [pick(fps), ready(s, ''), top].join(',')]);
        return between(p, s, { inputs: reads(s).flatMap(from), brings: sidesOf(s).map(ready), ...size, file }, (inputs, picture) => draw([...inputs, '-filter_complex', `${picture},${top}[v]`, '-map', '[v]']));
      });
      if (got !== n) fail(`drawing the timeline at ${fmt(s.at, fps)} gave ${got} frames instead of ${n}`);
      settle(p.at(tmp), p.at(file));
      drew(file, n);
    });
    return { file, start: 0, n, seg: s };
  });
  await pool(3, jobs);
  if (!sameHeaders(p, list)) {
    if (again) fail('the preview pieces do not fit together; delete the folder .kurgu/seg and try again');
    // Left over from another ffmpeg version, or damaged: make what is used here once more.
    for (const f of new Set(list.map((x) => x.file))) if (f.startsWith('seg/')) rmSync(p.at(f), { force: true });
    for (const id of new Set(Object.keys(metas).map((x) => p.sources[x].of ?? x))) await ensureSource(p, id, { force: true });
    return pieces(p, segments, { again: true, progress });
  }
  return { list, count };
}

// The decoder settings stored in an mp4. Pieces can only be joined unchanged when these match.
export function streamHeader(file) {
  const fd = openSync(file, 'r');
  try {
    const { size } = fstatSync(fd);
    const head = Buffer.alloc(16);
    for (let at = 0; at + 8 <= size;) {
      readSync(fd, head, 0, 16, at);
      let len = head.readUInt32BE(0);
      if (len === 1) len = Number(head.readBigUInt64BE(8));
      if (len === 0) len = size - at;
      if (len < 8) break;
      if (head.toString('latin1', 4, 8) === 'moov') {
        const moov = Buffer.alloc(len);
        readSync(fd, moov, 0, len, at);
        const i = moov.indexOf('avcC', 0, 'latin1');
        return i < 4 ? null : hash(moov.subarray(i, i - 4 + moov.readUInt32BE(i - 4)));
      }
      at += len;
    }
    return null;
  } finally { closeSync(fd); }
}

export function sameHeaders(p, list) {
  const files = [...new Set(list.map((x) => x.file))];
  return new Set(files.map((f) => streamHeader(p.at(f)))).size <= 1;
}
