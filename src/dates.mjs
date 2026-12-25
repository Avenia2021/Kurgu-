// The days on which a rule posts. The page loads this too, so nothing of node is used here.
// A rule has either days of the week (days: 1 is Monday), every so many weeks, or days of the month (dates); time is '19:00', and
// from the day it was made, '2026-12-24'. All of it is meant as the clock of this computer shows it.
const DAY = 86_400_000;
const two = (n) => String(n).padStart(2, '0');
const parsed = (text) => text.split('-').map(Number);
export const dayOf = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; };
// How many days lie between two dates, whatever the clocks were changed to in between.
const number = (y, m, d) => Date.UTC(y, m - 1, d) / DAY;
const weekday = (n) => ((n + 3) % 7) + 1; // the first of January 1970 was a Thursday
const monday = (n) => n - weekday(n) + 1;

// The moments from one time up to another, in milliseconds.
export function datesOf({ days = [], dates = [], time, every = 1, from: first }, from, to) {
  const [h, min] = time.split(':').map(Number);
  const start = number(...parsed(first));
  const found = [];
  for (let n = Math.max(start, number(...parsed(dayOf(from)))); ; n++) {
    const d = new Date(n * DAY);
    const [y, m, day] = [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()];
    const at = new Date(y, m - 1, day, h, min).getTime();
    if (at >= to) return found;
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const fits = dates.length ? dates.some((x) => Math.min(x, last) === day) : days.includes(weekday(n)) && ((monday(n) - monday(start)) / 7) % every === 0;
    if (fits && at >= from) found.push(at);
  }
}
// One turn of a rule. It is known by its day: the hour may be changed later.
export const slotOf = (rule, ms) => `${rule.id}:${dayOf(ms)}`;

export const DAYS = ['pazartesi', 'salı', 'çarşamba', 'perşembe', 'cuma', 'cumartesi', 'pazar'];
const listed = (words) => (words.length < 2 ? words.join() : `${words.slice(0, -1).join(', ')} ve ${words.at(-1)}`);
export function sayRule({ days = [], dates = [], time, every = 1 }) {
  const up = (list) => [...new Set(list)].sort((a, b) => a - b);
  if (dates.length) return `Her ayın ${listed(up(dates).map((d) => `${d}.`))} günü ${time}`;
  const list = up(days);
  const often = every === 1 ? '' : `${every === 2 ? 'İki' : every} haftada bir `;
  if (list.length === 7) return `${often || 'Her gün'}${often && 'her gün'} ${time}`;
  if (list.join() === '1,2,3,4,5') return `${often}${often ? 'hafta içi' : 'Hafta içi'} her gün ${time}`;
  return `${often || 'Her '}${listed(list.map((d) => DAYS[d - 1]))} ${time}`;
}
