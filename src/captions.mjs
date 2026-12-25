// Dividing what is said into captions: short enough to read at a glance, ending where one would
// breathe. Pure functions over words in frames of the timeline.

// In seconds. After such a pause a new caption begins; one stays that long after its last word, and
// for so long at least and at most; and what lies that near to the cut begins or ends with it.
const [PAUSE, LINGER, LEAST, MOST, NEAR] = [0.6, 0.4, 0.8, 7, 0.2];

const TAIL = '["\'”’»)\\]]*$';
const STOPS = new RegExp(`[.!?…]${TAIL}`);
const PHRASE = new RegExp(`[,;:–—]${TAIL}`);
// "3." and "Dr." end nothing, and nothing ends before a small letter.
const ends = (word, next) => STOPS.test(word.text) && !/^(\d+|\p{Lu}\p{L}{0,2})\.$/u.test(word.text) && !/^\p{Ll}/u.test(next?.text ?? '');
// Words that begin a new thought, in Turkish and English.
const JOINTS = /^(ama|fakat|ancak|çünkü|ve|veya|yoksa|yani|eğer|oysa|hatta|and|but|or|so|because|if|when|while|which|that)$/i;
const follows = (a, b) => b.src === a.src && b.n === a.n + 1;

// What it costs to begin a new caption between two words, if no sentence ends there.
function breaking(last, next, fps) {
  if (PHRASE.test(last.text) || JOINTS.test(next.text)) return 0.25;
  return (follows(last, next) ? (next.a - last.b >= 0.25 * fps ? 0.3 : 0.7) : 0.2) + (last.text.length <= 3 ? 0.4 : 0);
}

// Every caption has its price, and the cheapest way through all words is taken: it leaves no word
// alone and fills captions evenly. An hour of speech has ten thousand words, so what lies between
// two of them is looked at once.
function divide(words, { fits, share, fps }) {
  const text = words.map((w) => w.text);
  const [stops, jumps, breaks] = [[0], [0], [0]];
  for (let k = 1; k < words.length; k++) {
    const stop = ends(words[k - 1], words[k]);
    stops[k] = stops[k - 1] + stop;
    jumps[k] = jumps[k - 1] + !follows(words[k - 1], words[k]);
    breaks[k] = stop ? 0 : breaking(words[k - 1], words[k], fps);
  }
  // The words from i to j, without j.
  const price = (i, j) => {
    const inside = stops[j - 1] - stops[i];
    const seen = (words[j]?.a ?? words[j - 1].b + LINGER * fps) - words[i].a;
    return 1 + 0.6 * (1 - Math.min(1, share(text.slice(i, j)))) ** 2 + 1.6 * inside + 0.5 * (jumps[j - 1] - jumps[i])
      + (breaks[j] ?? 0) + (inside && breaks[j] ? 1 : 0) + 1.5 * Math.max(0, 1 - seen / (LEAST * fps));
  };
  const best = [{ cost: 0 }];
  for (let j = 1; j <= words.length; j++) {
    for (let i = j - 1; i >= 0; i--) {
      if (i < j - 1 && (words[j - 1].b - words[i].a > MOST * fps || !fits(text.slice(i, j)))) break;
      const cost = best[i].cost + price(i, j);
      if (!best[j] || cost < best[j].cost) best[j] = { cost, from: i };
    }
  }
  const out = [];
  for (let j = words.length; j > 0; j = best[j].from) out.unshift(words.slice(best[j].from, j));
  return out;
}

// A new sentence begins a new line, if both then fit into one each.
function write(part, { alone }) {
  const at = part.findIndex((w, i) => i > 0 && ends(part[i - 1], w));
  const lines = at > 0 ? [part.slice(0, at), part.slice(at)] : [part];
  const text = (list) => list.map((w) => w.text);
  return alone && lines.every((l) => alone(text(l))) ? lines.map((l) => text(l).join(' ')).join('\n') : text(part).join(' ');
}

// words: { a, b, text, src, n } with n counting the words of the source, and start and end of the
// clip that says them. The tools tell about a list of words whether it can be one caption (fits), how
// much of the room it takes (share) and, for captions of several lines, whether it fits in one (alone).
export function chunks(words, tools) {
  const { fps } = tools;
  const runs = [];
  for (const w of words) {
    const last = runs.at(-1)?.at(-1);
    if (last && w.src === last.src && w.a - last.b < PAUSE * fps) runs.at(-1).push(w);
    else runs.push([w]);
  }
  const parts = runs.flatMap((run) => divide(run, tools));
  const starts = parts.map(([w], i) => {
    const before = parts[i - 1]?.at(-1).b ?? 0;
    return Math.round(w.a - w.start < NEAR * fps && before <= w.start ? w.start : w.a);
  });
  return parts.map((part, i) => {
    const last = part.at(-1);
    const [start, next] = [starts[i], starts[i + 1] ?? Infinity];
    let end = last.b + LINGER * fps;
    if (last.end - end < NEAR * fps) end = last.end;
    end = Math.max(end, start + LEAST * fps);
    if (next - last.b < (LINGER + NEAR) * fps) end = next;
    return { start, end: Math.max(start + 1, Math.min(next, Math.round(end))), text: write(part, tools), src: last.src, said: part.map(({ a, text }) => ({ a, text })) };
  });
}
