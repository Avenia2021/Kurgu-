// Which stretches of which source make up the timeline, and what is drawn on each.
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { laidAreas } from './area.mjs';
import { shapeOf } from './geometry.mjs';
import { fromTo, moves, tidy } from './motion.mjs';
import { isMoving } from './moving.mjs';
import { covers, fitOf } from './over.mjs';
import { footage } from './spare.mjs';
import { clipStarts, duration, handles, joins, mixes, rims, softEnds, softness } from './timeline.mjs';
import { VERSION as DRAWN } from './formula.mjs';
import { formulaOf } from './ways.mjs';
import { toneOf } from './tone.mjs';

const VERSION = 6;
// The same for pictures that are held still (steady.mjs) alone.
const HELD = 1;
// Raise when a picture that flickers is evened out in another way.
const EVENED = 1;
export const hash = (value, n = 12) => createHash('sha1').update(typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value)).digest('hex').slice(0, n);

// Clips are divided where a text or another picture appears or disappears and where a fade begins or
// ends; neighbours that show one unbroken picture become a single segment again.
//
// A segment shows frames in-out of a source. With "mix" it is a part of the way from one clip to the
// next, and in-out counts from the beginning of that fade. "dip" goes through a colour under the
// texts, "veil" does so over them, "soft" lets a text come or go, "played" tells where a text that
// moves by itself began, and "move" for how long the view moves. All of them name the frame, in the segment's own count, where they begin. "tone" is
// what the light and the colours of a picture are set to, "shape" how it is turned and cut before all
// that, "areas" which parts of it are treated in their own way, "steady" how it is held still.
//
// A picture over the clips that hides all of them takes their place, so it need not be drawn. "overs"
// are the others, from the lowest to the highest. Each has a count of its own, which is the frame of
// its source: that of the segment and "delta" more. A small photo looks the same at any time.
//
// metas tells about the sources on both sides of a mix, isStill which sources are photos.
export function planSegments(state, metas = {}, isStill = () => false) {
  const { fps } = state.canvas;
  const starts = clipStarts(state);
  const total = duration(state);
  const into = new Map(joins(state).map((j) => [j.right, j]));
  const { start, end } = rims(state);
  const spare = handles(state);
  const softOf = new Map([...state.overs.map((o) => [o, softEnds(o, fps)]), ...state.texts.map((t) => [t, [softness(t, fps), softness(t, fps)]])]);
  const marks = [...[...softOf].flatMap(([t, [n, m]]) => [t.start, t.start + n, t.end - m, t.end]), ...(start ? [start.n] : []), ...(end ? [total - end.n] : [])];
  const segments = [];

  const toned = (c) => {
    const [tone, shape, areas, steady] = [toneOf(c), shapeOf(c), laidAreas(c, fps), c.steady && { over: c.steady.over, zoom: c.steady.zoom, ...(c.steady.at ? { at: c.steady.at } : {}), v: HELD }];
    const flicker = c.flicker && { ...(c.flicker === true ? {} : { by: c.flicker }), v: EVENED };
    return Object.fromEntries(Object.entries({ tone, shape, areas, steady, flicker }).filter(([, v]) => v));
  };
  // zero is the frame of the source from which the segment counts.
  // A view that goes its own way counts like that, too. It fills the frame.
  const picture = (c, { from, n }, zero = 0) => {
    const fit = fitOf(c, state.canvas);
    const way = c.path && fit === 'cover' && c.path.map(([t, ...k]) => [tidy((t * fps) / (c.speed ?? 1) - zero, 3), ...k]);
    const near = way && way.map((k) => k[3]);
    return {
      src: c.src, ...(c.part ? { part: c.part } : {}), ...(c.key ? { key: c.key } : {}), fit,
      ...(way ? { x: 0, y: 0, zoom: fromTo(Math.min(...near), Math.max(...near)) } : { x: c.x ?? 0, y: c.y ?? 0, zoom: c.zoom ?? 1 }), ...toned(c),
      ...(way ? { move: { way } } : moves({ ...c, path: null }) ? { move: { from: from - zero, n } } : {}),
    };
  };
  const shot = (o) => (o.pos ? { src: o.src, pos: o.pos, size: o.size, ...(o.key ? { key: o.key } : {}), ...toned(o) } : picture(o, { from: o.in, n: o.end - o.start }));

  // What is on the timeline from a to b besides the clips, where nothing else begins or ends: the
  // picture that hides them, if there is one, and those that are to be painted.
  const above = (a, b, soft) => {
    const there = state.overs.filter((o) => o.start <= a && o.end >= b);
    const cover = there.findLast((o) => covers(o) && !soft(o));
    const rest = there.slice(cover ? there.indexOf(cover) + 1 : 0).filter((o) => !o.pos);
    return { cover, painted: [...rest, ...there.filter((o) => o.pos)] };
  };

  // Fills the timeline from a to b; what tells what is there, first is how it counts at a.
  const lay = (from, to, first, what) => {
    const edges = [...new Set([from, to, ...marks.filter((m) => m > from && m < to)])].sort((a, b) => a - b);
    for (let k = 0; k + 1 < edges.length; k++) {
      const [a, b] = [edges[k], edges[k + 1]];
      const softly = (t, own = 0) => {
        const [n, m] = softOf.get(t);
        const by = (way) => (t.src && way ? { by: way.split(':')[0] } : {});
        return a < t.start + n ? { way: 'in', from: own + t.start, n, ...by(t.enter) } : b > t.end - m ? { way: 'out', from: own + t.end - m, n: m, ...by(t.leave) } : null;
      };
      const { cover, painted } = above(a, b, softly);
      const own = cover ? cover.in - cover.start : first - from;
      const overs = painted.map((o) => {
        const soft = softly(o, own);
        return { ...shot(o), ...(o.pos && isStill(o.src) ? {} : { delta: o.in - o.start - own }), ...Object.fromEntries(['opacity', 'round', 'border', 'shadow', 'blend'].filter((k) => o[k]).map((k) => [k, o[k]])), ...(soft ? { soft } : {}) };
      });
      const veil = start && b <= start.n ? { color: start.via, way: 'in', from: own, n: start.n }
        : end && a >= total - end.n ? { color: end.via, way: 'out', from: own + total - end.n, n: end.n } : null;
      const texts = state.texts.filter((t) => t.start <= a && t.end >= b);
      const soft = texts.map((t) => softly(t, own));
      const played = texts.map((t) => (isMoving(t) ? own + t.start : null));
      const seg = { ...(cover ? shot(cover) : what), in: own + a, out: own + b, at: a, ...(veil ? { veil } : {}), ...(overs.length ? { overs } : {}), texts, ...(soft.some(Boolean) ? { soft } : {}), ...(played.some((f) => f !== null) ? { played } : {}) };
      const prev = segments.at(-1);
      const same = prev && !seg.mix && prev.src === seg.src && prev.out === seg.in && ['fit', 'x', 'y', 'zoom', 'part'].every((q) => prev[q] === seg[q])
        && !['dip', 'veil', 'soft'].some((q) => prev[q] || seg[q]) && ['move', 'overs', 'tone', 'shape', 'areas', 'steady', 'flicker', 'played'].every((q) => isDeepStrictEqual(prev[q], seg[q])) && prev.texts.length === seg.texts.length && prev.texts.every((t, n) => t === seg.texts[n]);
      if (same) prev.out = seg.out;
      else segments.push(seg);
    }
  };

  const clipOf = (c, zero) => { const { lead, tail } = spare(c); return picture(c, { from: c.in - lead, n: lead + c.out - c.in + tail }, zero); };
  state.clips.forEach((clip, i) => {
    const [come, go] = [into.get(clip), into.get(state.clips[i + 1])];
    const [a, b] = [starts[i], starts[i] + clip.out - clip.in];
    const [p, q] = [a + (come?.after ?? 0), b - (go?.before ?? 0)];
    const own = clipOf(clip);
    if (come && mixes(come.via)) {
      const { left, before, after, via } = come;
      const of = before + after;
      const more = footage(metas[left.src], left.out, 1, after, fps);
      const less = footage(metas[clip.src], clip.in, -1, before, fps);
      const formula = formulaOf(state, via);
      lay(a - before, p, 0, { mix: { via, of, ...(formula ? { formula, drawn: DRAWN } : {}),
        left: { ...clipOf(left, left.out - before), at: left.out - before, lo: left.out - before, hi: left.out + more },
        right: { ...clipOf(clip, clip.in - before), at: clip.in - before, lo: clip.in - less, hi: clip.in + after } } });
    } else if (come) lay(a, p, clip.in, { ...own, dip: { color: come.via, way: 'in', from: clip.in, n: come.after } });
    if (q > p) lay(p, q, clip.in + p - a, own);
    if (go && !mixes(go.via)) lay(q, b, clip.out - go.before, { ...own, dip: { color: go.via, way: 'out', from: clip.out - go.before, n: go.before } });
  });
  return segments;
}

// A long stretch on which something is drawn is made in parts, so that what is ready of it stays when the
// work is broken off. They begin at fixed places of the segment's own count: when a clip is cut somewhere
// else most of them are still right. None is shorter than half of one.
const PART = 300;
// What is held still takes memory for every frame of a part (holdFilter in steady.mjs), and the more the larger it is.
export const roomFor = ({ w, h }) => (w * h > 2.5e6 ? PART / 2 : PART);
export function inParts(seg, long = PART) {
  if (seg.mix || seg.out - seg.in <= long * 1.5) return [seg];
  const parts = [];
  for (let a = seg.in; a < seg.out;) {
    let b = long * (Math.floor(a / long) + 1);
    if (b - a < long / 2) b += long;
    if (seg.out - b < long / 2) b = seg.out;
    parts.push({ ...seg, in: a, out: b, at: seg.at + a - seg.in });
    a = b;
  }
  return parts;
}

// What a segment reads from: itself, or both sides of its mix.
export const sidesOf = (seg) => (seg.mix ? [seg.mix.left, seg.mix.right] : [seg]);
export const sourcesOf = (segments) => [...new Set(segments.flatMap((s) => [...sidesOf(s), ...(s.overs ?? [])]).map((s) => s.src))];

// Names a drawn piece by its content. The source range is left out: it goes in the file name, so
// a shorter clip can reuse a longer piece.
export function pieceKey(seg, { w, h, fps, sigOf, texts, extra = '' }) {
  const { dip, veil, soft, move, overs, tone, shape, areas, steady, flicker, played, part } = seg;
  const more = dip || veil || soft || move || tone || shape || areas || steady || flicker || played || part ? [{ dip, veil, soft, move, tone, ...(shape ? { shape } : {}), ...(areas ? { areas } : {}), ...(steady ? { steady } : {}), ...(flicker ? { flicker } : {}), ...(played ? { played } : {}), ...(part ? { part } : {}) }] : [];
  if (overs) more.push(overs.map((o) => [o, sigOf(o.src)]));
  if (seg.mix) return hash([VERSION, seg.mix, sidesOf(seg).map((s) => sigOf(s.src)), w, h, fps, seg.texts.map(texts), extra, ...more]);
  return hash([VERSION, seg.src, sigOf(seg.src), w, h, fps, seg.fit, seg.x, seg.y, seg.zoom, seg.texts.map(texts), extra, ...more]);
}
