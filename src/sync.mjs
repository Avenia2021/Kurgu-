// Two recordings of one moment, a camera and a phone or two cameras, found by what both of them hear: which second of the one
// is which second of the other.
import { existsSync, readFileSync } from 'node:fs';
import { openSound, RATE } from './audio.mjs';
import { fail } from './errors.mjs';
import { ensureSource, pcmFile, readLevels, readMeta } from './ingest.mjs';
import { secondIn } from './pace.mjs';
import { filmed, writeAtomic } from './project.mjs';

// Raise it when they are compared in another way.
const VERSION = 1;
const PER = 50; // readings of the loudness a second

// ---- sums over all shifts at once

const waves = new Map();
function waveOf(size) {
  if (!waves.has(size)) waves.set(size, [Math.cos, (x) => -Math.sin(x)].map((f) => Float64Array.from({ length: size / 2 }, (_, k) => f((2 * Math.PI * k) / size))));
  return waves.get(size);
}
function transform(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i >= j) continue;
    const [x, y] = [re[i], im[i]];
    re[i] = re[j]; im[i] = im[j]; re[j] = x; im[j] = y;
  }
  for (let size = 2; size <= n; size *= 2) {
    const half = size / 2;
    const [cos, sin] = waveOf(size);
    for (let i = 0; i < n; i += size) {
      for (let k = 0; k < half; k++) {
        const p = i + k;
        const q = p + half;
        const x = re[q] * cos[k] - im[q] * sin[k];
        const y = re[q] * sin[k] + im[q] * cos[k];
        re[q] = re[p] - x; im[q] = im[p] - y;
        re[p] += x; im[p] += y;
      }
    }
  }
}
// out[k] is the sum of a[i] * b[i + k] over all i; what lies before the beginning stands at the end. weigh changes what each
// pitch counts.
function together(a, b, weigh = (re, im) => [re, im]) {
  let n = 1;
  while (n < a.length + b.length) n *= 2;
  const [ar, ai, br, bi] = [new Float64Array(n), new Float64Array(n), new Float64Array(n), new Float64Array(n)];
  ar.set(a);
  br.set(b);
  transform(ar, ai);
  transform(br, bi);
  for (let k = 0; k < n; k++) [ar[k], ai[k]] = weigh(ar[k] * br[k] + ai[k] * bi[k], ar[k] * bi[k] - ai[k] * br[k], k / n);
  // The way back is the way there with the two halves swapped.
  transform(ai, ar);
  return ar.map((x) => x / n);
}

// ---- about where: by when it is loud and when not

// How far each moment stands out of the three seconds around it, dB. What lies far below the usual is all the same silence.
export function outline(levels) {
  const sorted = Float32Array.from(levels).sort();
  const floor = sorted[Math.floor(sorted.length * 0.2)] - 3;
  const x = Float64Array.from(levels, (v) => Math.max(v, floor));
  const sums = new Float64Array(x.length + 1);
  x.forEach((v, i) => { sums[i + 1] = sums[i] + v; });
  const reach = 1.5 * PER;
  return x.map((v, i) => { const [p, q] = [Math.max(0, i - reach), Math.min(x.length, i + reach + 1)]; return v - (sums[q] - sums[p]) / (q - p); });
}
// The shifts that suit both best, in seconds: what is heard at t in a is heard at t + shift in b.
export function likely(a, b, { n = 4 } = {}) {
  const least = Math.min(4 * PER, 0.6 * Math.min(a.length, b.length)); // so much of both has to lie side by side
  const sum = together(a, b);
  const squares = (x) => { const out = new Float64Array(x.length + 1); x.forEach((v, i) => { out[i + 1] = out[i] + v * v; }); return out; };
  const [sa, sb] = [squares(a), squares(b)];
  const fits = [];
  for (let k = -(a.length - least); k <= b.length - least; k++) {
    const [p, q] = [Math.max(0, -k), Math.min(a.length, b.length - k)];
    if (q - p < least) continue;
    const power = Math.sqrt((sa[q] - sa[p]) * (sb[q + k] - sb[p + k]));
    // Long stretches that fit say more than short ones.
    if (power > 0) fits.push([k, (sum[(k + sum.length) % sum.length] / power) * Math.sqrt(Math.min(q - p, 60 * PER))]);
  }
  const best = [];
  for (const [k, fit] of fits.sort((x, y) => y[1] - x[1])) {
    if (best.every((x) => Math.abs(x.k - k) > 0.3 * PER)) best.push({ k, fit });
    if (best.length === n) break;
  }
  return best.map(({ k }) => k / PER);
}

// ---- exactly: by the sound itself

const [STEP, LONG, AROUND] = [6, 3.9, 0.12]; // every so many samples are taken together; seconds that are compared, and how far to each side
// Where a stretch of a that begins at t is in b, near t + shift: { shift, clear }, clear telling how far that place stands out.
export function closely(a, b, t, shift) {
  const rate = RATE / STEP;
  const take = (sound, from, seconds) => {
    const x = sound.read(Math.round(from * RATE), Math.round(seconds * rate) * STEP);
    const out = new Float64Array(x.length / 2 / STEP);
    for (let i = 0; i < out.length; i++) for (let k = 0; k < STEP; k++) out[i] += x[2 * (i * STEP + k)] + x[2 * (i * STEP + k) + 1];
    return out;
  };
  const [x, y] = [take(a, t, LONG), take(b, t + shift - AROUND, LONG + 2 * AROUND)];
  // Every pitch of a voice counts the same, however each microphone makes it sound.
  const [low, high] = [100 / rate, 3200 / rate];
  const sum = together(x, y, (re, im, at) => { const f = Math.min(at, 1 - at); const size = Math.hypot(re, im); return f < low || f > high || !size ? [0, 0] : [re / size, im / size]; });
  const part = sum.subarray(0, Math.round(2 * AROUND * rate) + 1);
  let best = 0;
  let power = 0;
  part.forEach((v, i) => { power += v * v; if (v > part[best]) best = i; });
  return { shift: shift - AROUND + best / rate, clear: part[best] / Math.sqrt(power / part.length) };
}

// From where on a place stands out, and all that agree together; how far apart two such places may lie, seconds.
const [CLEAR, SURE, SAME] = [7, 20, 0.012];
// { by, drift, sure }: what is heard at second t of a is heard at t + by + drift * t of b. levels: how loud both are.
export function compare(a, b, levels) {
  const [la, lb] = levels;
  let best = { sure: false, n: 0 };
  for (const shift of likely(outline(la), outline(lb))) {
    const [from, to] = [Math.max(0, -shift), Math.min(la.length / PER, lb.length / PER - shift)];
    const all = Math.max(1, Math.min(9, Math.floor((to - from) / LONG)));
    const places = Array.from({ length: all }, (_, i) => {
      // The loudest stretch of each part.
      const [p, q] = [from + ((to - from) * i) / all, from + ((to - from) * (i + 1)) / all];
      let [at, most] = [p, -Infinity];
      for (let t = p; t <= Math.max(p, q - LONG); t += 0.5) {
        let sum = 0;
        for (let k = Math.round(t * PER); k < Math.min(la.length, (t + LONG) * PER); k++) sum += 10 ** (la[k] / 10);
        if (sum > most) [at, most] = [t, sum];
      }
      return { t: at, ...closely(a, b, at, shift) };
    }).filter((x) => x.clear >= CLEAR);
    if (!places.length) continue;
    const { by, drift } = line(places);
    const agree = places.filter((x) => Math.abs(by + drift * x.t - x.shift) <= SAME);
    // One place alone may look alike by chance, up to 15 even in two that have nothing in common, and so may two of many. Two
    // microphones in one room come to 25 and more at every place.
    const enough = agree.reduce((n, x) => n + x.clear, 0) >= SURE && agree.length >= 0.3 * all && agree.length > places.length / 2;
    if (agree.length > best.n) best = { ...line(agree), n: agree.length, sure: enough };
    if (best.sure && best.n > all / 2) break;
  }
  return best;
}
// Two clocks never run quite alike: over many minutes that is seen.
function line(places) {
  const middle = [...places].sort((x, y) => x.shift - y.shift)[Math.floor(places.length / 2)].shift;
  const span = places.at(-1).t - places[0].t;
  if (places.length < 3 || span < 60) return { by: middle, drift: 0 };
  // The middle of the slopes between all pairs: one wrong place does not turn it.
  const slopes = places.flatMap((x, i) => places.slice(i + 1).filter((y) => y.t - x.t > span / 4).map((y) => (y.shift - x.shift) / (y.t - x.t))).sort((x, y) => x - y);
  const drift = slopes[Math.floor(slopes.length / 2)] ?? 0;
  if (Math.abs(drift) > 0.0005) return { by: middle, drift: 0 };
  const rest = places.map((x) => x.shift - drift * x.t).sort((x, y) => x - y);
  return { by: rest[Math.floor(rest.length / 2)], drift };
}

// ---- for the sources of a project

// The same for two sources, looked for once. Both have to be ready.
export function syncOf(p, a, b) {
  if (a > b) { const x = syncOf(p, b, a); return x.sure ? { sure: true, by: -x.by / (1 + x.drift), drift: 1 / (1 + x.drift) - 1 } : x; }
  const sig = [a, b].map((id) => readMeta(p, id)?.sig);
  const file = p.at('src', a, `sync-${b}.json`);
  try {
    const known = JSON.parse(readFileSync(file, 'utf8'));
    if (known.version === VERSION && known.sig.join() === sig.join()) return known;
  } catch { /* not compared yet */ }
  const files = [a, b].map((id) => pcmFile(p, id));
  if (!files.every(existsSync)) return { sure: false };
  const sounds = files.map(openSound);
  try {
    const { sure, by, drift } = compare(...sounds, [a, b].map((id) => readLevels(p, id)));
    const found = sure ? { sure, by: Math.round(by * 1e5) / 1e5, drift: Math.round(drift * 1e8) / 1e8 } : { sure };
    writeAtomic(file, JSON.stringify({ version: VERSION, sig, ...found }));
    return found;
  } finally { for (const s of sounds) s.close(); }
}
// Has everything ready that is asked for pairs of sources.
export async function readySync(p, pairs) {
  for (const id of new Set(pairs.flat())) await ensureSource(p, id);
  for (const [a, b] of pairs) syncOf(p, a, b);
}

// ---- told

const MOST = 14; // recordings that are compared each with each
export async function sync(p, names = []) {
  const known = filmed(p).filter((id) => p.sources[id].audio);
  for (const id of names) if (!Object.hasOwn(p.sources, id)) fail(`no source "${id}" (sources: ${Object.keys(p.sources).join(', ') || 'none'})`);
  const silent = names.find((id) => !p.sources[id].audio);
  if (silent) fail(`"${silent}" has no sound, and two recordings are laid side by side by what both of them hear`);
  const made = names.find((id) => p.sources[id].made);
  if (made) fail(`"${made}" is made of another file; name that one`);
  const all = names.length ? [...new Set(names)] : known;
  if (all.length < 2) fail(names.length ? 'name two recordings of the same moment: kurgu sync kamera telefon' : 'there are no two recordings with sound');
  if (all.length > MOST) fail(`${all.length} recordings are too many to compare each with each; name up to ${MOST} of them`);
  const pairs = all.flatMap((a, i) => all.slice(i + 1).map((b) => [a, b]));
  await readySync(p, pairs);
  const t = (s) => Math.max(0, s).toFixed(2);
  const [lines, alone] = [[], new Set(all)];
  for (const pair of pairs) {
    // The longer one is what the other lies in.
    const [a, b] = [...pair].sort((x, y) => p.sources[y].dur - p.sources[x].dur);
    const found = syncOf(p, b, a);
    if (!found.sure) continue;
    alone.delete(a);
    alone.delete(b);
    const [from, to] = [secondIn(found, 0), secondIn(found, p.sources[b].dur)];
    const whole = from >= -0.05 && to <= p.sources[a].dur + 0.05;
    const own = [Math.max(0, -from), Math.max(0, -from) + Math.min(to, p.sources[a].dur) - Math.max(from, 0)];
    lines.push(`${b} hears the same as ${a}: ${whole ? 'all of it' : `its ${t(own[0])}-${t(own[1])}`} is ${t(from)}-${t(Math.min(to, p.sources[a].dur))} of ${a}${Math.abs(found.drift) * p.sources[b].dur > 0.02 ? '; their clocks do not run alike, that is taken into account' : ''}`);
  }
  if (alone.size) lines.push(`${lines.length ? 'nothing in common with the others' : 'they hear nothing in common'}: ${[...alone].join(' ')}`);
  else lines.push('angle <source> <range> shows another one in the same moment, hear <clip> <source> takes its sound');
  return { lines };
}
