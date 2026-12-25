// Tells what was filmed or said more than once, so that only the best of it is used, and what a timeline shows or says
// twice.
import { isSteady } from './audio.mjs';
import { fail } from './errors.mjs';
import { measures } from './format.mjs';
import { isOff } from './hearing.mjs';
import { ensureSource } from './ingest.mjs';
import { worth } from './judge.mjs';
import { sizeLine } from './look.mjs';
import { speedOf } from './pace.mjs';
import { filmed, filmedAs } from './project.mjs';
import { requireClips } from './render.mjs';
import { aboutPart, bestIn, copiesIn, drawParts, gather, momentsIn, nameOf, shotsOf, spoken, troubles } from './shots.mjs';
import { sightOf } from './sight.mjs';
import { said } from './speech.mjs';
import { seenParts } from './timeline.mjs';
import { wordsFile } from './transcript.mjs';
import { fmt } from './timeparse.mjs';
import { besides, closely, likeness, MAYBE, picturesOf, roughly, SAME, tells } from './views.mjs';

// So many takes are told and shown, and so many sentences.
const [ROWS, SENTENCES] = [40, 12];
// Two clips that share less of one film than this, in seconds, only meet at their edges.
const SHARED = 0.5;
// A take is called the best only if it is worth so much more than the others, of 100.
const BETTER = 10;

// ---- the same view

// Whether two parts, each { s, a, b }, are one take: nothing is cut between them. Where the camera moves on, one view becomes
// the other.
function oneTake(x, y) {
  if (x.s !== y.s) return false;
  const { scenes, fps } = x.s.meta;
  const [from, to] = [Math.min(x.b, y.b), Math.max(x.a, y.a)];
  return !scenes.some((t) => { const f = Math.round(t * fps); return f >= from && f <= to; });
}

// The moments that stand for a part of a source or for several of them: their middles, and more if there are few.
function standFor({ sight, meta: { fps } }, spans) {
  const at = (q) => spans.map(([a, b]) => { const [k0, k1] = momentsIn(sight, fps, a, b); return Math.min(k1 - 1, Math.floor(k0 + q * (k1 - k0))); });
  return [...new Set([1 / 2, 1 / 6, 5 / 6].flatMap(at))].slice(0, 3);
}
// What frames a to b of a source are worth, 0 to 100.
function value({ sight, meta }, a, b) {
  const [k0, k1] = momentsIn(sight, meta.fps, a, b);
  let sum = 0;
  for (let k = k0; k < k1; k++) sum += worth(sight, k, meta.kind === 'image' ? 0.75 : 0);
  return (100 * sum) / (k1 - k0);
}

// Which parts show the same view: a list of groups, in the order in which they come, and in each the best part first.
// A part is { s, spans, score }: its source, where it lies in there, and what it is worth. areOne(x, y) tells of two
// that are not worth comparing, because they are one take anyway.
export async function sameViews(p, parts, areOne = () => false) {
  const known = parts.map((part) => {
    const { s } = part;
    return { part, s, shape: s.meta.proxy.w / s.meta.proxy.h, looks: standFor(s, part.spans).map((k) => ({ k, print: s.sight.print(k), ways: new Map() })).filter((l) => tells(l.print)) };
  }).filter((x) => x.looks.length).sort((x, y) => y.part.score - x.part.score);
  const waysOf = (look, from, shape) => {
    const key = shape.toFixed(2);
    if (!look.ways.has(key)) look.ways.set(key, besides(look.rough ??= roughly(look.print, from), shape));
    return look.ways.get(key);
  };
  // How two of them lie on each other best, by their small copies. One of the two moments is the first that stands
  // for its part.
  const pair = (x, y) => {
    let best = { like: 0 };
    x.looks.forEach((u, i) => y.looks.forEach((v, j) => {
      if (i && j) return;
      for (const way of waysOf(u, x.shape, y.shape)) { const like = likeness(way, v.print); if (like > best.like * (i || j ? 1.15 : 1)) best = { like, way, u, v }; }
    }));
    return best;
  };
  const pairs = known.map(() => new Map());
  for (let i = 0; i < known.length; i++) for (let j = i + 1; j < known.length; j++) {
    if (areOne(known[i].part, known[j].part)) continue;
    const found = pair(known[i], known[j]);
    if (found.like >= MAYBE) pairs[j].set(i, found);
  }
  // The pictures they are told by, each read once.
  const needed = new Map();
  pairs.forEach((of, j) => of.forEach(({ u, v }, i) => { needed.set(u, known[i].s); needed.set(v, known[j].s); }));
  const pictures = await picturesOf(p, [...needed].map(([look, s]) => ({ id: s.id, meta: s.meta, sec: (look.k + 0.5) * s.sight.every })));
  [...needed.keys()].forEach((look, i) => { look.seen = pictures[i]; });

  // Each joins the take it is most like, if that is the same view; else it is the first of its own.
  const groups = [];
  known.forEach((x, j) => {
    const near = [...pairs[j]].filter(([i]) => groups.some((g) => g.first === i)).sort((a, b) => b[1].like - a[1].like).slice(0, 4);
    let best = { near: 0 };
    for (const [i, { way, u, v }] of near) { const fit = closely(u.seen, v.seen, way); if (fit > best.near) best = { near: fit, i }; if (fit >= 0.9) break; }
    if (best.near >= SAME) groups.find((g) => g.first === best.i).parts.push(x.part); else groups.push({ first: j, parts: [x.part] });
  });
  const place = (g) => Math.min(...g.parts.map((x) => parts.indexOf(x)));
  return groups.filter((g) => g.parts.length > 1).sort((x, y) => place(x) - place(y)).map((g) => g.parts);
}

// ---- the same words

// As words are compared: in small letters, without what stands above, below or behind them.
const plain = (text) => text.toLocaleLowerCase('tr').normalize('NFD').replace(/\p{M}/gu, '').replace(/\u0131/g, 'i').replace(/[^\p{L}\p{N}]/gu, '');
// So many words in a row, so many of them different, are a sentence begun again, if no more seconds lie between. So many
// more are it whenever they are said.
const [RUN, KINDS, AGO, LONG] = [4, 3, 90, 8];

// What is said more than once, in lists of words that follow each other: { of, words: [{ text, a, b }] }, in seconds.
// Each as { text, at: [{ of, a, b, word }] }, in the order in which it is said first; word is the first one there.
export function saidAgain(items) {
  const all = items.flatMap(({ of, words }, item) => words.map((word) => ({ word, of, item, a: word.a, b: word.b, is: plain(word.text) })).filter((w) => w.is));
  const runs = new Map();
  const starts = all.map((w, i) => {
    const run = all.slice(i, i + RUN);
    if (run.length < RUN || run.at(-1).item !== w.item || new Set(run.map((x) => x.is)).size < KINDS) return null;
    const key = run.map((x) => x.is).join(' ');
    if (runs.has(key)) runs.get(key).push(i); else runs.set(key, [i]);
    return key;
  });
  const [told, found] = [new Set(), []];
  for (let i = 0; i < all.length; i++) {
    if (told.has(i) || !starts[i]) continue;
    const at = [{ i, n: 0 }];
    for (const j of runs.get(starts[i])) {
      const last = all[at.at(-1).i];
      if (j < at.at(-1).i + RUN || told.has(j)) continue;
      let n = RUN;
      while (all[j + n]?.item === all[j].item && all[i + n].item === all[i].item && i + n < j && all[i + n].is === all[j + n].is) n++;
      if (n >= LONG || all[j].item !== last.item || all[j].a - last.b <= AGO) at.push({ i: j, n });
    }
    if (at.length < 2) continue;
    at[0].n = Math.max(...at.map((x) => x.n));
    for (const x of at) for (let k = 0; k < x.n; k++) told.add(x.i + k);
    const n = Math.min(...at.map((x) => x.n));
    found.push({ text: all.slice(i, i + n).map((w) => w.word.text).join(' '), at: at.map(({ i: j }) => ({ of: all[j].of, a: all[j].a, b: all[j + n - 1].b, word: all[j].word })) });
  }
  return found;
}

// The lines about what saidAgain() found. name(place) is what it is said in; that is not repeated while it stays the same.
function sayings(found, name) {
  if (!found.length) return [];
  const brief = (text) => (text.length > 60 ? `${text.slice(0, 57)}...` : text);
  const where = (at) => at.map((x, i) => `${i && name(at[i - 1]) === name(x) ? '' : `${name(x)} `}${x.a.toFixed(2)}-${x.b.toFixed(2)}`).join(', ');
  return ['said more than once; the last time is usually the good one:', ...found.slice(0, SENTENCES).map(({ text, at }) => `  "${brief(text)}": ${where(at)}`), ...(found.length > SENTENCES ? [`  ... ${found.length - SENTENCES} more`] : [])];
}
// Those of whom it cannot be told what they say.
function unwritten(ids) {
  if (!ids.length) return [];
  return [`note: what is said in ${ids.slice(0, 4).join(' ')}${ids.length > 4 ? ` and ${ids.length - 4} more` : ''} is not written down, so it was not compared`];
}
const talks = ({ audio }) => audio && !isSteady(audio);

// ---- on the timeline

// Names of things on the timeline: two of them, or more.
const listed = (ids) => (ids.length === 2 ? ids.join(' and ') : ids.join(' '));

// What the timeline shows twice, [{ at, all, ids, text, usual }], at the frames from where to where, usual if it is as it should be;
// what is said twice, as saidAgain() gives it; and the sources of which nobody knows what is said in them.
export async function twice(p) {
  requireClips(p);
  const { state } = p;
  const { fps } = state.canvas;
  const sources = new Map();
  const sourceOf = async (id) => {
    if (!sources.has(id)) { const meta = await ensureSource(p, id); sources.set(id, { id, meta, sight: await sightOf(p, id) }); }
    return sources.get(id);
  };
  // What fills the frame, with the part of its source that is seen.
  const shown = [];
  for (const { c, at, from, to } of seenParts(state)) {
    const s = await sourceOf(c.src);
    const [k, still] = [speedOf(c), s.meta.kind === 'image'];
    const [a, b] = still ? [0, 1] : [from, to].map((f) => Math.min(s.meta.frames, Math.round((c.in + f - at) * k)));
    if (b <= a) continue;
    // The recording that is seen there: backwards or frozen it is the same one.
    const film = filmedAs(p, c.src, a / fps, b / fps);
    shown.push({ id: c.id, s, a, b, at: [from, to], film: { s: await sourceOf(film.id), a: Math.round(film.a * fps), b: Math.round(film.b * fps) } });
  }
  // What is seen right after the other is one thing that goes on, and so is a clip over which something else lies for a while.
  const follow = (x, y) => x.id === y.id || x.at[1] === y.at[0];
  // So is a recording that is slowed down or frozen on the way.
  const along = (x, y) => follow(x, y) || (x.film.s === y.film.s && shown.every((z) => z.at[1] <= x.at[1] || z.at[0] >= y.at[0] || z.film.s === x.film.s));
  const idsOf = (uses) => [...new Set(uses.map((x) => x.id))];

  const found = [];
  const tell = (uses, text, usual = false) => found.push({ at: uses.find((x) => x.id !== uses[0].id).at, all: uses.map((x) => x.at), ids: idsOf(uses), text, usual });
  const same = new Set(); // pairs that were told already
  for (const list of Map.groupBy(shown, (x) => x.s).values()) {
    const [{ s }] = list;
    const still = s.meta.kind === 'image';
    list.forEach((x, i) => {
      const [set, part] = [[x], [x.a, x.b]];
      for (const y of list.slice(i + 1)) {
        const [a, b] = [Math.max(part[0], y.a), Math.min(part[1], y.b)];
        if (set.some((u) => u.id === y.id) || (still ? follow(set.at(-1), y) : b - a < SHARED * fps)) continue;
        set.push(y);
        [part[0], part[1]] = [a, b];
      }
      const pairs = set.flatMap((u, k) => set.slice(k + 1).map((v) => `${u.id} ${v.id}`));
      if (!pairs.length || pairs.every((q) => same.has(q))) return;
      for (const q of pairs) same.add(q);
      tell(set, still ? `${listed(set.map((u) => u.id))} show the same photo: ${s.id}` : `${listed(set.map((u) => u.id))} play the same part: ${s.id} ${fmt(part[0], fps)}-${fmt(part[1], fps)}`);
    });
  }

  // Everything that is seen of one take is one thing to compare.
  const takes = new Map();
  for (const x of shown) {
    x.s.shots ??= shotsOf(x.s.meta, x.s.sight, 0, x.s.meta.kind === 'image' ? 1 : x.s.meta.frames);
    for (const shot of x.s.shots) {
      const [a, b] = [Math.max(shot[0], x.a), Math.min(shot[1], x.b)];
      if (b - a < Math.min(SHARED * fps, (x.b - x.a) / 2)) continue;
      if (!takes.has(shot)) takes.set(shot, { s: x.s, uses: [], spans: [] });
      takes.get(shot).uses.push({ x, score: value(x.s, a, b) });
      takes.get(shot).spans.push([a, b]);
    }
  }
  for (const t of takes.values()) t.score = Math.max(...t.uses.map((u) => u.score));
  const groups = await sameViews(p, [...takes.values()], (x, y) => x.uses.some((u) => y.uses.some((v) => u.x === v.x)) || oneTake(x.uses[0].x.film, y.uses[0].x.film));
  const alone = [...takes.values()].filter((t) => !groups.some((g) => g.includes(t))).map((t) => [t]);
  for (const g of [...groups, ...alone]) {
    const uses = shown.filter((x) => g.some((t) => t.uses.some((u) => u.x === x)));
    // One take in several pieces shows its view more than once if something else is seen between them. Who speaks there may.
    const apart = uses.some((x, i) => i > 0 && !along(uses[i - 1], x) && !same.has(`${uses[i - 1].id} ${x.id}`));
    if (idsOf(uses).length < 2 || (g.length === 1 && (talks(g[0].s.meta) || !apart))) continue;
    const [best, next] = g;
    const good = next && best.score - next.score >= BETTER ? `; ${best.uses.toSorted((x, y) => y.score - x.score)[0].x.id} is the best of them` : '';
    const talk = g.some((t) => talks(t.s.meta));
    tell(uses, `${listed(idsOf(uses))} show the same view${good}${talk ? ' (as it should be if somebody speaks there)' : ''}`, talk);
  }

  const lanes = Map.groupBy(said(p).map((w) => ({ ...w, a: w.a / fps, b: w.b / fps })), (w) => (w.id[0] === 'c' ? 'c' : w.id));
  const heard = [...new Set([...state.clips, ...state.overs].filter((c) => !isOff(c)).map((c) => c.src))].filter((id) => !p.sources[id].made && talks(sources.get(id)?.meta ?? {}) && !wordsFile(p, id));
  return { shown: found, said: saidAgain([...lanes].map(([of, words]) => ({ of, words }))), mute: heard };
}
async function onTimeline(p) {
  const { shown, said: again, mute } = await twice(p);
  const none = !shown.length && !again.length;
  return [...shown.map((x) => x.text), ...sayings(again, (x) => x.word.id), ...(none ? [`nothing is shown ${mute.length ? '' : 'or said '}twice on the timeline`] : []), ...unwritten(mute)];
}

// ---- the command

export async function repeats(p, { names = [], w, out, force } = {}) {
  if (names.includes('tl') && !Object.hasOwn(p.sources, 'tl')) {
    if (names.length > 1) fail('the timeline goes alone: kurgu repeats tl');
    if (out) fail('of the timeline there is no picture; leave out --out');
    return { lines: await onTimeline(p) };
  }
  const chosen = names.length && !names.includes('all');
  const wanted = chosen ? [...new Set(names)] : filmed(p);
  const sounds = wanted.filter((id) => p.sources[id]?.kind === 'audio').map((id) => ({ id, words: spoken(p, id) }));
  const mute = chosen && sounds.find((s) => !s.words.length);
  if (mute) fail(`"${mute.id}" has no picture, and what is said in it is not written down; put subtitles beside the file, or name them: kurgu ingest <file.srt> --id ${mute.id}`);
  const all = sounds.length && sounds.length === wanted.length ? [] : await gather(p, { names: wanted.filter((id) => !sounds.some((s) => s.id === id)) });
  // Whoever names a copy wants it.
  const { copies, notes } = copiesIn(chosen ? [] : all);
  const known = all.filter((s) => !copies.includes(s));

  const parts = known.flatMap((s) => shotsOf(s.meta, s.sight, s.a, s.b).map(([a, b]) => ({ s, a, b, spans: [[a, b]], score: value(s, a, b) })));
  const views = await sameViews(p, parts, oneTake);

  const lines = [];
  const rows = views.flatMap((view, i) => view.map(({ s, a, b, score }) => {
    const { fps, kind } = s.meta;
    const still = kind === 'image';
    return {
      s, a, b, n: i + 1, text: [String(i + 1), s.id, still ? '-' : `${fmt(a, fps)}-${fmt(b, fps)}`, still ? '-' : `${((b - a) / fps).toFixed(1)}s`, String(Math.round(score))], about: aboutPart(p, s, a, b),
    };
  }));
  if (known.length) lines.push(views.length ? `${views.length === 1 ? '1 view was' : `${views.length} views were`} filmed more than once, the best take ${views.length === 1 ? '' : 'of each '}comes first` : `nothing in ${known.length === 1 ? known[0].id : `these ${known.length} files`} shows the same view twice`);
  const shown = rows.slice(0, ROWS);
  if (rows.length) {
    const table = measures(['view', 'source', 'from-to', 'long', 'score'], shown);
    lines.push(table.head, ...table.lines);
    if (rows.length > ROWS) lines.push(`  ... ${rows.length - ROWS} more takes; name the files you want: kurgu repeats ${[...new Set(rows.slice(ROWS).map((r) => r.s.id))].slice(0, 6).join(' ')}`);
  }
  const heard = [...known, ...sounds];
  for (const s of sounds) if (!s.words.length) s.meta = await ensureSource(p, s.id);
  const silent = heard.filter((s) => !s.words.length && talks(s.meta));
  const again = sayings(saidAgain(heard.map(({ id, words }) => ({ of: id, words }))), (x) => x.of);
  const read = heard.filter((s) => !silent.includes(s));
  if (!known.length && !again.length && read.length) lines.push(`nothing in ${read.length === 1 ? read[0].id : `these ${read.length} files`} is said twice`);
  lines.push(...again, ...notes, ...unwritten(silent.map((s) => s.id)), ...troubles(p, known));
  if (!rows.length) return { lines, views: [] };
  const r = await drawParts(p, known, shown.map(({ s, a, b, n, text }) => ({ id: s.id, at: bestIn(s, a, b), n, label: `${s.id}${s.meta.kind === 'image' ? '' : ` ${text[2]}`}` })), { name: `${nameOf(known)}_repeats.jpg`, w, out, force });
  lines.push(r.file, `${sizeLine(r.w, r.h)} | a moment of every take`);
  return { ...r, lines, views };
}
