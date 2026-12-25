// Puts the page together: which screen is shown, the bar at the top, and the keys.
import { $, act, el, last, popup, toast } from './tools.js';
import { listen, on, redo, settled, state, undo } from './store.js';
import { player } from './player.js';
import { actions, onChoice } from './timeline.js';
import { about, hasOwn } from './chat.js';
import { finish } from './look.js';
import './studio.js';
import './calendar.js';
import { viewNow } from './view.js';
import './files.js';
import './sounds.js';

const place = (dir) => dir.replace(/[\\/][^\\/]*$/, '');
const folder = ({ dir, name, there }) => el('button', { type: 'button', disabled: !there, onclick: () => { $('#projects').hidden = true; act('open', { dir }); } }, name, el('small', {}, there ? place(dir) : 'klasör yerinde değil'));

let told = null;
on(['house'], () => {
  const { open, recent = [], notice, wish } = state.house ?? {};
  $('#notice').textContent = notice ?? '';
  $('#notice').hidden = !notice;
  // With a video open the line above is not seen.
  if (notice && notice !== told && open) toast(notice);
  told = notice;
  if (wish) {
    $('#sure h1').textContent = `“${wish.name}” açılsın mı?`;
    $('#sure p').textContent = `Burada iş sürüyor: ${wish.why}. Şimdi geçersen yarıda kalır.`;
  }
  const asks = $('#sure').hidden && !!wish;
  $('#sure').hidden = !wish;
  if (asks) $('#stay').focus();
  $('#start').hidden = !!open;
  $('#app').hidden = !open;
  $('#lately').hidden = !recent.length;
  $('#lately ul').replaceChildren(...recent.slice(0, 6).map((r) => el('li', {}, folder(r))));
  $('#projects').replaceChildren(el('button', { type: 'button', onclick: () => { $('#projects').hidden = true; pick(); } }, 'Başka klasör seç'), ...(recent.length ? [el('hr')] : []), ...recent.slice(0, 8).map(folder));
});
on(['board', 'house'], () => {
  const { name = '', version = 0, last = 0, total = 0 } = state.board ?? {};
  $('#project span').textContent = name;
  document.title = name ? `${name} - Kurgu` : 'Kurgu';
  $('#undo').disabled = !version;
  $('#redo').disabled = version >= last;
  $('#final').disabled = !total || state.final?.share !== undefined;
});

let picking = false;
async function pick() {
  if (picking) return;
  picking = true;
  $('#pick').disabled = true;
  await act('pickFolder');
  $('#pick').disabled = false;
  picking = false;
}
$('#pick').onclick = pick;
$('#stay').onclick = () => act('stay');
$('#go').onclick = () => act('open', { dir: state.house.wish.dir, sure: true });
$('#project').onclick = () => popup($('#projects'), $('#project'));
// What was just set with the keys is a change before it can be taken back.
const back = () => { finish(); undo(); };
$('#undo').onclick = back;
$('#redo').onclick = () => { finish(); redo(); };

// ---- the finished file

$('#final').onclick = () => { popup($('#making'), $('#final')); if (!$('#making').hidden) $('#making button').focus(); };
$('#most').onfocus = () => { $('#limited').checked = true; };
$('#making').onsubmit = (e) => {
  e.preventDefault();
  const most = $('#limited').checked ? Number($('#most').value) : null;
  if (most !== null && !(most > 0)) { toast('Kaç MB olsun? Bir sayı yaz.'); $('#most').focus(); return; }
  $('#making').hidden = true;
  act('final', { max: most });
};
$('#showit').onchange = (e) => act('showDone', { on: e.target.checked });
on(['house'], () => { $('#showit').checked = state.house?.show !== false; });
on(['final', 'board'], () => {
  const { final } = state;
  $('#made').hidden = !final;
  $('#final').disabled = !state.board?.total || final?.share !== undefined;
  if (!final) return;
  const shut = el('button', { class: 'plain push', 'aria-label': 'Kapat', onclick: () => act('closeFinal') }, '×');
  if (final.share !== undefined) {
    $('#made').replaceChildren(el('span', {}, 'Son hali hazırlanıyor'), el('progress', final.share === null ? {} : { max: 1, value: final.share }), el('span', {}, final.share === null ? '' : `%${Math.round(final.share * 100)}`), el('button', { onclick: () => act('stopFinal') }, 'Vazgeç'));
  } else if (final.error) $('#made').replaceChildren(el('span', { class: 'bad' }, final.error), shut);
  else $('#made').replaceChildren(el('span', {}, `Hazır: ${final.name}`), el('button', { class: 'main', onclick: () => act('play') }, 'Oynat'), el('button', { onclick: () => act('reveal') }, 'Klasörde göster'), shut);
});

// ---- keys

const KEYS = {
  ' ': () => player.toggle(), s: actions.split, n: actions.note, delete: actions.remove, backspace: actions.remove, escape: actions.cancel,
  arrowleft: (e) => player.step(e.shiftKey ? -state.board.canvas.fps : -1), arrowright: (e) => player.step(e.shiftKey ? state.board.canvas.fps : 1),
  arrowup: () => actions.next(-1), arrowdown: () => actions.next(1),
  home: () => player.scrub(0), end: () => player.scrub(Infinity), '+': () => actions.zoom(0.08), '-': () => actions.zoom(-0.08),
};
// The browser behind the window has nothing to say here: no reload, search, print or zoom of the page.
addEventListener('keydown', (e) => {
  const key = e.key.toLowerCase();
  if ((e.ctrlKey && ['r', 'p', 'f', 's', 'g', 'u', 'j', '+', '-', '=', '0'].includes(key)) || ['f5', 'f3', 'f7'].includes(key)) e.preventDefault();
}, true);
addEventListener('wheel', (e) => { if (e.ctrlKey) e.preventDefault(); }, { passive: false, capture: true });

addEventListener('keydown', (e) => {
  const key = e.key.toLowerCase();
  if (state.house?.wish) { if (key === 'escape') act('stay'); return; } // it wants an answer first
  if (document.querySelector('dialog[open]') || viewNow() !== 'edit') return; // it closes itself; the timeline is not to be seen there
  // After a message the keys are still with the box, which has nothing of its own to take back then.
  const takes = e.ctrlKey && !e.altKey && (key === 'z' || key === 'y');
  const rests = takes && e.target.id === 'words' && !e.target.value && !hasOwn();
  if ((!rests && e.target.closest?.('textarea, input:not([type="range"]):not([type="checkbox"]), select')) || !state.board) return;
  // A slider that was reached with the keys goes with them; the one of the time is the playhead itself.
  if (e.target.matches?.('input[type="range"]:not(#track)') && /^(arrow|home|end|page)/.test(key)) return;
  if (takes) { e.preventDefault(); if (key === 'z' && !e.shiftKey) back(); else { finish(); redo(); } return; }
  if (e.ctrlKey || e.altKey || e.metaKey || !KEYS[key]) return;
  if (key === ' ' && e.target.closest?.('button, summary')) return; // it presses the button
  e.preventDefault();
  KEYS[key](e);
});
// What was used with the mouse gives the keys back, so that the space bar plays.
addEventListener('click', (e) => { if (e.detail && e.target.closest('button, summary, input[type="range"], input[type="checkbox"]')) document.activeElement?.blur(); }, true);
addEventListener('change', (e) => { if (!last.keys && e.target.matches('select, input[type="range"]')) e.target.blur(); });
for (const name of ['dragover', 'drop']) addEventListener(name, (e) => {
  const files = e.dataTransfer?.types.includes('Files');
  if (!files && e.target.closest?.('textarea')) return; // words may be dragged about in a box
  e.preventDefault();
  if (name === 'drop' && files && state.board) toast('Dosyaları soldaki "Dosya ekle" düğmesiyle seç.');
});
addEventListener('contextmenu', (e) => { if (!e.target.closest('textarea, input, #talk')) e.preventDefault(); });

onChoice(about);
listen();
window.kurgu = { state, player, settled }; // for looking inside
