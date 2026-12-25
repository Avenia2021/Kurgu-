import { developedSize, shapedSize, shapeOf } from './geometry.mjs';
import { boxOf, fitOf } from './over.mjs';

// How much of its own picture a clip shows, and a word about those that lose a lot of it.
// Losing a little is normal; below this share a face or a title may well be cut off.
export const MUCH = 0.8;

export function shown({ w, h }, canvas, fit) {
  if (fit !== 'cover') return { side: 'width', part: 1 };
  const k = Math.max(canvas.w / w, canvas.h / h);
  const [across, down] = [canvas.w / (w * k), canvas.h / (h * k)];
  return across < down ? { side: 'width', part: across } : { side: 'height', part: down };
}

// Neighbours on the timeline are named together: c1 c4..c6.
export function nameAll(clips, places) {
  const runs = [];
  for (const i of places) {
    if (runs.length && i === runs.at(-1).at(-1) + 1) runs.at(-1).push(i);
    else runs.push([i]);
  }
  return runs.flatMap((r) => (r.length > 2 ? [`${clips[r[0]].id}..${clips[r.at(-1)].id}`] : r.map((i) => clips[i].id))).join(' ');
}

// Clips whose frame nobody has placed yet. With an earlier state only what is new since then.
export function framingNotes(p, before) {
  const { clips, canvas } = p.state;
  const unplaced = (c) => !c.x && !c.y;
  const key = (c, { canvas: on, photos }) => `${c.src} ${fitOf(c, on)} ${c.part ?? ''} ${JSON.stringify([shapeOf(c), developedSize(p.sources[c.src], photos[c.src])])}`;
  const known = new Set(before?.canvas && before.canvas.w === canvas.w && before.canvas.h === canvas.h
    ? before.clips.filter(unplaced).map((c) => key(c, before)) : []);
  const groups = new Map();
  clips.forEach((c, i) => {
    const fit = fitOf(c, canvas);
    if (!unplaced(c) || known.has(key(c, p.state))) return;
    const { side, part } = shown(shapedSize(developedSize(p.sources[c.src], p.state.photos[c.src]), c), boxOf(c, canvas), fit);
    if (part >= MUCH) return;
    const much = `${Math.round(part * 100)}% of ${side}`;
    groups.set(much, { side, part, places: [...(groups.get(much)?.places ?? []), i] });
  });
  return [...groups.values()].map(({ side, part, places }) => {
    const one = places.length === 1;
    const first = clips[places[0]].id;
    const [axis, way] = side === 'width' ? ['x', 'across'] : ['y', 'down'];
    return `note: ${nameAll(clips, places)} ${one ? 'shows' : 'show'} ${Math.round(part * 100)}% of ${one ? 'its' : 'their'} ${side}, the middle; `
      + `look if that is the right part, else e.g. fit ${first} cover ${axis}=30% (30% ${way} the picture) or, to show all of it, fit ${first} blur`;
  });
}
