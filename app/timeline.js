// The timeline below: what lies where, and what the mouse does with it. Everything is counted in
// whole frames of the canvas. Whatever is moved becomes one line in the language of kurgu.
import { $, clamp, clock, el, last, seconds, toast } from './tools.js';
import { edit, on, pieces, quoted, state } from './store.js';
import { letters } from './letters.js';
import { drawFrame, fresh, onPictures, stripFor, thumb, waveFor } from './pictures.js';
import { player } from './player.js';
import { flags, writeNote } from './notes.js';

const [scroll, sheet, names] = [$('.scroll'), $('.sheet'), $('.names')];
const HIGH = { ruler: 22, over: 26, clip: 70, word: 28, caption: 24, song: 40 };
const INSET = 8; // pixels before the first frame, so that its edge can be seen and held
const NEAR = 8; // pixels within which an edge jumps to a cut or to the playhead
let zoom = 0; // 0 shows all of it, 1 single frames
let scale = 1; // pixels a frame is wide
let selected = null;
let many = null; // a Set of ids, pieces and files, once more than one is marked with Ctrl or Shift; selected is its last piece
let anchor = null; // where a row begins that is marked with Shift
let drag = null;
const [head, tip, guide, slot] = ['head', 'tip', 'guide', 'slot'].map((c) => el('div', { class: c }));

const fps = () => state.board.canvas.fps;
const x = (f) => f * scale;
const len = (c) => c.out - c.in;
const sourceOf = (id) => state.board.sources.find((s) => s.id === id);
const frameAt = (clientX) => (clientX - sheet.getBoundingClientRect().left) / scale;

// ---- the piece that is selected

// Called with true when something else was chosen; without it when what is chosen may only look different now.
const listeners = [];
export const onChoice = (fn) => listeners.push(fn);
export const chosen = () => selected;
// What "this" means, in the order it was marked.
export const marked = () => (many ? [...many] : [player.viewing ?? selected].filter(Boolean));
const isOn = (id) => (many ? many.has(id) : id === selected);
export function choose(id) {
  if (id) player.back(); // without Ctrl one thing at a time is "this"
  [selected, many] = [id, null];
  chose();
}
// One more, or one less.
export function toggle(id) {
  const before = marked();
  if (!before.includes(id)) anchor = id;
  markAll(before.includes(id) ? before.filter((y) => y !== id) : [...before, id]);
}
// All from the one that was marked last to this one. False where there is none yet.
export function reach(id) {
  const now = marked();
  const from = now.includes(anchor) ? anchor : now.at(-1);
  if (!from || from === id) return false;
  anchor = from;
  markAll(between(from, id));
  return true;
}
const endOf = (item) => item.end ?? item.start + len(item);
function between(from, to) {
  const { clips, overs, texts, music } = state.board;
  const slice = (list) => { const [a, b] = [list.indexOf(from), list.indexOf(to)]; return a < 0 || b < 0 ? null : list.slice(Math.min(a, b), Math.max(a, b) + 1); };
  const files = slice([...$('#sources').children].map((li) => li.dataset.id));
  if (files) return files;
  const [p, q] = [from, to].map((y) => pieces().find((z) => z.id === y));
  if (!p || !q) return [from, to];
  const begins = (item) => item.start ?? item.at;
  for (const row of [clips, overs, texts, music]) { const list = slice(row.toSorted((v, w) => begins(v) - begins(w)).map((item) => item.id)); if (list) return list; }
  // Of different kinds: whatever lies within their time.
  const [a, b] = [Math.min(begins(p), begins(q)), Math.max(endOf(p), endOf(q))];
  return pieces().filter((item) => begins(item) >= a && endOf(item) <= b).map((item) => item.id);
}
function markAll(list) {
  const isPiece = (y) => pieces().some((z) => z.id === y);
  many = null;
  if (player.viewing && !(list.includes(player.viewing) && (list.length > 1 || !isPiece(list[0])))) player.back();
  selected = list.findLast(isPiece) ?? null;
  if (list.length > 1 || (list.length && !selected && !player.viewing)) many = new Set(list);
  chose();
}
function chose() {
  for (const b of sheet.querySelectorAll('.block')) b.classList.toggle('on', isOn(b.dataset.id));
  tools();
  for (const fn of listeners) fn(true);
}
// Brings a piece into sight.
export const reveal = (id) => sheet.querySelector(`.block[data-id="${id}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });

// How to speak of it.
export function named(id) {
  const { clips = [], overs = [], texts = [], music = [], sources = [] } = state.board ?? {};
  const i = clips.findIndex((c) => c.id === id);
  if (i >= 0) return `${i + 1}. klip (${clips[i].name})`;
  const t = texts.find((y) => y.id === id);
  if (t) return `yazı “${t.text.replace(/\n/g, ' ')}”`;
  const o = overs.find((y) => y.id === id);
  if (o) return `üstteki görüntü (${o.name})`;
  const m = music.find((y) => y.id === id);
  return m ? `müzik (${m.name})` : sources.find((y) => y.id === id)?.name ?? null;
}

// ---- drawing

// Pieces that overlap in time lie in rows of their own.
function stack(items, from, to) {
  const ends = [];
  return [...items].sort((p, q) => from(p) - from(q)).map((item) => {
    const row = ends.findIndex((e) => e <= from(item));
    const r = row < 0 ? ends.length : row;
    ends[r] = to(item);
    return { item, row: r };
  });
}

function block(kind, item, a, b, { row = 0, label = '', edges = true, title = label, canvas = false } = {}) {
  const e = el('div', { class: `block ${kind}${item.id && isOn(item.id) ? ' on' : ''}${item.mute ? ' muted' : ''}`, 'data-id': item.id, title },
    canvas && el('canvas'), el('em', {}, label), item.fade && kind === 'clip' ? el('i', { class: 'fades' }) : null,
    edges && el('i', { class: 'edge l' }), edges && el('i', { class: 'edge r' }));
  e.piece = { kind, item, a, b, in: item.in };
  e.style.height = `${HIGH[kind]}px`;
  e.style.top = `${row * (HIGH[kind] + 3)}px`;
  place(e, a, b);
  return e;
}
function place(e, a, b, start = e.piece.in) {
  Object.assign(e.piece, { left: a, right: b, start });
  e.style.left = `${x(a)}px`;
  e.style.width = `${Math.max(2, x(b) - x(a) - (e.piece.kind === 'clip' ? 2 : 1))}px`;
}

function build() {
  const b = state.board;
  if (!b || $('#app').hidden) return;
  if (many) { const there = [...pieces(), ...b.sources]; for (const id of many) if (!there.some((y) => y.id === id)) toggle(id); }
  if (selected && !pieces().some((y) => y.id === selected)) choose(null);
  measure();
  const lanes = [];
  const lane = (kind, name, blocks, rows = 1) => {
    const high = kind === 'ruler' ? HIGH.ruler : rows * HIGH[kind] + (rows - 1) * 3;
    lanes.push({ name, high, e: Object.assign(el('div', { class: `lane ${kind === 'ruler' ? 'ruler' : ''}`, 'data-kind': kind }, blocks), {}) });
    lanes.at(-1).e.style.height = `${high}px`;
  };
  const stacked = (kind, name, items, from, to, make) => {
    const list = stack(items, from, to);
    lane(kind, name, list.map(({ item, row }) => make(item, row)), Math.max(1, ...list.map((l) => l.row + 1)));
  };
  lane('ruler', '', [el('canvas'), ...flags(x)]);
  if (b.overs.length) stacked('over', 'Üstte', b.overs, (o) => o.start, (o) => o.end, (o, row) => block('over', o, o.start, o.end, { row, label: o.name }));
  lane('clip', 'Görüntü', b.clips.map((c) => block('clip', c, c.start, c.start + len(c), { label: c.name.replace(/\.\w+$/, ''), title: `${c.name}, ${seconds(len(c), fps())} sn${c.speed !== 1 ? `, ${c.speed.toLocaleString('tr')}x` : ''}`, canvas: true })));
  stacked('word', 'Yazı', b.texts, (t) => t.start, (t) => t.end, (t, row) => block('word', t, t.start, t.end, { row, label: t.text.replace(/\n/g, ' '), title: `${t.text}\n(düzeltmek için çift tıkla)` }));
  if (b.captions) lane('caption', 'Altyazı', b.captions.items.map((c) => block('caption', c, c.start, c.end, { label: c.text.replace(/\n/g, ' '), title: 'Altyazı konuşulanlardan kendiliğinden yapılır', edges: false })));
  stacked('song', 'Müzik', b.music, (m) => m.at, (m) => m.end, (m, row) => block('song', m, m.at, m.end, { row, label: '', title: m.name, canvas: true }));
  names.replaceChildren(...lanes.map(({ name, high }) => { const n = el('div', {}, name); n.style.height = `${high}px`; return n; }));
  sheet.replaceChildren(...lanes.map((l) => l.e), head);
  paint();
  mark(player.frame);
  tools();
}

function measure() {
  const { total } = state.board;
  // Behind the end there is room to pull it out.
  const room = Math.max(200, scroll.clientWidth * 0.88 - INSET);
  const fit = room / Math.max(total, fps() * (total ? 1 : 10));
  const most = Math.max(fit, 26);
  scale = fit * (most / fit) ** zoom;
  sheet.style.width = `${Math.max(scroll.clientWidth - INSET, Math.ceil(x(total) + (zoom ? 160 : 0)))}px`;
}

let painting = false;
function later() { if (!painting) { painting = true; requestAnimationFrame(() => { painting = false; paint(); }); } }

// Only what can be seen is drawn: a long video is thousands of pictures wide. Of hundreds of clips
// side by side each is a thin line; pictures would show nothing there and make the browser slow.
function paint() {
  if (!state.board) return;
  const [from, to] = [Math.max(0, scroll.scrollLeft - INSET), scroll.scrollLeft - INSET + scroll.clientWidth];
  ruler(from);
  for (const e of sheet.querySelectorAll('.clip, .song')) {
    const p = e.piece;
    const width = x(p.right) - x(p.left);
    const [a, b] = [Math.max(0, from - x(p.left)), Math.min(width, to - x(p.left))];
    const canvas = e.querySelector('canvas');
    if (b <= a || width < 4) { canvas.hidden = true; continue; }
    canvas.hidden = false;
    canvas.style.left = `${a}px`;
    const c = fresh(canvas, b - a, HIGH[p.kind]);
    if (p.kind === 'clip') film(c, p, a, b);
    wave(c, p, a, b);
  }
}

function ruler(from) {
  const canvas = $('.ruler canvas', sheet);
  if (!canvas) return;
  const w = Math.min(scroll.clientWidth, sheet.offsetWidth - from);
  const c = fresh(canvas, w, HIGH.ruler);
  const steps = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800, 3600];
  const step = (steps.find((s) => x(s * fps()) >= 66) ?? 7200) * fps();
  const small = [1 / fps(), 0.1, 0.5, 1, 5, 10, 60, 300].map((s) => s * fps()).find((s) => x(s) >= 7 && step % s < 1e-6) ?? step;
  c.font = '12px "Segoe UI Variable Text", "Segoe UI", sans-serif';
  c.textBaseline = 'top';
  for (let f = Math.max(0, Math.floor(from / scale / small) * small); x(f) < from + w; f += small) {
    const big = Math.abs(f / step - Math.round(f / step)) < 1e-6;
    c.fillStyle = big ? '#6b737b' : '#3a4148';
    c.fillRect(Math.round(x(f) - from), big ? 15 : 18, 1, HIGH.ruler - (big ? 15 : 18));
    if (big) { c.fillStyle = '#a3abb3'; c.fillText(clock(f, fps(), step < fps()), x(f) - from + 4, 1); }
  }
}

function film(c, p, a, b) {
  const source = sourceOf(p.item.src);
  const img = stripFor(source);
  if (!img) return;
  const { strip } = img;
  const { shape } = p.item;
  const w = Math.max(24, HIGH.clip * (shape?.turn % 180 ? strip.h / strip.w : strip.w / strip.h));
  for (let k = Math.floor(a / w); k * w < b; k++) drawFrame(c, img, (p.start + ((k + 0.5) * w) / scale) * p.item.speed, k * w - a, 0, w, HIGH.clip, shape);
}

function wave(c, p, a, b) {
  const source = sourceOf(p.item.src);
  const levels = waveFor(source);
  if (!levels) return;
  const song = p.kind === 'song';
  const high = song ? HIGH.song - 8 : 17;
  const at = (px) => ((p.start + px / scale) * (p.item.speed ?? 1) * 50) / fps();
  if (!song) { const g = c.createLinearGradient(0, HIGH.clip - 24, 0, HIGH.clip); g.addColorStop(0, '#0000'); g.addColorStop(1, '#000b'); c.fillStyle = g; c.fillRect(0, HIGH.clip - 24, b - a, 24); }
  c.globalAlpha = p.item.mute ? 0.25 : 1;
  c.fillStyle = song ? '#6fc3a8' : '#ffffffb0';
  for (let px = Math.floor(a / 3) * 3; px < b; px += 3) {
    let most = 0;
    for (let i = Math.max(0, Math.floor(at(px))); i <= at(px + 3) && i < levels.length; i++) most = Math.max(most, levels[i]);
    const h = Math.max(1, (most / 255) ** 1.6 * high);
    c.fillRect(px - a, song ? (HIGH.song - h) / 2 : HIGH.clip - h, 2, h);
  }
  c.globalAlpha = 1;
}

function mark(f) {
  head.style.transform = `translateX(${x(f)}px)`;
  if (!player || drag) return;
  // While it plays the playhead stays in sight.
  const px = x(f);
  if ($('#player').classList.contains('playing') && !player.viewing && (px < scroll.scrollLeft || px > scroll.scrollLeft + scroll.clientWidth - 30)) scroll.scrollLeft = px - 60;
}

// ---- pulling

// Edges jump to what is near: cuts, the playhead, other pieces. With Alt they do not.
function marks(skip, cuts) {
  const { clips, overs, texts, music, total } = state.board;
  const list = [0, player.frame];
  if (cuts) list.push(total, ...clips.map((c) => c.start));
  for (const y of [...overs, ...texts]) if (y.id !== skip?.id) list.push(y.start, y.end);
  for (const y of music) if (y.id !== skip?.id) list.push(y.at, y.end);
  return list;
}
function snap(f, skip, { cuts = true, free = false } = {}) {
  let best = null;
  if (!free) for (const m of marks(skip, cuts)) { const far = Math.abs(m - f); if (far * scale <= NEAR && (!best || far < best.far)) best = { f: m, far }; }
  return best ? { f: best.f, hit: best.f } : { f: Math.round(f), hit: null };
}
// Both ends of a piece that is moved as a whole.
function shift(a, b, d, skip, free) {
  const [s, e] = [snap(a + d, skip, { free }), snap(b + d, skip, { free })];
  const by = s.hit !== null ? s.f - a : e.hit !== null ? e.f - b : Math.round(d);
  return { by: Math.max(-a, by), hit: s.hit ?? e.hit };
}

// A clip is cut at whole frames of its film. At another speed those lie elsewhere than its own, so here
// is what the edges near frame f of the clip will be: k in the film, and f in the clip.
const EPS = 1e-6;
function cutIn(c, f) {
  const k = clamp(Math.round(Math.min(f, c.out - 1) * c.speed), 0, Math.ceil(c.cut[1] - EPS) - 1);
  return { k, f: Math.min(Math.round(k / c.speed), c.out - 1) };
}
function cutOut(c, f) {
  const k = clamp(Math.round(Math.max(f, c.in + 1) * c.speed), Math.floor(c.cut[0] + EPS) + 1, c.film);
  return { k, f: Math.max(c.in + 1, Math.min(Math.round(k / c.speed), Math.floor(c.film / c.speed + EPS))) };
}

// What a pull of d frames makes of a piece: where it lies now (a, b, start), what is written into the
// timeline (ops), and what helps to see it (hit, say, show).
const PULLS = {
  clip: {
    l(c, d, free) {
      const { f, hit } = snap(c.start + d, c, { cuts: false, free });
      if (c.kind === 'image') return photo(c, 'in', c.start + len(c) - f, hit);
      const { k, f: from } = cutIn(c, c.in + f - c.start);
      return { a: c.start + from - c.in, b: c.start + len(c), start: from, hit, say: length(c, c.out - from), show: from, ops: from !== c.in && `trim ${c.id} in=${k}f` };
    },
    r(c, d, free) {
      const { f, hit } = snap(c.start + len(c) + d, c, { cuts: false, free });
      if (c.kind === 'image') return photo(c, 'out', f - c.start, hit);
      const { k, f: to } = cutOut(c, c.in + f - c.start);
      return { a: c.start, b: c.start + to - c.in, by: to - c.out, hit, say: length(c, to - c.in), show: to - 1, ops: to !== c.out && `trim ${c.id} out=${k}f` };
    },
    move(c, d, free, e) {
      const i = place4(e.clientX, c);
      const own = state.board.clips.findIndex((y) => y.id === c.id);
      const stays = i === own || i === own + 1;
      const next = state.board.clips[i];
      return { a: c.start + d, b: c.start + d + len(c), slot: stays ? null : next?.start ?? state.board.total, ops: !stays && `move ${c.id} ${next ? `before ${next.id}` : 'end'}` };
    },
  },
  word: {
    l(t, d, free) { const { f, hit } = snap(t.start + d, t, { free }); const a = clamp(f, 0, t.end - 1); return span(t, a, t.end, hit); },
    r(t, d, free) { const { f, hit } = snap(t.end + d, t, { free }); return span(t, t.start, Math.max(t.start + 1, f), hit); },
    move(t, d, free) { const { by, hit } = shift(t.start, t.end, d, t, free); return { ...span(t, t.start + by, t.end + by, hit), say: clock(t.start + by, fps(), true) }; },
  },
  over: {
    l(o, d, free) {
      const { f, hit } = snap(o.start + d, o, { free });
      const a = clamp(f, Math.max(0, o.kind !== 'image' ? o.start - o.in : o.film === null ? 0 : o.end - o.film), o.end - 1);
      if (o.open) return { a, b: o.end, start: 0, hit, say: clock(a, fps(), true), ops: a !== o.start && `setover ${o.id} at=${a}f` };
      return over(o, a, o.end, o.kind === 'image' ? 0 : o.in + a - o.start, hit);
    },
    r(o, d, free) {
      const { f, hit } = snap(o.end + d, o, { free });
      // One that stays to the end of the video, however long that gets, goes on doing so.
      return over(o, o.start, clamp(f, o.start + 1, o.open ? o.end : o.film === null ? Infinity : o.start + o.film - o.in), o.in, hit);
    },
    move(o, d, free) {
      const { by, hit } = shift(o.start, o.end, d, o, free);
      return { a: o.start + by, b: o.end + by, start: o.in, hit, say: clock(o.start + by, fps(), true), ops: by !== 0 && `setover ${o.id} at=${o.start + by}f` };
    },
  },
  song: {
    l(m, d, free) {
      const { f, hit } = snap(m.at + d, m, { free });
      const a = clamp(f, Math.max(0, m.at - m.in), m.end - 1);
      const from = m.in + a - m.at;
      return { a, b: m.end, start: from, hit, say: `${seconds(m.end - a, fps())} sn`, ops: a !== m.at && `setmusic ${m.id} ${from}f-${m.out}f at=${a}f` };
    },
    r(m, d, free) {
      const { f, hit } = snap(m.end + d, m, { free });
      // Music that is longer than the video is not shortened by pulling it further.
      const b = clamp(f, m.at + 1, m.at + m.out - m.in > m.end ? m.end : m.at + m.film - m.in);
      return { a: m.at, b, start: m.in, hit, say: `${seconds(b - m.at, fps())} sn`, ops: b !== m.end && `setmusic ${m.id} ${m.in}f-${m.in + b - m.at}f` };
    },
    move(m, d, free) {
      const { by, hit } = shift(m.at, m.end, d, m, free);
      return { a: m.at + by, b: m.end + by, start: m.in, hit, say: clock(m.at + by, fps(), true), ops: by !== 0 && `setmusic ${m.id} at=${m.at + by}f` };
    },
  },
};
const length = (c, n) => { const d = n - len(c); return `${seconds(n, fps())} sn${d ? ` (${d > 0 ? '+' : '−'}${seconds(Math.abs(d), fps())})` : ''}`; };
// Every moment of a photo is the same, so there is only how long it stands. What lies on it keeps its
// distance from the other edge.
function photo(c, edge, want, hit) {
  const n = clamp(want, 1, c.film);
  const by = n - len(c);
  const a = edge === 'in' ? c.start - by : c.start;
  return { a, b: a + n, by, start: 0, hit, say: length(c, n), ops: by !== 0 && `trim ${c.id} ${edge}${(by > 0) === (edge === 'out') ? '+' : '-'}=${Math.abs(by)}f` };
}
const span = (t, a, b, hit) => ({ a, b, hit, say: `${seconds(b - a, fps())} sn`, ops: (a !== t.start || b !== t.end) && `settext ${t.id} range=${a}f-${b}f` });
const over = (o, a, b, from, hit) => ({ a, b, start: from, hit, say: `${seconds(b - a, fps())} sn`, ops: (a !== o.start || b !== o.end) && `setover ${o.id} ${from}f-${from + b - a}f${a !== o.start ? ` at=${a}f` : ''}` });

// Before which clip something would come that is let go here; the clip that is carried does not count.
function place4(clientX, carried) {
  const f = frameAt(clientX);
  const i = state.board.clips.findIndex((c) => c.id !== carried?.id && f < c.start + len(c) / 2);
  return i < 0 ? state.board.clips.length : i;
}

function pull(e) {
  const { block: b, kind, side, item } = drag;
  const d = (e.clientX - drag.x + scroll.scrollLeft - drag.scrolled) / scale;
  const got = PULLS[kind][side](item, d, e.altKey, e);
  Object.assign(drag, { got, d, free: e.altKey });
  place(b, got.a, got.b, got.start);
  if (kind === 'clip' && side === 'r') {
    // What comes after moves along.
    for (const other of sheet.querySelectorAll('.clip')) if (other.piece.a > item.start) place(other, other.piece.a + got.by, other.piece.b + got.by);
  }
  say(got.say, e);
  hint(guide, got.hit);
  hint(slot, got.slot ?? null);
  if (got.show !== undefined) player.peek(sourceOf(item.src), Math.floor(got.show * item.speed + 1e-6));
  later();
}
function hint(e, f) {
  if (f === null || f === undefined) { e.remove(); return; }
  e.style.left = `${x(f)}px`;
  (e === slot ? $('[data-kind="clip"]', sheet) : sheet).append(e);
}
function say(text, e) {
  if (!text) { tip.remove(); return; }
  tip.textContent = text;
  tip.style.left = `${clamp(e.clientX, 60, innerWidth - 60)}px`;
  tip.style.top = `${e.clientY - 16}px`;
  if (!tip.isConnected) document.body.append(tip);
}

// At the sides the timeline runs along under the mouse, faster the further out it is.
const SIDE = 24;
let running = null;
function run(e, again) {
  const { left, right } = scroll.getBoundingClientRect();
  const by = e.clientX > right - SIDE ? e.clientX - right + SIDE : e.clientX < left + SIDE ? e.clientX - left - SIDE : 0;
  cancelAnimationFrame(running);
  if (!by) return;
  running = requestAnimationFrame(() => {
    const was = scroll.scrollLeft;
    scroll.scrollLeft += Math.sign(by) * clamp(Math.abs(by) / 6, 1, 14);
    if (scroll.scrollLeft !== was) { again(e); run(e, again); }
  });
}

function end() {
  cancelAnimationFrame(running);
  document.body.classList.remove('dragging');
  document.body.style.cursor = '';
  for (const e of [tip, guide, slot]) e.remove();
  drag = null;
  player.letGo();
}

sheet.addEventListener('pointerdown', (e) => {
  if (e.button || drag || !state.board || e.target.closest('.flag')) return;
  scroll.focus({ preventScroll: true });
  sheet.setPointerCapture(e.pointerId);
  const b = e.target.closest('.block');
  if (!b || b.piece.kind === 'caption') {
    if (b) player.seek(b.piece.a);
    else { if (!e.target.closest('.ruler')) choose(null); drag = { scrub: true }; player.pause(); player.seek(frameAt(e.clientX)); }
    return;
  }
  const edge = e.target.closest('.edge');
  drag = { block: b, kind: b.piece.kind, item: b.piece.item, side: edge ? (edge.classList.contains('l') ? 'l' : 'r') : 'move', x: e.clientX, scrolled: scroll.scrollLeft, moved: false, version: state.board.version };
});
sheet.addEventListener('pointermove', (e) => {
  if (!drag) return;
  if (drag.scrub) { player.seek(frameAt(e.clientX)); run(e, (m) => player.seek(frameAt(m.clientX))); return; }
  if (!drag.moved) {
    if (Math.abs(e.clientX - drag.x) < 4) return;
    drag.moved = true;
    player.back();
    player.pause();
    choose(drag.item.id);
    drag.block.classList.add('dragged');
    document.body.classList.add('dragging');
    document.body.style.cursor = drag.side === 'move' ? 'grabbing' : 'ew-resize';
  }
  pull(e);
  run(e, pull);
});
sheet.addEventListener('pointerup', (e) => {
  if (!drag) return;
  const { scrub, moved, got, item, kind, side, version, d, free } = drag;
  end();
  if (scrub) return;
  if (!moved && e.ctrlKey) { toggle(item.id); return; }
  if (!moved && e.shiftKey && reach(item.id)) return;
  if (!moved) { choose(item.id); if (side === 'move') player.seek(frameAt(e.clientX)); return; }
  // It stays where it was let go until the server has said how it is. When a change from before comes in
  // between, the same pull is done on what that made of the piece.
  const ops = () => (state.board.version === version || (kind === 'clip' && side === 'move') ? got.ops : PULLS[kind][side](pieces().find((y) => y.id === item.id), d, free).ops);
  if (got?.ops) edit(ops, item.id).then((done) => { if (!done) player.unpeek(); });
  else { player.unpeek(); build(); }
});
const cancel = () => { if (!drag) return false; const { scrub } = drag; end(); if (!scrub) { player.unpeek(); build(); } return true; };
sheet.addEventListener('pointercancel', cancel);
// The sheet holds on to the mouse, so the event does not say itself what it was on.
sheet.addEventListener('dblclick', (e) => { const b = document.elementFromPoint(e.clientX, e.clientY)?.closest('.word'); if (b) rewrite(b.piece.item); });

// ---- files that are dragged in

// Called when a file on the left is pressed. A click without moving calls click.
export function carry(e, source, click) {
  const from = [e.clientX, e.clientY];
  let ghost = null;
  let ops = null;
  const song = source.kind === 'audio';
  const aim = (m) => {
    const { left, right } = scroll.getBoundingClientRect();
    const { top, bottom } = $('#time').getBoundingClientRect();
    const over = m.clientX > left - 80 && m.clientX < right + 10 && m.clientY > top && m.clientY < bottom;
    for (const l of sheet.querySelectorAll('.lane')) l.classList.toggle('target', over && l.dataset.kind === (song ? 'song' : 'clip'));
    ops = null;
    if (!over) { hint(slot, null); hint(guide, null); say(null); return; }
    if (song) {
      const f = clamp(snap(frameAt(m.clientX), null, { free: m.altKey }).f, 0, Math.max(0, state.board.total - 1));
      hint(guide, f);
      say(clock(f, fps(), true), m);
      ops = `music ${source.id} at=${f}f duck=12`;
    } else {
      const next = state.board.clips[place4(m.clientX)];
      hint(slot, next?.start ?? state.board.total);
      ops = `add ${source.id}${source.kind === 'image' ? ' 0-4' : ''}${next ? ` before ${next.id}` : ''}`;
    }
  };
  const move = (m) => {
    if (!ghost) {
      if (Math.hypot(m.clientX - from[0], m.clientY - from[1]) < 6) return;
      const canvas = song ? null : el('canvas');
      ghost = el('div', { class: 'carried' }, el('div', { class: `pic ${song ? 'sound' : ''}` }, canvas ?? '♪'), el('span', {}, source.name));
      if (canvas) thumb(source, canvas, 96, 54);
      document.body.append(ghost);
      document.body.classList.add('dragging');
      document.body.style.cursor = 'grabbing';
      player.back();
    }
    ghost.style.left = `${m.clientX}px`;
    ghost.style.top = `${m.clientY}px`;
    aim(m);
    run(m, aim);
  };
  const off = () => {
    for (const [name, fn] of [['pointermove', move], ['pointerup', up], ['pointercancel', off], ['keydown', key]]) removeEventListener(name, fn, true);
    ghost?.remove();
    for (const l of sheet.querySelectorAll('.lane')) l.classList.remove('target');
    end();
  };
  const up = (u) => { const [clicked, what] = [!ghost, ops]; off(); if (clicked) click(u); else if (what) edit(what); };
  const key = (k) => { if (k.key === 'Escape') { k.stopPropagation(); off(); } };
  for (const [name, fn] of [['pointermove', move], ['pointerup', up], ['pointercancel', off], ['keydown', key]]) addEventListener(name, fn, true);
}

// ---- words of a title

// A box to write in, above a place on the screen; done is told what was written. Only Escape and
// "Vazgeç" throw it away: whoever clicks somewhere else is done.
let editor = null;
function write(text, spot, done) {
  const area = el('textarea', { rows: Math.min(5, text.split('\n').length + 1), 'aria-label': 'Yazı', placeholder: 'Ne yazsın?' });
  area.value = text;
  const shut = () => { editor = null; box.remove(); };
  const save = () => { const words = area.value.trim(); shut(); done(words); };
  const box = el('div', { class: 'editor' }, area, el('div', {}, el('button', { type: 'button', onclick: shut }, 'Vazgeç'), el('button', { type: 'button', class: 'main', onclick: save }, 'Tamam')));
  area.onkeydown = (e) => { if (e.key === 'Escape') shut(); if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); save(); } };
  editor = { box, save, shut };
  document.body.append(box);
  box.style.left = `${clamp(spot.left, 10, innerWidth - 310)}px`;
  box.style.top = `${Math.max(10, spot.top - box.offsetHeight - 8)}px`;
  area.focus();
  area.select();
}
addEventListener('pointerdown', (e) => { if (editor && !editor.box.contains(e.target)) editor.save(); }, true);
function rewrite(t) {
  const spot = sheet.querySelector(`.block[data-id="${t.id}"]`).getBoundingClientRect();
  write(t.text, spot, (words) => { if (words !== t.text) edit(words ? `settext ${t.id} text=${quoted(words)}` : `rmtext ${t.id}`, t.id); });
}

// ---- buttons above the timeline

const inside = (f = player.frame) => state.board?.clips.some((c) => f > c.start && f < c.start + len(c));
const heard = () => { const y = selected && !many && state.board && pieces().find((z) => z.id === selected); return y && y.src && sourceOf(y.src)?.audio ? y : null; };
// The clips last: what lies on one goes with it, and could not be named after that any more.
const RM = { o: 'rmover', t: 'rmtext', m: 'rmmusic', c: 'rm' };
const percent = (db) => `%${Math.round(100 * 10 ** (db / 20))}`;

export const actions = {
  split() { if (player.viewing) return; const f = player.frame; edit(() => inside(f) && `split ${f}f`); },
  remove() {
    if (!many) { if (selected) edit(`${RM[selected[0]]} ${selected}`, selected); return; }
    const ids = marked();
    edit(() => Object.entries(RM).map(([k, op]) => [op, ...pieces().map((y) => y.id).filter((id) => id[0] === k && ids.includes(id))]).filter((l) => l.length > 1).map((l) => l.join(' ')).join('; '));
  },
  title() {
    if (!state.board?.total) return;
    player.back();
    const at = player.frame;
    const { top } = $('[data-kind="word"]', sheet).getBoundingClientRect();
    write('', { left: here(), top }, async (words) => {
      if (!words) return;
      let had = null;
      const made = await edit(() => {
        const { total, texts, captions } = state.board;
        const a = Math.max(0, Math.min(at, total - fps()));
        had = new Set(texts.map((t) => t.id));
        // Where captions stand at the bottom, a title goes to the top.
        return `text ${quoted(words)} ${a}f-${Math.min(total, a + 3 * fps())}f${captions ? ' pos=top' : ''}`;
      });
      const t = made && state.board.texts.find((y) => !had.has(y.id));
      if (t) choose(t.id);
    });
  },
  note: () => writeNote(head),
  // The next piece, or the one before, in the order of the rows.
  next(by) {
    const all = pieces();
    const i = all.findIndex((y) => y.id === selected);
    const y = all[i < 0 ? (by > 0 ? 0 : all.length - 1) : clamp(i + by, 0, all.length - 1)];
    if (!y) return;
    choose(y.id);
    reveal(y.id);
  },
  cancel() { if (cancel()) return; const wasViewing = !!player.viewing; if (player.viewing) player.back(); if (many || !wasViewing) choose(null); },
  zoom(by) { zoomTo(clamp(zoom + by, 0, 1), here()); },
};
function tools() {
  $('#split').disabled = !inside() || !!player.viewing;
  $('#remove').disabled = !selected;
  $('#title').disabled = $('#remark').disabled = !state.board?.total;
  const t = !many && state.board?.texts.find((z) => z.id === selected);
  $('#spot').hidden = !t;
  letters(t);
  if (t) $('#spot select').value = t.pos; // any other place shows as none of the three
  // How it comes and goes, without the seconds that may be told with it.
  for (const [id, way] of [['#coming', t?.enter], ['#going', t?.leave]]) { $(id).hidden = !t; if (t) $(`${id} select`).value = (way ?? 'off').split(':')[0]; }
  const y = heard();
  $('#loud').hidden = !y;
  for (const [id, key, name] of [['#clearer', 'voice', 'Konuşmayı netleştir'], ['#evenly', 'level', 'Sesleri eşitle']]) {
    const plain = $(id);
    plain.hidden = !y || y.mute;
    if (!y) continue;
    plain.disabled = hearing !== null;
    plain.textContent = hearing === key ? 'Dinliyor' : name;
    plain.classList.toggle('on', !!y[key] && !plain.disabled);
    plain.setAttribute('aria-pressed', !!y[key]);
  }
  if (y && document.activeElement !== $('#loud input')) { $('#loud input').value = y.vol; }
  if (y) { $('#loud output').textContent = y.mute ? 'kapalı' : percent(Number($('#loud input').value)); $('#loud button').textContent = y.mute ? 'Sesi aç' : 'Sustur'; $('#loud input').disabled = y.mute; }
}
// Whether anybody speaks there is known only once the server has listened.
async function clearer() {
  const y = heard();
  if (!y) return;
  if (y.voice) { edit(`voice ${y.id} off`, y.id); return; }
  const lines = await listenTo('voice', `voice ${y.id}`, y.id);
  if (lines.some((l) => l.startsWith('note: there is no voice'))) {
    edit(`voice ${y.id} off`, y.id);
    toast('Burada konuşma duymadım, sesi olduğu gibi bıraktım.');
  } else if (lines.some((l) => l.startsWith('note: the noise in'))) toast('Bu kayıtta gürültü de var, konuşmayla birlikte duyulur. İstersen sağdaki sohbete "gürültüyü azalt" yaz.');
}
// Who is near and who is far shows only next to the others, so it is done for all clips at once.
async function evenly() {
  const y = heard();
  if (!y) return;
  const ids = state.board.clips.some((c) => c.id === y.id) ? 'all' : y.id;
  if (y.level) { edit(`level ${ids} off`, y.id); return; }
  const lines = await listenTo('level', `level ${ids}`, y.id);
  const silent = lines.filter((l) => l.startsWith('note: nobody is heard'));
  if (silent.some((l) => l.includes(` in ${y.src};`))) toast('Bu parçada konuşma duymadım, onun sesi olduğu gibi kaldı.');
}
async function listenTo(key, ops, id) {
  hearing = key;
  tools();
  try { return (await edit(ops, id))?.lines ?? []; } finally { hearing = null; tools(); }
}
let hearing = null; // what is listened for just now
$('#clearer').onclick = clearer;
$('#evenly').onclick = evenly;
$('#split').onclick = actions.split;
$('#remove').onclick = actions.remove;
$('#title').onclick = actions.title;
$('#remark').onclick = actions.note;
for (const [id, name] of [['#coming', 'in'], ['#going', 'out']]) $(`${id} select`).onchange = (e) => { edit(`settext ${selected} ${name}=${e.target.value}`, selected); };
$('#spot select').onchange = (e) => { edit(`settext ${selected} pos=${e.target.value}`, selected); };
$('#loud input').oninput = (e) => { $('#loud output').textContent = percent(Number(e.target.value)); };
// With the keys it goes step by step; only where it comes to rest is a change of the timeline.
let louder = null; // { id, db, timer }
const setLevel = () => { clearTimeout(louder.timer); const { id, db } = louder; louder = null; edit(`vol ${id} ${db}`, id); };
$('#loud input').onchange = (e) => {
  const y = heard();
  if (louder && louder.id !== y?.id) setLevel();
  if (!y) return;
  clearTimeout(louder?.timer);
  louder = { id: y.id, db: Number(e.target.value), timer: setTimeout(setLevel, last.keys ? 600 : 0) };
};
$('#loud button').onclick = () => { const y = heard(); if (y) edit(`${y.mute ? 'unmute' : 'mute'} ${y.id}`, y.id); };

// Where the playhead is on the screen, or the side it is beyond.
function here() {
  const { left, right } = scroll.getBoundingClientRect();
  return clamp(sheet.getBoundingClientRect().left + x(player.frame), left, right);
}
// Keeps what lies under the mouse where it is.
function zoomTo(z, clientX) {
  const f = frameAt(clientX);
  zoom = z;
  $('#zoom').value = Math.round(z * 100);
  build();
  scroll.scrollLeft += sheet.getBoundingClientRect().left + x(f) - clientX;
  paint();
}
$('#zoom').oninput = (e) => zoomTo(e.target.value / 100, here());
scroll.addEventListener('wheel', (e) => {
  if (drag) { e.preventDefault(); return; }
  if (e.ctrlKey) { e.preventDefault(); zoomTo(clamp(zoom - e.deltaY / 1400, 0, 1), e.clientX); return; }
  if (!e.shiftKey && Math.abs(e.deltaY) > Math.abs(e.deltaX) && scroll.scrollWidth > scroll.clientWidth && $('.rows').scrollHeight <= $('.rows').clientHeight) { e.preventDefault(); scroll.scrollLeft += e.deltaY; }
}, { passive: false });
scroll.addEventListener('scroll', later);
new ResizeObserver(() => { if (!drag) build(); }).observe(scroll);

player.onFrame((f) => { mark(f); if (!drag) $('#split').disabled = !inside(); });
player.onView(() => { tools(); for (const fn of listeners) fn(); });
onPictures(later);
let folder = null;
on(['board', 'house'], () => {
  if (state.house?.open !== folder) { folder = state.house?.open ?? null; [selected, many] = [null, null]; zoom = 0; $('#zoom').value = 0; editor?.shut(); clearTimeout(louder?.timer); louder = null; for (const fn of listeners) fn(); }
  if (drag && !drag.scrub) {
    if (state.board?.version === drag.version) return; // a file was read in; drawn when the piece is let go
    end(); // Claude changed the timeline: what the piece lay on is gone
  }
  build();
  for (const fn of listeners) fn();
});
