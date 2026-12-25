// The finished films of the folder: to look at, to show, to set aside for posting.
import { $, act, address, button, el, length, shapeOf, toast } from './tools.js';
import { shareFilm } from './share.js';
import { state } from './store.js';

const READY = 'PAYLASILACAKLAR';
const FILTERS = [['Hepsi', () => true], ['Stüdyonun yaptıkları', (f) => f.idea], ['Paylaşılacaklar', (f) => f.name.startsWith(`${READY}/`)]];
let filter = 0;
let key = null;

const screen = $('#screen');
export function playFilm(name) {
  const film = state.studio.films?.find((f) => f.name === name);
  if (!film) { toast('Bu dosya artık yerinde değil.'); return; }
  const video = $('video', screen);
  $('h2', screen).textContent = film.title;
  $('.row', screen).replaceChildren(button('Paylaş', () => { screen.close(); shareFilm(name); }), button('Başka programda aç', () => act('playFilm', { root: state.house.root, name })), button('Klasörde göster', () => act('showFilm', { root: state.house.root, name })), button('Kapat', () => screen.close(), { class: 'main' }));
  video.src = address('made', film);
  screen.showModal();
  video.play().catch(() => {});
}
screen.onclose = () => { const v = $('video', screen); v.pause(); v.removeAttribute('src'); v.load(); };
screen.onclick = (e) => { if (e.target === screen) screen.close(); };

// change(id): shows the idea a film was made of.
export function drawFilms(ideas, { change }) {
  const { films } = state.studio;
  const now = JSON.stringify([films, filter, ideas.filter((i) => i.files?.length).map((i) => [i.id, i.state])]);
  if (now === key && $('#films').childElementCount) return;
  key = now;
  const shown = (films ?? []).filter(FILTERS[filter][1]);
  const folders = [...new Set(shown.map((f) => f.folder))];
  const name = (folder) => (folder === '' ? 'Öteki filmler' : folder.startsWith(READY) ? `Paylaşılacaklar${folder.slice(READY.length).replaceAll('/', ' › ')}` : folder.replaceAll('/', ' › '));
  // Films without a folder of their own come last: that is where all lies that was ever made.
  folders.sort((a, b) => (a === '') - (b === ''));
  const card = (f) => el('li', {},
    el('button', { type: 'button', class: 'poster', title: 'İzle', 'data-film': f.name, onclick: () => playFilm(f.name) }, el('img', { src: address('poster', f), alt: '', loading: 'lazy' }), el('span', {}, length(f.seconds))),
    el('b', { title: f.title }, f.title), el('small', {}, `${shapeOf(f)} · ${Math.max(1, Math.round(f.size / 1e6))} MB`),
    el('div', { class: 'row' }, button('Paylaş', () => shareFilm(f.name)),
      f.name.startsWith(`${READY}/`) ? null : button(f.ready ? 'Ayrıldı' : 'Paylaşılacaklara ayır', () => act('studio', { root: state.house.root, does: 'setAside', name: f.name, on: !f.ready }), { class: f.ready ? 'on' : '', 'aria-pressed': String(f.ready), title: f.ready ? 'Paylaşılacaklardan çıkar; filmin kendisi durur' : 'Bitenler › PAYLASILACAKLAR içine koyar' }),
      f.idea && ideas.some((i) => i.id === f.idea) ? button('Değiştir', () => change(f.idea)) : null,
      button('Klasörde göster', () => act('showFilm', { root: state.house.root, name: f.name }))));
  $('#films').replaceChildren(
    el('header', {}, el('h1', {}, 'Çıktılar'), el('div', { class: 'row', role: 'group', 'aria-label': 'Hangileri' }, FILTERS.map(([text], k) => button(text, () => { filter = k; drawFilms(ideas, { change }); }, { class: k === filter ? 'on' : '', 'aria-pressed': String(k === filter) })))),
    ...(films === null ? [el('p', { class: 'soft' }, 'Bakılıyor…')] : shown.length ? folders.flatMap((d) => [el('h3', {}, name(d)), el('ul', {}, shown.filter((f) => f.folder === d).map(card))]) : [el('p', { class: 'soft' }, filter === 2 ? 'Daha bir film ayırmadın. Bir filmin altındaki “Paylaşılacaklara ayır” düğmesine bas.' : 'Daha biten film yok. Bir fikri onaylayınca film burada belirir.')]));
}
