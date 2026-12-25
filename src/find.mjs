// Looks for a picture in what was filmed: where else the same view is seen, from about the same place. The picture
// may show only a part of it, or the view be a part of the picture, as in a photo of a screen.
import { fail } from './errors.mjs';
import { measures } from './format.mjs';
import { ensureSource, proxyFile } from './ingest.mjs';
import { cellLayout, deliver, drawCells, sizeLine } from './look.mjs';
import { sightOf } from './sight.mjs';
import { filmed } from './project.mjs';
import { pictured } from './shots.mjs';
import { seenParts } from './timeline.mjs';
import { speedOf } from './pace.mjs';
import { fmt } from './timeparse.mjs';
import { openView, parseWhen } from './view.mjs';
import { closely, likeness, MAYBE, picturesOf, SAME, waysFor } from './views.mjs';

const ROWS = 11;
// So many ways to lay the one over the other are followed through all moments. What may be the same in the small copies is
// looked at closely, a moment of every shot or of every SPAN seconds, TRIED of them at most.
const [WAYS, SPAN, TRIED] = [12, 8, 40];

// How alike all moments of a source are to it, and in which way.
function search(sums, { sight, meta }) {
  const ways = waysFor(sums, meta.proxy.w / meta.proxy.h);
  // One moment of every second first, and the ones right after a change of scene, tell which ways are worth following.
  const some = new Set(meta.scenes.map((t) => Math.min(sight.n - 1, Math.ceil(t / sight.every))));
  for (let k = 0; k < sight.n; k += 4) some.add(k);
  for (const way of ways) way.top = [...some].reduce((m, k) => Math.max(m, likeness(way, sight.print(k))), 0);
  const kept = ways.sort((a, b) => b.top - a.top).slice(0, WAYS);
  return Array.from({ length: sight.n }, (_, k) => kept.reduce((m, way) => { const like = likeness(way, sight.print(k)); return like > m.like ? { like, way } : m; }, { like: -1 }));
}

// Parts of a source that lie between its changes of scene and are not too long, as numbers of moments, each with
// its most alike moment.
function partsOf(like, { sight, meta }) {
  const cuts = [...new Set([0, ...meta.scenes.map((t) => Math.round(t / sight.every)).filter((k) => k < sight.n), sight.n])];
  return cuts.slice(1).flatMap((end, i) => {
    const n = Math.max(1, Math.round(((end - cuts[i]) * sight.every) / SPAN));
    return Array.from({ length: n }, (_, j) => [0, 1].map((e) => cuts[i] + Math.round(((end - cuts[i]) * (j + e)) / n)));
  }).filter(([a, b]) => b > a).map(([a, b]) => {
    let best = a;
    for (let k = a; k < b; k++) if (like[k].like > like[best].like) best = k;
    return { a, b, best, like: like[best].like };
  });
}

// ---- the command

const nearly = (seconds) => (Math.floor(seconds * 2) / 2).toFixed(1);

// What is looked for: { name, id, k: which moment of its source it is, file, at, w, h }.
async function wantedOf(p, what, at) {
  const ids = filmed(p).filter((id) => p.sources[id].kind !== 'audio');
  if (!ids.length) fail(Object.keys(p.sources).length ? 'nothing here has a picture' : 'nothing here yet; start with: kurgu ingest <video>');
  const [photo, video] = ['image', 'video'].map((kind) => ids.find((id) => p.sources[id].kind === kind));
  if (what === undefined) fail(`say what to look for: a photo, or a moment of a video, e.g. ${[photo && `kurgu find ${photo}`, video && `kurgu find ${video} ${nearly(p.sources[video].dur / 3)}`].filter(Boolean).join(', or ')}`);
  const view = await openView(p, what);
  if (view.meta && !view.size) fail(`"${what}" has no picture`);
  const still = view.meta?.kind === 'image';
  if (still && at !== undefined) fail(`"${what}" is a photo; leave out the moment`);
  if (!still && at === undefined) fail(`at which moment? e.g. kurgu find ${what} ${nearly(view.frames / view.fps / 2)}`);
  const t = still ? { at: 0 } : parseWhen(view, at);
  if (t.at === undefined) fail(`one moment, not a range, e.g. kurgu find ${what} ${fmt(t.a, view.fps)}`);
  if (what !== 'tl' || Object.hasOwn(p.sources, 'tl')) return { name: still ? what : `${what} at ${fmt(t.at, view.fps)}`, label: still ? what : `${what} ${fmt(t.at, view.fps)}`, id: what, sec: t.at / view.fps, meta: view.meta };
  const { c: clip, at: start } = seenParts(p.state).find((x) => t.at < x.to);
  const sec = ((clip.in + t.at - start) * speedOf(clip)) / view.fps;
  const meta = await ensureSource(p, clip.src);
  const of = meta.kind === 'image' ? clip.src : `${clip.src} ${sec.toFixed(2)}`;
  return { name: `the timeline at ${fmt(t.at, view.fps)}, ${clip.id} with ${of}`, label: `${clip.id}  ${of}`, id: clip.src, sec, meta };
}

export async function find(p, { what, at, names, w, out, force } = {}) {
  const wanted = await wantedOf(p, what, at);
  const { meta, id: own, sec } = wanted;
  const still = meta.kind === 'image';
  const ids = pictured(p, names).filter((id) => !still || id !== own);
  if (!ids.length) fail('there is nothing to look in but the picture itself; read in more with: kurgu ingest <video>');
  const all = [];
  for (const id of ids) all.push({ id, meta: await ensureSource(p, id), sight: await sightOf(p, id) });
  const frame = Math.min(meta.frames - 1, Math.floor(sec * meta.fps + 1e-6));
  const picture = { file: proxyFile(p, own), at: still ? undefined : (frame + 0.25) / meta.fps, w: meta.proxy.w, h: meta.proxy.h };
  const [sums] = await picturesOf(p, [{ id: own, meta, sec }]);

  for (const s of all) s.like = search(sums, s);
  const sourceOf = (id) => all.find((s) => s.id === id);
  const second = ({ id, best }) => { const { sight, meta: m } = sourceOf(id); return Math.min(m.frames - 1, Math.floor((best + 0.5) * sight.every * m.fps)) / m.fps; };
  const parts = all.flatMap((s) => partsOf(s.like, s).map((x) => ({ ...x, id: s.id, still: s.meta.kind === 'image' }))).sort((x, y) => y.like - x.like);
  const tried = parts.filter((x, i) => i < 3 || (i < TRIED && x.like >= MAYBE));
  const pictures = await picturesOf(p, tried.map((x) => ({ id: x.id, meta: sourceOf(x.id).meta, sec: second(x) })));
  tried.forEach((x, i) => { x.near = closely(sums, pictures[i], sourceOf(x.id).like[x.best].way); });

  // From when to when: as long as the small copies stay as alike as at the best moment, or nearly.
  const places = [];
  for (const x of parts.filter((y) => y.near >= SAME).sort((y, z) => all.findIndex((s) => s.id === y.id) - all.findIndex((s) => s.id === z.id) || y.a - z.a)) {
    const { like } = sourceOf(x.id);
    let [from, to] = [x.best, x.best];
    while (from > x.a && like[from - 1].like >= 0.75 * x.like) from--;
    while (to < x.b - 1 && like[to + 1].like >= 0.75 * x.like) to++;
    const last = places.at(-1);
    if (last?.id === x.id && from - last.to <= 2) Object.assign(last, { to }, x.near > last.near ? { near: x.near, best: x.best } : {}); else places.push({ id: x.id, still: x.still, best: x.best, near: x.near, from, to });
  }
  for (const x of places) {
    const { sight: { n, every }, meta: { fps, scenes, frames } } = sourceOf(x.id);
    // A change of scene right beside an edge is the edge: the one at which its shot begins or ends, else the nearest.
    const edge = (k, which) => {
      const cut = scenes.filter((s) => Math.round(s / every) === k).at(which) ?? scenes.filter((s) => Math.abs(s - k * every) <= every).sort((s, t) => Math.abs(s - k * every) - Math.abs(t - k * every))[0];
      return Math.min(frames, Math.round((cut ?? k * every) * fps));
    };
    // In the last moment there may be a scene that is too short to be one of its own.
    const tail = scenes.find((s) => Math.round(s / every) >= n);
    Object.assign(x, { a: x.from ? edge(x.from, -1) : 0, b: x.to < n - 1 ? edge(x.to + 1, 0) : tail ? Math.round(tail * fps) : frames });
  }
  const place = places.findIndex((x) => x.id === own && !still && sec * sourceOf(own).meta.fps >= x.a && sec * sourceOf(own).meta.fps < x.b);
  const [itself] = place < 0 ? [] : places.splice(place, 1);
  places.sort((x, y) => y.near - x.near);
  const nearest = parts.filter((x) => x.near !== undefined && !(x.id === own && !still && Math.abs(second(x) - sec) <= 2) && !(itself && x.id === own && x.best >= itself.from && x.best <= itself.to)).sort((x, y) => y.near - x.near)[0];
  const span = ({ id, a, b }) => { const { fps } = sourceOf(id).meta; return `${fmt(a, fps)}-${fmt(b, fps)}`; };

  const shown = places.slice(0, ROWS);
  const lines = [`${wanted.name}, looked for in ${ids.length === 1 ? ids[0] : `${ids.length} files`}${itself ? `; it lies in ${own} ${span(itself)}` : ''}`];
  if (shown.length) {
    const table = measures(['#', 'source', 'from-to', 'like'], shown.map((x, i) => ({ text: [String(i + 1), x.id, x.still ? '-' : span(x), String(Math.round(100 * x.near))] })));
    lines.push(table.head, ...table.lines);
    if (places.length > ROWS) lines.push(`  ... ${places.length - ROWS} more; name the files you want: kurgu find ${what}${at === undefined ? '' : ` ${at}`} in ${places[ROWS].id}`);
  } else if (nearest) lines.push(`nothing ${itself ? 'else ' : names?.length ? 'there ' : ''}shows this view; the nearest is ${nearest.id}${nearest.still ? '' : ` ${second(nearest).toFixed(2)}`}, alike by ${Math.round(100 * nearest.near)} of 100`);
  else return { lines: [...lines, 'nothing else shows this view'] };

  const drawn = shown.length ? shown : [nearest];
  const cells = [{ file: picture.file, at: picture.at, label: `looked for  ${wanted.label}`, shape: picture.w / picture.h }, ...drawn.map((x, i) => {
    const { meta: m } = sourceOf(x.id);
    return { file: proxyFile(p, x.id), at: x.still ? undefined : second(x), label: `${shown.length ? `${i + 1}  ` : ''}${x.id}${x.still ? '' : ` ${second(x).toFixed(2)}`}`, shape: m.proxy.w / m.proxy.h };
  })];
  const layout = cellLayout(cells.map((c) => c.shape), w);
  const name = `${own}${still ? '' : `_${sec.toFixed(2)}`}_found.jpg`;
  const r = await deliver(p, 'look', name, { out, force, types: ['.jpg', '.jpeg', '.png'] }, async (tmp) => { await drawCells(p, { cells, layout, out: tmp }); return { w: layout.W, h: layout.H, layout }; });
  lines.push(r.file, `${sizeLine(r.w, r.h)} | what was looked for, then ${shown.length ? 'the most alike moment of each place' : 'the nearest'}; it goes by the view as a whole, not by things or faces in it`);
  return { ...r, lines, places };
}
