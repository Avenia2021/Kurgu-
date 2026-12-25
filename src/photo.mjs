// Photos with settings of their own: turned, cut, coloured and framed once, for everything that shows
// them. The settings stand in the state under the name of the photo; its file is never touched.
import { statSync } from 'node:fs';
import { join } from 'node:path';
import { areasOn, laidAreas } from './area.mjs';
import { effects } from './effects.mjs';
import { border, developedSize, reshape, shapeOf } from './geometry.mjs';
import { recolour, writeTables } from './grading.mjs';
import { drawAreas, drawAreasClear, writeMasks } from './mask.mjs';
import { resize, resizeClear, shortSide } from './picture.mjs';
import { hash } from './plan.mjs';
import { LOOKS, lookOf, toneOf } from './tone.mjs';

// Raise when the same settings are to come out as another picture.
const VERSION = 2;

export const photoOf = (p, id) => p.state.photos?.[id];

// The filters that make a picture of w by h out of the file of a photo, or out of its small copy;
// info tells which. It comes out with red, green and blue, and with its see-through parts.
export function developing(p, photo, { sw, sh, info }, { w, h }, tag = 'photo') {
  const { filter, sw: from, sh: high, info: now } = reshape({ sw, sh, info }, shapeOf(photo));
  const { b, colour } = border({ w: from, h: high }, photo);
  const inner = { w: b ? Math.round((w * from) / (from + 2 * b)) : w, h: b ? Math.round((h * high) / (high + 2 * b)) : h };
  const [tone, areas] = [toneOf(photo), laidAreas(photo) ?? []];
  writeTables(p, [tone, ...areas.map((a) => a.tone)]);
  writeMasks(p, areas);
  const clear = !!info?.alpha;
  const drawn = areas.length && (clear ? drawAreasClear : drawAreas)(areasOn({ w: sw, h: sh }, shapeOf(photo), areas), { W: inner.w, H: inner.h, tag, fine: true });
  return [
    filter, clear ? resizeClear(inner.w, inner.h, now) : resize(inner.w, inner.h, now), `format=${clear ? 'gbrap16le' : 'gbrp16le'}`,
    drawn,
    recolour(tone, { clear, exact: true }), clear ? '' : effects(tone, { W: inner.w, H: inner.h }, tag, { fine: true }),
    ...(b ? [`pad=${w}:${h}:${Math.round((w - inner.w) / 2)}:${Math.round((h - inner.h) / 2)}:${colour.replace('#', '0x')}`] : []), 'setsar=1',
  ].filter(Boolean).join(',');
}

// Tells apart everything that makes an edited photo look as it does.
function keyOf(p, meta, photo) {
  const looks = [photo, ...(photo.areas ?? [])].map((x) => lookOf(x.look ?? '').name).filter(Boolean);
  const own = (name) => { const s = statSync(join(p.dir, name), { throwIfNoEntry: false }); return s ? [s.size, s.mtimeMs] : null; };
  return hash([VERSION, meta.sig, meta.fps, meta.frames, photo, looks.map((name) => LOOKS[name] ?? own(name))], 16);
}

// What is known of a photo, as it is with its settings. "plain" is what was known before.
export function edited(p, id, plain) {
  const photo = photoOf(p, id);
  if (!photo || plain?.kind !== 'image') return plain;
  const { w, h } = developedSize(plain.probe, photo);
  const { kind, dur, alpha } = plain.probe;
  return {
    ...plain, sig: keyOf(p, plain, photo), proxy: { ...plain.proxy, ...shortSide(w, h, 540) }, photo, plain,
    // As the full-size picture that is made of it will be.
    probe: { kind, dur, audio: null, acodec: null, format: 'png_pipe', video: 0, vcodec: 'png', w, h, fps: 0, matrix: null, alpha, hdr: null, icc: null, coded: w * h, square: true },
  };
}
