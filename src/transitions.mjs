// The ways from one clip to the next, each drawn over a cut of the timeline, to choose one by looking.
import { writeFileSync } from 'node:fs';
import { mix } from './draw.mjs';
import { fail } from './errors.mjs';
import { ffmpeg } from './ff.mjs';
import { painter, readFormula } from './formula.mjs';
import { whole } from './layers.mjs';
import { deliver, drawSheet, profile, sheetLayout, sizeLine, withFiles } from './look.mjs';
import { hash } from './plan.mjs';
import { still } from './still.mjs';
import { clipStarts } from './timeline.mjs';
import { fmt } from './timeparse.mjs';
import { formulaOf, isStyle, noStyle, STYLES, WAYS } from './ways.mjs';

const FPS = 25;
// The timeline draws these with the clips themselves; here they are only to be seen.
const COLOURED = { black: '(t < 0.5 ? a(x, y) : b(x, y)) * abs(2 * t - 1)', white: 'mix(white, t < 0.5 ? a(x, y) : b(x, y), abs(2 * t - 1))' };

// The cut that is shown: before the clip that was named, or the first there is.
function cutOf(state, id) {
  const at = id ? state.clips.findIndex((c) => c.id === id) : 1;
  if (id && at < 0) fail(`no clip "${id}"`);
  if (at < 1 || !state.clips[at]) fail(id ? `${id} is the first clip, nothing goes over into it` : 'a transition lies between two clips; there are not two on the timeline yet');
  return { clip: state.clips[at], before: state.clips[at - 1], frame: clipStarts(state)[at] };
}

// Both pictures of the cut in this size, one under the other as formulas want them.
async function pairAt(p, { clip, frame }, w, h) {
  const bare = { ...p, state: { ...p.state, clips: p.state.clips.map((c) => (c === clip ? { ...c, fade: undefined, via: undefined } : c)) } };
  const [a, b] = await Promise.all([frame - 1, frame].map((f) => still(bare, { frame: f })));
  const { stdout } = await withFiles(p, ['cut.rgba'], (file) => {
    writeFileSync(p.at(file), Buffer.concat([a.data, b.data]));
    return ffmpeg(['-f', 'rawvideo', '-pix_fmt', 'rgba', '-video_size', `${a.w}x${a.h}`, '-framerate', '1', '-i', file, '-vf', `scale=${w}:${h}:flags=area+accurate_rnd+full_chroma_int:out_color_matrix=bt709:out_range=tv,format=yuv420p`, '-f', 'rawvideo', '-'], { cwd: p.cache, what: 'reading the cut' });
  });
  const [y, c] = [w * h, (w * h) / 4];
  const part = (k, from, n) => stdout.subarray(k * (y + 2 * c) + from, k * (y + 2 * c) + from + n);
  return { shots: [0, 1].map((k) => part(k, 0, y + 2 * c)), pair: Buffer.concat([part(0, 0, y), part(1, 0, y), part(0, y, c), part(1, y, c), part(0, y + c, c), part(1, y + c, c)]) };
}

// Some moments of each style, as pictures of w to h.
async function moments(p, names, { shots, pair }, n, w, h) {
  const size = (w * h * 3) / 2;
  const drawn = new Map();
  const byFfmpeg = names.filter((name) => !COLOURED[name] && !formulaOf(p.state, name));
  if (byFfmpeg.length) await withFiles(p, ['cut0.yuv', 'cut1.yuv'], async (...files) => {
    files.forEach((f, k) => writeFileSync(p.at(f), Buffer.concat(Array(n).fill(shots[k]))));
    const each = byFfmpeg.map((via, k) => mix({ in: 0, out: n, mix: { via, of: n } }, FPS).replaceAll(/\[([01]):v\]/g, `[s$1_${k}]`).replaceAll(/\[m([01])\]/g, `[m$1_${k}]`) + `,format=yuv420p,trim=end_frame=${n},setpts=PTS-STARTPTS[o${k}]`);
    const split = [0, 1].map((k) => `[${k}:v]split=${byFfmpeg.length}${byFfmpeg.map((_, i) => `[s${k}_${i}]`).join('')}`);
    const graph = [...split, ...each, `${byFfmpeg.map((_, k) => `[o${k}]`).join('')}concat=n=${byFfmpeg.length}[v]`].join(';');
    const { stdout } = await ffmpeg([...files.flatMap((f) => ['-f', 'rawvideo', '-pix_fmt', 'yuv420p', '-video_size', `${w}x${h}`, '-framerate', String(FPS), '-i', f]), '-filter_complex', graph, '-map', '[v]', '-fps_mode', 'passthrough', '-f', 'rawvideo', '-'], { cwd: p.cache, what: 'drawing the transitions' });
    if (stdout.length !== byFfmpeg.length * n * size) throw new Error(`the transitions gave ${stdout.length / size} pictures instead of ${byFfmpeg.length * n}`);
    byFfmpeg.forEach((name, k) => drawn.set(name, Array.from({ length: n }, (_, i) => stdout.subarray((k * n + i) * size, (k * n + i + 1) * size))));
  });
  for (const name of names) if (!drawn.has(name)) {
    const draw = painter(readFormula(COLOURED[name] ?? formulaOf(p.state, name)), w, h);
    drawn.set(name, Array.from({ length: n }, (_, i) => { const out = Buffer.alloc(size); draw(pair, out, (i + 1) / (n + 1), 0, h); return out; }));
  }
  return names.map((name) => drawn.get(name));
}

// Pictures in one row.
function sideBySide(list, w, h) {
  const row = Buffer.alloc((list.length * w * h * 3) / 2);
  for (const [at, from, pw, ph] of [[0, 0, w, h], [list.length * w * h, w * h, w / 2, h / 2], [list.length * w * h * 1.25, w * h * 1.25, w / 2, h / 2]]) {
    list.forEach((shot, k) => { for (let y = 0; y < ph; y++) shot.copy(row, at + (y * list.length + k) * pw, from + y * pw, from + (y + 1) * pw); });
  }
  return row;
}

export async function transitions(p, { names = [], w = profile().maxW, out, force } = {}) {
  const { state } = p;
  const clip = state.clips.some((c) => c.id === names[0]) || /^c\d+$/.test(names[0] ?? '') ? names[0] : undefined;
  const asked = names.slice(clip ? 1 : 0).map((x) => x.toLowerCase());
  for (const name of asked) if (!isStyle(state, name)) fail(noStyle(state, name));
  const own = Object.keys(state.transitions ?? {});
  const shown = asked.length ? [...new Set(asked)] : [...own, ...STYLES];
  const cut = cutOf(state, clip);
  const n = asked.length ? 5 : 3;
  const { w: cw, h: ch } = state.canvas;
  const layout = sheetLayout(shown.length, (n * cw) / ch, { maxW: w, maxCell: 1536 });
  const [mw, mh] = [2 * Math.max(8, Math.round(layout.cw / n / 2)), 2 * Math.max(8, Math.round(layout.ch / 2))];
  const r = await deliver(p, 'look', `transitions_${hash([p.version, cut.clip, cut.before, shown, own.map((k) => state.transitions[k]), layout.W])}.jpg`, { out, force, types: ['.jpg', '.jpeg', '.png'] }, (tmp) => withFiles(p, ['cut.yuv', 'cut.mp4'], async (raw, film) => {
    const strips = await moments(p, shown, await pairAt(p, cut, mw, mh), n, mw, mh);
    writeFileSync(p.at(raw), Buffer.concat(strips.map((list) => sideBySide(list, mw, mh))));
    await ffmpeg(['-y', '-f', 'rawvideo', '-pix_fmt', 'yuv420p', '-video_size', `${n * mw}x${mh}`, '-framerate', String(FPS), '-i', raw, ...whole(FPS), '-g', '1', film], { cwd: p.cache, what: 'drawing the transitions' });
    await drawSheet(p, { cells: shown.map((name, k) => ({ file: film, frame: k, label: own.includes(name) ? `${name} (own)` : name })), fps: FPS, layout, out: tmp });
    return { w: layout.W, h: layout.H };
  }));
  const about = asked.length ? shown.map((name) => `${name.padEnd(10)} ${WAYS[name]?.about ?? `'${state.transitions[name]}'`}`) : [];
  return { ...r, lines: [`${shown.length} transition${shown.length === 1 ? '' : 's'} from ${cut.before.id} to ${cut.clip.id} at ${fmt(cut.frame, state.canvas.fps)}, ${n} moments of each`, ...about, r.file, `${sizeLine(r.w, r.h)} | take one: fade ${cut.clip.id} 0.5 ${shown[0]}; larger: kurgu transitions ${cut.clip.id} ${shown.slice(0, 2).join(' ')}; your own: kurgu help transitions`] };
}
