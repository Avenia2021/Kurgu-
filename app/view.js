// Which side of the program is shown: the timeline (edit), the studio or the calendar.
import { $ } from './tools.js';

export const OVER = ['studio', 'calendar']; // what lies over the timeline
const hearers = [];
let view = 'edit';
export const viewNow = () => view;
// Calls fn with the side that was turned to.
export const onTurn = (fn) => { hearers.push(fn); };
export function turn(to) {
  view = to;
  document.body.dataset.view = to;
  for (const id of OVER) $(`#${id}`).hidden = to !== id;
  for (const b of document.querySelectorAll('#views button')) b.setAttribute('aria-pressed', String(b.dataset.view === to));
  for (const fn of hearers) fn(to);
}
for (const b of document.querySelectorAll('#views button')) b.onclick = () => turn(b.dataset.view);
