// How the words of a title look: font, size, colour and the box behind them. Every font shows itself with the
// words it is for; the page draws them with the fonts of the computer.
import { $, el, popup, post, toast } from './tools.js';
import { edit, on, quoted, state } from './store.js';

const KINDS = { plain: 'Sade', heavy: 'Kalın', narrow: 'Dar', thin: 'İnce', classic: 'Klasik', hand: 'El yazısı' };
const MANY = 40; // found ones that are shown
const [button, menu, list, search] = [$('#letters'), $('#fonts'), $('#fonts .list'), $('#fonts [type=search]')];

let it = null; // the title, or { id: 'captions', … } for all of them
let fonts = null; // { groups, all, usual }
let size = null; // { px, timer } while it is being pulled

const captions = () => state.board?.captions && { id: 'captions', text: state.board.captions.items[0]?.text, ...state.board.captions.look };
const tell = (id, set) => (id === 'captions' ? `captions ${set}` : `settext ${id} ${set}`);
export const change = (id, set) => edit(tell(id, set), id === 'captions' ? null : id);
export const fontOf = (x) => x.font ?? state.board?.usual;
const same = (a, b) => a?.toLowerCase().replace(/[\s_-]/g, '') === b?.toLowerCase().replace(/[\s_-]/g, '');

const known = new Map();
function face(name) {
  if (!known.has(name)) {
    const id = `kurgu-${known.size}`;
    known.set(name, id);
    const f = new FontFace(id, `local("${name}")`);
    document.fonts.add(f);
    f.load().catch(() => {}); // then it is shown in the font of the window
  }
  return known.get(name);
}

function sample(name) {
  const words = el('span', {}, (it.text ?? '').split('\n')[0].trim().slice(0, 40) || 'Çok güzel');
  words.style.setProperty('font-family', `"${face(name)}"`);
  return el('button', { type: 'button', 'data-font': name, onclick: () => { change(it.id, `font=${quoted(name)} bold=auto`); } }, words, el('small', {}, name));
}

function fill() {
  const asked = search.value.trim().toLocaleLowerCase('tr');
  const found = asked && fonts.all.filter((n) => n.toLowerCase().includes(asked) || n.toLocaleLowerCase('tr').includes(asked));
  const own = it.font && !fonts.groups.some((g) => g.names.some((n) => same(n, it.font))) ? [el('h3', {}, 'Şu anki'), sample(it.font)] : [];
  list.replaceChildren(...(found
    ? [...found.slice(0, MANY).map(sample), !found.length && el('p', {}, 'Bilgisayarında böyle bir font yok. İndirdiğin fontu çift tıklayıp yüklersen burada çıkar.')].filter(Boolean)
    : [...own, ...fonts.groups.flatMap((g) => [el('h3', {}, KINDS[g.kind]), ...g.names.map(sample)])]));
  mark();
}
// Which one it is now.
function mark() {
  for (const b of list.querySelectorAll('[data-font]')) { const on = same(b.dataset.font, fontOf(it)); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }
  $('#fonts [name=box]').checked = !!it.box;
  $('#fonts [type=color]').value = it.rgb;
  if (!size) $('#fonts [type=range]').value = Math.round((1000 * it.size) / state.board.canvas.h);
  $('#everywhere').hidden = state.board.texts.length + !!state.board.captions < 2;
}

// t: the title that is selected. Without one it is about the captions, if there are any.
export function letters(t) {
  const next = t ?? captions();
  if (it?.id !== next?.id) { setSize(); menu.hidden = true; }
  const words = it?.text;
  it = next ?? null;
  button.hidden = !it;
  if (!it) return;
  button.textContent = it.id === 'captions' ? 'Altyazının yazı tipi' : 'Yazı tipi';
  if (!menu.hidden && fonts) { if (it.text === words) mark(); else fill(); }
}

let asking = false;
button.onclick = () => fontsAt(button);
// Opens the menu at a button: above the one in the row of tools, or beside the panel on the right, where size, colour and
// box have their own places.
export async function fontsAt(at) {
  if (!menu.hidden) { menu.hidden = true; return; }
  // The first time takes a moment; another click meanwhile is the same wish.
  if (asking) return;
  asking = true;
  try { fonts = await post('fonts'); } catch (e) { toast(e.message); return; } finally { asking = false; }
  if (!it) return;
  search.value = '';
  popup(menu, at);
  const beside = at !== button;
  menu.classList.toggle('beside', beside);
  fill();
  // At the left edge, so that the picture stays in sight.
  const { top } = at.getBoundingClientRect();
  menu.style.setProperty('left', beside ? `${Math.max(8, $('#side').getBoundingClientRect().left - menu.offsetWidth - 6)}px` : '');
  menu.style.setProperty('bottom', beside ? '14px' : `${innerHeight - top + 6}px`);
  menu.style.setProperty('max-height', beside ? `${innerHeight - 28}px` : `${top - 14}px`);
  list.querySelector('.on')?.scrollIntoView({ block: 'center' });
}
search.oninput = fill;
$('#fonts [name=box]').onchange = (e) => { change(it.id, `box=${e.target.checked ? 1 : 0}`); };
$('#fonts [type=color]').onchange = (e) => { change(it.id, `color=${e.target.value}`); };
// Only where the slider comes to rest is a change of the timeline.
const setSize = () => { if (!size) return; clearTimeout(size.timer); const { id, px } = size; size = null; edit(tell(id, `size=${px}`), id === 'captions' ? null : id); };
$('#fonts [type=range]').oninput = (e) => {
  clearTimeout(size?.timer);
  size = { id: it.id, px: Math.max(8, Math.round((e.target.value * state.board.canvas.h) / 1000)), timer: setTimeout(setSize, 500) };
};
$('#everywhere').onclick = () => {
  const set = `font=${quoted(fontOf(it))}`;
  edit(() => [...state.board.texts.filter((t) => t.id !== it.id || t.font).map((t) => tell(t.id, set)), state.board.captions && tell('captions', set)].filter(Boolean).join('; '));
};
on(['house'], () => { menu.hidden = true; });
