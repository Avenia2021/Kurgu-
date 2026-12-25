// The ways from one clip to the next that kurgu brings along. Those with a formula are drawn by kurgu itself (formula.mjs),
// in the language in which own ones are written; the others by ffmpeg's xfade, under the name in ffmpeg.
const MIRRORED = 'p + v * s';
const whip = (axis, sign) => {
  const go = (n, u) => (axis === 'x' ? `${n}(${u}, y)` : `${n}(x, ${u})`);
  return sign > 0
    ? `p = ${axis} + smooth(t); v = 1.6 * t * (1 - t); smear(20, ${MIRRORED} < 1 ? ${go('a', MIRRORED)} : ${go('b', `${MIRRORED} - 1`)})`
    : `p = ${axis} - smooth(t); v = 1.6 * t * (1 - t); smear(20, ${MIRRORED} > 0 ? ${go('a', MIRRORED)} : ${go('b', `${MIRRORED} + 1`)})`;
};
const closer = (a, b) => `m = smooth(t); v = 0.9 * t * (1 - t); p = ${a} + v * s; q = ${b} + v * s; smear(16, mix(a(0.5 + (x - 0.5) * p, 0.5 + (y - 0.5) * p), b(0.5 + (x - 0.5) * q, 0.5 + (y - 0.5) * q), smooth(0.35, 0.65, t)))`;

export const WAYS = {
  dissolve: { ffmpeg: 'fade', about: 'one melts into the other' },
  black: { about: 'through black' },
  white: { about: 'through white' },
  slideleft: { about: 'the new picture pushes the old one out to the left' },
  slideright: { about: 'the same to the right' },
  slideup: { about: 'the same upwards' },
  slidedown: { about: 'the same downwards' },
  wipeleft: { about: 'an edge runs over the picture to the left' },
  wiperight: { about: 'the same to the right' },
  wipeup: { about: 'the same upwards' },
  wipedown: { about: 'the same downwards' },
  circle: { ffmpeg: 'circleopen', about: 'a circle opens from the middle' },
  close: { ffmpeg: 'circleclose', about: 'a circle closes onto the middle' },
  clock: { ffmpeg: 'radial', about: 'a hand goes round like that of a clock' },
  doors: { ffmpeg: 'vertopen', about: 'it opens in the middle like a sliding door' },
  blur: { ffmpeg: 'hblur', about: 'the old one gets blurred, the new one clear' },
  pixels: { ffmpeg: 'pixelize', about: 'coarse squares and back' },
  grey: { ffmpeg: 'fadegrays', about: 'the colours go and come back' },
  whipleft: { formula: whip('x', 1), about: 'the camera is swung, everything smears to the left; fast, 0.3 to 0.5 s' },
  whipright: { formula: whip('x', -1), about: 'the same to the right' },
  whipup: { formula: whip('y', 1), about: 'the same upwards' },
  whipdown: { formula: whip('y', -1), about: 'the same downwards' },
  zoom: { formula: closer('1 - 0.55 * m', '1.55 - 0.55 * m'), about: 'rushes into the old picture and out of it comes the new one; 0.4 to 0.7 s' },
  zoomout: { formula: closer('1 + 0.55 * m', '0.45 + 0.55 * m'), about: 'the same backwards' },
  spin: {
    formula: 'g = 1.7 * smooth(t); v = 1.4 * t * (1 - t); dx = (x - 0.5) * ratio; dy = y - 0.5; k = 1 - 0.9 * t * (1 - t); '
      + 'smear(14, mix(a(0.5 + k * (dx * cos(g + v * s) - dy * sin(g + v * s)) / ratio, 0.5 + k * (dx * sin(g + v * s) + dy * cos(g + v * s))), b(0.5 + k * (dx * cos(g - 1.7 + v * s) - dy * sin(g - 1.7 + v * s)) / ratio, 0.5 + k * (dx * sin(g - 1.7 + v * s) + dy * cos(g - 1.7 + v * s))), smooth(0.4, 0.6, t)))',
    about: 'both pictures turn; 0.5 to 0.8 s',
  },
  flash: { formula: 'f = 1 - abs(2 * t - 1); mix(mix(a(x, y), b(x, y), smooth(0.4, 0.6, t)) * (1 + 1.2 * f), white, f ^ 3)', about: 'a flash of light like that of a camera; 0.2 to 0.4 s' },
  glitch: {
    formula: 'k = floor(t * 9); w = sin(pi * t); j = (random(floor(y * 26), k) - 0.5) * 0.22 * w * (random(floor(y * 26) + 60, k) > 0.55 ? 1 : 0); d = 0.018 * w; '
      + 'n = random(floor(y * 9), k + 31) < t; split(n ? b(x + j + d, y) : a(x + j + d, y), n ? b(x + j, y) : a(x + j, y), n ? b(x + j - d, y) : a(x + j - d, y))',
    about: 'a broken signal: strips jump, the colours come apart; 0.3 to 0.6 s',
  },
  ripple: {
    formula: 'dx = (x - 0.5) * ratio; dy = y - 0.5; r = max(sqrt(dx * dx + dy * dy), 0.001); w = 0.035 * sin(r * 34 - t * 16) * sin(pi * t); '
      + 'mix(a(x + dx / r * w / ratio, y + dy / r * w), b(x + dx / r * w / ratio, y + dy / r * w), smooth(0.15, 0.85, t))',
    about: 'rings run over it as on water; 1 s and more',
  },
  ink: {
    formula: 'n = 0.6 * noise(x * ratio * 4, y * 4) + 0.3 * noise(x * ratio * 11 + 7, y * 11) + 0.1 * noise(x * ratio * 31, y * 31); mix(a(x, y), b(x, y), smooth(n - 0.1, n + 0.1, smooth(t) * 1.3 - 0.15))',
    about: 'the new picture comes in soft blots, like ink in water; 1 s and more',
  },
  burn: {
    formula: 'n = 0.55 * noise(x * ratio * 5, y * 5) + 0.3 * noise(x * ratio * 13 + 5, y * 13) + 0.15 * noise(x * ratio * 35, y * 35); e = t * 1.5 - 0.25; m = smooth(n - 0.03, n + 0.03, e); '
      + 'g = clamp(1 - abs(e - n) / 0.13, 0, 1) * smooth(0, 0.08, t) * smooth(0, 0.08, 1 - t); mix(a(x, y) * (1 - 0.6 * g), b(x, y), m) + rgb(1, 0.42, 0.08) * g ^ 2',
    about: 'the old one burns away with glowing edges; about 1 s',
  },
  leak: {
    formula: 'w = sin(pi * t); g = exp(-((x + 0.25 * (y - 0.5) + 0.7 - 2.4 * t) * 2.2) ^ 2) * w; mix(a(x, y), b(x, y), smooth(0.35, 0.65, t)) + rgb(1, 0.5, 0.18) * g',
    about: 'warm light sweeps over it, as when light gets into an old camera; about 1 s',
  },
  blinds: { formula: 'fract(x * 10) < smooth(t) ? b(x, y) : a(x, y)', about: 'ten strips open like a blind' },
  tiles: { formula: 'r = 0.75 * random(floor(x * 16), floor(y * 9)); mix(a(x, y), b(x, y), smooth(r, r + 0.25, t))', about: 'small fields change one after the other' },
};
export const STYLES = Object.keys(WAYS);
// The formula of a style, one that was written for this project or one that is brought along; without one ffmpeg draws it.
export const formulaOf = (state, via) => state.transitions?.[via] ?? WAYS[via]?.formula;
export const isStyle = (state, via) => Object.hasOwn(WAYS, via) || Object.hasOwn(state.transitions ?? {}, via);
export const noStyle = (state, via) => `there is no style "${via}"; there are ${[...Object.keys(state.transitions ?? {}), ...STYLES].join(', ')}, or write your own: kurgu help transitions`;
