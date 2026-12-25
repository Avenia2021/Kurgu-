// Lamps that go on and off with the mains, or a camera that cannot make up its mind, make a film flicker: every frame is a
// little brighter or darker than the one before it. Here every frame gets the light its neighbours have on the mean.
//
// How the light changes is asked in many places of the picture at once, and what most of them say counts: somebody who
// walks through does not change the light. As with steady, only what is near a frame has a say, so it stays as it is
// wherever a clip is cut.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { settle } from './cache.mjs';
import { ffmpeg } from './ff.mjs';
import { ensureSource, plainFile, readMeta } from './ingest.mjs';
import { paced } from './pace.mjs';
import { sidesOf } from './plan.mjs';
import { clock } from './shake.mjs';

// Raise when it is measured in another way.
const VERSION = 1;
const [ACROSS, DOWN] = [32, 18];
// So many seconds on both sides have a say, and how quickly that fades. A change that is larger than STEP is no flicker:
// somebody switched on the light.
const [REACH, WIDE, STEP] = [0.6, 0.2, 0.25];
// Darker than this no place says anything, from 0 to 1.
const DARK = 0.03;
const MOST = [0.6, 1.7];



const fileOf = (p, id) => p.at('src', id, 'light.json');
// The light of every frame of a source, as the logarithm of how much more there is than in the first one, and where another
// scene begins.
export function lightOf(p, id) {
  const meta = readMeta(p, id);
  if (!meta || !existsSync(fileOf(p, id))) return null;
  const { v, sig, fps, light } = JSON.parse(readFileSync(fileOf(p, id), 'utf8'));
  return v === VERSION && sig === meta.sig && fps === meta.fps ? light : null;
}
export async function measureLight(p, id) {
  const meta = await ensureSource(p, id);
  const known = lightOf(p, id);
  if (known) return known;
  const { stdout } = await ffmpeg(['-i', p.at(plainFile(id)), '-an', '-vf', `scale=${ACROSS}:${DOWN}:flags=area+accurate_rnd:in_range=tv:out_range=pc,format=gray16le`, '-f', 'rawvideo', '-'], { what: `looking at the light of ${id}` });
  const px = new Uint16Array(stdout.buffer.slice(stdout.byteOffset, stdout.byteOffset + stdout.length - (stdout.length % 2)));
  const places = ACROSS * DOWN;
  const light = [0];
  for (let k = 1; (k + 1) * places <= px.length; k++) {
    const steps = [];
    for (let i = 0; i < places; i++) {
      const [a, b] = [px[(k - 1) * places + i] / 65535, px[k * places + i] / 65535];
      if (a > DARK && b > DARK && a < 0.98 && b < 0.98) steps.push(Math.log(b / a));
    }
    steps.sort((x, y) => x - y);
    // The mean of the half in the middle.
    const [from, to] = [Math.floor(steps.length / 4), Math.ceil((3 * steps.length) / 4)];
    const step = steps.length > places / 20 ? steps.slice(from, to).reduce((n, v) => n + v, 0) / (to - from) : 0;
    light.push(Number((light[k - 1] + step).toFixed(5)));
  }
  const tmp = `${fileOf(p, id)}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify({ v: VERSION, sig: meta.sig, fps: meta.fps, light }));
  settle(tmp, fileOf(p, id));
  return light;
}

// How far each frame from a up to b is from where its neighbours lie, as a logarithm.
export function unevenness(light, fps, a, b, cuts = new Set()) {
  const far = Math.round(REACH * fps);
  return Array.from({ length: Math.max(0, b - a) }, (_, i) => {
    const n = Math.min(light.length - 1, Math.max(0, a + i));
    let [s0, s1, s2, t0, t1] = [1, 0, 0, 0, 0];
    for (const way of [1, -1]) for (let d = 1; d <= far; d++) {
      const m = n + way * d;
      if (m < 0 || m >= light.length || cuts.has(way > 0 ? m : m + 1)) break;
      const off = light[m] - light[n];
      const k = Math.exp(-((d / (WIDE * fps)) ** 2) / 2 - (off / STEP) ** 4);
      s0 += k; s1 += k * d * way; s2 += k * d * d; t0 += k * off; t1 += k * off * d * way;
    }
    // A straight line through them, so that a light that grows is let grow.
    const det = s0 * s2 - s1 * s1;
    return det > 1e-9 ? (s2 * t0 - s1 * t1) / det : t0 / s0;
  });
}
const strong = (list) => (list.length ? Math.SQRT2 * Math.sqrt(list.reduce((n, v) => n + v * v, 0) / list.length) * 100 : 0);

export class Unlit extends Error {
  constructor(p, id) { super('the light is not measured yet'); this.what = `light ${id} ${p.state.canvas?.fps}`; this.measure = () => measureLight(p, id); }
}
// What a clip plays of its recording, frame by frame.
function played(p, state, item) {
  const q = paced(p, state);
  const c = [...q.state.clips, ...q.state.overs].find((x) => x.id === item.id);
  const id = q.sources[c.src].of ?? c.src;
  const light = readMeta(q, id)?.fps === state.canvas.fps ? lightOf(q, id) : null;
  if (!light) throw new Unlit(q, id);
  return { q, src: c.src, light, a: c.in, b: c.in + (c.out === undefined ? c.end - c.start : c.out - c.in) };
}
const cutsOf = ({ scenes, fps }) => new Set(scenes.map((t) => Math.round(t * fps)));

// How much a clip flickers, in percent up and down, and how much it will when that is taken out.
export function flickerOf(p, state, item) {
  const { q, src, light, a, b } = played(p, state, item);
  const meta = readMeta(q, q.sources[src].of ?? src);
  const { place } = clock(q, src, meta);
  const [from, to] = [Math.round(place(a)), Math.round(place(Math.max(a, b - 1))) + 1];
  const [pad, cuts] = [Math.round(REACH * meta.fps), cutsOf(meta)];
  const [lo, hi] = [Math.max(0, from - pad), Math.min(light.length, to + pad)];
  const off = unevenness(light, meta.fps, lo, hi, cuts);
  const after = light.slice(); off.forEach((v, i) => { after[lo + i] += v; });
  return { was: strong(off.slice(from - lo, to - lo)), is: strong(unevenness(after, meta.fps, from, to, cuts)) };
}

// By how much each frame from a up to b of a source of paced() is made brighter or darker.
function gainsOf(p, name, a, b) {
  const id = p.sources[name].of ?? name;
  const [meta, light] = [readMeta(p, id), lightOf(p, id)];
  const { place } = clock(p, name, meta);
  const cuts = cutsOf(meta);
  return Array.from({ length: b - a }, (_, i) => { const n = Math.round(place(a + i)); return Math.min(MOST[1], Math.max(MOST[0], Math.exp(unevenness(light, meta.fps, n, n + 1, cuts)[0]))); });
}
// The same for one moment that stands still.
export function evenedAt(p, state, item, frame) {
  const { q, src } = played(p, state, item);
  return Number(gainsOf(q, src, frame, frame + 1)[0].toFixed(4));
}

// Makes ready what is needed to draw these segments.
export async function evenOut(p, segments) {
  for (const x of segments.flatMap((s) => [...sidesOf(s), ...(s.overs ?? [])])) {
    if (!x.flicker || x.flicker.gains) continue;
    if (x.flicker.by === undefined) await measureLight(p, p.sources[x.src].of ?? x.src);
    // Not to be seen by who compares or names segments.
    Object.defineProperty(x.flicker, 'gains', { value: (a, b) => (x.flicker.by === undefined ? gainsOf(p, x.src, a, b) : Array(b - a).fill(x.flicker.by)) });
  }
}

// The filter for that, whose first frame is number "from" of n. Black stays black.
export function evenFilter(flicker, { from, n }) {
  const gains = flicker.gains(from, from + n);
  const number = (v) => String(Number(v.toFixed(5)));
  const listed = (list, a = 0, b = list.length) => { const m = (a + b) >> 1; return b - a === 1 ? number(list[a]) : `if(lt(n,${m}),${listed(list, a, m)},${listed(list, m, b)})`; };
  const filters = [];
  // A formula cannot be nested or written without end.
  for (let a = 0; a < n; a += 256) {
    const b = Math.min(n, a + 256);
    const [part, when] = [gains.slice(a, b), n <= 256 ? '' : b < n ? `:enable='between(n,${a},${b - 1})'` : `:enable='gte(n,${a})'`];
    const shifted = (list) => listed(list).replace(/lt\(n,(\d+)\)/g, (_, k) => `lt(n,${Number(k) + a})`);
    // Without a gamma it counts in whole steps and loses one of them; and it always rounds down, a quarter of a step on the mean.
    filters.push(`eq=eval=frame:gamma=1.0001:contrast='${shifted(part)}':brightness='${shifted(part.map((g) => (g === 1 ? 0 : (g - 1) * (0.5 - 16 / 255) + 0.001)))}'${when}`);
  }
  return `format=yuv420p,${filters.join(',')}`;
}
