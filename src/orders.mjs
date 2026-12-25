// What the user can say to a talk with a slash: a loop, and its end. The page and the desk read it the same way, so it takes nothing from node.
import { fail } from './errors.mjs';
import { meant } from './tasks.mjs';

const [MINUTE, HOUR] = [60_000, 3_600_000];
// Without a word about it a loop ends all the same: nobody may be there to end it.
export const USUAL = { turns: 10, ms: 2 * HOUR };
const [MOST_TURNS, MOST_MS] = [100, 24 * HOUR];

// { kind: 'loop', task, until, turns } or { kind: 'end' }, or null for what is no order. turns is null when only the time counts.
// films: it is said in the studio, where a turn is a film and the task a wish that need not be there.
export function orderOf(text, now = Date.now(), { films = false } = {}) {
  const [, name, rest = ''] = /^\s*\/(\p{L}+)(?:\s+([\s\S]*))?$/u.exec(text) ?? [];
  if (/^(dur|bitir|stop)$/i.test(name ?? '')) return { kind: 'end' };
  if (!/^(döngü|dongu|loop)$/iu.test(name ?? '')) return null;
  let task = rest.trim();
  let [until, turns] = [null, null];
  const take = (pattern, use) => { const m = pattern.exec(task); if (!m || (!films && m[2] === 'film')) return false; use(m); task = task.slice(m[0].length).replace(/^[\s,:;-]+/, ''); return true; };
  for (;;) {
    if (take(/^(\d{1,3})\s*(tur|kez|kere|defa|film)(?!\p{L})/iu, (m) => { turns = Number(m[1]); })) continue;
    if (take(/^(\d{1,4}(?:[.,]\d)?)\s*(saat|sa|h|dakika|dk|m)(?!\p{L})/iu, (m) => { until = now + Number(m[1].replace(',', '.')) * (/^(s|h)/i.test(m[2]) ? HOUR : MINUTE); })) continue;
    if (take(/^(?:saat\s+)?([01]?\d|2[0-3])[:.]([0-5]\d)(?:['’]?\p{L}{1,3}(?=\s))?(?:\s+kadar(?!\p{L}))?/iu, (m) => {
      const end = new Date(now);
      end.setHours(Number(m[1]), Number(m[2]), 0, 0);
      if (end.getTime() <= now) end.setDate(end.getDate() + 1);
      until = end.getTime();
    })) continue;
    break;
  }
  if (!task && !films) fail('a loop needs a task');
  if (turns !== null && (turns < 1 || turns > MOST_TURNS)) fail(`a loop has 1 to ${MOST_TURNS} turns`);
  if (until !== null && (until <= now || until > now + MOST_MS)) fail('a loop lasts 24 hours at most');
  if (turns === null && until === null) turns = USUAL.turns;
  return { kind: 'loop', task, until: until ?? now + (turns === USUAL.turns ? USUAL.ms : MOST_MS), turns };
}

// The last line of an answer with which whoever works in the loop ends it.
export const OVER = 'LOOP DONE';
export const turnText = ({ task, turn, turns, until, done }, now = Date.now()) => `You work in a loop, turn ${turn}${turns ? ` of ${turns}` : ''}; it ends in ${Math.max(1, Math.round((until - now) / MINUTE))} minutes at the latest. Nobody is there: ask nothing. The task of the loop, in the words of the user:

${meant(task)}

${turn > 1 ? 'What the turns before did stands in this talk. Do not do it again, and do not take it back for a matter of taste. ' : ''}${done ? 'The last turn said that nothing is left. Do not take its word for it: look at the whole of it from the beginning to the end as somebody who sees it for the first time, run "review", and name for yourself its three weakest places. If one of them can be made better, do that. ' : ''}Look at how it is NOW, find the one thing that would make it better by most, do that properly, and look at what came of it. If it is not better than before, take it back. Say in one or two sentences what is different now.
When the task is done and nothing is left that is worth a change, or it cannot be done, say so and end with a line that holds nothing but ${OVER}.`;
export function endsIt(text) {
  // ChatGPT writes it at the end of its last sentence.
  const m = /[\s*_`"'([]*\bLOOP DONE[\s*_`"')\].!]*$/.exec(String(text ?? ''));
  return { over: !!m, text: m ? text.slice(0, m.index) : text };
}
