// What is drawn for a segment, as ffmpeg filters: the way from one clip to the next, texts, and the
// video coming from black or going to it. Preview and final share them, one with the small copies,
// the other with the originals.
import { areasOn } from './area.mjs';
import { effects } from './effects.mjs';
import { evenFilter } from './flicker.mjs';
import { reshape } from './geometry.mjs';
import { recolour, tinted } from './grading.mjs';
import { keyed } from './key.mjs';
import { drawAreas } from './mask.mjs';
import { isFading, panel } from './over.mjs';
import { fitFilter, scaledSize, scaleTo, TAGS, workSize } from './picture.mjs';
import { holdFilter } from './steady.mjs';
import { lookAt } from './sweep.mjs';
import { WAYS } from './ways.mjs';

// Counts frames from the seek point exactly as the proxy did.
export const pick = (fps) => `fps=${fps}:start_time=0`;
// Waits on the first frame for a while, and holds the last one if the source runs out.
const hold = (wait) => `tpad=${wait ? `start=${wait}:start_mode=clone:` : ''}stop=-1:stop_mode=clone`;
export const HOLD = hold(0);

// From one picture to another in even steps, of which some are done at the first frame. xfade
// allows that to lie before the start, so a fade can be drawn in parts.
const xfade = (name, steps, done, fps) => `xfade=transition=${name}:duration=${(steps / fps).toFixed(6)}:offset=${(-done / fps).toFixed(6)}`;

// A ramp between the picture and the same picture with something painted on it. It is painted on a
// copy, because xfade passes on the times of its first input, and those tell whether the right
// frames of an original were read. No frame is all the one or all the other, as the pictures before
// and behind are that; with whole, the first or the last one is all paint.
function ramp(seg, { from, n }, name, paint, { grows, whole = false }, fps) {
  const done = seg.in - from;
  const [steps, at] = whole ? [n, grows ? done + 1 : done] : [n + 1, done + 1];
  const [own, copy, painted] = [1, 2, 3].map((i) => `[${name}${i}]`);
  return `format=yuv420p,split${own}${copy};${copy}${paint}${painted};${grows ? own + painted : painted + own}${xfade('fade', steps, at, fps)}`;
}
const full = ({ color }) => `drawbox=w=iw:h=ih:color=${color}:t=fill`;

// Everything that is laid over the picture of a segment, in this order. laid holds the filters that
// paint the other pictures.
export function finish(seg, { w, h, fps, text, format, laid = [] }) {
  const { dip, veil, overs = [], soft = [], played = [] } = seg;
  const softly = (how, name, paint) => (how ? ramp(seg, how, name, paint, { grows: how.way === 'in' }, fps) : paint);
  return [
    ...(dip ? [ramp(seg, dip, 'dip', full(dip), { grows: dip.way === 'out' }, fps)] : []),
    ...overs.map((o, i) => softly(o.soft && isFading(o.soft, !!o.pos) ? o.soft : null, `lay${i}`, laid[i])),
    ...seg.texts.map((t, i) => softly(soft[i], `soft${i}`, text(t).filter({ w, h }, seg.in - (played[i] ?? seg.in)))),
    ...(veil ? [ramp(seg, veil, 'veil', full(veil), { grows: veil.way === 'out', whole: true }, fps)] : []), `format=${format}`, TAGS,
  ].join(',');
}

// Which frames of one side of a mix a segment shows, and for how long it waits on the first of them.
export function reach(seg, side) {
  const { at, lo, hi } = side;
  const frame = (u) => Math.min(hi - 1, Math.max(lo, at + u));
  const [first, last] = [frame(seg.in), frame(seg.out - 1)];
  // Of a part that is over before the picture moves, all but the last frame are waiting.
  return { first, n: last - first + 1, wait: Math.max(0, Math.min(seg.out - seg.in - 1, lo - at - seg.in)) };
}

// What is done to a picture before it is framed: parts of it are treated in their own way, so that they stay on what is
// filmed however the view moves, then it is held still. It comes in the colours of the canvas for that, and no larger
// than it will be seen. from is its first frame, n how many it shows.
function treated(size, { sw, sh, info }, side, frame, { from, n }, tag) {
  const { w, h } = workSize({ sw, sh }, side, frame);
  const list = [info || w !== sw || h !== sh ? scaleTo(w, h, info) : ''];
  if (side.flicker) list.push(evenFilter(side.flicker, { from, n }));
  if (side.areas) list.push(drawAreas(areasOn({ w: size.sw, h: size.sh }, side.shape, side.areas), { W: w, H: h, from, n, tag }));
  if (!side.steady) return { sw: w, sh: h, filter: list.filter(Boolean).join(',') };
  // Held still it has the size in which it is framed at once, if there is that much of it.
  const full = scaledSize({ sw: w, sh: h, ...frame }, side);
  const own = full.w < w ? full : { w, h };
  return { sw: own.w, sh: own.h, filter: [...list, holdFilter(side.steady, { w, h }, own, { from, n })].filter(Boolean).join(',') };
}

// Brings a source to the size of the frame, gives it its light, colours and effects, and makes it last as long
// as the segment: either the one the segment shows, or one side of a mix. size tells about the source:
// { sw, sh } and, for an original, info. One that has a part of the frame for itself leaves the rest of it black. One
// whose wall is taken away comes in red, green, blue and how much of it is seen.
export function bring(seg, { part, ...side }, frame, size, tag = '') {
  if (part) {
    const { x, y, w, h } = panel(part, { w: frame.W, h: frame.H });
    return `${bring(seg, side, { W: w, H: h, wide: frame.W }, size, tag)},pad=${frame.W}:${frame.H}:${x}:${y}:color=black`;
  }
  const { W, H } = frame;
  const { first, n, wait } = seg.mix ? reach(seg, side) : { first: seg.in, n: 0, wait: 0 };
  const move = side.move?.way ? { looks: Array.from({ length: seg.out - seg.in }, (_, k) => lookAt(side.move.way, seg.in + k)) } : side.move && { done: seg.in - side.move.from, n: side.move.n };
  const { filter: shaping, ...shaped } = reshape(size, side.shape);
  const { filter: work, ...picture } = side.areas || side.steady || side.flicker ? treated(size, shaped, side, { W, H }, { from: first, n: n || seg.out - seg.in }, tag) : shaped;
  return [...(n ? [`trim=end_frame=${n}`] : []), shaping, work, fitFilter({ ...picture, W, H, ...side, tag, move, hold: hold(wait) }),
    ...(side.key ? [keyed(side.key, tag), recolour(side.tone)] : [tinted(side.tone), effects(side.tone, frame, tag)])].filter(Boolean).join(',');
}

// Two inputs into one picture. brings holds the filters that make each ready, if that is still to do. Ways that have a
// formula are drawn elsewhere (crossing.mjs).
export const sides = (fps, brings = []) => [0, 1].map((i) => [`[${i}:v]${pick(fps)}`, ...(brings[i] ? [brings[i]] : []), `format=yuv420p[m${i}]`].join(',')).join(';');
export function mix(seg, fps, brings) {
  const { via, of } = seg.mix;
  return `${sides(fps, brings)};[m0][m1]${xfade(WAYS[via]?.ffmpeg ?? via, of + 1, seg.in + 1, fps)}`;
}
