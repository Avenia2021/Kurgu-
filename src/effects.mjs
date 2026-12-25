// What is done to a picture as a whole and not to its colours: how sharp or soft it is, light that
// spreads, darker corners, grain. All sizes are shares of the width of the frame, so that the small
// preview and the final look alike.
import { EFFECTS, lookOf, LOOKS, SETTINGS, toneOf } from './tone.mjs';

// Gives the second picture with the times of the first: what was put together from single planes has forgotten which frame of
// the recording it was, and that is what tells whether the right ones were read.
const AS_IT_CAME = 'blend=all_mode=normal:all_opacity=0';
const num = (v) => String(Number(v.toFixed(4)));
const even = (n) => Math.max(2, 2 * Math.round(n / 2));

// The effects a clip asks for by itself, and those that belong to its look; the stronger one counts.
function wanted(tone) {
  const { name, much } = lookOf(tone.look ?? '');
  const from = LOOKS[name] ?? {};
  return (key) => { const own = tone[key] ?? 0; const other = ((from[key] ?? 0) * much) / 100; return Math.abs(own) >= Math.abs(other) ? own : other; };
}

export const effectsOf = (tone) => { const of = wanted(tone ?? {}); return Object.fromEntries(EFFECTS.map((k) => [k, of(k)]).filter(([, v]) => v)); };
// A clip without its colours, but with what is done to its picture as a whole.
export const bared = (c) => ({ ...Object.fromEntries(Object.entries(c).filter(([k]) => !SETTINGS.includes(k))), ...effectsOf(toneOf(c)) });

// How far a blur of 100 reaches, or how large such blocks are: a share of the width of the picture, but
// in a large place more, or one could still read what is large there, too.
export const strongest = (wide, near, share) => Math.max(wide * share, near * 0.3);

// The filters for them, for a picture that fills a frame of W by H; tag keeps their inner names apart
// when a graph uses them twice. fine is for photos: they come and go with red, green and blue, and keep
// the colour of every single pixel. wide is the width of the whole picture where only a part of it is
// treated; that gets no darker corners and no grain of its own. near is how large that place is in its
// shorter direction, if something is to be hidden there.
export function effects(tone, { W, H, wide, near = 0 }, tag, { fine = false } = {}) {
  if (!tone) return '';
  const of = wanted(tone);
  let count = 0;
  const names = (n) => Array.from({ length: n }, () => `[${tag}e${count++}]`);
  const [w, h] = [even(W / 4), even(H / 4)];
  // A soft copy; what is very soft is made small, which saves most of the time.
  const softly = (sigma, first = '') => (sigma > 6 ? `scale=${w}:${h}:flags=area,${first}gblur=sigma=${num((sigma * w) / W)}:steps=2,scale=${W}:${H}:flags=bilinear` : `${first}gblur=sigma=${num(sigma)}:steps=2:planes=1`);
  // What a picture has more than its soft copy is its detail; that much of it is added once more.
  const detail = (sigma, much) => {
    const [a, b, c, soft, more] = names(5);
    return `split=3${a}${b}${c};${b}${softly(sigma)}${soft};${c}${soft}blend=c0_mode=grainextract${much > 1 ? `,lutyuv=y=clip((val-128)*${num(much)}+128\\,0\\,255)` : ''}${more};${a}${more}blend=c0_mode=grainmerge:c0_opacity=${num(Math.min(1, much))}`;
  };
  const over = (make, mode, much) => {
    const [a, b, made] = names(3);
    return `split${a}${b};${b}${make}${made};${a}${made}blend=c0_mode=${mode}:c0_opacity=${num(much)}`;
  };
  // Haze is white light that lies over everything, the more the farther away. How much there is tells the darkest of the
  // three colours of a place: without haze it is near nothing somewhere in every place, but for sky and white walls, so where
  // it is bright less is taken away. It is evened out only up to the edges of things, or they would get a halo.
  const clear = (much) => {
    const [own, dark, g, b, r, gb, near0, far0, soft, veil, one, two, three, all, first] = names(15);
    return `scale=flags=bilinear:in_color_matrix=bt709:in_range=tv:out_range=pc,format=gbrp10le,split=3${first}${own}${dark};${dark}extractplanes=g+b+r${g}${b}${r};${g}${b}blend=all_mode=darken${gb};${gb}${r}blend=all_mode=darken,split${near0}${far0};`
      + `${far0}guided=radius=${Math.min(20, Math.max(3, Math.round(W * 0.012)))}:eps=0.004:mode=fast:sub=4${soft};${near0}${soft}blend=all_mode=darken,`
      + `format=gray10le,lut=c0='maxval*(1-${num(0.92 * much)}*(val/maxval)*(1-0.55*val/maxval))',split=3${one}${two}${three};${one}${two}${three}mergeplanes=0x001020:gbrp10le${veil};${veil}${own}blend=all_mode=burn${all};`
      + `${first}${all}${AS_IT_CAME},scale=flags=bilinear:out_color_matrix=bt709:out_range=tv:in_range=pc`;
  };
  // Only the light of what has the colour of skin is evened out, and only where it hardly changes: eyes, brows and lips stay.
  const tender = (much, wide) => {
    // Grey is told by name throughout, or a filter in between would take it for the light of a video and stretch it.
    const [y, u, v, blue, red, u0, v0, one, two, first, second, calm, mask, done] = names(14);
    const [first0, rest] = names(2);
    const band = (from, to, end, last) => `lut=c0='255*clip((val-${from})/${to - from}\,0\,1)*clip((${last}-val)/${last - end}\,0\,1)'`;
    return `split${first0}${rest};${rest}extractplanes=y+u+v${y}${u}${v};${u}format=gray,split${blue}${u0};${v}format=gray,split${red}${v0};${u0}${band(78, 90, 118, 127)}${one};${v0}${band(133, 141, 172, 184)}${two};`
      + `${one}${two}blend=all_mode=multiply,scale=${w}:${h}:flags=area,gblur=sigma=${num(Math.max(0.5, wide * 0.0012))},scale=${W}:${H}:flags=bilinear,format=gray,lut=c0=val*${num(0.95 * much)}${mask};`
      + `${y}format=gray,split${first}${second};${second}bilateral=sigmaS=${num(Math.max(1.5, wide * 0.006))}:sigmaR=0.1${calm};${first}${calm}${mask}maskedmerge,format=gray${done};${done}${blue}${red}mergeplanes=0x001020:${pixels}${rest};${first0}${rest}${AS_IT_CAME}`;
  };
  const list = [];
  const [smooth, dehaze, skin, blur, clarity, sharpen, glow, vignette, grain] = ['smooth', 'dehaze', 'skin', 'blur', 'clarity', 'sharpen', 'glow', 'vignette', 'grain'].map((k) => (wide && (k === 'vignette' || k === 'grain') ? 0 : of(k)));
  const unit = wide ?? W;
  const pixels = fine ? 'yuv444p' : 'yuv420p';
  // Small pictures have less noise: that of several pixels has become one.
  if (smooth) list.push(`nlmeans=s=${num(1 + (smooth / 100) * 11 * Math.min(1, unit / 1280))}:p=5:pc=3:r=7:rc=5`);
  if (dehaze) list.push(clear(dehaze / 100), `format=${pixels}`);
  if (skin) list.push(tender(skin / 100, unit));
  // In few steps what is fine never goes quite away.
  if (blur) list.push(`gblur=sigma=${num((strongest(unit, near, 0.025) * blur) / 100)}:steps=${near ? 6 : 2}`);
  if (clarity) list.push(detail(unit * 0.02, (0.75 * clarity) / 100));
  if (sharpen) list.push(detail(unit * 0.0009, (2.2 * sharpen) / 100));
  if (glow) list.push(over(softly(unit * 0.03, 'lutyuv=y=clip((val-135)*2.1\\,0\\,235),'), 'screen', (0.9 * glow) / 100));
  if (vignette) list.push(`vignette=angle=${num(((vignette > 0 ? 0.8 : 0.5) * Math.abs(vignette)) / 100)}:mode=${vignette > 0 ? 'forward' : 'backward'}`);
  if (grain) {
    // Grain is as large as on a picture of 720 lines, whatever the size of the frame.
    const k = 720 / Math.min(W, H);
    list.push(over(`scale=${even(W * k)}:${even(H * k)}:flags=neighbor,lutyuv=y=128:u=128:v=128,noise=c0s=${Math.max(1, Math.round(0.24 * grain))}:c0f=t,scale=${W}:${H}:flags=bicubic`, 'grainmerge', 1));
  }
  if (!list.length) return '';
  return fine ? ['scale=out_color_matrix=bt709:out_range=tv', 'format=yuv444p', ...list, 'scale=in_color_matrix=bt709:in_range=tv:out_range=pc', 'format=gbrp'].join(',') : ['format=yuv420p', ...list].join(',');
}
