// The panel for the picture: light, colours, ready looks, how it is turned and cut. What is pulled here is
// seen at once, and it becomes one change of the timeline when it is let go.
import { $, act, clamp, el, post, toast } from './tools.js';
import { edit, on, quoted, settled, state } from './store.js';
import { player } from './player.js';
import { choose, chosen, named, onChoice } from './timeline.js';
import { drawFrame, onPictures, stripFor } from './pictures.js';
import { draft } from './draft.js';
import { cutOut } from './crop.js';
import { onSide, side, turnTo } from './side.js';
import { fillTitle, title } from './title.js';
import { mirrored, SHAPES, turned } from '/kurgu/geometry.mjs';
import { shader } from '/kurgu/shade.mjs';
import { EFFECTS, lookOf, LOOKS } from '/kurgu/tone.mjs';

const NAMES = { film: 'Film', cinema: 'Sinema', golden: 'Altın saat', cold: 'Soğuk', night: 'Gece', vintage: 'Eski', matte: 'Mat', vivid: 'Canlı', pastel: 'Pastel', bleach: 'Soluk', sepia: 'Sepya', bw: 'Siyah beyaz', noir: 'Kara film' };
const FAMILIES = { red: ['Kırmızı', '#e5484d'], orange: ['Turuncu', '#f0883e'], yellow: ['Sarı', '#e8c33c'], green: ['Yeşil', '#4fae5a'], aqua: ['Turkuaz', '#3fb8b0'], blue: ['Mavi', '#4a83e8'], purple: ['Mor', '#8f63d8'], pink: ['Pembe', '#dd5fa5'] };
const BENT = ['curve', 'shadowtint', 'highlighttint', 'only']; // only Claude sets these

// ---- what is set: the photo that is looked at, else the piece that is selected, else the clip at the playhead

const flying = []; // changes that were asked for and are not there yet: { what, ids, to, tell }
const listOf = (what) => { const { clips, overs, sources } = state.board; return what === 'photo' ? sources.filter((s) => s.kind === 'image' && !s.made) : what === 'over' ? overs : clips; };
const after = (x, what, changes) => changes.reduce((y, f) => (f.what === what && f.to && f.ids.includes(x.id) ? f.to(y) : y), { ...x, tone: x.tone ?? {}, shape: x.shape ?? {} });

// A piece as it will be when all is through that was asked for; null if it is gone.
function piece(what, id) {
  const x = listOf(what).find((y) => y.id === id);
  if (!x) return null;
  return { ...after(x, what, flying), what, ...(what === 'photo' ? { src: id } : what === 'clip' ? { end: x.start + x.out - x.in } : {}) };
}
function thing() {
  const { board } = state;
  if (!board) return null;
  if (player.viewing) return piece('photo', player.viewing) ?? { ...board.sources.find((s) => s.id === player.viewing), what: 'file' };
  return piece('over', chosen()) ?? piece('clip', chosen()) ?? piece('clip', board.clips.findLast((c) => c.start <= player.frame)?.id);
}
const nothing = (it) => !it || it.what === 'file';

// How much is set at once: this one, all of the same recording, or everything. A recording that was cut
// into parts looks like one, so that is where it starts.
let wide = null; // what the user chose: { of, reach }
const sort = (it) => `${it.what} ${it.src}`;
function reaches(it) {
  if (it.what === 'over') return { one: [it.id] };
  const all = listOf(it.what);
  const same = it.what === 'photo' ? [it] : all.filter((c) => c.src === it.src);
  const names = (list) => list.map((x) => x.id);
  return { one: [it.id], ...(same.length > 1 ? { src: names(same) } : {}), ...(all.length > same.length ? { all: names(all) } : {}) };
}
function reachOf(it) {
  const there = reaches(it);
  return wide?.of === sort(it) && there[wide.reach] ? wide.reach : there.src ? 'src' : 'one';
}
const idsOf = (it) => reaches(it)[reachOf(it)];

// ---- changes: to tells how a piece will be, and tell says it in the language of kurgu for those that are
// changed together. slow: only the server knows how it will be, and it takes its time.

const words = (set) => Object.entries(set).map(([k, v]) => `${k}=${/[\s;']/.test(v) ? quoted(v) : v}`).join(' ');
const verb = (what) => (what === 'photo' ? 'photo' : 'color');
const toned = (set) => ({ to: (x) => ({ ...x, tone: { ...x.tone, ...set } }), tell: (what, ids) => `${verb(what)} ${ids} ${words(set)}`, drawn: Object.keys(set).some((k) => EFFECTS.includes(k)) });
// change gives what becomes of the shape of a piece. Those that end up alike are said together.
const shaped = (change) => ({
  to: (x) => ({ ...x, shape: { ...x.shape, ...change(x) } }), drawn: true,
  tell: (what, ids, list) => {
    const alike = [...Map.groupBy(list, (x) => words(change(x)))];
    return alike.map(([set, some]) => `${{ photo: 'photo', over: 'setover' }[what] ?? 'fit'} ${alike.length > 1 ? some.map((x) => x.id).join(' ') : ids} ${set}`).join('; ');
  },
});
const framed = (frame) => ({ to: (x) => ({ ...x, frame }), tell: (what, ids) => `photo ${ids} frame=${frame}`, drawn: true });
// As it was filmed. That of a photo takes everything back.
const cleared = (what) => ({ to: (x) => ({ ...x, tone: {}, ...(what === 'photo' ? { shape: {}, frame: undefined, areas: undefined } : {}) }), tell: (_, ids) => `${verb(what)} ${ids} off`, drawn: what === 'photo' });
const colourless = { to: (x) => ({ ...x, tone: {} }), tell: (what, ids, list) => `${verb(what)} ${ids} ${words(Object.fromEntries([...list.flatMap((x) => Object.keys(x.tone)), 'light'].map((k) => [k, 0])))}` };
const automatic = { tell: (what, ids) => `${verb(what)} ${ids} auto`, slow: true };
// Held still, the trembling of a hand taken out.
const calmed = { tell: (_, ids) => `steady ${ids}`, slow: true };
const shaking = { to: (x) => ({ ...x, steady: undefined }), tell: (_, ids) => `steady ${ids} off`, drawn: true };
const unmarked = { to: (x) => ({ ...x, areas: undefined }), tell: (what, ids, list) => `area ${list.filter((x) => x.areas).map((x) => x.id).join(' ')} off`, drawn: true };

// A change as kurgu is told, for those of its pieces that are there, on top of these other changes.
function told({ what, ids, tell }, others = []) {
  const all = listOf(what);
  const list = all.filter((x) => ids.includes(x.id)).map((x) => after(x, what, others));
  return list.length ? tell(what, list.length > 1 && list.length === all.length ? 'all' : list.map((x) => x.id).join(' '), list) : '';
}
// The same for one after the other.
const toldAll = (changes) => changes.map((f, k) => !f.slow && told(f, changes.slice(0, k))).filter(Boolean).join('; ') || undefined;

// Shows how it would be. What is on its way may not be there yet for the server, so it is told that too.
function attempt(it, change) {
  draft.show(it, change.drawn ? null : change.to(it).tone, toldAll([...flying, { ...change, what: it.what, ids: idsOf(it) }]));
}
// Shows how it is, or will be when all is through; that is not always what the preview has.
function asIs() {
  const it = thing();
  if (nothing(it) || (!flying.length && player.current)) { player.clear(); return; }
  draft.show(it, flying.some((f) => f.drawn) ? null : it.tone, toldAll(flying));
  if (!flying.length) draft.made();
}
// Makes a change. What was tried stays to be seen until the preview has it.
async function make(it, change) {
  const mine = { ...change, what: it.what, ids: idsOf(it) };
  flying.push(mine);
  fill();
  const done = await edit(() => told(mine));
  flying.splice(flying.indexOf(mine), 1);
  if (!hand && !comparing) { if (!done) asIs(); else if (!flying.length) draft.made(); }
  fill();
  return done;
}
const doIt = (change) => { finish(); const it = begin(); if (!it) return; const what = typeof change === 'function' ? change(it) : change; attempt(it, what); make(it, what); };

// Before something is set the video stands still, at a place where it can be seen.
function begin() {
  const it = thing();
  if (nothing(it)) return null;
  player.pause();
  if (it.what !== 'photo' && (player.frame < it.start || player.frame >= it.end)) player.seek(it.start + Math.min(Math.floor((it.end - it.start) / 2), state.board.canvas.fps));
  return it;
}

// ---- sliders

const rows = [];
let hand = null; // the slider that is being set: { row, it, value, mouse, timer }
// of gives the value a piece has, and to the change that gives it another one.
function slider(name, { key, min = -100, max = 100, step = 1, rest = 0, unit = '', of, to, title }) {
  const input = el('input', { type: 'range', min, max, step, 'aria-label': name });
  const out = el('button', { type: 'button', class: 'value', title: 'Eski haline döndür', 'aria-label': `${name}, eski haline döndür` });
  const row = { key, of, to, e: el('div', { class: 'slide', 'data-key': key, title }, el('span', {}, name), input, out) };
  row.set = (v) => {
    const at = (x) => `${((x - min) / (max - min)) * 100}%`;
    input.value = v;
    out.textContent = `${v > 0 && min < 0 ? '+' : ''}${Number(v).toLocaleString('tr')}${unit}`;
    out.disabled = Number(v) === rest;
    row.e.style.setProperty('--a', at(Math.min(v, clamp(0, min, max))));
    row.e.style.setProperty('--b', at(Math.max(v, clamp(0, min, max))));
  };
  const grab = (mouse) => { finish(); const it = begin(); if (it) hand = { row, it, mouse }; };
  input.addEventListener('pointerdown', () => grab(true));
  input.addEventListener('input', () => {
    if (hand?.row !== row) grab(false);
    const it = hand && piece(hand.it.what, hand.it.id);
    if (!it) { hand = null; fill(); return; }
    hand.value = Number(input.value);
    row.set(hand.value);
    if (key === 'straighten') stage.classList.add('lines');
    attempt(it, to(hand.value, it));
  });
  // With the keys it goes step by step; only where it comes to rest is a change.
  input.addEventListener('change', () => { if (hand?.row !== row) return; clearTimeout(hand.timer); if (hand.mouse) finish(); else hand.timer = setTimeout(finish, 600); });
  for (const e of ['pointerup', 'pointercancel']) input.addEventListener(e, () => setTimeout(() => { if (hand?.row === row && hand.mouse) finish(); }));
  input.addEventListener('blur', () => { if (hand?.row === row) finish(); });
  out.onclick = () => doIt((it) => to(rest, it));
  rows.push(row);
  return row.e;
}
// Makes what the slider in hand stands at a change. Without one there is nothing to do.
export function finish() {
  if (!hand) return;
  const { row, it: { what, id }, value, timer } = hand;
  clearTimeout(timer);
  hand = null;
  stage.classList.remove('lines');
  if (value === undefined) return;
  const it = piece(what, id);
  if (it && value !== row.of(it)) make(it, row.to(value, it)); else { asIs(); fill(); }
}

const tone = (key, name, more) => slider(name, { key, ...more, of: (it) => it.tone[key] || 0, to: (v) => toned({ [key]: v }) });
const effect = (key, name, more) => tone(key, name, { min: 0, ...more });

// ---- the groups

const keysOf = {};
function group(id, name, keys, children, { open = false } = {}) {
  keysOf[id] = keys;
  const reset = el('button', { type: 'button', class: 'reset', onclick: (e) => { e.preventDefault(); restore(id); } }, 'Sıfırla');
  return el('details', { 'data-group': id, open }, el('summary', {}, name, reset), el('div', {}, children));
}
const STRAIGHT = { turn: 0, flip: 0, lens: 0, upright: 0, straighten: 0, crop: 0 };
// How far things lean back: the first of two numbers. Four corners that Claude named are none.
const leanOf = (v) => { const n = String(v || '0').split(','); return n.length > 2 ? 0 : Number(n[0]); };
const leaning = (was, v) => { const n = String(was || '0').split(','); const wide = n.length === 2 ? Number(n[1]) : 0; return v || wide ? `${v},${wide}` : 0; };
const restore = (id) => doIt(id === 'shape' ? shaped(() => STRAIGHT) : toned(Object.fromEntries(keysOf[id].map((k) => [k, 0]))));

// Ready looks, each on a small picture of what is being set.
const TILE = [84, 48];
const tiles = new Map();
const looks = el('div', { id: 'looks' });
const tile = (name, text, canvas = true) => {
  const b = el('button', { type: 'button', 'data-look': name, title: text, onclick: () => wear(name) }, canvas ? el('canvas', { width: TILE[0], height: TILE[1] }) : null, el('span', {}, text));
  tiles.set(name, b);
  return b;
};
const wear = (name) => doIt(toned({ look: name || 0 }));
const much = slider('Gücü', {
  key: 'much', min: 0, rest: 100, of: (it) => (it.tone.look ? lookOf(it.tone.look).much : 100),
  to: (v, it) => { const { name } = lookOf(it.tone.look || ''); return toned({ look: !v || !name ? 0 : v === 100 ? name : `${name}:${v}` }); },
});

// One colour and not the others.
let family = 'blue';
const dots = el('div', { id: 'family', role: 'group', 'aria-label': 'Hangi renk' }, Object.entries(FAMILIES).map(([id, [name, css]]) => { const b = el('button', { type: 'button', 'data-family': id, title: name, 'aria-label': name, onclick: () => { finish(); family = id; fill(); } }); b.style.setProperty('--dot', css); return b; }));
const single = (part, name) => slider(name, { key: `one.${part}`, of: (it) => it.tone[`${family}.${part}`] || 0, to: (v) => toned({ [`${family}.${part}`]: v }) });

const press = (id, text, title, onclick) => el('button', { type: 'button', id, title, 'aria-label': /\w/.test(text) ? null : title, onclick }, text);
const stage = $('#stage .picture');
const cutting = el('div', { id: 'cutting', hidden: true });

const frameOf = (it) => { const [size, colour = 'white'] = String(it.frame || 0).split(':'); return { size: Number(size), colour }; };
const border = (it, size, colour = frameOf(it).colour) => framed(size ? `${size}:${colour}` : 0);
const paper = (name, colour) => el('button', { type: 'button', 'data-frame': colour, onclick: () => doIt((it) => border(it, frameOf(it).size || 4, colour)) }, name);

const which = el('b', { class: 'which' });
const reach = el('select', { id: 'reach', 'aria-label': 'Hangileri değişsin', onchange: () => { finish(); const it = thing(); if (!nothing(it)) wide = { of: sort(it), reach: reach.value }; fill(); } });
const inside = el('button', { type: 'button', id: 'inside', class: 'plain', onclick: () => { const it = thing(); const s = state.board.sources.find((x) => x.id === it.src); if (s) player.view(s); } }, 'Fotoğrafın kendisini düzenle');
// A button for what only the server can tell: it has a look, and says so if there was nothing to do.
function looker(id, name, title, change, nothingToDo) {
  const e = press(id, name, title, async () => {
    finish();
    const it = begin();
    if (!it) return;
    e.disabled = true;
    e.textContent = 'Bakıyor';
    const had = state.board.mark;
    const done = await make(it, change);
    e.disabled = false;
    e.textContent = name;
    if (done && state.board.mark === had) toast(nothingToDo);
  });
  return e;
}
const auto = looker('auto', 'Kendiliğinden düzelt', 'Işığı ve rengi resme bakıp kendi ayarlar', automatic, 'Işığı ve rengi iyi görünüyor, bir şey değiştirmedim.');
const calm = looker('calm', 'Titremeyi gider', 'Elde çekilen görüntüyü sabit durur gibi gösterir, kenarlarından biraz keser', calmed, 'Bu görüntü titremiyor, bir şey değiştirmedim.');
// Held down it shows how it was filmed.
const before = press('before', 'Öncesi', 'Basılı tut: renk ayarları olmadan nasıl görünüyor');
let comparing = false;
function compare(yes) {
  if (yes === comparing) return;
  finish();
  const it = yes ? begin() : thing();
  comparing = yes && !!it;
  if (comparing) attempt(it, colourless); else asIs();
}
before.addEventListener('pointerdown', (e) => { if (e.button === 0) { before.setPointerCapture(e.pointerId); compare(true); } });
for (const e of ['pointerup', 'pointercancel', 'blur']) before.addEventListener(e, () => compare(false));
before.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); compare(true); } });
before.addEventListener('keyup', () => compare(false));

const undone = (id, text, change) => el('p', { id, class: 'also', hidden: true }, el('span', {}, text), el('button', { type: 'button', class: 'plain', onclick: () => doIt(change) }, 'Kaldır'));
const saved = el('p', { id: 'savedphoto', class: 'also', role: 'status', hidden: true });
const save = press('savephoto', 'Fotoğrafı kaydet', 'Düzenlenmiş halini tam boyda yeni bir dosya olarak kaydeder', async () => {
  finish();
  const it = thing();
  if (it?.what !== 'photo') return;
  save.disabled = true;
  save.textContent = 'Kaydediliyor';
  try {
    await settled();
    const { name } = await post('savePhoto', { id: it.id });
    saved.replaceChildren(el('span', {}, `Kaydedildi: ${name}`), el('button', { type: 'button', class: 'plain', onclick: () => act('showPhoto', { name }) }, 'Klasörde göster'));
    saved.hidden = false;
    saved.dataset.of = it.id;
  } catch (e) { toast(e.message); }
  save.disabled = false;
  save.textContent = 'Fotoğrafı kaydet';
});

const empty = el('div', { class: 'empty' }, el('p'), el('button', { type: 'button', onclick: () => { if (player.viewing) $('#use').click(); else $('#addfiles').click(); } }));
const body = el('div', { class: 'body' },
  el('div', { class: 'who' }, which, reach, inside, el('div', { class: 'row' }, auto, before)),
  group('look', 'Hazır görünüm', ['look'], [looks, much], { open: true }),
  group('light', 'Işık', ['light', 'contrast', 'highlights', 'shadows', 'whites', 'blacks'], [
    tone('light', 'Parlaklık'), tone('contrast', 'Kontrast'), tone('highlights', 'Parlak yerler'), tone('shadows', 'Koyu yerler'), tone('whites', 'Beyazlar'), tone('blacks', 'Siyahlar'),
  ], { open: true }),
  group('colour', 'Renk', ['warmth', 'tint', 'saturation', 'vibrance'], [
    tone('warmth', 'Sıcaklık'), tone('tint', 'Yeşil, pembe'), tone('saturation', 'Doygunluk'), tone('vibrance', 'Canlılık', { title: 'Soluk renkleri güçlendirir, zaten güçlü olanlara az dokunur' }),
  ], { open: true }),
  group('shape', 'Döndür ve kırp', SHAPES, [
    el('div', { class: 'row' }, press('cut', 'Kırp', 'Resmin bir bölümünü seç', () => cut()),
      press('turnleft', '↺', 'Sola döndür', () => doIt(shaped((x) => turned(x.shape, 270)))), press('turnright', '↻', 'Sağa döndür', () => doIt(shaped((x) => turned(x.shape, 90)))), press('mirror', '⇋', 'Aynala: sağ ile sol yer değiştirir', () => doIt(shaped((x) => mirrored(x.shape, 'h'))))),
    cutting,
    slider('Mercek eğriliği', { key: 'lens', min: -100, max: 100, step: 1, of: (it) => it.shape.lens || 0, to: (v) => shaped(() => ({ lens: v })) }),
    slider('Yatan binayı doğrult', { key: 'upright', min: -40, max: 40, step: 1, of: (it) => leanOf(it.shape.upright), to: (v) => shaped((x) => ({ upright: leaning(x.shape.upright, v) })) }),
    slider('Eğriliği düzelt', { key: 'straighten', min: -20, max: 20, step: 0.5, unit: '°', of: (it) => it.shape.straighten || 0, to: (v) => shaped(() => ({ straighten: v })) }),
    el('div', { class: 'row' }, calm),
  ], { open: true }),
  group('one', 'Tek renk', Object.keys(FAMILIES).flatMap((f) => ['hue', 'saturation', 'light'].map((p) => `${f}.${p}`)), [dots, single('hue', 'Tonu'), single('saturation', 'Doygunluğu'), single('light', 'Açıklığı')]),
  group('mend', 'Düzelt', ['dehaze', 'smooth', 'skin'], [
    effect('dehaze', 'Pusu aç', { title: 'Sis, duman, kirli cam' }), effect('smooth', 'Karıncalanmayı gider', { title: 'Karanlıkta çekilen görüntü için; son hali hazırlamak uzar' }), effect('skin', 'Teni yumuşat', { title: 'Göz, kaş ve saç net kalır' }),
  ]),
  group('detail', 'Ayrıntı', ['sharpen', 'clarity', 'blur', 'glow', 'vignette', 'grain'], [
    effect('sharpen', 'Keskinlik'), effect('clarity', 'Belirginlik'), effect('blur', 'Bulanıklık'), effect('glow', 'Parıltı'), effect('vignette', 'Köşe karartma', { min: -100 }), effect('grain', 'Kumlanma', { title: 'Eski filmlerdeki gibi' }),
  ]),
  group('frame', 'Çerçeve', [], [
    slider('Kalınlığı', { key: 'frame', min: 0, max: 20, step: 0.5, of: (it) => frameOf(it).size, to: (v, it) => border(it, v) }),
    el('div', { class: 'row', id: 'papers' }, paper('Beyaz', 'white'), paper('Siyah', 'black')),
  ]),
  undone('bent', 'Sohbette ışık eğrisi, ayrı bir renk tonu ya da tek renk ayarlanmış.', toned(Object.fromEntries(BENT.map((k) => [k, 0])))),
  undone('steady', 'Titremesi giderildi, bunun için kenarlardan biraz kesildi.', shaking),
  undone('areas', 'Resmin bir yerine ayrı ayar yapılmış (gizleme gibi).', unmarked),
  el('div', { class: 'row' }, save, press('plainly', 'Bütün renk ayarlarını sil', null, () => doIt((it) => cleared(it.what)))), saved);
$('#look').append(empty, body);
const groups = Object.fromEntries([...body.querySelectorAll('details')].map((d) => [d.dataset.group, d]));

// ---- cutting out a part

let cutter = null;
async function cut() {
  if (cutter) { cutter.close(true); return; }
  finish();
  const it = begin();
  if (!it) return;
  const { canvas } = state.board;
  const mine = cutter = { close() { cutter = null; } }; // until the picture is there
  const all = await draft.whole(it, toldAll(flying)).catch((e) => { toast(e.message); return null; });
  if (cutter !== mine) return;
  cutter = null;
  if (!all) return;
  // What fills the frame of the video, or a part of it, has its shape; others can have any.
  const free = it.what === 'photo' || it.small;
  cutter = cutOut(cutting, all, {
    ratios: free ? { Serbest: null, Kare: 1, '4:5': 4 / 5, '9:16': 9 / 16, '16:9': 16 / 9 } : { '': it.ratio ?? canvas.w / canvas.h },
    fills: !free,
    done(crop) {
      // From now on that part is what the frame shows, and not a part of the part.
      const change = shaped((x) => ({ crop, ...(free || x.moves ? {} : { zoom: 1, x: 0, y: 0 }) }));
      const then = piece(it.what, it.id);
      if (then) { attempt(then, change); make(then, change); }
    },
    gone(back) { cutter = null; $('#cut').classList.remove('on'); if (back) asIs(); },
  });
  $('#cut').classList.add('on');
}

// ---- how it is now

const shown = (e, yes) => { e.hidden = !yes; };
const REACH = { src: (it, n) => `${it.kind === 'image' ? 'Bu fotoğrafın' : 'Bu videonun'} bütün parçaları (${n})`, one: (it) => (it.what === 'photo' ? 'Yalnız bu fotoğraf' : 'Yalnız bu parça'), all: (it, n) => (it.what === 'photo' ? `Bütün fotoğraflar (${n})` : `Bütün parçalar (${n})`) };
let filled = null; // the piece the panel stands for
function fill() {
  const words = fillTitle();
  if (side() !== 'look') return;
  const it = thing();
  filled = it && `${it.what} ${it.id}`;
  if (words) { shown(body, false); shown(empty, false); return; }
  shown(body, !nothing(it));
  shown(empty, nothing(it));
  if (nothing(it)) {
    const [text, button] = !it ? [state.board?.sources.length ? 'Çizelgede henüz bir şey yok.' : 'Önce bir video ya da fotoğraf ekle.', state.board?.sources.length ? null : 'Dosya ekle']
      : it.kind === 'audio' ? ['Bu bir ses, ayarlanacak görüntüsü yok.', null] : ['Bu dosya henüz çizelgede değil. Renkleri çizelgedeki parçalarda ayarlanır.', 'Çizelgeye ekle'];
    $('p', empty).textContent = text;
    $('button', empty).textContent = button ?? '';
    shown($('button', empty), button);
    return;
  }
  which.textContent = it.what === 'photo' ? it.name : named(it.id);
  const there = reaches(it);
  const choices = ['src', 'one', 'all'].filter((k) => there[k]).map((k) => el('option', { value: k }, REACH[k](it, there[k].length)));
  if (choices.map((o) => o.textContent).join() !== [...reach.options].map((o) => o.textContent).join()) reach.replaceChildren(...choices);
  reach.value = reachOf(it);
  shown(reach, Object.keys(there).length > 1);
  shown(inside, it.what !== 'photo' && it.kind === 'image' && !state.board.sources.find((s) => s.id === it.src)?.made);
  for (const d of dots.children) { d.classList.toggle('on', d.dataset.family === family); d.classList.toggle('set', ['hue', 'saturation', 'light'].some((p) => it.tone[`${d.dataset.family}.${p}`])); }
  for (const row of rows) if (hand?.row !== row) row.set(row.of(it));
  // Effects are for what has nothing to see through.
  shown(groups.detail, !it.clear);
  shown(groups.mend, !it.clear);
  shown(groups.frame, it.what === 'photo');
  shown(save, it.what === 'photo');
  if (saved.dataset.of !== it.id || it.what !== 'photo') saved.hidden = true;
  const ids = idsOf(it);
  const all = listOf(it.what).filter((x) => ids.includes(x.id)).map((x) => after(x, it.what, flying));
  const has = (keys) => all.some((x) => keys.some((k) => x.tone[k] || x.shape[k]));
  for (const [id, keys] of Object.entries(keysOf)) shown($('.reset', groups[id]), id === 'frame' ? false : has(keys));
  shown($('#bent'), has(BENT));
  shown($('#areas'), all.some((x) => x.areas));
  shown($('#steady'), all.some((x) => x.steady));
  shown(calm, it.what !== 'photo' && all.some((x) => x.kind === 'video' && !x.steady && !x.clear));
  shown($('#plainly'), all.some((x) => Object.values(x.tone).some(Boolean) || (it.what === 'photo' && (Object.values(x.shape).some(Boolean) || x.frame || x.areas))));
  $('#plainly').textContent = it.what === 'photo' ? 'Fotoğrafı ilk haline döndür' : 'Bütün renk ayarlarını sil';
  for (const p of $('#papers').children) p.classList.toggle('on', frameOf(it).size > 0 && p.dataset.frame === frameOf(it).colour);
  const own = lookOf(it.tone.look || '');
  const files = state.board.looks;
  if (looks.dataset.files !== files.join('/') || !looks.children.length) {
    looks.dataset.files = files.join('/');
    tiles.clear();
    looks.replaceChildren(tile('', 'Yok'), ...Object.keys(LOOKS).map((k) => tile(k, NAMES[k] ?? k)), ...files.map((f) => tile(f, f.replace(/\.cube$/i, ''), false)));
  }
  for (const [name, b] of tiles) { b.classList.toggle('on', name === own.name); b.setAttribute('aria-pressed', name === own.name); }
  shown(much, own.name);
  tilesSoon();
  ahead();
}

// The frame without colours is brought ahead, once the playhead has come to rest.
let resting = null;
function ahead() {
  clearTimeout(resting);
  if (side() !== 'look') return;
  resting = setTimeout(() => { const it = thing(); if (!nothing(it) && !hand && !flying.length && !$('#player').classList.contains('playing')) draft.ready(it); }, 250);
}

let drawing = 0;
let drawnTiles = '';
let later = null;
const tilesSoon = () => { clearTimeout(later); later = setTimeout(drawTiles, 200); };
async function drawTiles() {
  const it = thing();
  if (side() !== 'look' || nothing(it) || !groups.look.open) return;
  const c = Object.assign(document.createElement('canvas'), { width: TILE[0], height: TILE[1] }).getContext('2d', { willReadFrequently: true });
  let at = '';
  if (it.what === 'photo') {
    const bare = draft.bare(it);
    if (!bare) return; // called again when it is there
    const whole = new OffscreenCanvas(bare.w, bare.h);
    whole.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(bare.data), bare.w, bare.h), 0, 0);
    const { x, y, w, h } = bare.own ?? { x: 0, y: 0, w: bare.w, h: bare.h };
    const k = Math.max(TILE[0] / w, TILE[1] / h);
    c.drawImage(whole, x + (w - TILE[0] / k) / 2, y + (h - TILE[1] / k) / 2, TILE[0] / k, TILE[1] / k, 0, 0, ...TILE);
  } else {
    const source = state.board.sources.find((s) => s.id === it.src);
    const img = stripFor(source);
    if (!img) return;
    const f = (it.in + clamp(player.frame, it.start, it.end - 1) - it.start) * (it.speed ?? 1);
    at = `${img.src} ${Math.floor(f / img.strip.every)}`;
    drawFrame(c, img, f, 0, 0, ...TILE, it.shape);
  }
  const { look: _, ...own } = it.tone;
  const key = JSON.stringify([state.board.dir, it.src, at, it.shape, own, it.what === 'photo' && state.board.pale, looks.dataset.files]);
  if (key === drawnTiles) return;
  drawnTiles = key;
  const mine = ++drawing;
  const from = new Uint8Array(c.getImageData(0, 0, ...TILE).data.buffer);
  for (const [name, b] of tiles) {
    const canvas = $('canvas', b);
    if (!canvas) continue;
    const to = new Uint8ClampedArray(from.length);
    shader({ ...own, ...(name ? { look: name } : {}) }, 9)(from, new Uint8Array(to.buffer));
    canvas.getContext('2d').putImageData(new ImageData(to, ...TILE), 0, 0);
    // Between two of them the page can do other things.
    await new Promise((r) => { setTimeout(r); });
    if (mine !== drawing) return;
  }
}
groups.look.addEventListener('toggle', tilesSoon);

const open = () => { turnTo('look'); };
$('#colours').onclick = () => { if (title()) choose(null); open(); };
$('#retouch').onclick = open;
onSide(() => { finish(); cutter?.close(); if (side() !== 'look') player.clear(); fill(); });
onChoice(() => { finish(); cutter?.close(); fill(); });
onPictures(tilesSoon);
draft.onReady(tilesSoon);
on(['board', 'house'], () => { $('#colours').disabled = !state.board?.clips.length; if (!hand) fill(); });
player.onFrame(() => {
  if (side() !== 'look') return;
  const it = thing();
  if (!hand && (it && `${it.what} ${it.id}`) !== filled) fill(); else ahead();
});
// Somebody went on to another place: what was only tried is not there any more.
player.onClear(() => { stage.classList.remove('lines'); cutter?.close(); });
