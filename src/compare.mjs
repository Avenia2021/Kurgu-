// What is different between two versions of the timeline: every thing that was changed, in words, and the same
// moments as they were and as they are, one above the other.
import { isDeepStrictEqual } from 'node:util';
import { areaSettings, areaWhere } from './area.mjs';
import { fail, UserError } from './errors.mjs';
import { SHAPES } from './geometry.mjs';
import { ensureSource, proxyFile } from './ingest.mjs';
import { deliver, drawCells, profile, sheetLayout, sizeLine } from './look.mjs';
import { speedOf } from './pace.mjs';
import { readLog, stateFrom, stepText, versions } from './project.mjs';
import { captionsOf } from './speech.mjs';
import { clipAt, clipStarts, DEFAULT_CANVAS, duration, inWords, joins } from './timeline.mjs';
import { SOUNDING } from './sounding.mjs';
import { fmt } from './timeparse.mjs';
import { SETTINGS } from './tone.mjs';
import { openView } from './view.mjs';

// So many pairs of pictures, lines about changes, and steps that lay between.
const [PAIRS, ROWS, STEPS] = [8, 40, 6];

const brief = (text, max) => { const s = text.replace(/\s*\n\s*/g, max > 60 ? '; ' : '\\n'); return s.length > max ? `${s.slice(0, max - 3)}...` : s; };

// ---- which versions

function versionOf(p, said, example) {
  const [, digits] = /^v?(\d+)$/.exec(String(said)) ?? fail(`"${said}" is no version; e.g. kurgu compare ${example}`);
  const [v, all] = [Number(digits), versions(p)];
  if (!all.includes(v)) fail(`there is no v${v}; the versions are v${Math.min(...all)} to v${Math.max(...all)}, see: kurgu log`);
  return v;
}

function which(p, from, to) {
  const now = p.version;
  if (Math.max(...versions(p)) === 0) fail('nothing has been edited yet');
  const example = `${Math.max(0, now - 1)} ${Math.max(1, now)}`;
  if (from === undefined) return now ? [now - 1, now] : fail('this is how it was before the first step; say which versions to compare, e.g. kurgu compare 0 1');
  const [a, b] = [from, to ?? now].map((v) => versionOf(p, v, example));
  if (a !== b) return [a, b];
  return to === undefined ? fail(`v${a} is how it is now; compare it with an earlier one: kurgu compare ${Math.max(0, a - 1)}`) : fail(`v${a} and v${b} are the same version`);
}

// The project as it was at a version.
function at(p, v) {
  if (v === p.version) return p;
  const then = { ...p, version: v, sources: { ...p.sources } };
  try { return Object.assign(then, { state: stateFrom(then, JSON.parse(stepText(p, v))) }); } catch (e) { return fail(`v${v} cannot be read any more: ${e.message}`); }
}

// ---- in words

const KEYS = {
  clips: ['speed', 'hear', 'vol', 'lead', 'denoise', 'voice', 'level', ...SOUNDING, 'mute', 'part', 'fit', 'x', 'y', 'zoom', 'path', 'steady', 'flicker', ...SHAPES, ...SETTINGS, 'fade', 'via'],
  overs: ['pos', 'size', 'opacity', 'blend', 'round', 'border', 'shadow', 'in', 'out', 'key', 'part', 'fit', 'x', 'y', 'zoom', 'steady', 'flicker', ...SHAPES, ...SETTINGS, 'vol', 'denoise', 'voice', 'level', ...SOUNDING, 'mute', 'fade'],
  texts: ['pos', 'size', 'color', 'font', 'bold', 'italic', 'outline', 'shadow', 'count', 'bar', 'side', 'fade', 'box', 'in', 'out'],
  music: ['vol', 'denoise', 'voice', 'level', ...SOUNDING, 'mute', 'duck', 'fadein', 'fade'],
  photos: [...SHAPES, ...SETTINGS, 'frame'],
  captions: ['pos', 'size', 'color', 'font', 'bold', 'italic', 'outline', 'shadow', 'lines', 'words', 'word', 'in', 'box'],
};
// Changes of these are heard, or seen only at the edges of a clip.
const UNSEEN = new Set(['speed', 'hear', 'vol', 'lead', 'quiet', 'denoise', 'voice', 'level', ...SOUNDING, 'mute', 'fade', 'via', 'duck', 'fadein']);

const value = (list, k, v) => (v === true ? '' : `${v}${list === 'overs' && (k === 'size' || k === 'opacity') ? '%' : ''}`);
const said = (list, k, v) => (v === true ? k : `${k}=${value(list, k, v)}`);
const areaText = (a) => `area ${areaWhere(a)} ${areaSettings(a)}${a.path ? ' follows' : ''}`.trim();

// How a picture over the clips comes is called "in", as with texts; its frames are another matter.
const wordsOf = (list, x) => ({ ...inWords(x), ...(list === 'overs' ? { in: x.enter } : {}) });
// What was set, changed and taken away, as "+light=20 size=30% -> 60% -blur=5", and whether it can be seen.
function settings(list, ...both) {
  const [was, is] = both.map((x) => wordsOf(list, x));
  const [words, keys] = [[], KEYS[list].filter((k) => !isDeepStrictEqual(was[k], is[k]))];
  for (const k of keys) words.push(was[k] === undefined || was[k] === false ? `+${said(list, k, is[k])}` : is[k] === undefined || is[k] === false ? `-${said(list, k, was[k])}` : `${k}=${value(list, k, was[k])} -> ${value(list, k, is[k])}`);
  const [old, now] = [was, is].map((x) => (x.areas ?? []).map(areaText));
  const areas = [...old.filter((a) => !now.includes(a)).map((a) => `-${a}`), ...now.filter((a) => !old.includes(a)).map((a) => `+${a}`)];
  const [soft, softer] = [was, is].map((x) => (x.quiet ?? []).map((q) => q.db).join(' '));
  if (soft !== softer) words.push(softer ? `+vol ${softer} in parts` : '-vol in parts');
  return { words: [...words, ...areas], seen: areas.length > 0 || keys.some((k) => !UNSEEN.has(k)) };
}

const spanOf = {
  clips: (c, fps) => [c.in * speedOf(c), c.out * speedOf(c)].map((f) => fmt(f, fps)),
  overs: (o, fps) => [o.start, o.end].map((f) => (f === Infinity ? 'end' : fmt(f, fps))),
  texts: (t, fps) => [t.start, t.end].map((f) => fmt(f, fps)),
  music: (m, fps) => [m.in, m.out].map((f) => fmt(f, fps)),
};
const nameOf = (list, x) => (list === 'texts' ? `"${brief(x.text, 40)}" ` : `${x.src} `);
// A thing by itself: what it is, where, and how it was set.
function whole(list, x, fps) {
  const place = list === 'texts' || list === 'overs' ? [x.pos ?? (list === 'overs' ? 'full' : '')] : list === 'music' && x.at ? [`at ${fmt(x.at, fps)}`] : [];
  const own = wordsOf(list, x);
  const set = KEYS[list].filter((k) => k !== 'pos' && k !== 'via' && own[k] !== undefined && own[k] !== false).map((k) => said(list, k, own[k]));
  return [`${nameOf(list, x)}${spanOf[list](x, fps).join('-')}`, ...place, ...set, ...(x.areas ?? []).map(areaText)].filter(Boolean).join(' ');
}

// Whether two times are the same, each counted in the frames of its version. With another frame rate they move to the nearest frame.
const isSame = (a, b, fps, k = 1) => (a === Infinity || b === Infinity ? a === b : Math.abs(a / fps[0] - b / fps[1]) <= (0.5 * k) / fps[1] + 1e-6);

// What happened to one thing that is in both versions.
function between(list, was, is, fps) {
  const words = [];
  let seen = false;
  const [old, now] = [spanOf[list](was, fps[0]), spanOf[list](is, fps[1])];
  const same = (k) => isSame(was[k], is[k], fps);
  if (was.src !== is.src) { words.push(`${was.src} ${old.join('-')} -> ${is.src} ${now.join('-')}`); seen = true; }
  else if (list === 'clips') words.push(...['in', 'out'].flatMap((edge, i) => (old[i] === now[i] || isSame(was[edge] * speedOf(was), is[edge] * speedOf(is), fps, Math.max(1, speedOf(is))) ? [] : [`${edge} ${old[i]} -> ${now[i]}`])));
  else if (list === 'music') words.push(...(same('in') && same('out') ? [] : [`${old.join('-')} -> ${now.join('-')}`]), ...(same('at') ? [] : [`at ${fmt(was.at, fps[0])} -> ${fmt(is.at, fps[1])}`]));
  else if (!same('start') || !same('end')) words.push(`${old.join('-')} -> ${now.join('-')}`);
  if (list === 'overs' && !same('in')) { words.push(`from ${fmt(was.in, fps[0])} -> ${fmt(is.in, fps[1])} of ${is.src}`); seen = true; }
  if (list === 'texts' && was.text !== is.text) { words.push(`"${brief(was.text, 40)}" -> "${brief(is.text, 40)}"`); seen = true; }
  const set = settings(list, was, is);
  if (set.words.length) words.push(set.words.join(' '));
  return { text: words.join(', '), seen: seen || set.seen, moved: !set.words.length && !seen && list !== 'clips' ? shift(list, was, is, fps) : null };
}

// By how many seconds something only moved along when what lies before it got longer or shorter; null if that is not
// all that happened to it.
function shift(list, was, is, fps) {
  const [a, b] = list === 'music' ? ['at', 'at'] : ['start', 'end'];
  if (list === 'music' && !['in', 'out'].every((k) => isSame(was[k], is[k], fps))) return null;
  const by = [a, b].map((k) => (isSame(was[k], is[k], fps) ? 0 : is[k] / fps[1] - was[k] / fps[0]));
  const far = was[b] === Infinity && is[b] === Infinity ? by[0] : by[1];
  return by[0] && Math.abs(by[0] - far) < 0.5 / fps[1] ? by[0] : null;
}

// The clips that stand elsewhere among the others: all but the longest row of them that kept its order.
function movedAmong(before, after) {
  const place = new Map(before.map((id, i) => [id, i]));
  const kept = after.filter((id) => place.has(id));
  const best = [];
  const from = kept.map((id, i) => {
    let to = -1;
    for (let j = 0; j < i; j++) if (place.get(kept[j]) < place.get(id) && (to < 0 || best[j] > best[to])) to = j;
    best.push(to < 0 ? 1 : best[to] + 1);
    return to;
  });
  const stays = new Set();
  for (let i = best.indexOf(Math.max(0, ...best)); i >= 0; i = from[i]) stays.add(kept[i]);
  return kept.filter((id) => !stays.has(id));
}

// Many names of neighbours as the language of kurgu writes them, c2..c40.
function names(ids, order) {
  if (ids.length <= 6) return ids.join(' ');
  const out = [];
  for (let i = 0; i < ids.length;) {
    let j = i;
    while (j + 1 < ids.length && order.indexOf(ids[j + 1]) === order.indexOf(ids[j]) + 1 && order.includes(ids[j])) j++;
    out.push(j - i > 1 ? `${ids[i]}..${ids[j]}` : ids.slice(i, j + 1).join(' '));
    i = j + 1;
  }
  return out.length > 12 ? `${out.slice(0, 12).join(' ')} ... (${ids.length} in all)` : out.join(' ');
}

// ---- in pictures

// Where a moment of one version is in the other: the same moment of the same footage.
function across(from, to, f) {
  const at = clipAt(from, f);
  if (!at) return null;
  const [rate, other] = [from, to].map((s) => (s.canvas ?? DEFAULT_CANVAS).fps);
  const sec = ((at.clip.in + at.offset) * speedOf(at.clip)) / rate;
  const starts = clipStarts(to);
  const find = (ok) => to.clips.flatMap((c, i) => {
    const k = Math.floor((sec * other) / speedOf(c) + 1e-6);
    return ok(c) && k >= c.in && k < c.out ? [starts[i] + k - c.in] : [];
  })[0];
  return find((c) => c.id === at.clip.id) ?? find((c) => c.src === at.clip.src) ?? null;
}

const midst = (a, b) => Math.floor((a + b) / 2);
// The middle of a thing on the timeline of its version, if it is ever seen.
function middleOf(state, list, x) {
  const end = duration(state);
  if (list === 'clips') { const i = state.clips.indexOf(x); return clipStarts(state)[i] + midst(0, x.out - x.in); }
  return x.start < end ? midst(x.start, Math.min(x.end, end)) : null;
}

// The same moment of a clip in both versions, in the middle of what both show of it.
function clipPair([A, B], was, is) {
  const [a, b] = [Math.max(was.in * speedOf(was), is.in * speedOf(is)), Math.min(was.out * speedOf(was), is.out * speedOf(is))];
  if (a >= b || A.canvas.fps !== B.canvas.fps) return [middleOf(A, 'clips', was), middleOf(B, 'clips', is)];
  return [[A, was], [B, is]].map(([s, c]) => clipStarts(s)[s.clips.indexOf(c)] + Math.min(c.out - c.in - 1, Math.max(0, Math.floor(midst(a, b) / speedOf(c) + 1e-6) - c.in)));
}

// Out of groups of places so many that every group has its say, and the large ones more.
function chosen(groups, most) {
  const quota = groups.map(() => 0);
  for (let left = most, before = -1; left > 0 && left !== before;) {
    before = left;
    groups.forEach((g, i) => { if (left && quota[i] < g.length) { quota[i]++; left--; } });
  }
  return groups.flatMap((g, i) => Array.from({ length: quota[i] }, (_, k) => g[Math.floor(((k + 0.5) * g.length) / quota[i])]));
}

async function draw(p, sides, pairs, { w, out, force }) {
  const names = sides.map((s) => `v${s.version}`);
  const found = [];
  for (const [i, side] of sides.entries()) {
    const at = pairs.map((x) => x.at?.[i] ?? null);
    const view = at.some((f) => f !== null) ? await openView(side, 'tl') : null;
    const cells = view ? await view.locate(at.filter((f) => f !== null)) : [];
    const shapes = [];
    for (const [k, x] of pairs.entries()) {
      if (x.photo) {
        const { proxy } = await ensureSource(side, x.photo);
        shapes.push({ file: proxyFile(side, x.photo), label: `${names[i]}  ${x.id}`, aspect: proxy.w / proxy.h });
      } else if (at[k] === null) shapes.push({ label: `not in ${names[i]}` });
      else {
        const { file, frame } = cells.shift();
        shapes.push({ file, at: (frame + 0.25) / view.fps, label: `${names[i]}  ${x.id} ${fmt(at[k], view.fps)}`, aspect: view.size.w / view.size.h });
      }
    }
    found.push(shapes);
  }
  const aspects = found.flat().flatMap((c) => c.aspect ?? []).sort((a, b) => a - b);
  const one = pairs.length === 1;
  const layout = sheetLayout(2 * pairs.length, Math.max(0.5, Math.min(1.8, aspects[aspects.length >> 1])), { maxW: Math.min(w ?? profile().maxW, 2576), storeys: one ? 1 : 2 });
  const cells = [];
  for (let k = 0; k < pairs.length; k += layout.cols) for (const side of found) {
    const row = side.slice(k, k + layout.cols);
    cells.push(...row, ...(one ? [] : Array.from({ length: layout.cols - row.length }, () => ({ label: '' }))));
  }
  const [a, b] = sides.map((s) => s.version);
  const r = await deliver(p, 'look', `tl-v${Math.max(a, b)}_compare-v${Math.min(a, b)}.jpg`, { out, force, types: ['.jpg', '.jpeg', '.png'] }, async (tmp) => {
    await drawCells(p, { cells, layout, out: tmp });
    return { w: layout.W, h: layout.H, layout };
  });
  return { ...r, where: layout.rows === 1 ? `left ${names[0]}, right ${names[1]}` : `above ${names[0]}, below ${names[1]}` };
}

export async function compare(p, { from, to, w, out, force } = {}) {
  const [v0, v1] = which(p, from, to);
  const sides = [at(p, v0), at(p, v1)];
  // What is a source in only one of them is asked for in both.
  const sources = Object.assign({}, ...sides.map((s) => s.sources));
  for (const i of [0, 1]) sides[i] = { ...sides[i], sources };
  const [A, B] = sides.map((s) => s.state);
  const canvas = [A, B].map((s) => s.canvas ?? DEFAULT_CANVAS);
  const fps = canvas.map((c) => c.fps);

  // Everything that is different: { id, text, list, at: where it is seen in both versions }.
  const changes = [];
  const say = (id, text, more = {}) => changes.push({ id, text, ...more });
  for (const list of ['clips', 'overs', 'texts', 'music']) {
    const [was, is] = [A, B].map((s) => new Map(s[list].map((x) => [x.id, x])));
    for (const [id, x] of was) {
      const y = is.get(id);
      const place = list === 'music' ? null : middleOf(A, list, x);
      if (!y) { say(id, `gone: ${whole(list, x, fps[0])}`, { last: true, at: place !== null && [place, list === 'clips' ? null : across(A, B, place)] }); continue; }
      const c = between(list, x, y, fps);
      if (c.moved) { say(id, `${Math.abs(c.moved).toFixed(2)}s ${c.moved < 0 ? 'earlier' : 'later'}`); continue; }
      if (c.text) say(id, c.text, { at: c.seen && (list === 'clips' ? clipPair([A, B], x, y) : [place, middleOf(B, list, y)]) });
      // A transition that keeps its name can have another formula.
      const cuts = list === 'clips' && x.via && x.via === y.via && A.transitions?.[x.via] !== B.transitions?.[x.via] ? [[A, x], [B, y]].map(([s, z]) => joins(s).find((j) => j.right === z)) : [];
      if (cuts.length && cuts.every(Boolean)) say(id, `${x.via} is drawn in another way`, { at: cuts.map((j) => j.at - j.before + midst(0, j.before + j.after)) });
    }
    for (const [id, y] of is) {
      if (was.has(id)) continue;
      const place = list === 'music' ? null : middleOf(B, list, y);
      say(id, `new: ${whole(list, y, fps[1])}`, { last: true, at: place !== null && [list === 'clips' ? null : across(B, A, place), place] });
    }
    if (list !== 'clips') continue;
    const [a, b] = [A, B].map((s) => { const starts = clipStarts(s); return new Map(s.clips.map((c, i) => [c.id, starts[i]])); });
    for (const id of movedAmong([...was.keys()], [...is.keys()])) say(id, `moved: ${fmt(a.get(id), fps[0])} -> ${fmt(b.get(id), fps[1])}`);
  }
  for (const id of new Set([A, B].flatMap((s) => Object.keys(s.photos)))) {
    const { words } = settings('photos', A.photos[id] ?? {}, B.photos[id] ?? {});
    if (!words.length) continue;
    // Where it is seen in the video, or by itself.
    const used = [A, B].map((s) => { const c = s.clips.find((x) => x.src === id); const o = s.overs.find((x) => x.src === id); return c ? middleOf(s, 'clips', c) : o ? middleOf(s, 'overs', o) : null; });
    say(`photo ${id}`, words.join(' '), { name: id, ...(used.includes(null) ? { photo: id } : { at: used }) });
  }
  // What is changed everywhere is shown at a few moments.
  const spread = (moments) => moments.map((f) => ({ id: '', at: [across(B, A, f), f] })).filter((x) => x.at[0] !== null);
  const evenly = (n, count) => Array.from({ length: Math.min(n, count) }, (_, i) => Math.floor(((i + 0.5) * n) / Math.min(n, count)));
  if (!isDeepStrictEqual(A.captions, B.captions)) {
    const { words } = A.captions && B.captions ? settings('captions', A.captions, B.captions) : { words: [`${B.captions ? 'new' : 'gone'}: at the ${(B.captions ?? A.captions).pos ?? 'bottom'}`] };
    let shown = [];
    try { const all = captionsOf(sides[B.captions ? 1 : 0]); shown = evenly(all.length, 3).map((i) => Math.floor((all[i].start + all[i].end) / 2)); } catch { /* the words are not there any more */ }
    say('captions', words.join(' '), { places: B.captions ? spread(shown) : shown.map((f) => ({ id: '', at: [f, across(A, B, f)] })).filter((x) => x.at[1] !== null) });
  }
  const [saidA, saidB] = [A, B].map((s) => new Map(s.said ?? []));
  for (const heard of new Set([...saidA.keys(), ...saidB.keys()])) {
    if (saidA.get(heard) !== saidB.get(heard)) say('say', `"${heard}" is written ${saidB.has(heard) ? (saidB.get(heard) ? `"${saidB.get(heard)}"` : 'nowhere') : 'as it was heard'}`, {});
  }
  const [notesA, notesB] = [A, B].map((s) => new Map((s.notes ?? []).map((n) => [n.id, n])));
  for (const [id, n] of notesA) if (!notesB.has(id)) say(id, `gone: note "${brief(n.text, 60)}"`);
  for (const [id, n] of notesB) if (!notesA.has(id)) say(id, `new: note at ${fmt(n.start, fps[1])} "${brief(n.text, 60)}"`);
  for (const side of ['start', 'end']) {
    const [was, is] = [A, B].map((s) => s.ends[side] && `${s.ends[side].fade.toFixed(2)}${s.ends[side].via ? ` ${side === 'start' ? 'from' : 'to'} ${s.ends[side].via}` : ''}`);
    if (was !== is) say(`fade ${side}`, was && is ? `${was} -> ${is}` : is ? `new: ${is}` : `gone: ${was}`);
  }
  const resized = A.canvas && B.canvas && !isDeepStrictEqual({ ...A.canvas, fps: 0 }, { ...B.canvas, fps: 0 });

  // The first line, and what was asked for in between.
  const both = (a, b) => (a === b ? a : `${a} -> ${b}`);
  const long = both(...[A, B].map((s, i) => `${fmt(duration(s), fps[i])}s`));
  const count = B.clips.length;
  const shape = (c, o) => `${c.w}x${c.h}${c.fps === o.fps ? '' : `@${c.fps}`}${c.fit === o.fit ? '' : ` ${c.fit}`}`;
  const lines = [[`v${v0} -> v${v1}`, long, `${both(String(A.clips.length), String(count))} clip${count === 1 ? '' : 's'}`, ...(A.canvas && B.canvas && !isDeepStrictEqual(A.canvas, B.canvas) ? [both(shape(...canvas), shape(canvas[1], canvas[0]))] : [])].join(' | ')];
  const steps = v0 < v1 ? readLog(p).filter((l) => l.v > v0 && l.v <= v1) : [];
  if (steps.length > STEPS) lines.push(`... ${steps.length - STEPS} earlier steps: kurgu log`);
  lines.push(...steps.slice(-STEPS).map((l) => `v${l.v} did: ${brief(l.ops, 160)}`));

  const groups = [...Map.groupBy(changes, (c) => c.text).values()];
  const order = B.clips.map((c) => c.id);
  lines.push(...groups.slice(0, ROWS).map((g) => `${names(g.map((c) => c.id), order)}  ${g[0].text}`));
  if (groups.length > ROWS) lines.push(`... ${groups.length - ROWS} more changes`);
  if (!groups.length && isDeepStrictEqual(...canvas)) lines.push('nothing is different');

  // What was changed comes before what is new or gone.
  const places = groups.map((g) => ({ last: g[0].last, list: g.flatMap((c) => c.places ?? (c.at || c.photo ? [{ id: c.name ?? c.id, at: c.at, photo: c.photo }] : [])) }));
  if (resized) places.unshift({ list: spread(evenly(duration(B), 4)) });
  const wanted = [...places.filter((g) => !g.last), ...places.filter((g) => g.last)].map((g) => g.list.filter((x) => x.photo || x.at.some((f) => f !== null))).filter((l) => l.length);
  const total = wanted.reduce((n, l) => n + l.length, 0);
  const pairs = chosen(wanted, PAIRS);
  if (!pairs.length) return { lines: [...lines, 'no picture: nothing looks different; for the edges of clips: kurgu check'] };
  try {
    const { where, ...r } = await draw(p, sides, pairs, { w, out, force });
    const shown = [...new Set(pairs.map((x) => x.id).filter(Boolean))].join(' ');
    return { ...r, lines: [...lines, r.file, `${sizeLine(r.w, r.h)} | ${where}${shown && `: ${shown}`}${total > pairs.length ? `; ${pairs.length} of the ${total} places` : ''}`] };
  } catch (e) {
    // The words are worth something without the pictures.
    if (!(e instanceof UserError) || out) throw e;
    return { lines: [...lines, `no picture: ${e.message}`] };
  }
}
