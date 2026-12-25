// One frame of the timeline, or one photo, as it would be with changes that are only tried. The window
// shows it while a slider is being pulled. It is drawn from the small copies with the filters of the
// preview, and nothing of it is written into the project.
import { existsSync } from 'node:fs';
import { between } from './crossing.mjs';
import { bring, finish, pick, reach } from './draw.mjs';
import { context, measured } from './edit.mjs';
import { bared } from './effects.mjs';
import { fail } from './errors.mjs';
import { ffmpeg } from './ff.mjs';
import { border, developedSize, shapeOf, shapedSize } from './geometry.mjs';
import { writeTable } from './hdr.mjs';
import { ensureSource, plainFile } from './ingest.mjs';
import { withLayers } from './layers.mjs';
import { moves, viewAt } from './motion.mjs';
import { boxOf, covers, fitOf } from './over.mjs';
import { paced } from './pace.mjs';
import { developing } from './photo.mjs';
import { previewSize, shortSide, withDecoder } from './picture.mjs';
import { planTimeline, seekFrame, usedSources } from './pieces.mjs';
import { sidesOf } from './plan.mjs';
import { inputFlags } from './probe.mjs';
import { wholeFile } from './made.mjs';
import { films } from './stretch.mjs';
import { prepareText } from './text.mjs';
import { applyOps, clipAt, clipStarts, DEFAULT_CANVAS, duration, emptyState, softEnds } from './timeline.mjs';

// As the page draws a picture: red, green, blue and how much is seen, a byte for each.
const BYTES = 'scale=flags=bilinear+accurate_rnd+full_chroma_int:in_color_matrix=bt709:in_range=tv:out_range=pc,format=rgba';
const RAW = ['-frames:v', '1', '-f', 'rawvideo', '-'];
let runs = 0; // two may be drawn at once, each has its own files
const without = (x, keys) => Object.fromEntries(Object.entries(x).filter(([k]) => !keys.includes(k)));

// ops: what is tried. Then one of these: the frame of the timeline; with "bare", the name of a piece,
// that frame without the colours of the piece, and "two" tells that a second picture follows on which
// lies what is laid over it, or null where the piece is not all that is seen; with "whole" everything
// that piece has to show, as before it is cut and framed, and "part", what the frame shows of that, in
// percent. Or a photo by itself, that also bare or whole.
export async function still(project, { ops, frame = 0, bare, whole, photo } = {}) {
  // What is followed is followed on when the change is made, not at every try, and so is what is held still.
  const ctx = { ...context(project), followOn: (clip, { path }) => ({ path, lost: [] }), steadied: (state, [{ steady }]) => ({ ...steady, was: 1, is: 0 }) };
  const state = ops ? await measured(() => applyOps(project.state, ops, ctx).state) : project.state;
  if (photo) return photoStill({ ...project, state }, photo, { bare, whole });
  if (!whole) return frameStill({ ...project, state }, frame, bare);
  const { p, part } = await alone({ ...project, state }, whole, frame);
  return { ...await frameStill(p, 0), part };
}

// Left, top, width and height of what is seen of a picture of w by h. Where the frame moves over it that is
// all that is not cut off.
function partOf(item, { w, h } = {}, canvas) {
  const [x, y, across, down] = item.crop ? item.crop.split(',').map(parseFloat) : [0, 0, 100, 100];
  if (item.pos || moves(item)) return [x, y, across, down];
  const cut = shapedSize({ w, h }, item);
  const { w: W, h: H } = boxOf(item, canvas);
  const view = viewAt({ sw: cut.w, sh: cut.h, W, H }, { ...item, fit: fitOf(item, canvas) }, 0);
  const inside = ({ at, part }, from, length) => { const [a, b] = [Math.max(0, at), Math.min(1, at + part)]; return [from + a * length, (b - a) * length]; };
  const [[left, wide], [top, high]] = [inside(view.x, x, across), inside(view.y, y, down)];
  return [left, top, wide, high].map((v) => Number(v.toFixed(3)));
}

// A timeline with nothing but what one piece shows at a moment, in the shape of its picture.
async function alone(p, id, frame) {
  const { state } = p;
  const at = state.clips.findIndex((c) => c.id === id);
  const item = state.clips[at] ?? state.overs.find((o) => o.id === id) ?? fail(`no clip "${id}"`);
  const start = at < 0 ? item.start : clipStarts(state)[at];
  const length = (at < 0 ? Math.min(item.end, 1e9) - item.start : item.out - item.in);
  const { proxy, kind } = await ensureSource(p, item.src);
  const first = kind === 'image' ? 0 : item.in + Math.max(0, Math.min(length - 1, frame - start));
  const clip = { ...without(item, ['crop', 'fit', 'zoom', 'x', 'y', 'path', 'fade', 'via', 'pos', 'size', 'opacity', 'part', 'key', 'enter', 'leave', 'round', 'border', 'shadow', 'blend', 'start', 'end', 'asked', 'steady', 'flicker']), id: 'c1', in: first, out: first + 1 };
  const { w, h } = shapedSize(proxy, clip);
  const canvas = state.canvas ?? DEFAULT_CANVAS;
  return { part: partOf(item, proxy, canvas), p: { ...p, state: { ...emptyState(), photos: state.photos, canvas: { w, h, fps: canvas.fps, fit: 'cover' }, clips: [clip] } } };
}

// The piece whose picture fills the frame: a clip, or another picture that hides it.
function fills({ canvas, ...state }, frame) {
  const there = (o) => { const [n, m] = softEnds(o, canvas.fps); return covers(o) && frame >= o.start + n && frame < o.end - m; };
  return state.overs.findLast(there) ?? clipAt(state, frame).clip;
}

async function frameStill(project, wanted, bare) {
  const total = duration(project.state) || fail('the timeline is empty');
  const frame = Math.max(0, Math.min(total - 1, Math.round(wanted)));
  if (bare && fills(project.state, frame).id !== bare) return null;
  const strip = (list) => list.map((x) => (x.id === bare ? bared(x) : x));
  const p = paced(bare ? { ...project, state: { ...project.state, clips: strip(project.state.clips), overs: strip(project.state.overs) } } : project);
  const all = (await planTimeline(p)).find((s) => frame >= s.at && frame < s.at + s.out - s.in);
  const seg = { ...all, in: all.in + frame - all.at, out: all.in + frame - all.at + 1, at: frame };
  if (bare && (seg.mix || seg.dip || seg.veil)) return null;

  const { fps } = p.state.canvas;
  const { w: W, h: H } = previewSize(p.state.canvas);
  const metas = await usedSources(p, [seg]);
  const reads = sidesOf(seg).map((x) => ({ src: x.src, ...(seg.mix ? reach(seg, x) : { first: seg.in, n: 1 }) }));
  const film = await films(p, reads.map(({ src, first, n }) => ({ src, a: first, b: first + n })));
  const inputs = reads.flatMap(({ src, first, n }) => { const { file, start } = film(src, first, n); return [...seekFrame(start, fps), '-i', file]; });
  const ready = (x, tag) => bring(seg, x, { W, H }, { sw: metas[x.src].proxy.w, sh: metas[x.src].proxy.h }, tag);
  const file = `still-${++runs}`;
  const on = (work) => (seg.mix ? between(p, seg, { inputs, brings: sidesOf(seg).map(ready), w: W, h: H, file }, work) : work(inputs, `[0:v]${pick(fps)},${ready(seg, '')},format=yuv420p`));
  const texts = new Map(seg.texts.map((t) => [t, prepareText(p, t)]));
  for (const t of texts.values()) t.write();
  const two = !!bare && (seg.texts.length > 0 || !!seg.overs);
  const { stdout: data } = await withLayers(p, seg, { w: W, h: H, metas, file }, (laid) => on((read, under) => {
    const over = finish(seg, { w: W, h: H, fps, text: (t) => texts.get(t), format: 'yuv420p', laid });
    const graph = two ? `${under},split[own][all];[all]${over}[top];[own][top]vstack,${BYTES}[v]` : `${under},${over},${BYTES}[v]`;
    return ffmpeg([...read, '-filter_complex', graph, '-map', '[v]', ...RAW], { cwd: p.cache, what: 'drawing a frame' });
  }));
  return { w: W, h: H, two, data };
}

async function photoStill(project, id, { bare, whole }) {
  const p = { ...project, state: { ...project.state, photos: {} } };
  const photo = [whole && ((x) => without(x, ['crop', 'frame'])), bare && bared].filter(Boolean).reduce((x, change) => change(x), project.state.photos[id] ?? {});
  const { probe: info, proxy, kind } = await ensureSource(p, id);
  if (kind !== 'image') fail(`"${id}" is not a photo`);
  const all = developedSize(info, photo);
  const { w, h } = shortSide(all.w, all.h, 540);
  // The small copy will do unless a part of it is made large.
  const file = photo.crop ? await wholeFile(p, id) : p.at(plainFile(id));
  if (!existsSync(file)) fail(`the source file of "${id}" is missing: ${file}`);
  const from = photo.crop ? { sw: info.w, sh: info.h, info } : { sw: proxy.w, sh: proxy.h, info: { matrix: 'bt709' } };
  if (photo.crop) writeTable(p, info);
  const read = (hw) => ffmpeg([...hw, ...(photo.crop ? inputFlags(file) : []), '-i', file, '-map', photo.crop ? `0:${info.video}` : '0:v', '-vf', `${developing(p, photo, from, { w, h })},format=rgba`, ...RAW], { cwd: p.cache, what: `drawing ${id}` });
  const { stdout: data } = photo.crop ? await withDecoder(info, read) : await read([]);
  const inner = shapedSize(info, photo);
  const { b } = border(inner, photo);
  const [iw, ih] = b ? [Math.round((w * inner.w) / all.w), Math.round((h * inner.h) / all.h)] : [w, h];
  return { w, h, two: false, data, ...(whole ? { part: partOf({ ...project.state.photos[id], pos: true }) } : {}), ...(b ? { own: { x: Math.round((w - iw) / 2), y: Math.round((h - ih) / 2), w: iw, h: ih } } : {}) };
}
