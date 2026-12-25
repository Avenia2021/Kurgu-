// What is seen in a clip or photo: a few pixels, to measure its light and colours by, and where a part
// of it goes. All comes from the small copy of its source, so nothing has to be made for that. fps says
// in which frames the clips count: the canvas may have been changed just now, and the small copies not
// yet.
import { fail } from './errors.mjs';
import { AT_ONCE, bundles, ffmpeg, ffmpegNow, pool } from './ff.mjs';
import { simplify, smooth, track } from './follow.mjs';
import { grown, placeOf } from './area.mjs';
import { patchFor, REACH } from './heal.mjs';
import { developedSize, reshape, shapeOf } from './geometry.mjs';
import { plainFile, readPlain } from './ingest.mjs';
import { moves, tidy } from './motion.mjs';
import { speedOf } from './pace.mjs';
import { developing } from './photo.mjs';
import { sourcePath } from './project.mjs';
import { viewOf } from './sweep.mjs';

const [CLIPS, MOMENTS, W, H] = [6, [1 / 6, 1 / 2, 5 / 6], 32, 18];

// The filters that bring a frame of the small copy to what the clip begins with: an edited photo as
// it was edited, then turned and cut as the clip has it.
function begun(p, { src, photo, ...clip }, tag) {
  const { proxy } = readPlain(p, src);
  const from = { sw: proxy.w, sh: proxy.h, info: { matrix: 'bt709' } };
  const size = photo ? developedSize(proxy, photo) : proxy;
  const { filter, sw, sh } = reshape({ sw: size.w, sh: size.h }, shapeOf(clip));
  return { sw, sh, filter: [photo ? developing(p, photo, from, size, tag) : '', filter].filter(Boolean).map((f) => `${f},`).join('') };
}

// How many frames a clip lasts, and what tells which frame of the small copy it shows as its own frame k.
// A photo that stays to the end lasts as long as anything does, and any one frame of it will do.
function framesOf(p, clip, fps) {
  const { frames, fps: own } = readPlain(p, clip.src);
  const rate = (speedOf(clip) * own) / (fps ?? own);
  return { n: clip.out !== undefined ? clip.out - clip.in : clip.end === Infinity ? 1 : clip.end - clip.start, fps: own, all: frames, at: (k) => Math.max(0, Math.min(frames - 1, Math.floor(k * rate + 1e-6))) };
}

// The colour of a small place in one frame that a clip plays; at tells where in its picture it is,
// from 0 to 1 in both directions, when that has been turned and cut.
export function sampleSpot(p, clip, frame, [x, y], fps) {
  const { proxy } = readPlain(p, clip.src);
  const { at, fps: own } = framesOf(p, clip, fps);
  const { filter, sw, sh } = begun(p, clip, 'spot');
  const side = 2 * Math.max(2, Math.round(proxy.w * 0.012));
  const [left, top] = [[x, sw], [y, sh]].map(([v, whole]) => Math.max(0, Math.min(whole - side, Math.round(v * whole - side / 2))));
  const raw = ffmpegNow([
    '-noaccurate_seek', '-ss', (at(frame) / own).toFixed(6), '-i', plainFile(clip.src),
    '-vf', `${filter}scale=in_color_matrix=bt709:in_range=tv:flags=neighbor,format=rgb24,crop=${side}:${side}:${left}:${top}`, '-frames:v', '1', '-f', 'rawvideo', '-',
  ], { cwd: p.cache, what: 'measuring a colour' });
  const sum = [0, 0, 0];
  raw.forEach((v, i) => { sum[i % 3] += v; });
  return sum.map((v) => v / (raw.length / 3) / 255);
}

// What fits over a spot in a frame that a clip plays, or in a photo, as an area keeps it: see heal.mjs. The places are
// those in the file, from 0 to 1.
export function findPatch(p, { src, photo, ...clip }, second, [x, y, across, down], soft, from) {
  const { proxy } = readPlain(p, src);
  const { sw, sh, filter } = begun(p, { src, photo }, 'patch');
  // As much of the picture as is looked at, no larger than it takes.
  const [cw, ch] = [[across, sw], [down, sh]].map(([v, whole]) => Math.min(whole, 2 * Math.round(((REACH + 2) * v * whole) / 2) + 8));
  const box = from ? { l: 0, t: 0, w: sw, h: sh } : { l: Math.round(Math.max(0, Math.min(sw - cw, x * sw - cw / 2))), t: Math.round(Math.max(0, Math.min(sh - ch, y * sh - ch / 2))), w: cw, h: ch };
  const k = Math.min(1, Math.max(from ? 640 / Math.max(sw, sh) : 0, 20 / Math.min(across * sw, down * sh), 200 / Math.max(box.w, box.h)));
  const [w, h] = [box.w, box.h].map((v) => Math.max(8, Math.round(v * k)));
  const data = ffmpegNow([
    '-noaccurate_seek', '-ss', second.toFixed(6), '-i', plainFile(src), '-vf',
    `${filter}scale=in_color_matrix=bt709:in_range=tv,format=rgb24,crop=${box.w}:${box.h}:${box.l}:${box.t}:exact=1,scale=${w}:${h}:flags=area`, '-frames:v', '1', '-f', 'rawvideo', '-',
  ], { cwd: p.cache, what: 'looking for what covers the spot' });
  const [kx, ky] = [w / box.w, h / box.h];
  const inside = ([px, py]) => ({ x: (px * sw - box.l) * kx, y: (py * sh - box.t) * ky });
  const found = patchFor({ w, h, data }, { ...inside([x, y]), rw: (across * sw * kx) / 2, rh: (down * sh * ky) / 2, all: grown(soft) }, from && inside(from));
  if (!found) fail(`there is not enough picture around that place in ${clip.id} to cover it with; name a smaller one, just the spot itself`);
  const place = [[found.x, kx, box.l, sw], [found.y, ky, box.t, sh]].map(([v, by, edge, whole]) => `${tidy(Math.max(0, Math.min(100, (100 * (v / by + edge)) / whole)), 2)}%`);
  return `${place.join(',')}:${found.add.join(',')}`;
}

// The filter that leaves of a picture, turned and cut, what the frame takes in at a moment of the clip, from 0 at its
// beginning to 1 at its end. Who asks for a file or a photo by itself means all of it.
function inFrame({ view, ...clip }, { sw, sh }, t, fps) {
  if (!view) return '';
  const seen = viewOf({ sw, sh, ...view }, { ...clip, fit: view.fit }, t, fps);
  const [[x, w], [y, h]] = [[seen.x, sw], [seen.y, sh]].map(([{ at, part }, whole]) => {
    const [a, b] = [Math.max(0, at), Math.min(1, at + part)].map((v) => Math.round(v * whole));
    return [Math.min(a, whole - 2), Math.max(2, b - a)];
  });
  return w < sw || h < sh ? `crop=${w}:${h}:${x}:${y}:exact=1,` : '';
}

// How clips of one source look before anything is set: three moments of up to six of them, very
// small, as a list of pixels.
const listed = (raw) => Array.from({ length: raw.length / 3 }, (_, i) => [raw[i * 3] / 255, raw[i * 3 + 1] / 255, raw[i * 3 + 2] / 255]);
export const samplePixels = (p, clips, fps) => listed(ffmpegNow(reading(p, momentsIn(p, { clips, fps })), { cwd: p.cache, what: 'measuring the colours' }));
// The same for who has many to measure: the pixels of each { clips, fps, also }. One moment has so many of them. also names
// more frames of the first clip, counted from its beginning; they come last.
export const MOMENT = W * H;
export async function sampled(p, wishes) {
  const moments = wishes.map((x) => momentsIn(p, x));
  const parts = bundles(moments.flat(), AT_ONCE);
  const raw = Buffer.concat(await pool(4, parts.map((some) => async () => (await ffmpeg(reading(p, some), { cwd: p.cache, what: 'measuring the colours' })).stdout)));
  let at = 0;
  return moments.map((some) => listed(raw.subarray(at, at += some.length * MOMENT * 3)));
}

// Which moments those are: each a clip, the frame of its source, and how much of the clip lies before it, from 0 to 1.
function momentsIn(p, { clips, fps, also = [] }) {
  const count = Math.min(CLIPS, clips.length);
  const some = Array.from({ length: count }, (_, i) => clips[Math.floor((i * clips.length) / count)]);
  const { kind } = readPlain(p, clips[0].src);
  const moment = (c, k) => { const { n, at, fps: own } = framesOf(p, c, fps); return { c, fps: fps ?? own, sec: at(c.in + k) / own, t: n > 1 ? Math.min(1, Math.floor(k) / (n - 1)) : 0 }; };
  return [
    // A photo looks the same all the time, if the frame does not move over it.
    ...some.flatMap((c) => (kind === 'image' && !moves(c) ? [0] : MOMENTS).map((m) => moment(c, framesOf(p, c, fps).n * m))),
    ...also.map((k) => moment(clips[0], k)),
  ];
}
function reading(p, moments) {
  const small = moments.map(({ c, t, fps }, i) => {
    const { filter, ...size } = begun(p, c, `m${i}`);
    return `[${i}:v]trim=end_frame=1,${filter}${inFrame(c, size, t, fps)}scale=${W}:${H}:flags=area:in_color_matrix=bt709:in_range=tv,format=rgb24[p${i}]`;
  });
  return [
    ...moments.flatMap(({ c, sec }) => ['-threads', '1', '-noaccurate_seek', '-ss', sec.toFixed(6), '-i', plainFile(c.src)]),
    '-filter_complex', `${small.join(';')};${moments.map((_, i) => `[p${i}]`).join('')}${moments.length > 1 ? `vstack=${moments.length}` : 'null'}`, '-frames:v', '1', '-f', 'rawvideo', '-',
  ];
}

// ---- following

// So many bytes of grey pictures are held at once. They are as small as they can be with so many pixels
// across, and so many in the shorter side of what is followed.
const [HELD, ACROSS, BOX] = [64e6, 320, 24];

// The frames from first to last of the small copy of a source as they are needed to follow a place of that size.
function greys(p, src, [first, last], [across, down]) {
  const { proxy, fps: own } = readPlain(p, src);
  const k = Math.min(1, Math.max(ACROSS / proxy.w, BOX / Math.min(across * proxy.w, down * proxy.h)));
  const [w, h] = [proxy.w, proxy.h].map((v) => Math.max(2, Math.round(v * k)));
  const length = last - first + 1;
  const many = Math.max(1, Math.floor(HELD / (w * h)));
  const read = (start, n) => ffmpegNow([
    '-noaccurate_seek', '-ss', (start / own).toFixed(6), '-i', plainFile(src),
    '-vf', `scale=${w}:${h}:flags=area,format=gray`, '-frames:v', String(n), '-f', 'rawvideo', '-',
  ], { cwd: p.cache, what: 'following' });
  let [held, from] = [null, -1];
  return {
    w, h, length,
    // Any frame of the source, by itself.
    one: (frame) => read(frame, 1),
    at(i) {
      const start = i - (i % many);
      if (start !== from) [held, from] = [read(first + start, Math.min(many, length - start)), start];
      return held.subarray((i - start) * w * h, (i - start + 1) * w * h);
    },
  };
}
// What was found, as the project keeps it: the points where the way bends, [second of the source, x%, y%,
// times the size], and from when to when it was not seen.
function wayOf({ places, lost }, first, own) {
  const second = (i) => tidy((first + i) / own);
  return {
    path: simplify(smooth(places).map((q, i) => [i, ...q])).map(([i, x, y, size]) => [second(i), tidy(x * 100, 2), tidy(y * 100, 2), tidy(size, 3)]),
    lost: lost.map((r) => r.map(second)),
  };
}

// Finds what a clip shows at a place in one of its frames in all the others too, and for a second before
// and after it. The place is one in the picture as it was filmed: its middle and its size, from 0 to 1.
// seen is the second of the source that the frame shows.
export function followPlace(p, clip, frame, place, fps) {
  const { n, fps: own, all, at } = framesOf(p, clip, fps);
  const [first, last] = [Math.max(0, at(clip.in) - own), Math.min(all - 1, at(clip.in + n - 1) + own)];
  const frames = greys(p, clip.src, [first, last], place.slice(2));
  const found = track(frames, frames, at(frame) - first, place);
  if (!found) fail(`what is there in ${clip.id} looks the same all over, so it cannot be followed; name a larger place with something in it`);
  return { ...wayOf(found, first, own), seen: tidy(at(frame) / own) };
}

// The same when a clip shows more than that now, from one second of its source to another: the way goes on
// from both its ends, as far as it has to and a second more.
export function followOn(p, clip, area, [from, to]) {
  const { fps: own, frames: all } = readPlain(p, clip.src) ?? fail(`something in ${clip.id} is followed, and the source file of "${clip.src}" is missing: ${sourcePath(p, clip.src)}`);
  const place = placeOf(area);
  const frameAt = (t) => Math.max(0, Math.min(all - 1, Math.round(t * own)));
  const further = ([t, x, y, k], end) => {
    const edge = frameAt(t);
    const [first, last] = [Math.min(edge, end), Math.max(edge, end)];
    const frames = greys(p, clip.src, [first, last], place.slice(2));
    const like = area.seen === undefined ? undefined : { frame: frames.one(frameAt(area.seen)), at: place };
    const found = track(frames, frames, edge - first, [x / 100, y / 100, ...place.slice(2).map((v) => v * (like ? 1 : k))], { k: like ? k : 1, like });
    const second = (i) => tidy((first + i) / own);
    // Where there is nothing to hold on to it stays where it was.
    if (!found) return { path: [[second(end - first), x, y, k]], lost: [[second(0), second(last - first)]] };
    const way = wayOf(found, first, own);
    return { path: way.path.filter(([s]) => (end > edge ? s > t : s < t)).map(([s, px, py, size]) => [s, px, py, tidy(size * (like ? 1 : k), 3)]), lost: way.lost };
  };
  const { path } = area;
  const before = from < path[0][0] ? further(path[0], frameAt(from - 1)) : { path: [], lost: [] };
  const after = to > path.at(-1)[0] ? further(path.at(-1), frameAt(to + 1)) : { path: [], lost: [] };
  return { path: [...before.path, ...path, ...after.path], lost: [...before.lost, ...after.lost] };
}
