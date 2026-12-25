// Remarks on the timeline: small flags on the ruler, and the box in which one is written.
import { edit, quoted, state } from './store.js';
import { player } from './player.js';
import { $, clamp, el, popup } from './tools.js';

const menu = $('#notemenu');

// x tells where a frame lies on the sheet.
export const flags = (x) => (state.board?.notes ?? []).map((n) => {
  const e = el('button', { type: 'button', class: 'flag', title: n.text, 'aria-label': `Not: ${n.text}`, 'data-id': n.id, onclick: () => show(n, e) });
  e.style.left = `${x(n.at)}px`;
  return e;
});

// Shows the note, or the box for a new one, above the place where it is.
function show(note, beside) {
  const at = note ? note.at : clamp(player.frame, 0, Math.max(0, state.board.total - 1));
  player.pause();
  player.seek(at);
  const words = el('textarea', { rows: 2, maxlength: 500, 'aria-label': 'Not', placeholder: 'Buraya ne not düşelim?', spellcheck: 'false' });
  words.value = note?.text ?? '';
  const done = (text) => {
    words.blur(); // the browser would take the keys away from what is hidden only with the next picture
    menu.hidden = true;
    if (text === (note?.text ?? '')) return;
    // What was changed meanwhile has moved it.
    edit(() => {
      const now = note && state.board.notes?.find((n) => n.id === note.id);
      if (note && !now) return null;
      return [note && `rmnote ${note.id}`, text && `note ${now?.at ?? at}f ${quoted(text)}`].filter(Boolean).join('; ');
    });
  };
  words.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); done(words.value.trim()); } });
  menu.hidden = true;
  menu.replaceChildren(words, el('div', { class: 'two' },
    el('button', { type: 'button', class: 'main', 'data-do': 'keep', onclick: () => done(words.value.trim()) }, 'Kaydet'),
    note && el('button', { type: 'button', 'data-do': 'off', onclick: () => done('') }, 'Notu sil')));
  popup(menu, menu);
  const { left, top } = beside.getBoundingClientRect();
  menu.style.setProperty('left', `${clamp(left - 20, 4, innerWidth - menu.offsetWidth - 4)}px`);
  menu.style.setProperty('top', `${clamp(top - menu.offsetHeight - 8, 4, innerHeight - menu.offsetHeight - 4)}px`);
  words.focus();
  words.setSelectionRange(words.value.length, words.value.length);
}
export const writeNote = (beside) => { if (state.board?.total) { player.back(); show(null, beside); } };
