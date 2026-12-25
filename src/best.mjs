// Picks the best moments of what was filmed, as many seconds as are wanted: sharp, calm and bright ones where
// something happens, none twice, none across a change of scene, and words whole where there are pauses.
import { isSteady } from './audio.mjs';
import { fail } from './errors.mjs';
import { measures } from './format.mjs';
import { readLevels } from './ingest.mjs';
import { worth } from './judge.mjs';
import { sizeLine } from './look.mjs';
import { aboutPart, copiesIn, drawParts, gather, momentsIn, nameOf, shotsOf, troubles } from './shots.mjs';
import { alike } from './sight.mjs';
import { fmt } from './timeparse.mjs';

// What is worth less than the first of these is not taken, however much is wanted. The others are for who has nothing
// better: a dark room, a soft lens.
const BARS = [0.15, 0.06, 0.02];
// No piece is shorter than LEAST seconds.
const [LEAST, MANY] = [1, 40];
// An edge may be moved so many seconds to get out of a word, and stays so far away from it.
const [REACH, PAD] = [1.2, 0.12];

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// So long a pause between two words is one, in seconds; after a sentence any is.
const [PAUSE, SENTENCE] = [0.12, /[.!?\u2026]["'\u201d\u2019\u00bb)\]]*$/];

// Where in a source somebody speaks: how much of every moment, from 0 to 1, and the pauses, in seconds, where one can
// begin or end without cutting a word. Both by the words, if they are known, else by what is heard. null: nobody
// speaks there, or it cannot be told from the noise.
function talkIn(p, { id, words, sight: { n, every }, meta: { audio, silences, frames, fps } }) {
  const [end, share] = [frames / fps, new Float64Array(n)];
  if (words.length) {
    for (const { a, b } of words) for (let k = Math.max(0, Math.floor(a / every)); k < n && k * every < b; k++) share[k] += (Math.min(b, (k + 1) * every) - Math.max(a, k * every)) / every;
    const pauses = [...words, { a: end }].flatMap(({ a }, i) => {
      const from = words[i - 1]?.b ?? 0;
      return a - from >= PAUSE || (a >= from && SENTENCE.test(words[i - 1]?.text)) ? [[from, a]] : [];
    });
    return { share: share.map((v) => Math.min(1, v)), pauses };
  }
  if (!audio || isSteady(audio)) return null;
  const levels = readLevels(p, id);
  for (let k = 0; k < n; k++) {
    const part = levels.subarray(Math.floor(k * every * 50), Math.ceil((k + 1) * every * 50));
    share[k] = part.length && part.filter((x) => x >= audio.thr).length / part.length;
  }
  // The sound may end before the picture does.
  return { share, pauses: [...silences, [levels.length / 50, Math.max(end, levels.length / 50)]] };
}

// How much every moment of a source is worth, summed up from the first on, and which is the next one that is worth
// less than bar.
function valued(s, bar) {
  const { sight, talk, meta: { kind } } = s;
  const [sums, poor] = [new Float64Array(sight.n + 1), new Uint32Array(sight.n + 1).fill(sight.n)];
  for (let k = 0; k < sight.n; k++) {
    // Nothing can happen in a photo; it counts like a film in which a little does.
    const w = worth(sight, k, kind === 'image' ? 0.75 : talk?.share[k]);
    sums[k + 1] = sums[k] + w;
    if (w < bar) poor[k] = k;
  }
  for (let k = sight.n - 1; k >= 0; k--) poor[k] = Math.min(poor[k], poor[k + 1]);
  return { ...s, sums, poor };
}

// What frames a to b of a source are worth, 0 if anything in there is too poor.
function value({ sight, meta, sums, poor }, a, b) {
  const [k0, k1] = momentsIn(sight, meta.fps, a, b);
  return poor[k0] < k1 ? 0 : (sums[k1] - sums[k0]) / (k1 - k0);
}
// How far one can go from frame a on before something is too poor.
const goodUntil = ({ sight, meta, poor }, a) => {
  const [k] = momentsIn(sight, meta.fps, a, a + 1);
  return poor[k] === sight.n ? Infinity : Math.floor(poor[k] * sight.every * meta.fps);
};

// Moves the edges of a piece out of the words, if there is a pause near. The piece stays in its shot, on good
// moments, and away from what is taken already.
function whole(s, [from, to], { a, b }) {
  const [{ fps }, { pauses }] = [s.meta, s.talk];
  const near = (f, moves) => moves.map((t) => Math.round(t * fps)).filter((g) => g >= from && g <= to && Math.abs(g - f) <= REACH * fps).sort((x, y) => Math.abs(x - f) - Math.abs(y - f));
  // Nothing is said before a file begins or after it ends.
  const inPause = (f) => f <= 0 || f >= s.meta.frames || pauses.some(([p, q]) => f >= p * fps - 1 && f <= q * fps + 1);
  const starts = inPause(a) ? [a] : near(a, pauses.map(([p, q]) => Math.max(p, q - PAD)));
  const ends = inPause(b) ? [b] : near(b, pauses.map(([p, q]) => Math.min(q, p + PAD)));
  const fits = ([x, y]) => y - x >= Math.min(LEAST * fps, b - a) && value(s, x, y) > 0;
  // As near as can be, and about as long as it was.
  const off = ([x, y]) => Math.abs(x - a) + Math.abs(y - b) + Math.abs(y - x - b + a);
  const nearest = (pairs) => pairs.filter(fits).sort((x, y) => off(x) - off(y))[0];
  const both = nearest(starts.flatMap((x) => ends.map((y) => [x, y])));
  const [x, y] = both ?? nearest([...starts.map((v) => [v, b]), ...ends.map((v) => [a, v])]) ?? [a, b];
  return { a: x, b: y, cuts: !both };
}

// The pieces that are taken, the best one first, and why there are no more: nothing was left that is good enough
// (over), or there are as many as there can be (full).
function pick(all, seconds, long) {
  // The places where a piece may lie: between the changes of scene, and between the pieces taken so far.
  const rooms = all.flatMap((s) => shotsOf(s.meta, s.sight, s.a, s.b).map(([from, to]) => ({ s, from, to, shot: `${s.id} ${from}` })));
  const pieces = [];
  const middle = (s, a, b) => s.sight.print(Math.min(s.sight.n - 1, Math.floor((a + b) / 2 / s.meta.fps / s.sight.every)));

  // The best place for a piece of so many seconds, or for a shorter one where there is no room for that. What looks
  // like a piece that is there already is worth less, and what was filmed right before or after it in one take.
  const search = (length) => {
    let top = null;
    for (const { s, from, to, shot } of rooms) {
      const { fps, kind } = s.meta;
      const n = Math.round(length * fps);
      if (kind === 'image') {
        const v = pieces.some((q) => q.s === s) ? 0 : value(s, 0, 1) * unlike(s, 0, 1);
        if (v > (top?.v ?? 0)) top = { s, a: 0, b: Math.min(n, s.meta.frames), v, shot };
        continue;
      }
      const least = Math.min(n, Math.ceil(LEAST * fps));
      for (let a = from; a + least <= to; a += Math.max(1, Math.round(s.sight.every * fps))) {
        const b = Math.min(a + n, to, goodUntil(s, a));
        if (b - a < least) continue;
        const plain = value(s, a, b) * (0.6 + (0.4 * (b - a)) / n);
        if (plain <= (top?.v ?? 0)) continue;
        const v = plain * unlike(s, a, b, shot);
        if (v > (top?.v ?? 0)) top = { s, a, b, v, from, to, shot };
      }
    }
    return top;
  };
  const unlike = (s, a, b, shot) => {
    const print = middle(s, a, b);
    const like = pieces.reduce((m, q) => Math.max(m, alike(print, q.print)), 0);
    const gap = pieces.reduce((g, q) => (q.shot === shot ? Math.min(g, Math.max(q.a - b, a - q.b) / s.meta.fps) : g), Infinity);
    return (1 - 0.75 * clamp((like - 0.5) / 0.4, 0, 1)) * (0.7 + 0.3 * clamp(gap / 10, 0, 1));
  };

  let [left, over] = [seconds, false];
  while (left >= Math.min(LEAST, long) && pieces.length < MANY) {
    // As many pieces as are still to come share what is left.
    const found = search(left / Math.max(1, Math.round(left / long)));
    if (!found) { over = true; break; }
    const { s, from, to, shot } = found;
    const { fps, kind } = s.meta;
    const { a, b, cuts } = s.talk ? whole(s, [from, to], found) : found;
    pieces.push({ s, a, b, cuts, shot, v: kind === 'image' ? value(s, 0, 1) : value(s, a, b), print: middle(s, a, kind === 'image' ? 1 : b) });
    left -= (b - a) / fps;
    // What is left of its shot can still be used.
    const at = rooms.findIndex((r) => r.shot === shot && r.from === from && r.to === to);
    if (kind !== 'image') rooms.splice(at, 1, ...[[from, a], [b, to]].filter(([x, y]) => y > x).map(([x, y]) => ({ s, from: x, to: y, shot })));
  }

  // What is still missing may lie beside the pieces, where there was no room for one more. Words are left whole.
  for (const q of pieces) for (const later of [true, false]) {
    const { fps, kind } = q.s.meta;
    const room = kind !== 'image' && !q.s.talk && rooms.find((r) => r.shot === q.shot && (later ? r.from === q.b : r.to === q.a));
    if (!room) continue;
    const edge = (n) => (later ? [q.b, q.b + n] : [q.a - n, q.a]);
    let n = Math.min(room.to - room.from, Math.round(left * fps));
    while (n > 0 && !value(q.s, ...edge(n))) n -= Math.ceil(q.s.sight.every * fps);
    if (n <= 0) continue;
    if (later) q.b = room.from += n; else q.a = room.to -= n;
    left -= n / fps;
  }
  return { pieces, over, full: pieces.length >= MANY };
}

// loose: the names were not chosen by anybody, they are just all there is.
export async function best(p, { names, when, seconds, each, w, out, force, loose } = {}) {
  if (each && seconds / each > MANY) fail(`${seconds}s in pieces of ${each}s are ${Math.ceil(seconds / each)} pieces; ${MANY} are the most: --each ${Math.ceil(seconds / MANY)}`);
  const files = (await gather(p, { names, when, usage: (id) => `kurgu best ${id} ${when} ${seconds}` })).map((s) => ({ ...s, talk: talkIn(p, s) }));
  // Whoever names a copy wants it, or a logo.
  const named = !loose && names?.length && !names.includes('all');
  const { copies, notes } = copiesIn(named ? [] : files);
  const own = files.filter((s) => !copies.includes(s));
  const shots = named ? own : own.filter((s) => !s.meta.clear);
  const known = shots.length ? shots : own;
  let [all, pieces, over, full, bar] = [[], [], false, false, 0];
  while (!pieces.length && bar < BARS.length) {
    all = known.map((s) => valued(s, BARS[bar]));
    // A sentence takes longer than a look.
    const span = (list) => list.reduce((n, s) => n + s.b - s.a, 0);
    const usual = span(all.filter((s) => s.talk)) > span(all) / 2 ? clamp(seconds / 5, 3, 8) : clamp(seconds / 8, 1.5, 4);
    ({ pieces, over, full } = pick(all, seconds, Math.min(each ?? Math.max(seconds / MANY, usual), seconds)));
    bar++;
  }
  const which = all.length === 1 ? all[0].id : named ? names.join(' ') : 'all';
  if (!pieces.length) fail(`nothing in ${all.length > 1 ? `these ${all.length} files` : all[0].id} is good enough by itself: it is blurred, shaky, dark or too short; look at it: kurgu shots ${which}`);

  // In the order in which they were filmed. Two of one shot that touch are one.
  const order = (x, y) => all.indexOf(x.s) - all.indexOf(y.s) || x.a - y.a;
  const list = pieces.sort(order).reduce((done, q) => {
    const last = done.at(-1);
    if (last?.shot === q.shot && q.a - last.b <= 1 && q.a >= last.b) Object.assign(last, { b: q.b, v: Math.max(last.v, q.v), cuts: last.cuts || q.cuts });
    else done.push({ ...q });
    return done;
  }, []);

  const time = ({ s: { meta: { fps } }, a, b }) => `${fmt(a, fps)}-${fmt(b, fps)}`;
  const span = (parts) => parts.reduce((n, { s, a, b }) => n + (b - a) / s.meta.fps, 0);
  const isPhoto = ({ s }) => s.meta.kind === 'image';
  const [total, filmed] = [span(list), span(all.map((s) => ({ s, a: s.a, b: s.b })).filter((x) => !isPhoto(x)))];
  const rows = list.map((q, i) => ({
    text: [String(i + 1), q.s.id, time(q), `${((q.b - q.a) / q.s.meta.fps).toFixed(1)}s`, String(Math.round(100 * q.v))],
    about: aboutPart(p, q.s, q.a, q.s.meta.kind === 'image' ? 1 : q.b),
  }));
  const table = measures(['#', 'source', 'from-to', 'long', 'score'], rows);
  const adds = [...new Set(list.map((q) => q.s.id))].map((id) => `add ${id} ${list.filter((q) => q.s.id === id).map(time).join(' ')}`);
  const lines = [
    `the best ${total.toFixed(2)}s of ${all.length === 1 ? all[0].id : `${all.length} files`}${filmed ? ` (${filmed.toFixed(2)}s)` : ''}, in ${list.length} piece${list.length === 1 ? '' : 's'}`,
    table.head, ...table.lines,
    `kurgu do "${adds.join('; ')}"`,
  ];
  if (bar > 1) lines.push('note: nothing here is really sharp, calm and bright; this is the best of it');
  const cuts = list.flatMap((q, i) => (q.cuts ? [i + 1] : []));
  if (cuts.length) lines.push(`note: ${cuts.length === list.length && cuts.length > 1 ? 'all of them' : cuts.length > 8 ? `${cuts.length} of them` : cuts.join(' ')} begin${cuts.length > 1 ? '' : 's'} or end${cuts.length > 1 ? '' : 's'} in the middle of a sound; if somebody speaks there, move the edge or mute ${cuts.length > 1 ? 'them' : 'it'}`);
  const much = Math.max(0.5, 0.03 * seconds);
  if (total - seconds > much) lines.push('note: a little more than was wanted, so that no word is cut');
  if (seconds - total > much) {
    const photos = all.filter((s) => isPhoto({ s }));
    if (full) lines.push(`note: only ${total.toFixed(2)}s; ${MANY} pieces are the most, and --each ${Math.ceil(seconds / MANY) + 1} makes them longer`);
    else if (!over) lines.push('note: a little less than was wanted; no piece goes over a change of scene, and with talk they end in its pauses');
    else if (!filmed) lines.push(`note: only ${total.toFixed(2)}s: each ${list.length < photos.length ? 'good ' : ''}photo is taken once, and for no longer than it was read in for; longer: kurgu ingest <photo> --dur <seconds>`);
    else if (filmed - span(list.filter((q) => !isPhoto(q))) < 0.5 && list.filter(isPhoto).length === photos.length) lines.push(`note: only ${total.toFixed(2)}s; there is no more`);
    else lines.push(`note: only ${total.toFixed(2)}s are good enough; the rest is blurred, shaky, dark or too short: kurgu shots ${which}`);
  }
  lines.push(...notes, ...troubles(p, known));
  const at = ({ s: { meta }, a, b }) => (meta.kind === 'image' ? undefined : Math.floor((a + b) / 2) / meta.fps);
  const r = await drawParts(p, all, list.map((q) => ({ id: q.s.id, at: at(q), label: `${q.s.id} ${time(q)}` })), { name: `${nameOf(all, when)}_best_${seconds}${each ? `_${each}` : ''}.jpg`, w, out, force });
  lines.push(r.file, `${sizeLine(r.w, r.h)} | chosen for sharp, calm and bright pictures in which something moves; whether they matter only you can see`);
  return { ...r, lines, ops: adds.join('; '), files: all.length, total, pieces: list.map(({ s, a, b, v }) => ({ src: s.id, a, b, score: v, talk: !!s.talk?.share.some((x) => x > 0.3) })) };
}
