// Makes a song as long as a video without anybody hearing it: something in its middle is left out, or played again, from one
// beat to another where the music sounds the same. Its beginning stays, and it ends the way it ends.
import { openSound, RATE } from './audio.mjs';
import { fft, HALF, SIZE } from './denoise.mjs';
import { closely } from './sync.mjs';

const EVERY = 4; // so many samples are taken together: what lies above 6000 Hz does not count
const [LOW, HIGH] = [60, 5000];
const NOTES = 12;
const WINDOW = Float64Array.from({ length: SIZE }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / SIZE));

// What is heard at each beat: which notes, as strong as they are to each other, and how loud it is low, in the middle and high.
export function heardAt(sound, beats) {
  const [re, im] = [new Float64Array(SIZE), new Float64Array(SIZE)];
  const hz = RATE / EVERY / SIZE;
  const [from, to] = [Math.ceil(LOW / hz), Math.min(HALF, Math.floor(HIGH / hz))];
  const note = Int8Array.from({ length: HALF }, (_, k) => (k ? ((Math.round(NOTES * Math.log2((k * hz) / 440)) % NOTES) + NOTES) % NOTES : 0));
  const band = Int8Array.from({ length: HALF }, (_, k) => (k * hz < 200 ? 0 : k * hz < 1200 ? 1 : 2));
  return beats.map((t, i) => {
    const long = (beats[i + 1] ?? t + 0.5) - t;
    const [notes, bands] = [new Float64Array(NOTES), new Float64Array(3)];
    for (const share of [0, 0.5]) {
      const x = sound.read(Math.round((t + share * long) * RATE), SIZE * EVERY);
      im.fill(0);
      for (let n = 0; n < SIZE; n++) { let sum = 0; for (let k = 0; k < EVERY; k++) sum += x[2 * (n * EVERY + k)] + x[2 * (n * EVERY + k) + 1]; re[n] = sum * WINDOW[n]; }
      fft(re, im);
      for (let k = from; k < to; k++) {
        const power = re[k] ** 2 + im[k] ** 2;
        if (k * hz < 2500) notes[note[k]] += Math.sqrt(power);
        bands[band[k]] += power;
      }
    }
    const size = Math.hypot(...notes) || 1;
    return { notes: notes.map((v) => v / size), bands: bands.map((v) => 10 * Math.log10(v + 1e-6)) };
  });
}
// 0 for two beats that sound the same, 1 and more for two that do not.
export function unlike(a, b) {
  let same = 0;
  for (let k = 0; k < NOTES; k++) same += a.notes[k] * b.notes[k];
  return 3 * (1 - same) + a.bands.reduce((n, v, k) => n + Math.min(12, Math.abs(v - b.bands[k])), 0) / 36;
}

const AROUND = 4; // beats before a jump and after it that have to sound alike
const TRIED = 10; // jumps that are listened to closely
const EARLY = 0.12; // seconds
// The way through a song from second "from" to its end, so that it lasts "want" seconds: [[a, b], ...] in its seconds, one
// piece after the other, and how much alike its worst joint is. beats: { beats }; end: where the song is over. null: it cannot be done.
export function wayThrough(pcm, { beats }, { from = 0, end, want }) {
  const own = beats.filter((t) => t >= from && t < end);
  const long = end - from;
  const beat = (own.at(-1) - own[0]) / Math.max(1, own.length - 1);
  if (Math.abs(long - want) <= Math.max(0.15, beat / 3)) return { pieces: [[from, Math.min(end, from + want)]], unlike: 0 };
  // Its beginning and its end stay whole as far as there is room for them.
  const edge = Math.min(8, Math.floor(Math.min(own.length, want / beat) / 3));
  if (edge < 2 || own.length < 8) return null;
  const stay = (own[own.length - edge] - own[edge]) * 0.9;
  // How often it goes back. Once more than it has to may come out nearer to whole bars.
  const least = Math.ceil((want - long) / Math.max(beat * 4, stay));
  const often = want < long ? [1] : [least, least + 1, least + 2, least + 3];
  const sound = openSound(pcm);
  try {
    const here = heardAt(sound, own);
    const found = [];
    for (let i = edge; i <= own.length - edge; i++) {
      for (let j = edge; j <= own.length - edge; j++) {
        // Rather over a little too soon than cut off: up to one bar, for a jump of whole bars is hardly heard, and any other makes
        // everybody stumble who moves to it.
        if (i === j || (want < long) !== (j > i)) continue;
        const [times, off] = often.map((n) => [n, want - long + n * (own[j] - own[i])]).find(([, x]) => x >= -0.1 && x <= beat * 4.1) ?? []; // so much shorter than wanted
        if (!times) continue;
        let sum = 0;
        let all = 0;
        for (let k = -AROUND; k < AROUND; k++) {
          const [p, q] = [here[i + k], here[j + k]];
          if (!p || !q) continue;
          const weight = 1 / (1 + Math.abs(k + 0.5));
          sum += weight * unlike(p, q);
          all += weight;
        }
        found.push({ i, j, times, like: sum / all, score: sum / all + 0.05 * (off / beat + times) + ((j - i) % 4 ? 2 : 0) });
      }
    }
    if (!found.length) return null;
    const best = found.sort((x, y) => x.score - y.score).slice(0, TRIED).map((x) => {
      const by = own[x.j] - own[x.i];
      // Where the very same is played twice, the two lie exactly this far apart.
      const at = Math.max(0, own[x.i] - 1.95);
      const near = closely(sound, sound, at, by);
      const exact = near.clear >= 7 && Math.abs(near.shift - by) < 0.06 ? near.shift : by;
      return { ...x, exact, score: x.score - (near.clear >= 15 ? 0.2 : 0) };
    }).sort((x, y) => x.score - y.score)[0];
    // A moment before the beat, so that the stroke itself is heard from one piece only.
    const [a, b] = [own[best.i] - EARLY, own[best.i] + best.exact - EARLY];
    const pieces = [[from, a], ...Array.from({ length: best.times - 1 }, () => [b, a]), [b, end]];
    return { pieces, unlike: best.like };
  } finally { sound.close(); }
}
