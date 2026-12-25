// Small sounds that kurgu makes itself: they belong to nobody, need no file, and are the same every time.
// If one is to sound otherwise, raise the version of what is made (MADE in project.mjs).
// The language and the timeline need the list of them, so this takes nothing from the project.
import { fail } from './errors.mjs';

const RATE = 48_000; // as everywhere (audio.mjs)

const random = (seed) => () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 31 - 1; };
const bell = (t, at, wide) => Math.exp(-(((t - at) / wide) ** 2));
const fall = (t, half) => (t < 0 ? 0 : 0.5 ** (t / half));
// Rises within so many seconds.
const rise = (t, s) => Math.max(0, Math.min(1, t / s));
const between = (a, b, u) => a * (b / a) ** Math.max(0, Math.min(1, u));

// A tone whose height changes: hz(t).
function tone(hz) { let phase = 0; return (t) => { phase += hz(t) / RATE; return Math.sin(2 * Math.PI * phase); }; }
// Noise of which only what lies around hz(t) is left; wide: 1 lets much through, 0.1 is nearly a tone.
function wind(seed, hz, wide) {
  const next = random(seed);
  let [low, band] = [0, 0];
  return (t) => {
    const f = 2 * Math.sin((Math.PI * Math.min(hz(t), RATE / 7)) / RATE);
    low += f * band;
    band += f * (next() - low - wide * band);
    return band * Math.sqrt(wide);
  };
}

// long: seconds; hit: when it is loudest, which is what falls on a cut; make() gives what is heard at t, or [left, right].
export const SOUNDS = {
  whoosh: { long: 0.9, hit: 0.42, tells: 'something flies past; for a move, a wipe, a fast cut', make: () => {
    const height = (t) => between(250, 2600, bell(t, 0.42, 0.24));
    const [a, b] = [wind(3, height, 0.7), wind(11, height, 0.7)];
    return (t) => { const [much, side] = [bell(t, 0.42, 0.17), Math.max(0, Math.min(1, (t - 0.12) / 0.6))]; return [a(t) * much * (1 - 0.75 * side), b(t) * much * (0.25 + 0.75 * side)]; };
  } },
  pop: { long: 0.16, hit: 0.01, tells: 'a title or a picture appears', make: () => {
    const hum = tone((t) => between(320, 1100, t / 0.06));
    return (t) => hum(t) * rise(t, 0.004) * fall(t - 0.004, 0.012);
  } },
  click: { long: 0.08, hit: 0.005, tells: 'a button, a switch', make: () => {
    const [snap, body] = [wind(5, () => 4200, 0.8), tone(() => 1500)];
    return (t) => (snap(t) + 0.5 * body(t)) * rise(t, 0.0008) * fall(t, 0.003);
  } },
  ding: { long: 2, hit: 0.01, tells: 'a small bell: right, done, an idea', make: () => {
    const parts = [[1318.5, 1, 0.22], [2637, 0.45, 0.13], [3634, 0.25, 0.07], [5274, 0.12, 0.04]].map(([hz, much, half]) => [tone(() => hz), much, half]);
    return (t) => rise(t, 0.003) * parts.reduce((sum, [sing, much, half]) => sum + sing(t) * much * fall(t, half), 0);
  } },
  boom: { long: 1.8, hit: 0.04, tells: 'something heavy: a title in a trailer, a sudden stop', make: () => {
    const [deep, dust] = [tone((t) => between(95, 42, t / 0.3)), wind(9, (t) => between(500, 80, t / 0.4), 1)];
    return (t) => rise(t, 0.012) * (deep(t) * fall(t - 0.04, 0.2) + 0.5 * dust(t) * fall(t, 0.05));
  } },
  riser: { long: 2.6, hit: 2.44, tells: 'it is getting exciting; ends where the next picture comes', make: () => {
    const up = (t) => t / 2.45;
    const [air, sing] = [wind(7, (t) => between(220, 5200, up(t)), 0.5), tone((t) => between(110, 880, up(t)))];
    return (t) => (air(t) + 0.15 * sing(t)) * Math.min(1, up(t)) ** 2 * (t > 2.45 ? fall(t - 2.45, 0.012) : 1);
  } },
  shutter: { long: 0.3, hit: 0.015, tells: 'a photo is taken', make: () => {
    const [snap, back] = [wind(13, () => 3000, 1), wind(17, () => 2000, 1)];
    return (t) => snap(t) * rise(t - 0.008, 0.001) * fall(t - 0.008, 0.007) + 0.6 * back(t) * rise(t - 0.1, 0.001) * fall(t - 0.1, 0.009);
  } },
  tick: { long: 0.08, hit: 0.005, tells: 'a clock, a counter, one item of a list', make: () => {
    const [wood, edge] = [tone(() => 2100), wind(19, () => 5000, 1)];
    return (t) => rise(t, 0.0005) * (wood(t) * fall(t, 0.005) + 0.4 * edge(t) * fall(t, 0.0015));
  } },
};

const LOUDEST = 0.5; // 6 dB under the most there can be
const OUT = 0.02; // seconds in which the last of it goes

// Samples of the left and the right ear in turn, as pcmFile holds them.
export function foley(name) {
  const { long, make } = Object.hasOwn(SOUNDS, name) ? SOUNDS[name] : fail(`no sound "${name}" (${Object.keys(SOUNDS).join(', ')})`);
  const n = Math.round(long * RATE);
  const at = make();
  const wave = new Float64Array(2 * n);
  let most = 0;
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const v = at(t);
    const [l, r] = Array.isArray(v) ? v : [v, v];
    const end = 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, (long - t) / OUT));
    wave[2 * i] = l * end;
    wave[2 * i + 1] = r * end;
    most = Math.max(most, Math.abs(wave[2 * i]), Math.abs(wave[2 * i + 1]));
  }
  return Int16Array.from(wave, (v) => Math.round((v / most) * LOUDEST * 32767));
}
