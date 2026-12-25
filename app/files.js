// The files on the left: what is in the project, what is being read in, and what lies in the folder.
import { $, act, clamp, clock, el, nameOf, popup } from './tools.js';
import { edit, on, state } from './store.js';
import { forget, onPictures, thumb } from './pictures.js';
import { player } from './player.js';
import { begin } from './chat.js';
import { openDrawer } from './drawer.js';
import { carry, choose, marked, onChoice, reach, toggle } from './timeline.js';

// Opens a file in the middle.
export function show(source) { choose(null); player.view(source); }
const isOn = (id) => marked().includes(id);

const KIND = { image: 'fotoğraf', audio: 'ses' };
const length = (s) => clock(Math.round(s.dur * 10), 10);

function row(source) {
  const canvas = source.kind === 'audio' ? null : el('canvas');
  const say = source.lost ? 'dosya yerinde değil' : source.changed ? 'dosya değişmiş' : source.kind === 'image' ? KIND.image : length(source);
  const li = el('li', { 'data-id': source.id, title: source.name, class: isOn(source.id) ? 'on' : null },
    canvas ? el('div', { class: 'pic' }, canvas) : el('div', { class: 'pic sound' }, '♪'),
    el('div', {}, el('b', {}, nameOf(source.name)), el('span', { class: source.lost ? 'bad' : null }, say)),
    el('button', { class: 'put', title: 'Çizelgenin sonuna ekle', onclick: (e) => { e.stopPropagation(); put(source); }, onpointerdown: (e) => e.stopPropagation() }, 'Ekle'));
  if (canvas) thumb(source, canvas);
  li.addEventListener('contextmenu', (e) => choices(e, { id: source.id }, source));
  li.addEventListener('pointerdown', (e) => { if (e.button === 0) carry(e, source, (u) => { if (u.ctrlKey) toggle(source.id); else if (!u.shiftKey || !reach(source.id)) show(source); }); });
  return li;
}

// What can be done with a file, where it was clicked with the right button. what names it for the server.
const menu = $('#filemenu');
// Where several files are marked and this is one of them, all of them go.
function choices(e, what, source) {
  const { id, lost } = source;
  const all = state.board.sources.filter((s) => isOn(s.id));
  const list = id !== undefined && all.length > 1 && isOn(id) ? all : [source];
  e.preventDefault();
  menu.hidden = true;
  const item = (text, onclick) => el('button', { type: 'button', class: 'plain', onclick }, text);
  // What was drawn can be turned and be asked to move.
  const its = list.length === 1 && source.drawn && !lost ? [
    item('Düzenle…', () => { menu.hidden = true; openDrawer(source); }),
    source.kind !== 'audio' && item('Canlandır', () => { menu.hidden = true; show(source); begin('Bunu canlandır: '); }),
  ] : [];
  menu.replaceChildren(...[
    ...its,
    !lost && item('Klasörde göster', () => { menu.hidden = true; act('showFile', { dir: state.house.open, ...what }); }),
    item(list.length > 1 ? `Seçili ${list.length} dosyayı sil…` : lost ? 'Listeden kaldır…' : 'Sil…', () => { ask(list); place(e); }),
  ].filter(Boolean));
  popup(menu, menu);
  place(e);
}
function place({ clientX, clientY }) {
  menu.style.setProperty('left', `${clamp(clientX, 4, innerWidth - menu.offsetWidth - 4)}px`);
  menu.style.setProperty('top', `${clamp(clientY, 4, innerHeight - menu.offsetHeight - 4)}px`);
}
// Before it goes it is said where to, and what goes with it.
function ask(list) {
  const { clips = [], overs = [], music = [], sources = [] } = state.board ?? {};
  const lost = list.every((s) => s.lost);
  const own = list.map((s) => s.id).filter((id) => id !== undefined);
  const its = new Set([...own, ...sources.filter((s) => own.includes(s.of)).map((s) => s.id)]);
  const n = [...clips, ...overs, ...music].filter((x) => its.has(x.src)).length;
  const on = clips.some((x) => its.has(x.src));
  const dir = state.house.open;
  const go = el('button', { type: 'button', class: 'main', onclick: async () => {
    if (own.includes(player.viewing)) player.back();
    // Windows takes a second or two for it.
    menu.replaceChildren(el('p', { class: 'busy' }, lost ? 'Kaldırılıyor…' : 'Siliniyor…'));
    const mine = menu.firstChild;
    await act('remove', { dir, files: list.map(({ id, name }) => (id === undefined ? { name } : { id })) });
    if (menu.contains(mine)) menu.hidden = true;
  } }, lost ? 'Kaldır' : 'Sil');
  menu.replaceChildren(
    el('h2', {}, lost ? 'Listeden kalksın mı?' : 'Silinsin mi?'), el('p', {}, el('b', {}, list.slice(0, 6).map((s) => s.name).join(', ') + (list.length > 6 ? ` ve ${list.length - 6} dosya daha` : ''))),
    el('p', {}, [!lost && `${list.length > 1 ? 'Dosyalar' : 'Dosya'} Geri Dönüşüm Kutusu'na gider, istersen oradan geri alırsın.`, n > 0 && `Videodaki ${n} parçası da çıkar${on ? `, ${n > 1 ? 'üstlerindeki' : 'üstündeki'} yazı ve görüntülerle birlikte` : ''}.`].filter(Boolean).join(' ') || 'Videoda kullanılmıyor.'),
    el('div', { class: 'two' }, go, el('button', { type: 'button', onclick: () => { menu.hidden = true; } }, 'Vazgeç')));
}

// Sound goes under the clips, everything else after the last one.
export function put(source) {
  player.back();
  edit(source.kind === 'audio' ? `music ${source.id}${state.board.music.length ? '' : ' duck=12'}` : source.kind === 'image' ? `add ${source.id} 0-4` : `add ${source.id}`);
}
const mark = () => { for (const li of $('#sources').children) li.classList.toggle('on', isOn(li.dataset.id)); };
onChoice(mark);

// Which of them are shown. Only kinds that are there can be chosen, and with one kind there is nothing to choose.
const KINDS = [['video', 'Video'], ['image', 'Foto'], ['audio', 'Ses'], ['drawn', 'Çizim']];
const kindOf = (s) => (s.drawn ? 'drawn' : s.kind);
let only = null;
function kinds(all) {
  const there = KINDS.filter(([k]) => all.some((s) => kindOf(s) === k));
  if (!there.some(([k]) => k === only)) only = null;
  $('#kinds').hidden = there.length < 2;
  $('#kinds').replaceChildren(...[[null, 'Hepsi'], ...there].map(([k, name]) => el('button', { type: 'button', 'aria-pressed': String(k === only), onclick: () => {
    // What is no longer seen is not marked either: it would go along when the others are deleted.
    if (k && all.some((s) => isOn(s.id) && kindOf(s) !== k)) choose(null);
    only = k; draw();
  } }, name)));
}

let drawn = '';
function draw() {
  // One that is only just being read in stands below, with how far it is.
  const sources = (state.board?.sources ?? []).filter((s) => !s.made).filter((s) => s.sig || !state.reading.some((r) => !r.error && r.name === s.name));
  const key = JSON.stringify([only, sources]);
  if (key !== drawn) {
    kinds(sources);
    drawn = JSON.stringify([only, sources]);
    $('#sources').replaceChildren(...sources.filter((s) => !only || kindOf(s) === only).map(row));
  }
  mark();
}
let folder = null;
on(['house'], () => { if (state.house?.open !== folder) { folder = state.house?.open ?? null; menu.hidden = true; forget(); drawn = ''; only = null; } });
onPictures(() => { for (const li of $('#sources').children) { const c = $('canvas', li); const s = state.board?.sources.find((x) => x.id === li.dataset.id); if (c && s) thumb(s, c); } });
on(['board', 'reading'], draw);
on(['redraw'], () => {
  const { id, share } = state.redraw ?? {};
  const say = id && $(`#sources li[data-id="${id}"] div > span:last-child`);
  if (say) say.textContent = `yenileniyor, %${Math.round(share * 100)}`; else { drawn = ''; draw(); }
});

on(['reading'], () => {
  $('#reading').replaceChildren(...state.reading.map((r) => el('li', { title: r.name }, el('b', {}, nameOf(r.name)),
    r.error ? el('button', { class: 'plain', 'aria-label': 'Kapat', onclick: () => act('forget', { id: r.id }) }, '×') : el('span', {}, `%${Math.round(r.share * 100)}`),
    r.error ? el('span', { class: 'bad' }, r.error) : el('progress', { max: 1, value: r.share }))));
});

// What the user ticked and unticked. Out of a few files all are wanted, out of a folder full of them
// only some.
const [yes, no] = [new Set(), new Set()];
const ticked = (name) => yes.has(name) || (!no.has(name) && state.found.length <= 20);
const tick = (names, wanted) => { for (const n of names) { (wanted ? yes : no).add(n); (wanted ? no : yes).delete(n); } };
on(['found', 'board'], () => {
  const { found } = state;
  $('#found').hidden = !found.length;
  $('#found h3').textContent = state.board?.sources.length ? 'Klasörde bunlar da var:' : 'Klasördeki dosyalar:';
  const box = (name) => el('label', { title: name }, el('input', { type: 'checkbox', value: name, checked: ticked(name), onchange: (e) => { tick([name], e.target.checked); count(); } }), nameOf(name));
  $('#found ul').replaceChildren(...found.map((name) => el('li', { oncontextmenu: (e) => choices(e, { name }, { name }) }, box(name))));
  $('#every').hidden = found.length < 6;
  count();
});
const chosen = () => state.found.filter(ticked);
function count() {
  const n = chosen().length;
  $('#every').textContent = n === state.found.length ? 'Hiçbirini seçme' : 'Hepsini seç';
  $('#found button.main').disabled = !n;
  $('#found button.main').textContent = n === state.found.length && n > 1 ? 'Hepsini ekle' : n > 1 ? `${n} dosyayı ekle` : 'Ekle';
}
$('#every').onclick = () => {
  tick(state.found, chosen().length < state.found.length);
  for (const i of $('#found').querySelectorAll('input')) i.checked = ticked(i.value);
  count();
};
$('#found').onsubmit = (e) => { e.preventDefault(); act('add', { names: chosen() }); };
$('#addfiles').onclick = async () => { $('#addfiles').disabled = true; await act('pickFiles'); $('#addfiles').disabled = false; };
$('#use').onclick = () => { const s = state.board.sources.find((x) => x.id === player.viewing); if (s) put(s); };
player.onView(mark);
