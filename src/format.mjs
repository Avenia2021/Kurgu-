// Short lines of text for agents. Only plain ASCII marks: some shells garble anything else.
import { areaSettings, areaWhere } from './area.mjs';
import { RATE } from './audio.mjs';
import { beatsUnder, hasBeat, strong as strongOnes, tempoText } from './beat.mjs';
import { developedSize, SHAPES } from './geometry.mjs';
import { fitOf } from './over.mjs';
import { lasts, speedOf } from './pace.mjs';
import { filmed } from './project.mjs';
import { captionsOf } from './speech.mjs';
import { markText } from './marks.mjs';
import { clipStarts, DEFAULT_CANVAS, duration, inWords, isContinuous, rims, toJson } from './timeline.mjs';
import { fmt, toSec } from './timeparse.mjs';
import { SOUNDING } from './sounding.mjs';
import { SETTINGS } from './tone.mjs';

const MANY = 40;
const brief = (text, max = 60) => { const s = text.replace(/\n/g, '\\n'); return s.length > max ? `${s.slice(0, max - 3)}...` : s; };

function table(rows) {
  const width = rows.reduce((w, r) => r.map((c, i) => Math.max(w[i] ?? 0, c.length)), []);
  return rows.map((r) => r.map((c, i) => c.padEnd(width[i])).join('  ').trimEnd());
}
// One of numbers, which stand to the right under their names, with what is said about each row behind them.
export function measures(head, rows) {
  const wide = head.map((h, i) => Math.max(h.length, ...rows.map((r) => r.text[i].length)));
  const line = (c, about = '') => ` ${[...c.map((v, i) => v.padStart(wide[i])), about].join('  ').trimEnd()}`;
  return { head: line(head), lines: rows.map((r) => line(r.text, r.about)) };
}

const listed = (o, keys) => keys.filter((k) => o[k] !== undefined).map((k) => `${k}=${o[k]}`).join(' ');

// Which rows to print of a long timeline: the changed ones with their neighbours, or a sample of
// those when everything changed.
function visible(clips, touched) {
  const near = new Set();
  clips.forEach((c, i) => { if (touched.has(c.id)) for (const k of [i - 1, i, i + 1]) if (clips[k]) near.add(k); });
  const rows = [...near].sort((a, b) => a - b);
  return rows.length <= MANY ? rows : [...rows.slice(0, 30), ...rows.slice(-5)];
}

function fades(state, fps) {
  if (!state.canvas) return '';
  const said = Object.entries(rims(state)).map(([side, { n, via }]) => `${side === 'start' ? 'in' : 'out'} ${fmt(n, fps)}${via === 'black' ? '' : ` ${side === 'start' ? 'from' : 'to'} ${via}`}`);
  return said.length ? ` | fades ${said.join(', ')}` : '';
}

// Why the fade a clip asks for is not there.
function unseen({ clips }, i) {
  const [before, c] = [clips[i - 1], clips[i]];
  if (!c.fade) return '';
  if (!before) return `(not seen: the first clip; fade start ${c.fade} does that)`;
  return isContinuous(before, c) ? `(not seen: ${before.id} runs on into it)` : '';
}

export function formatShow(p, { from = 0, to = Infinity, touched = null, sources = false } = {}) {
  const { state } = p;
  const { w, h, fps, fit } = state.canvas ?? DEFAULT_CANVAS;
  const total = duration(state);
  const starts = clipStarts(state);
  const span = (a, b) => `${fmt(a, fps)}-${fmt(b, fps)}`;
  const shown = (a, b) => a < to && b > from;
  const past = ({ src, in: from, out, speed = 1 }) => {
    const end = lasts(Math.round((p.sources[src]?.dur ?? Infinity) * fps), speed);
    return from >= end ? `(past the end of ${src})` : out > end + 1 ? `(runs past the end of ${src})` : '';
  };

  const lines = [`${p.name} | v${p.version} | ${fmt(total, fps)}s | ${state.clips.length} clip${state.clips.length === 1 ? '' : 's'} | ${w}x${h}@${fps} ${fit}${fades(state, fps)}`];
  const rows = state.clips.map((c, i) => [c.id, span(starts[i], starts[i] + c.out - c.in), `${c.src} ${span(c.in * speedOf(c), c.out * speedOf(c))}`,
    [listed({ ...inWords(c), fit: c.fit === fitOf({ part: c.part }, { fit }) ? undefined : c.fit }, ['speed', 'hear', 'vol', 'lead', 'denoise', 'voice', 'level', ...SOUNDING, 'part', 'fit', 'x', 'y', 'zoom', 'path', 'steady', 'flicker', ...SHAPES, ...SETTINGS, 'fade']), c.fade && c.via ? c.via : '', unseen(state, i), c.mute ? 'muted' : '', past(c)].filter(Boolean).join(' ')]);
  const picked = touched && rows.length > MANY ? visible(state.clips, touched)
    : rows.map((_, i) => i).filter((i) => shown(starts[i], starts[i] + state.clips[i].out - state.clips[i].in));
  const drawn = table(picked.map((i) => rows[i]));
  let next = from === 0 && to === Infinity ? 0 : picked[0] ?? 0;
  picked.forEach((i, k) => {
    if (i > next) lines.push(`    ... ${i - next} more clips`);
    lines.push(drawn[k]);
    next = i + 1;
  });
  if (to === Infinity && next < rows.length) lines.push(`    ... ${rows.length - next} more clips; kurgu show 0-30 prints a part`);
  lines.push(...areasOf(picked.map((i) => [state.clips[i].id, state.clips[i]])));

  const overs = state.overs.filter((o) => shown(o.start, o.end));
  lines.push(...table(overs.map((o) => [o.id, `${fmt(o.start, fps)}-${o.end === Infinity ? 'end' : fmt(o.end, fps)}`, p.sources[o.src]?.kind === 'image' ? o.src : `${o.src} ${span(o.in, o.in + o.end - o.start)}`,
    [o.pos, listed({ ...inWords(o), in: o.enter, size: o.size && `${o.size}%`, opacity: o.opacity && `${o.opacity}%` }, ['size', 'opacity', 'blend', 'round', 'border', 'shadow', 'key', 'part', 'fit', 'x', 'y', 'zoom', 'steady', 'flicker', ...SHAPES, ...SETTINGS, 'vol', 'denoise', 'voice', 'level', ...SOUNDING, 'fade', 'in', 'out']), o.mute ? 'muted' : '', o.start >= total && total ? '(never shows: past the end)' : ''].filter(Boolean).join(' ')])));
  lines.push(...areasOf(overs.map((o) => [o.id, o])));
  const texts = state.texts.filter((t) => shown(t.start, t.end));
  lines.push(...table(texts.map((t) => [t.id, span(t.start, t.end), `"${brief(t.text)}"`,
    [t.pos, listed(inWords(t), ['size', 'color', 'font', 'bold', 'italic', 'outline', 'shadow', 'count', 'bar', 'side', 'fade', 'in', 'out']), boxText(t.box), t.start >= total && total ? '(never shows: past the end)' : ''].filter(Boolean).join(' ')])));
  if (state.bleeps) lines.push(`bleep     ${state.bleeps.map((x) => `'${x}'`).join(', ')}`);
  if (state.captions) lines.push(`captions  ${captioned(p)}`);
  if (state.said) lines.push(`say       ${state.said.map(([heard, is]) => `"${heard}" is "${is}"`).join(', ')}`);
  const music = state.music.filter((m) => shown(m.at, m.at + m.out - m.in));
  lines.push(...table(music.map((m) => {
    const heard = Math.max(0, Math.min(m.out - m.in, total ? total - m.at : Infinity));
    const small = m.hit !== undefined; // of a small sound only counts when it is loudest
    return [m.id, small ? fmt(m.at + m.hit, fps) : span(m.at, m.at + heard), small ? `${m.src} (small sound)` : `${m.src} ${span(m.in, m.in + heard)}`, [listed(m, ['vol', 'denoise', 'voice', 'level', ...SOUNDING, 'duck', 'fadein', 'fade']), m.rest ? `the rest of ${m.rest}` : '', m.mute ? 'muted' : '', heard ? '' : '(never plays: past the end)'].filter(Boolean).join(' ')];
  })));
  lines.push(...(state.notes ?? []).filter((n) => shown(n.start, n.end)).map((n) => `${n.id}  ${fmt(n.start, fps)}  note "${brief(n.text, 500)}"`));
  lines.push(...table(Object.entries(state.photos ?? {}).map(([id, set]) => {
    const { w, h } = developedSize(p.sources[id], set);
    return [`photo ${id}`, w ? `${w}x${h}` : '', listed(set, [...SHAPES, ...SETTINGS, 'frame'])];
  })));
  for (const x of [...overs, ...music]) if (x.quiet) lines.push(`${x.id} vol ${x.quiet.map((q) => `${q.db} at ${span(q.start, q.end)}`).join(', ')}`);
  lines.push(...areasOf(Object.entries(state.photos ?? {})));
  for (const [name, formula] of Object.entries(state.transitions ?? {})) lines.push(`transition ${name}  '${formula}'`);
  if (!state.clips.length) lines.push(`the timeline is empty; e.g. kurgu do "add ${Object.keys(p.sources)[0] ?? '<source>'} 0-5"`);
  if (sources && Object.keys(p.sources).length) lines.push(`sources: ${filmed(p).map((id) => [id, p.sources[id]]).map(([id, s]) => `${id} ${s.dur.toFixed(2)}s ${shape(s)}`).join(', ')}`);
  return lines;
}

const boxText = (box) => (typeof box === 'string' ? `box=${box}` : box ? 'box' : '');
const areasOf = (items) => table(items.flatMap(([id, { areas = [] }]) => areas.map((a, i) => [`${id}#${i + 1}`, areaWhere(a), `${areaSettings(a)}${a.path ? ' follows' : ''}`])));

// Captions are made of what is said, so they have no rows of their own.
function captioned(p) {
  const { pos = 'bottom', ...look } = p.state.captions;
  let count;
  try { count = captionsOf(p).length || 'none'; } catch (e) { count = `(${e.message})`; }
  const style = listed(inWords(look), ['size', 'color', 'font', 'bold', 'italic', 'outline', 'shadow', 'lines', 'words', 'word', 'in']);
  return `${count} at the ${pos}${style ? `, ${style}` : ''}${look.box ? `, ${boxText(look.box)}` : ''}`;
}

export function showJson(p) {
  const { fps } = p.state.canvas ?? DEFAULT_CANVAS;
  const starts = clipStarts(p.state);
  const { canvas, clips, overs, texts, captions, said, bleeps, music, photos, notes } = toJson(p.state);
  return JSON.stringify({
    name: p.name, version: p.version, duration: toSec(duration(p.state), fps), canvas,
    clips: clips.map(({ asked, ...c }, i) => ({ ...c, start: toSec(starts[i], fps), end: toSec(starts[i] + p.state.clips[i].out - p.state.clips[i].in, fps) })),
    overs, texts, ...(captions ? { captions } : {}), ...(said ? { said } : {}), ...(bleeps ? { bleeps } : {}), music, ...(notes ? { notes } : {}), ...(photos ? { photos } : {}), sources: p.sources,
  });
}

// The clips that differ between two states.
export function changed(before, after) {
  const was = new Map(before.clips.map((c) => [c.id, JSON.stringify(c)]));
  return new Set(after.clips.filter((c) => was.get(c.id) !== JSON.stringify(c)).map((c) => c.id));
}

// ---- sources

const shape = (s) => (s.kind === 'audio' ? 'sound only' : `${s.w}x${s.h}${s.kind === 'image' ? ' still' : `@${s.fps}`}`);

export const formatSources = (p) => table(Object.entries(p.sources).map(([id, s]) => [
  id, `${s.dur.toFixed(2)}s`, shape(s), s.kind === 'audio' ? '' : s.audio ? 'sound' : 'no sound', s.made ? `${madeFrom(s.made)}, made by kurgu` : s.path,
]));
const percents = (v) => v.map((x) => `${x}%`).join(',');
const madeFrom = ({ of, how, from, to, at, lead, tail, speeds, ...made }) => (how === 'sound' ? 'a small sound' : how === 'card' ? `plain ${made.colour}${to ? ` to ${to}` : ''}` : how === 'mark' ? `${markText(made)} ${from ? `from ${percents(from)} to ${percents(to)}` : `around ${percents(at)}, ${percents(made.size)} large`}` : how === 'still' ? `${of} at ${at.toFixed(2)}`
  : how === 'back' ? `${of} ${from.toFixed(2)}-${to.toFixed(2)} backwards` : `${of} ${(from - lead).toFixed(2)}-${(to + tail).toFixed(2)} at ${speeds.map((v) => `${v}x`).join(', ')}${made.smooth ? ', smooth' : ''}`);

const total = (spans) => spans.reduce((n, [a, b]) => n + b - a, 0).toFixed(2);
// The first of many, and how to get the rest.
const some = (items, show, { all = false, how = '' } = {}) => (all || items.length <= 14 ? items.map(show).join(' ')
  : `${items.slice(0, 14).map(show).join(' ')} ... ${items.length - 14} more${how ? ` (${how} lists all)` : ''}`);
const loudness = ({ peak, speech, floor, thr }) => `peak ${peak} dB, loud parts ${speech} dB, quiet parts ${floor} dB, counted as silent below ${thr} dB`;
// Sound without a picture is cut off where the picture ends.
const surplus = ({ kind, audio, dur }) => {
  const more = kind === 'video' && audio ? audio.samples / RATE - dur : 0;
  return more < 0.5 ? [] : [`note: its sound goes on for ${more.toFixed(2)}s after the picture; that part cannot be used unless you save the sound as a file of its own`];
};
const darkness = (dark, how) => `dark: ${some(dark, ([a, b]) => `${a.toFixed(2)}-${b.toFixed(2)}`, how)}`;
const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

// What was found on a page of the internet; its words are cut short and stand in quotes.
const SHOWN = 30;
export function formatPage({ title, things, more, url }) {
  const wide = Math.max(8, ...things.slice(0, SHOWN).map((t) => t.at.length < 90 ? t.at.length : 0));
  const lines = [`page: ${title || url}`, ...things.slice(0, SHOWN).map((t) => `${t.what.padEnd(8)} ${t.name ? `${t.at.padEnd(wide)}  "${t.name.replace(/"/g, "'")}"` : t.at}`)];
  if (things.length > SHOWN) lines.push(`and ${things.length - SHOWN} more pictures`);
  if (!things.length) lines.push('nothing on it can be taken; pages that are drawn by a program show nothing here, so look for the file elsewhere');
  if (more.length) lines.push(`pages that may have more: ${more.join('  ')}`);
  if (things.length) lines.push('take one with: kurgu get <address> --as <name>');
  return lines;
}

export function formatIngest({ id, meta, reused, ms }, source) {
  const { probe, audio, silences, scenes, dark, proxy } = meta;
  const lines = [[id, `${meta.dur.toFixed(2)}s`, shape(source), [probe.vcodec, probe.acodec].filter(Boolean).join('+'),
    reused ? 'nothing changed' : `read in ${(ms / 1000).toFixed(1)}s`, proxy ? `${Math.max(1, Math.round((proxy.bytes + (audio?.samples ?? 0) * 4) / 1e6))} MB cache` : ''].filter(Boolean).join('  ')];
  if (audio) lines.push(`  sound: peak ${audio.peak} dB; ${silences.length ? `${plural(silences.length, 'silence')}, ${total(silences)}s in all` : 'no silences'}`);
  else if (probe.kind === 'video') lines.push('  no sound');
  lines.push(...surplus(meta).map((l) => `  ${l}`));
  if (dark.length) lines.push(`  ${darkness(dark, { how: `kurgu info ${id}` })}`);
  if (scenes.length) lines.push(`  ${plural(scenes.length, 'scene change')}: ${some(scenes, (t) => t.toFixed(2), { how: `kurgu info ${id} --scenes` })}`);
  if (probe.hdr) lines.push('  HDR recording, shown and saved in the colours of a normal screen');
  if (probe.icc) lines.push(`  colours of ${probe.icc.name}, shown and saved in those of a normal screen`);
  return lines;
}

export function formatInfo(p, id, meta, file, { scenes, silences } = {}) {
  const s = p.sources[id];
  const used = [...p.state.clips, ...p.state.overs, ...p.state.music].filter((x) => x.src === id).map((x) => x.id);
  const lines = [`${id}: ${file}`, [`${meta.dur.toFixed(2)}s`, shape(s), [meta.probe.vcodec, meta.probe.acodec].filter(Boolean).join('+')].join('  ')];
  if (meta.audio) {
    lines.push(`sound: ${loudness(meta.audio)}`);
    lines.push(meta.silences.length ? `silences (${meta.silences.length}, ${total(meta.silences)}s): ${some(meta.silences, ([a, b]) => `${a.toFixed(2)}-${b.toFixed(2)}`, { all: silences, how: '--silences' })}` : 'silences: none');
  } else lines.push('no sound');
  lines.push(...surplus(meta));
  if (meta.kind === 'video') lines.push(meta.scenes.length ? `scene changes (${meta.scenes.length}): ${some(meta.scenes, (t) => t.toFixed(2), { all: scenes, how: '--scenes' })}` : 'scene changes: none');
  if (meta.dark.length) lines.push(darkness(meta.dark, { all: true }));
  lines.push(`used by: ${some(used, (x) => x) || 'nothing yet'}`);
  return lines;
}

// The beat of a source, or of a piece of music (m) in the times of the timeline.
export function formatBeats(p, found, { m, all } = {}) {
  const { fps } = p.state.canvas ?? DEFAULT_CANVAS;
  const head = m ? [`${m.id}: ${m.src} ${fmt(m.in, fps)}-${fmt(m.out, fps)} at ${fmt(m.at, fps)}`] : [];
  if (!found || !hasBeat(found)) return [...head, 'no clear beat'];
  const tempo = `beat: ${tempoText(found)}`;
  if (!m && !all) return [`${tempo}; list it with --beats, cut on it with "beat all"`];
  const strong = new Set(beatsUnder(found, m ?? { in: 0, out: Infinity, at: 0 }, fps, 4));
  const firsts = strongOnes(found, 4);
  const end = duration(p.state) || Infinity;
  const times = m ? beatsUnder(found, m, fps).filter((f) => f < end).map((f) => `${fmt(f, fps)}${strong.has(f) ? '*' : ''}`) : found.beats.map((t, i) => `${t.toFixed(2)}${firsts.has(i) ? '*' : ''}`);
  return [...head, tempo, `beats${m ? ' on the timeline' : ''} (${times.length}, * = probably the first of 4): ${times.join(' ')}`];
}

// ---- history

export function formatLog(log, version, count) {
  if (!log.length) return ['no steps yet'];
  const when = (iso) => { const d = new Date(iso); return new Date(d - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16).replace('T', ' '); };
  const rows = log.slice(-count).map((l) => `${l.v === version ? '*' : ' '} v${l.v}  ${when(l.at)}  ${brief(l.ops.replace(/\s*\n\s*/g, '; '), 110)}${l.v > version ? '  (undone)' : ''}`);
  return version === 0 ? [...rows, '* v0  before the first step'] : rows;
}
