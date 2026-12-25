// Looking over every cut: the frames on both sides, and whether it falls inside a word.
import { isSteady } from './audio.mjs';
import { UserError } from './errors.mjs';
import { framingNotes } from './framing.mjs';
import { isOff, musicNotes, voiceNotes } from './hearing.mjs';
import { drawSheet, deliver, gridSize, labelBar, profile, sizeLine } from './look.mjs';
import { ensureSource, metas, readLevels } from './ingest.mjs';
import { covers } from './over.mjs';
import { heardOf, paced, speedOf } from './pace.mjs';
import { isLost, missing, overruns } from './project.mjs';
import { footage } from './spare.mjs';
import { captionsOf, untold, wordsOf } from './speech.mjs';
import { clipAt, clipStarts, duration, isContinuous, joins, mixes, softEnds, soundSpans } from './timeline.mjs';
import { bandOf, meet } from './text.mjs';
import { fmt } from './timeparse.mjs';
import { openView, parseWhen, realCuts } from './view.mjs';

const PER_PAGE = 12;
const PAGES = 2;
const WINDOW = 50; // level readings per second
const [CUT, FADE] = ['red', '0x3FA0FF'];

async function soundOf(p, id, cache) {
  if (cache.has(id)) return cache.get(id);
  const meta = p.sources[id].audio ? await ensureSource(p, id) : null;
  const sound = meta?.audio ? { levels: readLevels(p, id), thr: meta.audio.thr, steady: isSteady(meta.audio) } : null;
  cache.set(id, sound);
  return sound;
}

// Sound right before and right after the edge means the cut falls inside it. Offers the nearest
// quiet moment within half a second that keeps the clip longer than a blink.
function insideSound({ levels, thr }, sec, clip, edge) {
  const at = Math.round(sec * WINDOW);
  const loud = (i) => i >= 0 && i < levels.length && levels[i] >= thr;
  if (!(loud(at - 1) && loud(at - 2) && loud(at) && loud(at + 1))) return null;
  const quiet = (i) => i > 0 && i < levels.length - 1 && !loud(i - 1) && !loud(i) && !loud(i + 1);
  let near = null;
  for (let d = 1; d <= WINDOW / 2 && near === null; d++) {
    for (const i of [at + d, at - d]) {
      const t = (i + 0.5) / WINDOW;
      const fits = edge === 'out' ? t > clip.from + 0.25 : t < clip.to - 0.25;
      if (quiet(i) && fits) { near = t; break; }
    }
  }
  return { db: Math.round(Math.max(levels[at - 1], levels[at])), near };
}

// A fade shows more than its clips do. Where the scene or the file ends before the fade does, the
// picture stands still.
function standing({ at, left, right, before, after, via }, metaOf, fps) {
  if (!mixes(via)) return [];
  const say = (clip, n, frame, edge, text) => {
    const meta = metaOf(clip.src);
    return meta.kind === 'video' && n >= 0.1 * fps ? [{ at, text: `note: ${clip.id} stands still for the ${text}: ${frame === edge(meta) ? 'the file' : 'its scene'} ${text.startsWith('last') ? 'ends' : 'begins'} there` }] : [];
  };
  const [more, less] = [footage(metaOf(left.src), left.out, 1, after, fps), footage(metaOf(right.src), right.in, -1, before, fps)];
  return [
    ...say(left, after - more, left.out + more, (m) => m.frames, `last ${fmt(after - more, fps)}s of the fade to ${right.id}`),
    ...say(right, before - less, right.in - less, () => 0, `first ${fmt(before - less, fps)}s of the fade from ${left.id}`),
  ];
}

// A few frames of another scene at the edge of a shot flash by and look like a mistake. Footage that
// changes again at once flickers all by itself. at is where the shot begins on the timeline; says tells how to lose
// the frames.
function flashes({ id, in: a, out: b, at }, meta, fps, { starts = true, ends = true }, says) {
  const scenes = (meta?.scenes ?? []).map((t) => Math.round(t * fps)).filter((k) => k > a && k < b);
  const [first, last] = [scenes[0], scenes.at(-1)];
  const short = (n, rest) => n < 0.3 * fps && n < rest;
  const calm = (at, other) => other === undefined || Math.abs(at - other) >= 0.5 * fps;
  const tell = (word, from, n, to) => ({ at: at + from - a, text: `note: ${id} ${word} with ${fmt(n, fps)}s of another scene; ${to}` });
  return [
    ...(starts && short(first - a, b - first) && calm(first, scenes[1]) ? [tell('begins', a, first - a, says(first, b))] : []),
    ...(ends && short(b - last, last - a + 1) && calm(last, scenes.at(-2)) ? [tell('ends', last, b - last, says(a, last))] : []),
  ];
}

// A moment of a clip that is left between other footage and a cut, or between two pieces of it.
function slivers({ state, sources }, cuts, end) {
  const { fps } = state.canvas;
  const full = state.overs.filter((o) => covers(o) && o.start < end);
  const joints = cuts.map(({ at, fade }) => ({ at, from: at - (fade?.before ?? 0), to: at + (fade?.after ?? 0), name: `the cut at ${fmt(at, fps)}` }));
  const near = (n) => n > 0 && n < 0.3 * fps;
  const seen = (a, b) => !full.some((o) => o.start <= a && o.end >= b);
  const tell = (at, n, what, fix) => ({ at, text: `note: ${clipAt(state, at).clip.id} is seen for only ${fmt(n, fps)}s between ${what}${fix ? `; setover ${fix}` : ''}` });
  return full.flatMap((o) => {
    const [t, all] = [(f) => fmt(f, fps), Math.round(sources[o.src].dur * fps)];
    const next = [...joints, ...full.map((x) => ({ at: x.start, to: x.start, name: x.id }))].filter((x) => near(x.at - o.end)).sort((x, y) => x.at - y.at)[0];
    const last = joints.filter((x) => near(o.start - x.at)).at(-1);
    const [out, from] = [next && o.in + next.to - o.start, last && o.in - (o.start - last.from)];
    return [
      ...(last && seen(last.at, o.start) ? [tell(last.at, o.start - last.from, `${last.name} and ${o.id}`, `${o.id} ${from >= 0 ? `${t(from)}-${t(o.in + o.end - o.start)} ` : ''}at=${t(last.from)}`)] : []),
      ...(next && seen(o.end, next.at) ? [tell(o.end, next.to - o.end, `${o.id} and ${next.name}`, out <= all && `${o.id} ${t(o.in)}-${t(out)} at=${t(o.start)}`)] : []),
    ];
  });
}

// Where a picture that fills the frame begins and ends the picture changes, too; a cut that lies
// under it is heard at most. Takes cuts and gives what there is to look at, and what is hidden.
function shotsOf(state, cuts, inside, end) {
  const { fps } = state.canvas;
  const full = state.overs.filter(covers).map((o) => { const [n, m] = softEnds(o, fps); return { o, n, m }; });
  const isHidden = (c) => { const f = momentsOf(c).map((x) => x.f); return full.some(({ o, n, m }) => o.start + n <= f[0] && o.end - m > f.at(-1)); };
  const edges = full.flatMap(({ o, n, m }) => [
    { at: o.start, ...(n > 1 ? { fade: { before: 0, after: n } } : {}) }, { at: o.end, ...(m > 1 ? { fade: { before: m, after: 0 } } : {}) },
  ]).filter((c) => c.at > 0 && c.at < end && inside(c.at) && !isHidden(c));
  const seen = cuts.filter((c) => !isHidden(c));
  const shots = new Map([...edges, ...seen].map((c) => [c.at, c]));
  return { shots: [...shots.values()].sort((x, y) => x.at - y.at), hidden: cuts.length - seen.length };
}

// The word an edge of a clip falls into, if what is said in its source is written down. Only a file
// that has the times of words can tell for certain (exact).
function wordAt(p, clip, edge, fps, cache) {
  const id = clip.of ?? clip.src;
  if (!cache.has(id)) cache.set(id, wordsOf(p, id));
  const found = cache.get(id);
  if (!found) return null;
  const at = (clip[edge] * speedOf(clip)) / fps;
  const near = found.exact ? 0.05 : 0;
  return { exact: found.exact, at, word: found.lines.filter((l) => l.a <= at + 1 && l.b >= at - 1).flatMap((l) => l.words).find((w) => w.a + near < at && w.b - near > at) };
}

// Titles in the place of the captions.
function captionTrouble(p, end) {
  const { fps } = p.state.canvas;
  const all = captionsOf(p);
  return p.state.texts.flatMap((x) => {
    const under = all.filter((c) => c.start < Math.min(x.end, end) && c.end > x.start && meet(p, c, x));
    if (!under.length) return [];
    const free = bandOf(under[0].pos) === 'top' ? 'bottom' : 'top';
    const [from, to] = [Math.max(x.start, under[0].start), Math.min(x.end, under.at(-1).end)];
    return [{ at: from, text: `${x.id} and the captions are drawn over each other at ${fmt(from, fps)}-${fmt(to, fps)}; e.g. settext ${x.id} pos=${free}, or captions pos=${free}` }];
  });
}

// Everything there is to say about a timeline, or a part of it, without drawing it: warnings, and notes by what they are
// about, each as { at, text } with the frame where it is, if it is about one. What is wrong in the same way at many places
// has a kind.
export async function examine(p, { when } = {}) {
  // A file may have been replaced since it was read in, by a shorter one for example.
  for (const id of new Set([...p.state.clips, ...p.state.clips.map((c) => heardOf(c, 1)), ...p.state.overs, ...p.state.music].map((x) => x.src))) p.sources[id].dur = (await ensureSource(p, id)).dur;
  const view = await openView(p, 'tl');
  const { fps, frames } = view;
  // Sources are looked up as the clips play them.
  const played = paced(p);
  const metaOf = metas(played);
  const { state } = played;
  const t = parseWhen(view, when);
  const [a, b] = t.at === undefined ? [t.a, t.b] : [Math.max(0, t.at - fps), Math.min(frames, t.at + fps)];
  const inside = (x) => x >= a && x < b;
  const warnings = [];
  const warn = (at, text, kind) => warnings.push({ at, text, kind });
  const cache = new Map();
  const flagged = new Set();
  const fades = new Map(joins(state).map((j) => [j.right, j]));
  const cuts = realCuts(state).filter((c) => inside(c.at)).map((c) => ({ ...c, fade: fades.get(c.right) }));
  const end = duration(state);
  const starts = clipStarts(state);
  const blind = new Set();
  const spoken = new Map();

  // The video begins and ends with a cut, too.
  // What is heard may change before the picture does, or after it.
  const soundAt = new Map(soundSpans(state).map((x) => [x.clip, { ...x.c, in: x.in, out: x.out }]));
  const edges = [...(a === 0 ? [{ at: 0, right: state.clips[0] }] : []), ...cuts, ...(b === end ? [{ at: end, left: state.clips.at(-1) }] : [])];
  for (const c of edges) {
    for (const [shown, edge, verb] of [[c.left, 'out', 'ends'], [c.right, 'in', 'starts']]) {
      const clip = shown && soundAt.get(shown);
      if (!clip || clip.mute || (clip.vol ?? 0) <= -50) continue;
      const heard = wordAt(p, clip, edge, fps, spoken);
      if (heard?.exact) {
        if (!heard.word) continue;
        const { a, b, text } = heard.word;
        flagged.add(c);
        // It stays when more than half of it is there.
        const whole = (heard.at >= (a + b) / 2) === (edge === 'out');
        warn(c.at, `${fmt(c.at, fps)} ${clip.id} ${verb} inside "${text}" (${a.toFixed(2)}-${b.toFixed(2)}); trim ${clip.id} ${edge}=${(whole === (edge === 'out') ? b : a).toFixed(2)}`, 'word');
        continue;
      }
      const sound = await soundOf(played, clip.src, cache);
      if (sound?.steady && clip[edge] > 0 && clip[edge] < metaOf(clip.src).frames) blind.add(clip.of ?? clip.src);
      const hit = sound && !sound.steady && insideSound(sound, clip[edge] / fps, { from: clip.in / fps, to: clip.out / fps }, edge);
      if (!hit) continue;
      flagged.add(c);
      warn(c.at, `${fmt(c.at, fps)} ${clip.id} ${verb} inside sound (${hit.db} dB), maybe mid-word${heard?.word ? `, about "${heard.word.text}"` : ''}; ${hit.near === null ? 'no pause within 0.5s' : `next pause: trim ${clip.id} ${edge}=${(hit.near * speedOf(clip)).toFixed(2)}`}`, 'sound');
    }
  }
  const lacking = overruns(p);
  for (const text of lacking) warn(undefined, text);
  state.clips.forEach((c, i) => {
    if (c.out - c.in < 0.25 * fps && inside(starts[i])) warn(starts[i], `${fmt(starts[i], fps)} ${c.id} is only ${fmt(c.out - c.in, fps)}s long`, 'short');
  });
  for (const x of state.texts) {
    if (x.start >= end) warn(undefined, `${x.id} never shows: it starts at ${fmt(x.start, fps)}, the timeline ends at ${fmt(end, fps)}`);
    else if (x.end > end) warn(x.start, `${x.id} runs past the end (${fmt(x.end, fps)} > ${fmt(end, fps)})`);
  }
  state.texts.forEach((x, i) => {
    for (const y of state.texts.slice(i + 1)) {
      const [from, to] = [Math.max(x.start, y.start), Math.min(x.end, y.end)];
      if (from < to && meet(p, x, y)) warn(from, `${x.id} and ${y.id} are drawn over each other at ${fmt(from, fps)}-${fmt(to, fps)}`);
    }
  });
  warnings.push(...captionTrouble(p, end));
  state.overs.forEach((x, i) => {
    if (x.start >= end) warn(undefined, `${x.id} never shows: it starts at ${fmt(x.start, fps)}, the timeline ends at ${fmt(end, fps)}`);
    for (const y of state.overs.slice(i + 1)) {
      const [from, to] = [Math.max(x.start, y.start), Math.min(x.end, y.end, end)];
      if ((x.pos || x.part) && x.pos === y.pos && x.part === y.part && from < to && ![x, y].some((o) => p.sources[o.src].made?.how === 'mark')) warn(from, `${y.id} lies on ${x.id} at ${fmt(from, fps)}-${fmt(to, fps)}, both ${x.pos ? `at ${x.pos}` : `in part ${x.part}`}`);
    }
  });
  for (const m of state.music) if (m.at + (m.hit ?? 0) >= end) warn(undefined, `${m.id} never plays: it starts at ${fmt(m.at, fps)}, the timeline ends at ${fmt(end, fps)}`);
  for (const id of new Set([...p.state.clips, ...p.state.overs].map((c) => c.src))) if (isLost(p, id)) warn(undefined, `${missing(p, id)}; the final needs it`);

  const dark = [];
  state.clips.forEach((c, i) => {
    for (const s of metaOf(c.src)?.dark ?? []) {
      const [from, to] = [Math.max(c.in, Math.round(s[0] * fps)), Math.min(c.out, Math.round(s[1] * fps))].map((f) => starts[i] + f - c.in);
      if (from < to && from < b && to > a) dark.push({ at: from, to, text: `note: ${c.id} is dark at ${fmt(from, fps)}-${fmt(to, fps)} of the timeline` });
    }
  });

  const flash = state.clips.flatMap((c, i) => {
    if (starts[i] >= b || starts[i] + c.out - c.in <= a) return [];
    const [prev, next] = [state.clips[i - 1], state.clips[i + 1]];
    const sec = (f) => fmt(f * speedOf(c), fps);
    return flashes({ ...c, at: starts[i] }, metaOf(c.src), fps, { starts: !isContinuous(prev, c), ends: !isContinuous(c, next) },
      (from, to) => `trim ${c.id} ${from === c.in ? `out=${sec(to)}` : `in=${sec(from)}`}`);
  }).concat(state.overs.filter((o) => o.start < Math.min(b, end) && o.end > a && o.end < Infinity).flatMap((o) =>
    flashes({ id: o.id, at: o.start, in: o.in, out: o.in + Math.min(o.end, end) - o.start }, metaOf(o.src), fps, {}, (from, to) => `setover ${o.id} ${fmt(from, fps)}-${fmt(to, fps)}`)));
  flash.push(...slivers(played, cuts, end));
  const still = cuts.filter((c) => c.fade).flatMap((c) => standing(c.fade, metaOf, fps));
  return { view, played, metaOf, cuts, inside, end, flagged, lacking, warnings, blind: [...blind], flash, still, dark };
}

// Six of a kind are enough, and how many more there are.
const some = (list, what) => [...list.slice(0, 6).map((x) => x.text), ...(list.length > 6 ? [`note: ${list.length - 6} more ${what}`] : [])];

export async function check(p, { when, out, force } = {}) {
  const { view, played: { state }, cuts, inside, end, flagged, lacking, blind, ...found } = await examine(p, { when });
  const { fps, frames, size } = view;
  const warnings = found.warnings.map((x) => x.text);
  const count = (n, one) => `${n || 'no'} ${one}${n === 1 ? '' : 's'}`;
  const faded = cuts.filter((c) => c.fade);
  const { shots, hidden } = shotsOf(state, cuts, inside, end);
  const kinds = [...(faded.length ? [faded.length < cuts.length || cuts.length === 1 ? count(faded.length, 'fade') : 'all fades'] : []), ...(hidden ? [`${hidden} hidden under another picture`] : [])];
  const lines = [`${count(cuts.length, 'cut')}${kinds.length ? ` (${kinds.join(', ')})` : ''}, ${count(warnings.length, 'warning')}`, ...warnings,
    ...blind.map((id) => `note: the sound of "${id}" never gets quiet, so kurgu cannot tell whether a cut in it falls inside a word`),
    ...some(found.flash, 'shots with a flash of another scene'), ...some(found.still, 'pictures that stand still in a fade'), ...some(found.dark, 'dark stretches'), ...untold(p), ...framingNotes(p), ...voiceNotes(p), ...musicNotes(p)];
  if (!shots.length) return { files: [], warnings, lines, count: cuts.length };

  // Suspicious cuts are drawn first when there are more than fit.
  const drawn = [...shots].sort((x, y) => flagged.has(y) - flagged.has(x)).slice(0, PER_PAGE * PAGES).sort((x, y) => x.at - y.at);
  const files = [];
  const full = cutLayout(Math.min(PER_PAGE, drawn.length), size, profile().maxW);
  try {
    for (let i = 0; i < drawn.length; i += PER_PAGE) {
      const page = drawn.slice(i, i + PER_PAGE);
      const at = page.flatMap(momentsOf).map(({ f, mark }) => ({ f: Math.max(0, Math.min(f, frames - 1)), mark }));
      // A last page with few cuts is smaller, its pictures are not larger.
      const grid = { ...full, cols: Math.min(full.cols, page.length * 4), rows: Math.ceil((page.length * 4) / full.cols) };
      const layout = { ...grid, ...gridSize(grid) };
      const cells = (await view.locate(at.map((x) => x.f))).map((x, k) => ({ ...x, label: view.label(at[k].f), mark: at[k].mark }));
      const name = `${view.file}_check${drawn.length > PER_PAGE ? `-${i / PER_PAGE + 1}` : ''}.jpg`;
      const target = out && i ? out.replace(/(\.\w+)$/, `-${i / PER_PAGE + 1}$1`) : out;
      const r = await deliver(p, 'look', name, { out: target, force, types: ['.jpg', '.jpeg', '.png'] }, (tmp) => drawSheet(p, { cells, fps, layout, out: tmp }));
      files.push(r.file);
      const [plain, soft] = [page.some((c) => !c.fade), page.some((c) => c.fade)];
      const legend = [...(plain ? ['2 frames before and 2 after each cut, red line = cut'] : []), ...(soft ? ['before, twice within and after each fade, blue lines = a fade begins and ends'] : [])];
      lines.push(r.file, `${sizeLine(layout.W, layout.H)} | ${legend.join('; ')}`);
    }
  } catch (e) {
    // A clip that lies past the end of its source is among the warnings; they are worth more than the pictures.
    if (!(e instanceof UserError) || !lacking.length) throw e;
    lines.push(`no pictures: ${e.message}`);
    return { files, warnings, lines, count: cuts.length };
  }
  if (shots.length > drawn.length) {
    const rest = shots.filter((c) => !drawn.includes(c));
    lines.push(`${rest.length} more cuts not drawn; e.g. kurgu check ${fmt(rest[0].at, fps)}-${fmt(Math.min(frames, rest.at(-1).at + 1), fps)}`);
  }
  return { files, warnings, lines, layout: full, count: cuts.length };
}

// The four frames shown of a cut, and where a line marks the change.
function momentsOf({ at, fade }) {
  if (!fade) return [at - 2, at - 1, at, at + 1].map((f) => ({ f, mark: f === at ? CUT : null }));
  const [from, of] = [at - fade.before, fade.before + fade.after];
  return [from - 1, from + Math.floor(of / 3), from + Math.floor((2 * of) / 3), from + of].map((f, i) => ({ f, mark: i % 2 ? FADE : null }));
}

// Four frames per cut, one or more cuts side by side so the page stays readable and cheap.
function cutLayout(n, size, maxW) {
  let best;
  for (let side = 1; side <= Math.min(3, n) && !(best?.H <= 1000); side++) {
    const cols = side * 4;
    const cw = Math.min(size.w, 2 * Math.floor((maxW - 4 * (cols + 1)) / cols / 2));
    const grid = { cols, rows: Math.ceil(n / side), cw, ch: 2 * Math.round((cw * size.h) / size.w / 2), bar: labelBar(cw) };
    best = { ...grid, ...gridSize(grid) };
  }
  return best;
}
