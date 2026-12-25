// Titles in the picture: a click on one opens everything about it on the right, and it can be pulled to another place.
import { $, clamp, el } from './tools.js';
import { edit, on, quoted, state } from './store.js';
import { player } from './player.js';
import { choose, chosen, onChoice } from './timeline.js';
import { change, fontOf, fontsAt } from './letters.js';
import { onSide, side, turnTo } from './side.js';

const line = (name, ...children) => el('div', { class: 'line' }, el('span', {}, name), ...children);
const COLOURS = { '#ffffff': 'Beyaz', '#000000': 'Siyah', '#ffd700': 'Sarı', '#ff8c00': 'Turuncu', '#e53935': 'Kırmızı', '#43a047': 'Yeşil', '#1e88e5': 'Mavi', '#ec407a': 'Pembe' };
const PLACES = { top: 'Üstte', center: 'Ortada', bottom: 'Altta' };

let captions = false; // whether it is about the captions, which are no piece of the timeline
// What the panel is about: the title that is selected, or the captions if one of them was clicked.
export function title() {
  const { board } = state;
  if (!board) return null;
  if (captions) return board.captions && { id: 'captions', ...board.captions.look };
  return (!player.viewing && board.texts.find((t) => t.id === chosen())) || null;
}
const set = (what) => { const it = title(); if (!it) return; show(it); change(it.id, what); };
// Something is changed where it can be seen.
function show(it) {
  player.pause();
  if (it.id !== 'captions' && (player.frame < it.start || player.frame >= it.end)) player.seek(it.start + Math.floor((it.end - it.start) / 2));
}

// ---- the panel

const words = el('textarea', { id: 'says', rows: 2, 'aria-label': 'Yazı', placeholder: 'Ne yazsın?' });
const keep = el('button', { type: 'button', id: 'saysit', class: 'main', hidden: true, onclick: () => said() }, 'Tamam');
let about = null; // the title the words in the box belong to
let typed = false; // something was written there that is not on its way yet
let sent = null; // what is on its way
function said() {
  const t = state.board?.texts.find((x) => x.id === about);
  const now = words.value.trim();
  keep.hidden = true;
  if (!typed) return;
  typed = false;
  if (!t || now === t.text.trim()) return;
  if (!now) { words.value = t.text; return; } // to take it away there is a button
  if (t.id === chosen()) show(t);
  const mine = sent = {};
  edit(`settext ${t.id} text=${quoted(now)}`, t.id).then(() => { if (sent === mine) { sent = null; fillTitle(); } });
}
const grow = () => { words.rows = clamp(words.value.split('\n').length + 1, 2, 6); };
words.oninput = () => { typed = true; grow(); keep.hidden = words.value.trim() === state.board?.texts.find((x) => x.id === about)?.text.trim(); };
words.onkeydown = (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); said(); }
  if (e.key === 'Escape') { typed = false; words.value = state.board?.texts.find((x) => x.id === about)?.text ?? ''; words.blur(); }
};
words.onblur = said;

const toggle = (id, text, name, key) => el('button', { type: 'button', id, title: name, 'aria-label': name, onclick: () => set(`${key}=${title()[key] ? 0 : 1}`) }, text);
const [bold, italic] = [toggle('bold', 'K', 'Kalın', 'bold'), toggle('italic', 'E', 'Eğik', 'italic')];
const font = el('button', { type: 'button', id: 'whichfont', title: 'Başka font seç', onclick: () => fontsAt(font) });
const size = el('input', { type: 'range', min: 20, max: 250, step: 2, 'aria-label': 'Boyu' });
let pulled = null; // { id, px, timer }: where the slider stands, until it comes to rest
const rest = () => { if (!pulled) return; const { id, px, timer } = pulled; clearTimeout(timer); pulled = null; change(id, `size=${px}`); };
size.oninput = () => {
  const it = title();
  if (!it) return;
  if (pulled?.id !== it.id) rest(); else clearTimeout(pulled.timer);
  show(it);
  pulled = { id: it.id, px: Math.max(8, Math.round((size.value * state.board.canvas.h) / 1000)), timer: setTimeout(rest, 400) };
};
const dots = el('div', { class: 'dots', role: 'group', 'aria-label': 'Rengi' }, Object.entries(COLOURS).map(([rgb, name]) => {
  const b = el('button', { type: 'button', title: name, 'aria-label': name, 'data-rgb': rgb, onclick: () => set(`color=${rgb}`) });
  b.style.setProperty('--dot', rgb);
  return b;
}));
const other = el('input', { type: 'color', 'aria-label': 'Başka renk', title: 'Başka renk', onchange: () => set(`color=${other.value}`) });
dots.append(other);
const tick = (id, text, key, yes, no) => { const box = el('input', { type: 'checkbox', id, onchange: () => set(`${key}=${box.checked ? yes : no}`) }); return [box, el('label', { class: 'tick' }, box, text)]; };
const [box, boxed] = tick('boxed', 'Arkasında koyu kutu', 'box', 1, 0);
// How thick the edge of the letters is and how dark their shadow; the colours of the edge and of the box.
const slide = (key, name, most, say) => {
  let timer = null;
  const input = el('input', { type: 'range', id: key, min: 0, max: most, step: 1, 'aria-label': name });
  input.oninput = () => { const it = title(); if (!it) return; clearTimeout(timer); show(it); input.busy = true; timer = setTimeout(() => { input.busy = false; change(it.id, say(it)); }, 400); };
  return input;
};
const tint = (id, name, say) => { const input = el('input', { type: 'color', id, title: name, 'aria-label': name }); input.onchange = () => { const it = title(); if (it) set(say(it)); }; return input; };
const edge = slide('edge', 'Kenar kalınlığı', 25, () => `outline=${edge.value}:${edgeRgb.value}`);
const edgeRgb = tint('edgergb', 'Kenar rengi', (it) => `outline=${it.edge || 7}:${edgeRgb.value}`);
const shade = slide('shade', 'Gölge', 100, () => `shadow=${shade.value}`);
const boxRgb = tint('boxrgb', 'Kutunun rengi', (it) => `box=${boxRgb.value}:${it.boxSeen}`);
boxed.append(boxRgb);
const barRgb = tint('barrgb', 'Çizginin rengi', () => `bar=${barRgb.value}`);
const bar = line('Çizgisi', barRgb);
const [soft, softly] = tick('softly', 'Yumuşak belirsin, yumuşak kaybolsun', 'fade', 0.4, 0);
const spots = el('div', { class: 'row', id: 'spots' }, Object.entries(PLACES).map(([pos, name]) => el('button', { type: 'button', 'data-pos': pos, onclick: () => set(`pos=${pos}`) }, name)));
const ways = ([id, name, key]) => {
  const list = $(`#${id} select`).cloneNode(true);
  list.onchange = () => set(`${key}=${list.value}`);
  return [list, el('label', { class: 'way' }, el('span', {}, name), list)];
};
const [[come, comes], [go, goes]] = [['coming', 'Gelişi', 'in'], ['going', 'Gidişi', 'out']].map(ways);
const gone = el('button', { type: 'button', id: 'notitle', onclick: () => { const it = title(); if (it) edit(it.id === 'captions' ? 'captions off' : `rmtext ${it.id}`); } });
const what = el('b', { class: 'which' });
const hint = el('p', { class: 'soft' });
const panel = el('div', { class: 'title', hidden: true },
  el('div', { class: 'who' }, what, words, el('div', { class: 'row' }, keep)),
  el('div', { class: 'set' }, line('Fontu', font), line('Biçimi', el('div', { class: 'row' }, bold, italic)), line('Boyu', size), line('Rengi', dots), bar, line('Kenarı', el('div', { class: 'pair' }, edge, edgeRgb)), line('Gölgesi', shade), boxed),
  el('div', { class: 'set' }, line('Yeri', spots), hint),
  el('div', { class: 'set' }, comes, goes, softly),
  el('div', { class: 'row end' }, gone));
$('#look').append(panel);

const press = (b, yes) => { b.classList.toggle('on', !!yes); b.setAttribute('aria-pressed', !!yes); };
// Shows it; tells whether there is one, for then the panel for the picture has to give way.
export function fillTitle() {
  const it = title();
  $('#look-tab').textContent = it ? 'Yazı' : 'Görüntü';
  panel.hidden = !it;
  if (it?.id !== about) { said(); about = it?.id ?? null; [typed, sent] = [false, null]; words.value = it?.text ?? ''; keep.hidden = true; }
  if (!it) return false;
  const all = it.id === 'captions';
  what.textContent = all ? 'Altyazılar' : 'Yazı';
  words.hidden = all;
  // It shows what the title says, whoever wrote it, unless something else is being written.
  if (!all && !typed && !sent && words.value !== it.text) words.value = it.text;
  grow();
  font.textContent = fontOf(it) ?? 'Seç';
  press(bold, it.bold);
  press(italic, it.italic);
  if (!pulled) size.value = Math.round((1000 * it.size) / state.board.canvas.h);
  for (const b of dots.querySelectorAll('button')) press(b, b.dataset.rgb === it.rgb);
  other.value = it.rgb;
  box.checked = it.box;
  if (!edge.busy) edge.value = it.edge;
  if (!shade.busy) shade.value = it.shadow;
  [edgeRgb.value, boxRgb.value, barRgb.value] = [it.edgeRgb, it.boxRgb, it.bar ?? '#000000'];
  boxRgb.hidden = !it.box;
  bar.hidden = !it.bar;
  soft.checked = !!it.fade;
  for (const b of spots.children) press(b, b.dataset.pos === it.pos);
  hint.textContent = all ? 'Sözleri konuşmadan alınıyor. Yanlış yazılan bir kelime varsa sohbette söyle.' : 'Yazıyı resmin üstünde tutup istediğin yere de çekebilirsin.';
  come.value = (it.enter ?? 'off').split(':')[0];
  go.value = (it.leave ?? 'off').split(':')[0];
  for (const e of [goes, softly]) e.hidden = all || !!it.bar;
  // A name comes out from behind its bar on its box, and in no other way.
  for (const e of [comes, boxed]) e.hidden = !!it.bar;
  gone.textContent = all ? 'Altyazıları kaldır' : 'Yazıyı sil';
  return true;
}

// ---- in the picture

const sheet = $('#titles');
const here = () => {
  const { board } = state;
  if (!board || player.viewing) return [];
  const f = player.frame;
  const now = board.captions?.items.find((c) => c.area && c.start <= f && c.end > f);
  return [...board.texts.filter((t) => t.area && t.start <= f && t.end > f), ...(now ? [{ ...now, id: 'captions' }] : [])];
};
const place = (e, [l, t, r, b]) => { for (const [k, v] of Object.entries({ left: l, top: t, width: r - l, height: b - t })) e.style.setProperty(k, `${v * 100}%`); };
let drawn = '';
let hand = null; // the title that is being pulled
function outline() {
  if (hand) return;
  const list = here();
  const it = title();
  const key = JSON.stringify([list.map((t) => [t.id, t.area]), it?.id]);
  if (key === drawn) return;
  drawn = key;
  sheet.replaceChildren(...list.map((t) => { const e = el('div', { 'data-id': t.id, class: t.id === it?.id ? 'on' : '', title: 'Değiştirmek için tıkla, taşımak için çek' }); place(e, t.area); return e; }));
}

function pick(id) {
  player.pause();
  choose(id === 'captions' ? null : id);
  captions = id === 'captions';
  turnTo('look');
  outline();
}
sheet.onclick = (e) => { e.stopPropagation(); };
sheet.onpointerdown = (e) => {
  const block = e.target.closest('[data-id]');
  const t = block && e.button === 0 && here().find((x) => x.id === block.dataset.id);
  if (!t) return;
  e.preventDefault();
  const frame = sheet.getBoundingClientRect();
  const [l, u, r, b] = t.area;
  const [x, y] = [e.clientX, e.clientY];
  const mine = hand = { moved: false };
  player.pause();
  block.setPointerCapture(e.pointerId);
  const to = (m) => {
    const [w, h] = [r - l, b - u];
    let cx = clamp((l + r) / 2 + (m.clientX - x) / frame.width, Math.min(0.5, w / 2), Math.max(0.5, 1 - w / 2));
    const cy = clamp((u + b) / 2 + (m.clientY - y) / frame.height, Math.min(0.5, h / 2), Math.max(0.5, 1 - h / 2));
    if (Math.abs(cx - 0.5) < 0.015) cx = 0.5; // the middle is what is mostly meant
    return { cx, cy, area: [cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2] };
  };
  const move = (m) => {
    if (!mine.moved && Math.hypot(m.clientX - x, m.clientY - y) < 4) return;
    mine.moved = true;
    const { cx, area } = to(m);
    place(block, area);
    sheet.classList.toggle('middle', cx === 0.5);
  };
  const end = async (m) => {
    for (const [name, fn] of [['pointermove', move], ['pointerup', end], ['pointercancel', end]]) block.removeEventListener(name, fn);
    sheet.classList.remove('middle');
    const { moved } = mine;
    if (m.type === 'pointercancel' || !moved) hand = null;
    drawn = '';
    if (m.type === 'pointercancel') { outline(); return; }
    pick(t.id);
    if (!moved) { if (t.id !== 'captions') { words.focus(); words.select(); } return; }
    const { cx, cy } = to(m);
    const at = (v) => `${Math.round(v * 1000) / 10}%`;
    await change(t.id, `pos=${at(cx)},${at(cy)}`);
    if (hand === mine) hand = null; // or the next one is being pulled already
    drawn = '';
    outline();
  };
  for (const [name, fn] of [['pointermove', move], ['pointerup', end], ['pointercancel', end]]) block.addEventListener(name, fn);
};
// Captions are one thing, whichever of them is clicked in their row.
$('.sheet').addEventListener('pointerdown', (e) => { if (!e.button && e.target.closest('.block.caption')) pick('captions'); });
player.onFrame(outline);
player.onView(outline);
onChoice((other) => { if (other || player.viewing) captions = false; outline(); });
onSide(() => { if (side() !== 'look') said(); });
on(['board', 'house'], () => { if (!state.board?.captions) captions = false; outline(); });
