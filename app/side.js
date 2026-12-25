// What the column on the right shows: the talk with Claude, or the panel for the picture.
import { $ } from './tools.js';

const tabs = [...document.querySelectorAll('#tabs button')];
const hearers = [];
// fn is called when another one is shown.
export const onSide = (fn) => { hearers.push(fn); };
export const side = () => tabs.find((t) => t.getAttribute('aria-selected') === 'true').dataset.tab;
export function turnTo(name) {
  for (const t of tabs) {
    const on = t.dataset.tab === name;
    t.setAttribute('aria-selected', on);
    $(`#${t.dataset.tab}`).hidden = !on;
  }
  for (const fn of hearers) fn();
}
for (const t of tabs) t.onclick = () => turnTo(t.dataset.tab);
