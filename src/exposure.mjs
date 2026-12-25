// How light and how colourful clips, photos and files are, in numbers, as they are seen with their settings. What
// that means, what would help, and where two neighbours on the timeline do not go together.
import { fail } from './errors.mjs';
import { measures } from './format.mjs';
import { nameAll } from './framing.mjs';
import { tableOf } from './grading.mjs';
import { ensureSource } from './ingest.mjs';
import { MOMENT, sampled } from './measure.mjs';
import { covers as hides } from './over.mjs';
import { toEye } from './palette.mjs';
import { asShown, clipStarts, duration, findAll, isContinuous, leaning, melting, settings } from './timeline.mjs';
import { balance, EFFECTS, grade, lit, luma, match, PLAIN, SETTINGS, toneOf } from './tone.mjs';

const [ROWS, JUMPS] = [40, 8];
// Two clips that differ by more than this catch the eye at the cut: in light, and in the units of warmth and tint.
const [LIGHT, WARM, TINT] = [15, 25, 25];
const COLUMNS = ['light', 'black', 'burnt', 'contrast', 'colour', 'warm', 'tint'];

const itemOf = (state) => (c) => ({ id: c.id, src: c.src, clip: c.id[0] === 'c', on: c, parts: asShown(state, [c]), tone: toneOf(c), op: 'color' });

// What is meant, each with the clips that are measured for it.
function itemsOf(p, names = []) {
  const { state, sources } = p;
  const seen = Object.keys(sources).filter((id) => sources[id].kind !== 'audio');
  const all = !names.length || names.includes('all');
  // What fills the frame over the clips is seen as they are.
  const whole = state.clips.length ? [...state.clips, ...state.overs.filter((o) => !o.pos)].map((c) => c.id) : seen;
  const ids = [...new Set([...(all ? whole : []), ...names.filter((n) => n !== 'all')])];
  if (!ids.length) fail(Object.keys(sources).length ? 'nothing here has a picture' : 'nothing here yet; start with: kurgu ingest <video or photo>');
  const items = ids.flatMap((id) => {
    if (/^[co]\d+((\.{2,3}|-)[co]\d+)?$/.test(id) && !Object.hasOwn(sources, id)) return findAll(state, [id]).map(itemOf(state));
    if (!Object.hasOwn(sources, id)) fail(`no clip or file "${id}" (clips: ${state.clips.length > 6 ? `${state.clips[0].id} .. ${state.clips.at(-1).id}` : state.clips.map((c) => c.id).join(' ') || 'none'}; files: ${Object.keys(sources).join(', ') || 'none'})`);
    if (sources[id].kind === 'audio') fail(`"${id}" has no picture`);
    if (sources[id].kind === 'image') { const c = { ...state.photos[id], id, src: id, in: 0, out: 1 }; return [{ id, src: id, parts: [c], tone: toneOf(c), op: 'photo' }]; }
    return [{ id, src: id, parts: null }];
  });
  return [...new Map(items.map((x) => [x.id, x])).values()];
}

// Where one picture takes the place of another at once, with the frame of each that is seen last and first. What
// fills the frame hides the clips under it, and where one thing melts into the next nothing jumps.
function meetings({ state }, metas) {
  if (!state.clips.length) return [];
  const [starts, end] = [clipStarts(state), duration(state)];
  const covers = state.overs.filter((o) => hides(o) && !metas.get(o.src)?.clear);
  const soft = melting(state, covers);
  const seen = (f) => {
    const over = covers.findLast((o) => o.start <= f && f < o.end);
    const i = starts.findLastIndex((s) => s <= f);
    return over ? { on: over, k: f - over.start } : { on: state.clips[i], k: f - starts[i] };
  };
  const edges = new Set([...starts, ...covers.flatMap((o) => [o.start, o.end])].filter((f) => f > 0 && f < end && !soft.has(f)));
  return [...edges].sort((a, b) => a - b).map((at) => ({ at, ends: [seen(at - 1), seen(at)] })).filter(({ ends: [a, b] }) => a.on !== b.on && !isContinuous(a.on, b.on));
}

const middle = (list) => (list.length ? list.reduce((n, v) => n + v, 0) / list.length : 0);
// So many percent of the pixels, or of what there is of something.
const percent = (n, of) => (100 * n) / Math.max(1, of);

// What a list of pixels comes to. How warm it is and how pink is told in the units of the settings that would undo it.
function facts(pixels) {
  const y = pixels.map(luma).sort((a, b) => a - b);
  const at = (q) => y[Math.round(q * (y.length - 1))];
  const [r, g, b] = [0, 1, 2].map((i) => middle(pixels.map((c) => c[i])) + 0.005);
  return {
    light: 100 * middle(y), black: percent(y.filter((v) => v < 0.03).length, y.length), burnt: percent(pixels.filter((c) => Math.min(...c) > 0.97).length, y.length),
    contrast: 100 * (at(0.99) - at(0.01)), colour: 500 * middle(pixels.map((c) => { const [, u, v] = toEye(c); return Math.hypot(u, v); })),
    warm: 200 * Math.log2(r / b), tint: 400 * Math.log2(Math.sqrt(r * b) / g),
  };
}

// Whoever has set light or colour of a clip already has decided how it is to be, or has got as far as one can.
const COLOURS = SETTINGS.filter((k) => !EFFECTS.includes(k));
export const untouched = (tone) => !COLOURS.some((k) => tone?.[k]);
const plain = (tone) => Object.fromEntries(PLAIN.filter((k) => tone?.[k]).map((k) => [k, tone[k]]));

// What stands out in a picture, and the operation that helps, if nobody has set its colours yet: the one auto would do.
// All of one recording gets the same, and hears of it once.
function verdict({ id, op, tone, light, burnt, lacks, cast, clear }, take) {
  if (light < 3) return 'black';
  // A sign or a sticker is neither dark nor flat.
  if (clear) return 'measured without its see-through parts';
  const words = [
    lacks.light > 0 && 'dark', lacks.light < 0 && 'too bright', lacks.shadows && 'dark parts', lacks.contrast && 'flat', lacks.vibrance && 'pale', burnt >= 10 && 'burnt out',
  ].filter(Boolean).join(', ');
  const tell = (key, set) => {
    if (!take || !untouched(tone) || !set || !Object.keys(set).length || take.told.has(key)) return '';
    take.told.add(key);
    return `${op} ${take.names} ${settings(set)}`;
  };
  const other = take?.set && untouched(tone) && (Object.keys(lacks).length || cast) ? `${op} ${id} same=${take.set}` : '';
  // Together the clips of a recording may lack something else than this one.
  const helps = Object.entries(take?.lacks ?? {}).some(([k, v]) => v * (lacks[k] ?? 0) > 0);
  const [help, back] = other ? ['', ''] : [words && helps ? tell('light', take.lacks) : '', cast && tell('cast', take?.cast)];
  return [
    words && `${words}${help && `: ${help}`}`,
    cast && `leans to ${leaning(cast)}${back && `; if that is not meant: ${back}`}`,
    other && `the rest of this recording has its colours: ${other}`,
  ].filter(Boolean).join('; ');
}

// How the second of two pictures differs from the first.
function jump(a, b) {
  const [light, warm, tint] = ['light', 'warm', 'tint'].map((k) => b[k] - a[k]);
  return [
    Math.abs(light) >= LIGHT && `${Math.round(Math.abs(light))} ${light > 0 ? 'lighter' : 'darker'}`,
    Math.abs(warm) >= WARM && `${Math.round(Math.abs(warm))} ${warm > 0 ? 'warmer' : 'cooler'}`,
    Math.abs(tint) >= TINT && `${Math.round(Math.abs(tint))} ${tint > 0 ? 'pinker' : 'greener'}`,
  ].filter(Boolean).join(', ');
}
// How much is wrong with a clip by itself.
const wrong = ({ lacks, cast = {}, burnt }) => [...Object.values(lacks), ...Object.values(cast)].reduce((n, v) => n + Math.abs(v), burnt >= 10 ? burnt : 0);

// What takes a jump away: the worse of the two is to look like the other. Inside one recording like= gives both the same
// settings, which they have already; there it takes settings of its own.
function remedy(ends, takes) {
  const [a, b] = ends;
  const [worse, better] = wrong(a.x) > wrong(b.x) ? [a, b] : [b, a];
  const { id, src, tone } = worse.x;
  const take = takes.get(src);
  if (src === better.x.src && settings(plain(tone)) === settings(plain(better.x.tone))) {
    const set = match(worse.own, better.own.map(grade(plain(better.x.tone))));
    const whole = { ...Object.fromEntries(Object.keys(plain(tone)).map((k) => [k, 0])), ...set };
    return Object.keys(set).length && settings(set) !== settings(plain(tone)) ? { key: id, op: `color ${id} ${settings(whole)}` } : null;
  }
  if (!untouched(tone)) return null;
  return { key: src, op: src === better.x.src || !take.set ? `color ${src === better.x.src ? `${id} same` : `${take.names} like`}=${better.x.id}` : `color ${id} same=${take.set}` };
}

// What is meant, item by item with what is measured and said about each, all of them or as many as are shown at once, and
// where two that meet do not go together: { at, names, much, op }, with an operation that mends it if there is one. That
// takes a while to find and is told once for each clip or recording, so it is only looked for when somebody asks.
export async function lightsOf(p, { names, all = false } = {}) {
  const { state } = p;
  const items = itemsOf(p, names);
  const shown = all ? items : items.slice(0, ROWS);
  const metas = new Map();
  const known = async (ids) => { for (const id of ids) if (!metas.has(id)) metas.set(id, await ensureSource(p, id)); };
  await known(state.overs.filter((o) => !o.pos).map((o) => o.src));
  // The last one that is shown is compared with the next one, too.
  const byId = new Map(items.map((x) => [x.id, x]));
  const meets = meetings(p, metas).map(({ at, ends }) => ({ at, ends: ends.map(({ on, k }) => ({ x: byId.get(on.id), k })) })).filter(({ ends }) => ends.every(({ x }) => x) && ends.some(({ x }) => shown.includes(x)));
  const edges = meets.flatMap(({ ends }) => ends);
  const used = [...new Set([...shown, ...edges.map(({ x }) => x)])];
  await known(new Set(used.map((x) => x.src)));

  const endsOf = Map.groupBy(edges, (e) => e.x);
  const views = await sampled(p, used.map((x) => {
    // A whole file is seen at six moments, a clip at three, and where it meets another one.
    const half = x.parts ? 0 : metas.get(x.id).frames / 2;
    const clips = x.parts ?? [[0, half], [half, 2 * half]].map(([a, b]) => ({ id: x.id, src: x.id, in: a, out: b }));
    return { clips, fps: x.parts ? state.canvas?.fps : undefined, also: (endsOf.get(x) ?? []).map((e) => e.k) };
  }));
  used.forEach((x, n) => {
    const [seen, ends] = [views[n], endsOf.get(x) ?? []];
    const colour = x.tone ? grade(x.tone, (name) => tableOf(p, name)) : (c) => c;
    const own = seen.slice(0, seen.length - ends.length * MOMENT);
    x.clear = !!metas.get(x.src).clear && lit(own).length > 0;
    x.own = x.clear ? lit(own) : own;
    const pixels = x.own.map(colour);
    const { tone: lacks, cast } = balance(pixels);
    Object.assign(x, facts(pixels), { lacks, cast });
    ends.forEach((e, i) => { e.own = seen.slice(own.length + i * MOMENT, own.length + (i + 1) * MOMENT); e.facts = facts(e.own.map(colour)); });
  });

  // What comes from one recording, with what auto would do to it.
  const takes = new Map();
  const uses = Map.groupBy([...state.clips, ...state.overs], (c) => c.src);
  const recordings = [...new Set(used.filter((x) => x.op === 'color' && untouched(x.tone)).map((x) => x.src))].map((src) => {
    const same = uses.get(src);
    const set = same.find((c) => !untouched(toneOf(c)))?.id;
    return { src, same, set, own: set || same.length > 1 ? null : used.find((x) => x.on === same[0]).own };
  });
  const several = recordings.filter((x) => !x.set && !x.own);
  const pixels = await sampled(p, several.map((x) => ({ clips: asShown(state, x.same), fps: state.canvas.fps })));
  several.forEach((x, i) => { x.own = pixels[i]; });
  for (const { src, same, set, own } of recordings) {
    const { tone: lacks, cast } = set ? {} : balance(own);
    const clips = same.filter((c) => c.id[0] === 'c').map((c) => state.clips.indexOf(c));
    takes.set(src, { set, lacks, cast, told: new Set(), names: [nameAll(state.clips, clips), ...same.filter((c) => c.id[0] === 'o').map((c) => c.id)].filter(Boolean).join(' ') });
  }
  for (const x of used.filter((y) => y.op === 'photo')) takes.set(x, { lacks: x.lacks, cast: x.cast, told: new Set(), names: x.id });

  for (const x of shown) x.about = verdict(x, takes.get(x.op === 'photo' ? x : x.op && x.src));
  const told = new Set();
  const helpFor = (ends) => {
    const help = remedy(ends, takes);
    if (!help || told.has(help.key)) return '';
    told.add(help.key);
    return help.op;
  };
  const jumps = meets.flatMap(({ at, ends }) => {
    const much = jump(...ends.map((e) => e.facts));
    let op;
    return much ? [{ at, names: ends.map((e) => e.x.id), much, get op() { return op ??= helpFor(ends); } }] : [];
  });
  return { items, shown, jumps };
}

export async function exposure(p, { names } = {}) {
  const { items, shown, jumps } = await lightsOf(p, { names });
  const plus = (v) => { const n = Math.round(v); return n > 0 ? `+${n}` : String(n); };
  const table = measures([shown.every((x) => x.clip) ? 'clip' : shown.some((x) => x.on) ? 'name' : 'source', ...COLUMNS], shown.map((x) => ({
    text: [x.id, ...['light', 'black', 'burnt', 'contrast', 'colour'].map((k) => `${Math.round(x[k])}${k === 'black' || k === 'burnt' ? '%' : ''}`), plus(x.warm), plus(x.tint)],
    about: x.about,
  })));
  const lines = [table.head, ...table.lines];
  lines.push(...jumps.slice(0, JUMPS).map((j) => `${j.names.join(' -> ')}: ${j.much}${j.op && `; if it is the same scene: ${j.op}`}`));
  if (jumps.length > JUMPS) lines.push(`... ${jumps.length - JUMPS} more cuts like that`);
  const rest = items.slice(shown.length);
  if (rest.length) {
    const run = rest.every((x) => x.clip) && rest.length > 1;
    lines.push(`  ... ${rest.length} more${!run && rest.length > ROWS ? `, the next ${ROWS} of them` : ''}: kurgu measure ${run ? `${rest[0].id}..${rest.at(-1).id}` : rest.slice(0, ROWS).map((x) => x.id).join(' ')}`);
  }
  return { lines };
}
