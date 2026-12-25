// The pictures that are painted over a segment, made ready at the size they have in the frame.
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { areasOn } from './area.mjs';
import { settle } from './cache.mjs';
import { bring } from './draw.mjs';
import { effects } from './effects.mjs';
import { fail } from './errors.mjs';
import { encode } from './ff.mjs';
import { reshape } from './geometry.mjs';
import { recolour, tinted } from './grading.mjs';
import { proxyFile } from './ingest.mjs';
import { keyed } from './key.mjs';
import { drawAreas, drawAreasClear } from './mask.mjs';
import { readOriginal } from './original.mjs';
import { boxOf, paint, spot, wayOf } from './over.mjs';
import { resize, resizeClear, scaleTo, solid, TAGS, timescale } from './picture.mjs';
import { hash } from './plan.mjs';
import { isLost, missing } from './project.mjs';
import { evenFilter } from './flicker.mjs';
import { rimOf } from './rim.mjs';
import { holdFilter } from './steady.mjs';

// Raise when the way small photos are made changes.
const VERSION = 2;

// A small picture out of one of sw by sh: turned and cut, as small as it is shown, and with all that is done
// to it. clear says that parts of it are see-through; then it comes with red, green and blue, as it does if
// fine says so, or if the wall in it is taken away. exact is for one that goes on in the colours of a video. from and n
// name its frames.
function small(o, { sw, sh, info }, { w: W, h: H }, tag, { clear = false, fine = clear, exact = false, from = 0, n = 1 }) {
  if (o.key) return `${small({ ...o, key: 0, tone: undefined }, { sw, sh, info }, { w: W, h: H }, tag, { exact: true, from, n })},${[keyed(o.key, tag), recolour(o.tone)].filter(Boolean).join(',')}`;
  const { filter, info: now } = reshape({ sw, sh, info }, o.shape);
  // What is held still needs a little more at its edges.
  const [w, h] = [W, H].map((v) => (o.steady ? 2 * Math.ceil((v * o.steady.zoom) / 2) : v));
  const areas = o.areas && (clear ? drawAreasClear : drawAreas)(areasOn({ w: sw, h: sh }, o.shape, o.areas), { W: w, H: h, from, n, tag, fine });
  return [
    filter, clear ? resizeClear(w, h, now) : exact ? scaleTo(w, h, now) : resize(w, h, now), o.flicker && !clear ? evenFilter(o.flicker, { from, n }) : '', fine && !clear ? 'format=gbrp16le' : '', areas,
    o.steady ? holdFilter(o.steady, { w, h }, { w: W, h: H }, { from, n }) : '',
    fine ? recolour(o.tone, { clear, exact: !clear }) : tinted(o.tone), clear ? '' : effects(o.tone, { W, H }, tag, { fine }),
  ].filter(Boolean).join(',');
}
// Colours as the canvas has them, with a layer that tells how much of each is seen.
const SEEN = 'scale=in_range=pc:out_color_matrix=bt709:out_range=tv:out_chroma_loc=left,format=yuva420p';
const fainter = (opacity) => (opacity ? `,format=yuva420p,lutyuv=a=val*${opacity / 100}` : '');

let runs = 0;

// n frames of an original from frame "at" on, through a filter into a file.
export async function readInto(p, id, { meta, at, n, some = n, wait = 0, filter, args, out, onFrame }) {
  const { video } = meta.probe;
  const got = await readOriginal(p, id, { meta, at, n: some, wait }, ({ input, pick, notes, rest }) => encode([
    ...input, '-map', `0:${video}`, '-vf', [pick, filter].join(','), '-frames:v', String(n), ...args, '-an', ...notes, out, ...rest,
  ], { cwd: p.cache, what: `encoding ${id}`, onFrame }));
  if (got !== n) fail(`encoding ${id} gave ${got} frames instead of ${n}`);
}

// A small photo or logo looks the same for as long as it is there, so it is made once and kept.
async function sticker(p, o, meta, box) {
  const { src, opacity = 100, tone, shape, areas, key } = o;
  const file = `over/${hash([VERSION, meta.sig, box.w, box.h, opacity, ...(tone ? [tone] : []), ...(shape ? [{ shape }] : []), ...(areas ? [{ areas }] : []), ...(key ? [{ key }] : [])])}.png`;
  if (existsSync(p.at(file))) return file;
  if (isLost(p, src)) fail(missing(p, src));
  mkdirSync(p.at('over'), { recursive: true });
  const tmp = `${file}.${process.pid}.${++runs}.tmp.png`;
  try {
    await readInto(p, src, { meta, at: 0, n: 1, filter: `${small(o, { sw: meta.probe.w, sh: meta.probe.h, info: meta.probe }, box, 'over', { clear: meta.probe.alpha, fine: true })},format=rgba${opacity < 100 ? `,colorchannelmixer=aa=${opacity / 100}` : ''}`, args: ['-c:v', 'png'], out: tmp });
    settle(p.at(tmp), p.at(file));
  } finally { rmSync(p.at(tmp), { force: true }); }
  return file;
}

// Losing nothing, for pictures that are encoded once more.
export const whole = (fps) => ['-c:v', 'libx264', '-preset', 'ultrafast', '-qp', '0', '-video_track_timescale', String(timescale(fps))];
const wholeSeen = (fps) => ['-c:v', 'ffv1', '-video_track_timescale', String(timescale(fps))];

// Calls work with the filters that paint what lies over a segment, one for each picture. Videos come
// from their small copies, or from the originals if it has to be exact or parts are see-through, which
// a small copy does not know. What is made for that lies next to "file" and is gone afterwards.
export async function withLayers(p, seg, { w: W, h: H, metas, exact, file }, work) {
  const { fps } = p.state.canvas;
  const made = [];
  const layer = async (o, i) => {
    const [tag, meta] = [`over${i}`, metas[o.src]];
    const { w: sw, h: sh, alpha } = meta.probe;
    const at = o.pos ? spot({ ...reshape({ sw, sh }, o.shape), W, H }, o) : boxOf(o, { w: W, h: H });
    const go = o.soft?.by ? wayOf({ ...o.soft, done: seg.in - o.soft.from }, { ...at, small: !!o.pos }, { W, H }) : null;
    const more = { ...(o.round || o.border || o.shadow ? await rimOf(p, o, at, { W, H }) : {}), go, blend: o.blend, still: o.delta === undefined };
    const put = (what) => paint(tag, what, at, fps, more);
    if (o.delta === undefined) return put({ file: await sticker(p, o, meta, at), filter: SEEN });

    // From here on frames are counted as the source counts them.
    const own = { in: seg.in + o.delta, out: Math.min(seg.out + o.delta, meta.frames) };
    const clear = alpha && !!o.pos;
    const seen = clear || !!o.key;
    const original = { sw, sh, info: meta.probe };
    const fitted = (size) => (o.pos ? small(o, size, at, tag, { clear, exact: exact && !clear, from: own.in, n: own.out - own.in }) : bring(own, { ...o, part: undefined }, { W: at.w, H: at.h, wide: W }, size, tag));
    if (!exact && !clear) return put({ file: proxyFile(p, o.src), start: own.in, filter: `${fitted({ sw: meta.proxy.w, sh: meta.proxy.h })}${o.key ? `,${SEEN}` : ''}${fainter(o.opacity)}` });
    const out = `${file}.${process.pid}.${tag}.${seen ? 'mov' : 'mp4'}`;
    made.push(out);
    await readInto(p, o.src, {
      meta, at: own.in, n: own.out - own.in, out, args: seen ? wholeSeen(fps) : whole(fps),
      filter: `${clear ? '' : solid(meta.probe)}${fitted(original)},${seen ? SEEN : 'format=yuv420p'},${TAGS}`,
    });
    return put({ file: out, filter: `null${fainter(o.opacity)}` });
  };
  try {
    const laid = [];
    for (const [i, o] of (seg.overs ?? []).entries()) laid.push(await layer(o, i));
    return await work(laid);
  } finally { for (const f of made) rmSync(p.at(f), { force: true }); }
}
