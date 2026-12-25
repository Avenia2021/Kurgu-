// Made-up music whose beats are known: kick, snare, hats, a bass and chords that change with the bar.
import { writeFileSync } from 'node:fs';

const RATE = 48000;
function dice(seed) {
  return () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2147483648 - 1;
  };
}
const CHORDS = [[220, 277, 330], [196, 247, 294], [175, 220, 262], [196, 247, 330]];

// drift: how far the tempo sways, 0.02 for two in a hundred. quiet: seconds at the start without drums.
export function song({ bpm, dur = 20, first = 0.5, kick = [0, 2], snare = [1, 3], drift = 0, quiet = 0, noise = 0.003 }) {
  const rnd = dice(7);
  const x = new Float64Array(dur * RATE);
  const beats = [];
  for (let t = first; t < dur - 0.3; t += (60 / bpm) * (1 + drift * Math.sin(beats.length / 20))) beats.push(t);
  const add = (at, long, f) => { const s = Math.round(at * RATE); for (let k = 0; k < long * RATE && s + k < x.length; k++) x[s + k] += f(k / RATE); };
  const tone = (hz, s) => Math.sin(2 * Math.PI * hz * s);
  beats.forEach((b, i) => {
    const [place, chord] = [i % 4, CHORDS[Math.floor(i / 4) % 4]];
    const long = (beats[i + 1] ?? b + 60 / bpm) - b;
    if (b >= quiet) {
      if (kick.includes(place)) add(b, 0.25, (s) => 0.6 * Math.sin(2 * Math.PI * (50 * s + 1.5 * (1 - Math.exp(-s * 40)))) * Math.exp(-s * 14));
      if (snare.includes(place)) add(b, 0.2, (s) => 0.3 * rnd() * Math.exp(-s * 22));
      for (const half of [0, long / 2]) add(b + half, 0.05, (s) => 0.08 * rnd() * Math.exp(-s * 90));
    }
    add(b, long, (s) => 0.12 * tone(chord[0] / 4, s) * Math.min(1, s * 100) * Math.exp(-s * 2));
    if (!place) for (const hz of chord) add(b, long * 4, (s) => 0.05 * tone(hz, s) * Math.min(1, s * 30));
  });
  for (let k = 0; k < x.length; k++) x[k] += noise * rnd();
  return { x, beats };
}

// Someone who talks: tones that begin and end when they like.
export function chatter(dur = 20) {
  const rnd = dice(3);
  const x = new Float64Array(dur * RATE);
  for (let t = 0.3; t < dur - 1; t += 0.12 + 0.4 * (rnd() + 1) / 2) {
    const [hz, long] = [150 + 60 * rnd(), 0.08 + 0.1 * (rnd() + 1)];
    for (let k = 0; k < long * RATE; k++) x[Math.round(t * RATE) + k] += 0.3 * Math.sin((2 * Math.PI * hz * k) / RATE) * Math.sin((Math.PI * k) / (long * RATE));
  }
  return x.map((v) => v + 0.002 * rnd());
}

const stereo = (x) => { const b = new Int16Array(x.length * 2); for (let i = 0; i < x.length; i++) b[2 * i] = b[2 * i + 1] = Math.max(-32768, Math.min(32767, Math.round(x[i] * 20000))); return Buffer.from(b.buffer); };
export const savePcm = (x, file) => { writeFileSync(file, stereo(x)); return file; };
export function saveWav(x, file) {
  const data = stereo(x);
  const head = Buffer.alloc(44);
  head.write('RIFF', 0); head.writeUInt32LE(36 + data.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20); head.writeUInt16LE(2, 22); head.writeUInt32LE(RATE, 24); head.writeUInt32LE(RATE * 4, 28);
  head.writeUInt16LE(4, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(data.length, 40);
  writeFileSync(file, Buffer.concat([head, data]));
}
