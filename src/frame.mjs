// One picture of the finished video at full size, for a cover, and which moments would make a good one.
import { rmSync, statSync } from 'node:fs';
import { extname } from 'node:path';
import { fail } from './errors.mjs';
import { ffmpeg } from './ff.mjs';
import { worth } from './judge.mjs';
import { deliver, drawSheet, profile, sheetLayout, sizeLine } from './look.mjs';
import { paced } from './pace.mjs';
import { doneName, moveInto, recordOutput, safeOutput } from './project.mjs';
import { drawFrame, requireClips } from './render.mjs';
import { momentsIn } from './shots.mjs';
import { alike, sightOf } from './sight.mjs';
import { joins, seenParts } from './timeline.mjs';
import { fmt } from './timeparse.mjs';
import { openView, parseWhen } from './view.mjs';

export async function saveFrame(p, when, { out, force } = {}) {
  const frames = requireClips(p);
  const { w, h, fps } = p.state.canvas;
  const { at, a } = parseWhen({ fps, frames, name: 'the timeline' }, when);
  if (at === undefined) fail(`frame takes one moment, e.g. kurgu frame ${fmt(a, fps)}`);
  if (out && !['.jpg', '.jpeg', '.png'].includes(extname(out).toLowerCase())) fail('--out must end in .jpg or .png');
  const mark = `frame:${at}`;
  const where = (make) => safeOutput(p, out ?? doneName(p, `_${fmt(at, fps)}.jpg`, mark), { force, make });
  where(false); // told before the work
  const tmp = `frame.${process.pid}.tmp${extname(where(false))}`;
  try {
    await drawFrame(p, at, tmp);
    const small = await deliver(p, 'look', `tl-v${p.version}_frame_${fmt(at, fps)}.jpg`, {}, (o) => ffmpeg(['-y', '-i', tmp, '-vf', "scale='min(iw,960)':'min(ih,960)':force_original_aspect_ratio=decrease:flags=area", '-frames:v', '1', '-update', '1', '-q:v', '3', o], { cwd: p.cache, what: 'drawing the picture' }));
    const file = where(true);
    moveInto(p.at(tmp), file);
    recordOutput(p, file, mark);
    return { file, w, h, lines: [file, `${w}x${h} | ${fmt(at, fps)} of the timeline | ${(statSync(file).size / 1e6).toFixed(1)} MB`, small.file] };
  } finally { rmSync(p.at(tmp), { force: true }); }
}

const MOST = 6;
// Closer together than this many seconds two moments are one.
const APART = 1;

// The moments that are sharp, calm and bright, each unlike the ones before it: { f: its frame, id: what is seen, v: its worth }.
async function goodMoments(p) {
  const { state } = p;
  const { fps } = state.canvas;
  const soft = joins(state).map((j) => [j.at - j.before, j.at + j.after]);
  const all = [];
  for (const { c, at, from, to } of seenParts(state)) {
    // A plain ground is always sharp and calm.
    if (p.sources[c.src].made?.how === 'card') continue;
    const sight = await sightOf(p, c.src);
    if (!sight) continue;
    const still = p.sources[c.src].kind === 'image';
    const [k0, k1] = still ? [0, 1] : momentsIn(sight, fps, c.in + from - at, c.in + to - at);
    for (let k = k0; k < k1; k++) {
      const f = still ? Math.floor((from + to) / 2) : Math.max(from, Math.min(to - 1, at + Math.floor((k + 0.5) * sight.every * fps) - c.in));
      if (soft.some(([x, y]) => f >= x && f < y)) continue;
      all.push({ f, id: c.id, v: worth(sight, k), print: sight.print(k) });
    }
  }
  const best = Math.max(0, ...all.map((m) => m.v));
  const taken = [];
  while (taken.length < MOST) {
    let top = null;
    for (const m of all) {
      if (m.v < 0.3 * best || !m.v || taken.some((t) => Math.abs(t.f - m.f) < APART * fps)) continue;
      const v = m.v * (1 - 0.75 * Math.max(0, ...taken.map((t) => (alike(t.print, m.print) - 0.5) / 0.4)));
      if (v > (top?.v ?? 0.1 * best)) top = { ...m, v };
    }
    if (!top) break;
    taken.push(top);
  }
  return taken;
}

export async function coverMoments(project, { w = profile().maxW } = {}) {
  requireClips(project);
  const { fps, w: W, h: H } = project.state.canvas;
  const moments = await goodMoments(paced(project));
  if (!moments.length) fail('nothing in this video is sharp, calm and bright enough for a cover by itself; look for a moment yourself: kurgu look tl');
  const view = await openView(project, 'tl');
  const layout = sheetLayout(moments.length, W / H, { maxW: w });
  const found = await view.locate(moments.map((m) => m.f));
  const r = await deliver(project, 'look', `${view.file}_covers.jpg`, {}, async (tmp) => {
    await drawSheet(project, { cells: found.map((x, i) => ({ ...x, label: `${i + 1}  ${fmt(moments[i].f, fps)} ${moments[i].id}` })), fps, layout, out: tmp });
    return { w: layout.W, h: layout.H };
  });
  return {
    ...r, moments: moments.map(({ f, id }) => ({ f, id })),
    lines: [`${moments.length} moment${moments.length === 1 ? '' : 's'} for a cover, the best first: ${moments.map((m) => fmt(m.f, fps)).join(' ')}`,
      `keep one with: kurgu frame ${fmt(moments[0].f, fps)}`, r.file, `${sizeLine(r.w, r.h)} | chosen for sharp, calm and bright pictures; which one makes somebody want to see the video only you can see`],
  };
}
