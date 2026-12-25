// Pictures that lie over the timeline: where a small one goes, and the filters that paint one.
import { evenly } from './picture.mjs';

const even = (v) => 2 * Math.round(v / 2);
// Phone apps lay their own buttons, names and captions over a full-screen vertical video: at the
// bottom over about 300 to 370 of 1920 pixels, at the top over less.
export const isFullScreen = ({ w, h }) => h >= w * 1.5;
export const APPS = { top: 0.15, bottom: 0.2 };

// The size of a small picture in the frame and its left top corner. size is its width in percent of
// that of the frame; it keeps its shape and never sticks out. pos is a side or corner, or the place
// where its middle comes, "70%,20%".
export function spot({ sw, sh, W, H }, { pos, size = 25 }) {
  const k = Math.min((W * size) / 100 / sw, H / sh);
  const [w, h] = [even(sw * k), even(sh * k)].map((v) => Math.max(2, v));
  const gap = 0.04 * Math.min(W, H);
  const apps = isFullScreen({ w: W, h: H });
  const share = pos.split(',').map((v) => parseFloat(v) / 100);
  const along = (room, frame, [first, last], [before, behind], at) => {
    const from = Number.isFinite(at) ? at * frame - (frame - room) / 2 : pos.includes(first) ? before : pos.includes(last) ? room - behind : room / 2;
    return Math.max(0, Math.min(room, even(from)));
  };
  return {
    w, h,
    x: along(W - w, W, ['left', 'right'], [gap, gap], share[0]),
    y: along(H - h, H, ['top', 'bottom'], apps ? [APPS.top * H, APPS.bottom * H] : [gap, gap], share[1]),
  };
}

// The frame divided evenly for pictures side by side: "1/2" is the first of two. A wide frame has them next to
// each other, a high one above each other, four stand in the corners. A thin black line is left between them.
const GRIDS = { 2: [2, 1], 3: [3, 1], 4: [2, 2], 6: [3, 2], 9: [3, 3] };
export function readPart(v) {
  const [, k, n] = /^(\d)\/(\d)$/.exec(v)?.map(Number) ?? [];
  return GRIDS[n] && k >= 1 && k <= n ? `${k}/${n}` : null;
}
export function panel(part, { w, h }) {
  const [k, n] = part.split('/').map(Number);
  const [cols, rows] = h > w ? [...GRIDS[n]].reverse() : GRIDS[n];
  const gap = Math.max(2, even(0.006 * Math.min(w, h)));
  const along = (whole, count, i) => {
    const size = 2 * Math.floor((whole - gap * (count - 1)) / count / 2);
    return [count > 1 ? even((i * (whole - size)) / (count - 1)) : 0, size];
  };
  const [[x, wide], [y, high]] = [along(w, cols, (k - 1) % cols), along(h, rows, Math.floor((k - 1) / cols))];
  return { x, y, w: wide, h: high };
}
// The part of the frame that a clip or a large picture fills, how it fills it, and whether it hides all below it.
export const boxOf = (c, { w, h }) => (c.part ? panel(c.part, { w, h }) : { x: 0, y: 0, w, h });
export const fitOf = (c, canvas) => c.fit ?? (c.part || c.key ? 'cover' : canvas.fit);
export const covers = (o) => !o.pos && !o.part && !o.opacity && !o.key && !o.blend;

// Filters that paint a picture over the one that comes along the chain. "movie" reads it from a
// file, so the chain keeps its single input: the picture below, whose times are passed on. Those
// tell whether the right frames of an original were read. If the file ends sooner, its last frame
// stays.
//
// more: { mask, under } from rim.mjs, go as wayOf gives it, and blend. Mixed is what lies on a plane as large as the frame, of
// the colour that changes nothing; so it has its place, its corners and its way there as any other.
export function paint(tag, { file, start = 0, filter }, at, fps, { mask, under, go, blend, still = false } = {}) {
  const name = (k) => `[${tag}${k}]`;
  const seek = start ? `:seek_point=${(start / fps).toFixed(6)}` : '';
  const grows = go?.grown ? `,${still ? 'loop=loop=-1:size=1,' : ''}${evenly(fps)},format=yuva420p,scale=w='2*trunc(iw*(${go.grown})/2)':h='2*trunc(ih*(${go.grown})/2)':eval=frame` : '';
  const [mixed, plane] = [name('m'), BLENDING[blend]];
  const lay = (k, ground, { x, y, w, h }) => {
    if (!go) return `${ground}${name(k)}overlay=${x}:${y}`;
    return go.grown ? `${ground}${name(k)}overlay=x='${x + w / 2}-overlay_w/2':y='${y + h / 2}-overlay_h/2'` : `${ground}${name(k)}overlay=x='${x}+${go.x}':y='${y}+${go.y}'`;
  };
  const list = [
    plane ? `format=yuv420p,split${name('b')}${name('c')};${name('c')}drawbox=color=${plane}:t=fill${mixed}` : `format=yuv420p${name('b')}`,
    ...(under ? [`movie=${under.file},scale=in_range=pc:out_color_matrix=bt709:out_range=tv:out_chroma_loc=left,format=yuva420p${go?.grown ? `,loop=loop=-1:size=1${grows.replace('loop=loop=-1:size=1,', '')}` : ''}${name('u')}`] : []),
    `movie=${file}${seek},${evenly(fps)},${filter}${mask ? `,format=yuva420p${name('p')};movie=${mask},format=gray${name('k')};${name('p')}${name('k')}alphamerge` : ''}${grows}${name('a')}`,
  ];
  const ground = plane ? mixed : name('b');
  const painted = under ? [lay('u', ground, under) + name('v'), lay('a', name('v'), at)] : [lay('a', ground, at)];
  if (!plane) return [...list, ...painted].join(';');
  const colours = 'scale=in_color_matrix=bt709:in_range=tv:out_range=pc,format=gbrp';
  return [...list, ...painted.slice(0, -1), `${painted.at(-1)},${colours}${name('y')}`, `${name('b')}${colours}${name('x')}`,
    `${name('x')}${name('y')}${mixing(blend)},scale=out_color_matrix=bt709:in_range=pc:out_range=tv,format=yuv420p`].join(';');
}
// How the light of two pictures is mixed, and the colour that leaves the one below as it is.
const BLENDING = { screen: 'black', add: 'black', lighten: 'black', multiply: 'white', darken: 'white', overlay: '0x808080', softlight: '0x808080' };
export const BLENDS = Object.keys(BLENDING);
const mixing = (blend) => (blend === 'softlight' ? SOFTLIGHT : `blend=all_mode=${{ add: 'addition' }[blend] ?? blend}`);
// A: what is below, B: what lies on it, as W3C describes it for pages.
const SOFTLIGHT = `blend=all_expr='255*(st(0,A/255);st(1,B/255);if(lt(ld(1),0.5),ld(0)-(1-2*ld(1))*ld(0)*(1-ld(0)),ld(0)+(2*ld(1)-1)*(if(lte(ld(0),0.25),((16*ld(0)-12)*ld(0)+4)*ld(0),sqrt(ld(0)))-ld(0))))'`;

// A small picture comes a short way and grows clearer on it, one that has the frame or a part of it for itself comes in from beyond
// the edge. rest is what of the way is still to go, as an expression over the frames; done of n are over already.
const FAR = { rise: [0, 1], drop: [0, -1], left: [-1, 0], right: [1, 0] };
export function wayOf({ by, way, done, n }, { x, y, w, h, small }, { W, H }) {
  const share = `(n+${done + 1})/${n + 1}`;
  const rest = `max(0,${way === 'in' ? `1-${share}` : share})`;
  if (by === 'pop') return { grown: `1-1.35*pow(${rest},3)+0.85*pow(${rest},2)` };
  // What rises comes from below and goes away upwards.
  const [dx, dy] = FAR[by].map((v, i) => (i && way === 'out' ? -v : v));
  const far = (d, near, before, behind) => (small ? d * near : d < 0 ? -before : d * behind);
  return { x: `${far(dx, 0.16 * W, x + w, W - x)}*pow(${rest},3)`, y: `${far(dy, 0.1 * H, y + h, H - y)}*pow(${rest},3)` };
}
// Whether it grows clearer and fainter besides.
export const isFading = ({ by }, small) => !by || small || by === 'pop';
