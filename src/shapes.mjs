// The same video in other shapes: a tall one for the phone and a square one beside the wide one. The timeline stays as it is.
import { context, measured } from './edit.mjs';
import { fail } from './errors.mjs';
import { parseSize } from './ops.mjs';
import { renderFinal } from './render.mjs';
import { applyOps } from './timeline.mjs';

export function shapesIn(text, flag = '--as') {
  const list = [...new Set(text.split(/[\s,]+/).filter(Boolean))];
  const known = (s) => { try { return /^\d+[:x]\d+$/i.test(s) && !!parseSize(s); } catch { return false; } };
  if (!list.length || !list.every(known)) fail(`${flag} takes shapes such as 9:16,1:1 or 1080x1350, got "${text}"`);
  return list;
}

// A plain ground and a mark are drawn in the size of the frame. For another one they get names of their own, or their small copies
// would take the place of those of the timeline while it is being drawn.
function apart(sources, state, mark) {
  const sized = (id) => { const made = sources[id]?.made; return !!made && (made.how === 'card' || made.how === 'mark' || (!!made.of && sized(made.of))); };
  const other = new Map(Object.keys(sources).filter(sized).map((id) => [id, `${id}.${mark}`]));
  if (!other.size) return { sources, state };
  const renamed = (id) => other.get(id) ?? id;
  const named = (x) => (other.has(x.src) ? { ...x, src: renamed(x.src) } : x);
  return {
    sources: Object.fromEntries(Object.entries(sources).map(([id, s]) => [renamed(id), other.has(id) && s.made.of ? { ...s, made: { ...s.made, of: renamed(s.made.of) } } : s])),
    state: { ...state, clips: state.clips.map(named), overs: state.overs.map(named), ...(state.photos ? { photos: Object.fromEntries(Object.entries(state.photos).map(([id, x]) => [renamed(id), x])) } : {}) },
  };
}

// The project as it would be on another canvas. What is held still is measured anew for it.
export async function inShape(p, shape) {
  const state = await measured(() => applyOps(p.state, `canvas ${shape}`, context(p)).state);
  return asShape(p, state, shape.toLowerCase().replace(':', 'x'));
}
// The project with a timeline of its own for another shape.
export const asShape = (p, state, mark) => ({ ...p, ...apart(p.sources, state, mark), shape: mark });

export async function renderShapes(p, shapes, { out, progress, ...opts } = {}) {
  if (out) fail('every shape gets a name of its own; leave out --out');
  const all = [];
  for (const [i, shape] of shapes.entries()) {
    const q = await inShape(p, shape);
    const r = await renderFinal(q, { ...opts, tail: `_${q.shape}.mp4`, progress: progress && ((x) => progress((i + x) / shapes.length)) });
    all.push({ ...r, shape, w: q.state.canvas.w, h: q.state.canvas.h });
  }
  return all;
}
