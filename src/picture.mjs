// Picture settings shared by the proxy, the preview pieces and the final pieces.
import { UserError } from './errors.mjs';
import { isOther, lighten } from './hdr.mjs';
import { baseScale, ends, standsStill, views } from './motion.mjs';

const even = (n) => Math.max(2, 2 * Math.round(n / 2));
const evenUp = (n) => 2 * Math.ceil(n / 2 - 1e-6);

export const timescale = (fps) => fps * 512;
// Every tag that ends up in the stream header is pinned, or a photo or HDR source would not join.
export const TAGS = 'setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv:chroma_location=left';

// These must stay identical for proxies and preview pieces: joining without re-encoding relies on it.
export const INTRA = (fps) => ['-c:v', 'libx264', '-preset', 'ultrafast', '-g', '1', '-crf', '23', '-pix_fmt', 'yuv420p', '-video_track_timescale', String(timescale(fps))];

// Scaling alone, with what is known of the file the picture comes from; one with other light or colours
// than a normal screen has gets normal ones.
export const resize = (w, h, info) => `scale=${w}:${h}:flags=bicubic${info?.matrix ? `:in_color_matrix=${info.matrix}` : ''}${isOther(info) ? `:out_range=pc,format=gbrp10le,${lighten(info)}` : ''}`;

// For one with see-through parts. Edges stay clean when colours are weighed by how much of them is
// seen; with 8 bits white would come out as light grey.
export const resizeClear = (w, h, info) => `format=gbrap16le,premultiply=inplace=1,scale=${w}:${h}:flags=bicubic,unpremultiply=inplace=1${isOther(info) ? `,${lighten(info)}` : ''}`;

// The same for a picture that goes into a video. Small copies have the right colours already.
export function scaleTo(w, h, info) {
  return `${resize(w, h, info)}${isOther(info) ? ',scale=flags=bicubic' : ''}:out_color_matrix=bt709:out_range=tv:out_chroma_loc=left,setsar=1`;
}

// The numbers are those of a normal screen now; a profile that came with the file would turn them again.
export const NO_PROFILE = 'sidedata=mode=delete:type=ICC_PROFILE';

// See-through parts keep some colour that was never meant to be seen; on a video they turn black.
export const solid = (info) => (info.alpha ? 'format=gbrap,premultiply=inplace=1,format=gbrp,' : '');

export function shortSide(w, h, side) {
  const k = side / Math.min(w, h);
  return { w: even(w * k), h: even(h * k) };
}
export const previewSize = ({ w, h }) => shortSide(w, h, 540);

// One axis of a crop that is made before scaling: the stretch of the source that shows, with room
// around it for the scaler. Its ends are chosen where source and scaled picture both have an even
// pixel, so the result lines up with scaling everything first.
function stretch(size, scaled, from, length) {
  const k = scaled / size;
  const room = 4 * Math.max(1, 1 / k);
  const snap = (start, step) => {
    let best = null;
    for (let i = 0; i < 16; i++) {
      const at = start + i * step;
      if (at <= 0) return best ?? { at: 0, to: 0 };
      if (at >= size) return best ?? { at: size, to: scaled };
      const to = 2 * Math.round((at * k) / 2);
      const off = Math.abs(at * k - to);
      if (!best || off < best.off) best = { at, to, off };
    }
    return best;
  };
  const a = snap(2 * Math.floor((from / k - room) / 2), -2);
  const b = snap(evenUp((from + length) / k + room), 2);
  return { at: a.at, size: b.at - a.at, scaled: b.to - a.to, offset: from - a.to };
}

// Scales a picture and keeps the stretch of it that is seen. For both directions: its size, how long
// it is when scaled (full), and where what is seen of that begins (cut) and how long it is (seen).
function portion(a, b, info) {
  const picture = scaleTo(a.full, b.full, info);
  if (a.seen === a.full && b.seen === b.full) return picture;
  const crop = `crop=${a.seen}:${b.seen}`;
  // The sizes say how a picture is shown; one with narrow pixels is stored in another size.
  if (info?.square === false || a.full * b.full < a.seen * b.seen * 1.15) return `${picture},${crop}:${a.cut}:${b.cut}`;
  // Scaling only what shows saves a third of the time when a landscape video turns vertical.
  const [p, q] = [a, b].map((v) => stretch(v.size, v.full, v.cut, v.seen));
  return `crop=${p.size}:${q.size}:${p.at}:${q.at},${scaleTo(p.scaled, q.scaled, info)},${crop}:${p.offset}:${q.offset}`;
}

// Lays a picture over a soft, darker copy of itself. That is blurred at one small size, so preview
// and final look alike.
function overSoftCopy({ sw, sh, W, H, info, tag }, front, hold, at) {
  const soft = shortSide(W, H, 90);
  const back = `${fitFilter({ sw, sh, W: soft.w, H: soft.h, fit: 'cover', info })},format=yuv420p,gblur=sigma=5,lutyuv=y=16+(val-16)*0.7,scale=${W}:${H}:flags=bicubic,setsar=1${hold}`;
  const [i, j, under, over] = ['i', 'j', 'u', 'o'].map((n) => `[${tag}${n}]`);
  return `split${i}${j};${i}${back}${under};${j}${front}${over};${under}${over}overlay=${at}`;
}

// The view at one moment after another. The picture is scaled once, then "perspective" lays what is
// in view over the frame; of ffmpeg's filters it is the one that can place it between two pixels,
// with the others a slow movement trembles. done is how many of the n frames of the movement are
// over when the segment begins.
function glide({ sw, sh, W, H, fit, zoom, info, tag }, [from, to], { done, n }, hold) {
  const base = baseScale({ sw, sh, W, H }, fit);
  const [z0, z1] = ends(zoom);
  const wide = Math.min(z0, z1);
  // As large as the closest view asks for, but no larger than the picture is by itself, and not so
  // large that fine patterns flicker in the widest view.
  const scale = base * Math.max(wide, Math.min(Math.max(z0, z1), wide * 1.5, 1 / base));
  const r = (z0 / z1).toFixed(9);
  const share = z0 === z1 ? '(T)' : `((pow(${r},T)-1)/(${r}-1))`;
  const axis = (size, frame, k) => {
    const full = evenUp(size * scale);
    const line = (v, less = 0) => { const [a, b] = [from[k][v] * full, to[k][v] * full]; return `(${(a - less).toFixed(6)}+${(b - a).toFixed(6)}*P)`; };
    // Everything that comes into view, then at any moment no more of it than the filter has to see.
    const lo = 2 * Math.floor((Math.min(from[k].at, to[k].at) * full) / 2 + 1e-6);
    const all = evenUp(Math.max(from[k].at + from[k].part, to[k].at + to[k].part) * full) - lo;
    const now = Math.min(all, evenUp(Math.max(from[k].part, to[k].part) * full) + 6);
    const cut = Math.max(0, lo);
    const [start, part] = [line('at', lo), line('part')];
    const window = `max(0,min(${all - now},2*floor(${start}/2)-2))`;
    // Pixels are counted from their middle.
    const near = `${start}-${window}+(${part}/${frame}-1)/2`;
    return { size, full, cut, seen: Math.min(full, lo + all) - cut, all, now, gap: cut - lo, window, near, far: `${near}+${part}*${now}/${frame}` };
  };
  const [a, b] = [axis(sw, W, 'x'), axis(sh, H, 'y')];
  const at = (expr, frame) => `'${expr.replaceAll('P', share).replaceAll('T', `(${frame}${done - 0.5 < 0 ? '-0.5' : `+${done - 0.5}`})/${n}`)}'`;
  const bars = a.seen < a.all || b.seen < b.all;
  const soft = bars && fit === 'blur';
  const corners = [[a.near, b.near], [a.far, b.near], [a.near, b.far], [a.far, b.far]].map(([x, y], i) => `x${i}=${at(x, 'on')}:y${i}=${at(y, 'on')}`).join(':');
  const front = [
    portion(a, b, info), `format=${soft ? 'yuva420p' : 'yuv420p'}`,
    ...(bars ? [`pad=${a.all}:${b.all}:${a.gap}:${b.gap}:${soft ? 'black@0' : 'black'}`] : []),
  ].join(',') + hold + [
    ...(a.now < a.all || b.now < b.all ? [`,crop=${a.now}:${b.now}:${at(a.window, '(n+1)')}:${at(b.window, '(n+1)')}`] : []),
    `,perspective=${corners}:interpolation=cubic:eval=frame`, `,crop=${W}:${H}:0:0`,
  ].join('');
  return soft ? overSoftCopy({ sw, sh, W, H, info, tag }, front, hold, '0:0') : front;
}

// Numbers that follow each other as straight lines, halved again and again, so that the last one is found as soon as the first.
function inLines(list, name, a = 0, b = list.length - 1) {
  const slope = b > a ? (list[b] - list[a]) / (b - a) : 0;
  let straight = true;
  for (let i = a + 1; i < b && straight; i++) straight = Math.abs(list[i] - list[a] - slope * (i - a)) < 0.02;
  const line = Math.abs(slope) < 1e-6 ? list[a].toFixed(3) : `(${list[a].toFixed(3)}${slope < 0 ? '' : '+'}${slope.toFixed(5)}*(${name}-${a}))`;
  if (straight) return line;
  const m = (a + b) >> 1;
  return `if(lt(${name},${m}),${inLines(list, name, a, m)},${inLines(list, name, m, b)})`;
}

// The same for a view that goes its own way: seen holds what is in view in every frame. It fills the frame all the time.
function glideAlong({ sw, sh, W, H, info }, seen, hold) {
  const base = baseScale({ sw, sh, W, H }, 'cover');
  const close = seen.map((v) => W / (sw * base * v.x.part));
  const [wide, most] = [Math.min(...close), Math.max(...close)];
  const scale = base * Math.max(wide, Math.min(most, wide * 1.5, 1 / base));
  const axis = (size, frame, k) => {
    const full = evenUp(size * scale);
    const [at, part] = ['at', 'part'].map((v) => seen.map((s) => s[k][v] * full));
    const lo = Math.max(0, 2 * Math.floor(Math.min(...at) / 2 + 1e-6));
    const all = Math.min(full, evenUp(Math.max(...at.map((v, i) => v + part[i])))) - lo;
    const now = Math.min(all, evenUp(Math.max(...part)) + 6);
    const start = (name) => inLines(at.map((v) => v - lo), name);
    const window = `max(0,min(${all - now},2*floor(ld(0)/2)-2))`;
    const near = `st(0,${start('(on-1)')});st(1,${inLines(part, '(on-1)')});st(2,${window});ld(0)-ld(2)+(ld(1)/${frame}-1)/2`;
    return { size, full, cut: lo, seen: all, all, now, window: `st(0,${start('n')});${window}`, near, far: `${near}+ld(1)*${now}/${frame}` };
  };
  const [a, b] = [axis(sw, W, 'x'), axis(sh, H, 'y')];
  const corners = [[a.near, b.near], [a.far, b.near], [a.near, b.far], [a.far, b.far]].map(([x, y], i) => `x${i}='${x}':y${i}='${y}'`).join(':');
  return `${portion(a, b, info)},format=yuv420p${hold}${a.now < a.all || b.now < b.all ? `,crop=${a.now}:${b.now}:'${a.window}':'${b.window}'` : ''},perspective=${corners}:interpolation=cubic:eval=frame,crop=${W}:${H}:0:0`;
}

// Places a sw×sh picture on a W×H canvas. cover fills the frame and cuts off the rest, contain shows
// everything with bars, blur puts a soft, darker copy of the picture where the bars would be; zoom
// enlarges the picture from there. x and y go from -1 (left, top) to 1 (right, bottom), or name a
// place in the picture, "60%", that comes as near to the middle of the frame as it can. Any of them
// can name two ends, then move tells where in the movement the segment is; or it names in looks how each frame is framed. The filter is one link of
// a chain; tag keeps its inner names apart when a graph uses two of them. info tells about the file
// if the picture comes from an original. hold is the filter that makes the picture last; a movement
// goes on over what it holds.
export function fitFilter({ sw, sh, W, H, fit, x = 0, y = 0, zoom = 1, info, tag = '', move = null, hold = '' }) {
  if (hold) hold = `,${hold}`;
  if (move?.looks) {
    const seen = move.looks.map((look) => views({ sw, sh, W, H }, { fit, ...look })[0]);
    if (!seen.every((v) => standsStill([seen[0], v]))) return glideAlong({ sw, sh, W, H, info }, seen, hold);
    ({ x, y, zoom } = move.looks[0]);
  } else if (move) {
    const seen = views({ sw, sh, W, H }, { fit, x, y, zoom });
    if (!standsStill(seen)) return glide({ sw, sh, W, H, fit, zoom, info, tag }, seen, move, hold);
    [x, y, zoom] = [x, y, zoom].map((v) => ends(v)[0]);
  }
  const whole = scaledSize({ sw, sh, W, H }, { fit, zoom });
  const along = (size, full, frame, pos) => {
    const room = full - frame; // cut off if positive, left empty if negative
    if (typeof pos === 'string') pos = room > 0 ? Math.max(-1, Math.min(1, (2 * ((parseFloat(pos) / 100) * full - frame / 2)) / room - 1)) : 0;
    const from = 2 * Math.floor((Math.abs(room) * (pos + 1)) / 4 + 1e-9);
    return { size, full, seen: Math.min(full, frame), cut: room > 0 ? from : 0, gap: room < 0 ? from : 0 };
  };
  const [a, b] = [along(sw, whole.w, W, x), along(sh, whole.h, H, y)];

  const picture = portion(a, b, info);
  if (a.seen === W && b.seen === H) return picture + hold;
  if (fit !== 'blur') return `${picture},pad=${W}:${H}:${a.gap}:${b.gap}:black${hold}`;
  return overSoftCopy({ sw, sh, W, H, info, tag }, `${picture},format=yuv420p`, '', `${a.gap}:${b.gap}`) + hold;
}

// One frame after the other in even steps, whatever times they came with.
export const evenly = (fps) => `settb=1/${timescale(fps)},setpts=N*${timescale(fps) / fps}`;

// How large the whole of a picture is once it is scaled for the frame, before what sticks out is cut off.
export function scaledSize({ sw, sh, W, H }, { fit, zoom = 1 }) {
  const k = baseScale({ sw, sh, W, H }, fit) * Math.max(...ends(zoom));
  return fit === 'cover' ? { w: Math.max(W, evenUp(sw * k)), h: Math.max(H, evenUp(sh * k)) } : { w: even(sw * k), h: even(sh * k) };
}

// How large a picture is while something is done to it before it is framed: as large as it will be seen, with what is held back
// of it at its edges, but no larger than it is.
export function workSize({ sw, sh }, side, { W, H }) {
  const k = side.steady?.zoom ?? 1;
  const [w, h] = Object.values(scaledSize({ sw, sh, W, H }, side)).map((v) => evenUp(v * k));
  return w < sw ? { w, h } : { w: sw + (sw % 2), h: sh + (sh % 2) };
}

// Hardware decoding pays off only for big or modern-codec video; anything else is quicker without.
export function decodeFlags(info) {
  const heavy = info.coded > 1920 * 1088 || ['hevc', 'av1', 'vp9'].includes(info.vcodec);
  return process.platform === 'win32' && heavy && process.env.KURGU_HWACCEL !== '0' ? ['-hwaccel', 'dxva2'] : [];
}

export async function withDecoder(info, work) {
  const flags = decodeFlags(info);
  if (!flags.length) return work([]);
  try { return await work(flags); } catch (e) {
    if (!(e instanceof UserError)) throw e;
    return work([]);
  }
}
