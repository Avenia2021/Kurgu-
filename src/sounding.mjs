// What a sound is given to sound like: more or less bass and treble, a place it seems to come from, another pitch.
// stretch.mjs makes it, with ffmpeg; here is what may be asked for and the filters for it.
import { fail } from './errors.mjs';
import { tidy } from './motion.mjs';

// ---- bass, middle and treble, dB

export const BANDS = { bass: 'bass=f=120:w=0.7', mid: 'equalizer=f=1200:t=o:w=2', treble: 'treble=f=5000:w=0.7' };
const MOST = 20;
export function readTones(text) {
  const parts = String(text).split(',').map((x) => /^([a-z]+)=([+-]?\d+(?:\.\d+)?)$/.exec(x));
  if (parts.some((m) => !m || !Object.hasOwn(BANDS, m[1]) || Math.abs(m[2]) > MOST)) fail(`eq must hold ${Object.keys(BANDS).join(', ')} from -${MOST} to ${MOST} dB, such as "bass=-6,treble=3"; got "${text}"`);
  return tonesOf(Object.fromEntries(parts.map((m) => [m[1], Number(m[2])])));
}
// In one order and without what is 0, so the same wish is always the same words.
export const tonesOf = (set) => Object.keys(BANDS).filter((k) => set[k]).map((k) => `${k}=${tidy(set[k], 1)}`).join(',');

// ---- where it seems to come from

// The noise that dies away in a room is what the room answers to a clap. Both ears get their own.
const answer = (seconds, tone) => {
  const ear = (seed) => `anoisesrc=d=${seconds}:c=white:r=48000:a=0.5:seed=${seed},volume='exp(-${tidy(6.9 / seconds, 3)}*t)':eval=frame,${tone}`;
  return (n) => `${ear(3)}[l${n}];${ear(8)}[r${n}];[l${n}][r${n}]join=inputs=2:channel_layout=stereo[ir${n}]`;
};
const cut = (low, high) => [`highpass=f=${low}`, `highpass=f=${low}`, `lowpass=f=${high}`, `lowpass=f=${high}`].join(',');
// line: what the sound goes through. room: what answers it, and how loud that is beside the sound itself when all of it is wanted.
export const AIRS = {
  phone: { line: `${cut(320, 3300)},volume=4dB` },
  radio: { line: `${cut(140, 5200)},equalizer=f=2200:t=o:w=1.5:g=5,volume=1dB` },
  megaphone: { line: `${cut(480, 3000)},equalizer=f=1500:t=o:w=1:g=8,volume=14dB,asoftclip=type=tanh,volume=-8dB` },
  wall: { line: 'lowpass=f=420,lowpass=f=420,volume=3dB' },
  room: { room: answer(0.45, 'lowpass=f=6500'), wet: 0.4 },
  hall: { room: answer(2.2, 'highpass=f=180,lowpass=f=5000'), wet: 0.45 },
  echo: { line: 'aecho=1:0.75:320|640|960:0.45|0.22|0.1' },
};
export function readAir(text) {
  const [, name, much = '100'] = /^([a-z]+)(?::(\d+)%?)?$/.exec(String(text).toLowerCase()) ?? [];
  if (!Object.hasOwn(AIRS, name ?? '') || much < 1 || much > 100) fail(`air must be ${Object.keys(AIRS).join(', ')}, and may say how much of it from 1 to 100, such as hall:40; got "${text}"`);
  return Number(much) === 100 ? name : `${name}:${Number(much)}`;
}

// ---- higher or lower, in half steps of a piano

export const PITCH = [-12, 12];
export function readPitch(text) {
  const v = Number(text);
  if (!/^[+-]?\d+(\.\d+)?$/.test(text) || v < PITCH[0] || v > PITCH[1]) fail(`pitch must be between ${PITCH.join(' and ')}, in half steps, such as -3 for a deeper voice; got "${text}"`);
  return tidy(v, 1);
}

// ---- all together

const KEYS = { eq: readTones, air: readAir, pitch: readPitch };
export const SOUNDING = Object.keys(KEYS);
export const readSounding = (key, value) => KEYS[key](String(value));
// All of it in one word, or nothing: what is made of it is found again by that.
export const soundingOf = (x) => SOUNDING.filter((k) => x[k]).map((k) => `${k}:${x[k]}`).join('|');

// The filters for that, as one that takes a sound and gives one.
export function filterOf(sounding) {
  const parts = Object.fromEntries(sounding.split('|').map((x) => [x.slice(0, x.indexOf(':')), x.slice(x.indexOf(':') + 1)]));
  const out = [];
  // A voice stays that of a person: only how high it is changes, not how large the mouth is.
  if (parts.pitch) out.push(`rubberband=pitch=${(2 ** (parts.pitch / 12)).toFixed(6)}:formant=preserved:pitchq=quality`);
  for (const [, k, v] of (parts.eq ?? '').matchAll(/(\w+)=([-\d.]+)/g)) out.push(`${BANDS[k]}:g=${v}`);
  if (parts.air) {
    const [name, much = 100] = parts.air.split(':');
    const { line, room, wet } = AIRS[name];
    const by = much / 100;
    if (line && by === 1) out.push(line);
    else if (line) out.push(`asplit[d1][w1];[w1]${line}[w2];[d1][w2]amix=inputs=2:weights='${tidy(1 - by, 2)} ${tidy(by, 2)}':normalize=0`);
    else out.push(`asplit[d1][w1];${room(1)};[w1][ir1]afir=gtype=none:irnorm=2:irgain=1[w2];[d1][w2]amix=inputs=2:weights='${tidy(1 - by * 0.2, 3)} ${tidy(by * wet, 3)}':normalize=0`);
  }
  return out.join(',');
}
