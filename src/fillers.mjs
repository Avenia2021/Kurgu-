// Which spoken words nobody would miss, and what of the timeline goes with them.
import { plainly } from './words.mjs';

// "ııı", "eee", "uhm". Small letters as English makes them: so II of a king and I are no such sound, and 10 mm is not either.
const SOUND = /^(?:[iı]ı+h*|ı+h+|e{2,}h*|eh+m+|erm+|u+h+m*|u+m+|ö{2,}h*|h+m+|m{3,})$/u;
const isSound = (text) => { const bare = text.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''); return !(bare.length < 3 && bare === bare.toUpperCase()) && SOUND.test(bare.toLowerCase()); };
// Said twice in a row these are a new start and not meant: "yavaş yavaş" and "bir bir" are, and so not among them.
const SMALL = new Set(('ve bu şu o de da ama için ki çünkü yani şey ben sen biz siz ile veya the a an and of to in is we i ı you this but my our they he she it').split(' '));
const ends = (text) => /[.!?…]["'”’)]*$/.test(text);

// The words of one clip in order, { a, b, text } in frames: the runs of them that can go, [{ from, to, what }] by their numbers.
export function fillersIn(words, fps) {
  const gone = words.map((w, i) => {
    if (isSound(w.text)) return 'sound';
    // What stands between the two may be such a sound itself.
    let k = i + 1;
    while (k < words.length && isSound(words[k].text)) k++;
    const next = words[k];
    const [mine] = plainly(w.text);
    return next && mine && SMALL.has(mine) && !ends(w.text) && plainly(next.text).join(' ') === mine && next.a - w.b < fps ? 'twice' : null;
  });
  const runs = [];
  gone.forEach((what, i) => {
    if (!what) return;
    if (gone[i - 1]) runs.at(-1).to = i; else runs.push({ from: i, to: i });
  });
  return runs.map(({ from, to }) => ({ from, to, what: `"${words.slice(from, to + 1).map((w) => w.text).join(' ')}"${gone[to] === 'twice' && from === to ? ' (said twice)' : ''}` }));
}
