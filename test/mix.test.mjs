import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mixToWav, soundItems } from '../src/audio.mjs';
import { applyOps, emptyState } from '../src/timeline.mjs';

const dir = mkdtempSync(join(tmpdir(), 'kurgu-mix-'));
test.after(() => rmSync(dir, { recursive: true, force: true }));
const F = 30;
const SPF = 1600;

// 10 s of a ramp that names its own sample number, and 10 s of a constant.
const ramp = join(dir, 'ramp.pcm');
const flat = join(dir, 'flat.pcm');
writeFileSync(ramp, Buffer.from(Int16Array.from({ length: 480000 * 2 }, (_, i) => ((i >> 1) % 20000) + 1).buffer));
writeFileSync(flat, Buffer.from(new Int16Array(480000 * 2).fill(10000).buffer));

function mix(items, frames, from = 0) {
  const out = join(dir, 'o.wav');
  const r = mixToWav({ fps: F, from, frames, items, out });
  const b = readFileSync(out);
  assert.equal(b.toString('latin1', 0, 4) + b.toString('latin1', 8, 12), 'RIFFWAVE');
  assert.equal(b.readUInt32LE(40), b.length - 44);
  assert.equal(b.length - 44, frames * SPF * 4);
  const s = new Int16Array(b.buffer.slice(b.byteOffset + 44, b.byteOffset + b.length));
  return { ...r, L: (i) => s[i * 2], R: (i) => s[i * 2 + 1] };
}
const item = (o) => ({ pcm: ramp, in: 0, out: 30, at: 0, gain: 0, fadeIn: 0, fadeOut: 0, ...o });

test('samples pass through untouched and land on the right sample', () => {
  const m = mix([item({ in: 60, out: 90, at: 15 })], 60);
  assert.equal(m.L(15 * SPF - 1), 0);
  for (const i of [0, 1, 999, 30 * SPF - 1]) assert.equal(m.L(15 * SPF + i), ((60 * SPF + i) % 20000) + 1);
  assert.equal(m.R(15 * SPF + 5), m.L(15 * SPF + 5));
  assert.equal(m.L(45 * SPF), 0);
});

test('a window into the mix equals the same part of the whole', () => {
  const items = [item({ in: 0, out: 45, fadeOut: 960 }), item({ pcm: flat, in: 10, out: 40, at: 20, gain: -6 })];
  const whole = mix(items, 60);
  const want = Array.from({ length: 20 * SPF }, (_, i) => whole.L(i + 25 * SPF));
  const part = mix(items, 20, 25);
  for (let i = 0; i < want.length; i++) if (part.L(i) !== want[i]) assert.fail(`sample ${i}`);
});

test('gain, fades, mixing and clipping', () => {
  const g = mix([item({ pcm: flat, gain: -6.0206 })], 30);
  assert.ok(Math.abs(g.L(100) - 5000) <= 1);
  const f = mix([item({ pcm: flat, fadeIn: 960, fadeOut: 960 })], 30);
  assert.equal(f.L(0), 0);
  assert.ok(Math.abs(f.L(480) - 5000) < 20);
  assert.equal(f.L(5000), 10000);
  assert.ok(f.L(30 * SPF - 1) < 30);
  const two = mix([item({ pcm: flat }), item({ pcm: flat, at: 10 })], 40);
  assert.deepEqual([two.L(100), two.L(20 * SPF), two.L(35 * SPF)], [10000, 20000, 10000]);
  assert.equal(two.clipped, 0);
  const hot = mix([item({ pcm: flat, gain: 12 })], 30);
  assert.ok(hot.clipped > 1000);
  assert.equal(hot.L(100), 32767);
});

test('a source shorter than asked for ends in silence', () => {
  const m = mix([item({ pcm: flat, in: 290, out: 320 })], 30);
  assert.deepEqual([m.L(9 * SPF), m.L(11 * SPF)], [10000, 0]);
});

const SRC = { a: { kind: 'video', audio: true }, q: { kind: 'video', audio: false }, m: { kind: 'audio', audio: true } };
const ctx = { sourceIds: Object.keys(SRC), source: (id) => SRC[id] && { ...SRC[id], frames: (f) => 10 * f }, checkFont() {} };
const items = (ops) => soundItems(applyOps({ ...emptyState(), canvas: { w: 1920, h: 1080, fps: F, fit: 'cover' } }, ops, ctx).state, (id) => (SRC[id].audio ? id : null))
  .map(({ pcm, in: i, out, at, gain, gainFrom, fadeIn, fadeOut }) => ({ pcm, i, out, at, gain, gainFrom, fadeIn, fadeOut }));

test('only real cuts are softened', () => {
  assert.deepEqual(items('add a 0-2 5-6').map((x) => [x.fadeIn, x.fadeOut]), [[960, 960], [960, 960]]);
  assert.deepEqual(items('add a 0-4; split 2').map((x) => [x.fadeIn, x.fadeOut]), [[960, 0], [0, 960]]);
  assert.deepEqual(items('add a 0-4; split 2; vol c2 -6').map((x) => [x.gain, x.gainFrom, x.fadeIn]), [[0, undefined, 960], [-6, 0, 0]]);
  assert.deepEqual(items('add a 0-4; split 2; mute c1').map((x) => [x.at, x.fadeIn]), [[60, 960]]);
});

test('halves of one take that are changed in different ways melt into each other', () => {
  for (const ops of ['level c2', 'denoise c1', 'voice c2 60', 'level all -20; level c2 -26']) {
    const [a, b] = items(`add a 0-4; split 2; ${ops}`);
    // For one frame both are heard, the same sound twice: one goes as the other comes.
    assert.deepEqual([a.i, a.out, a.at, a.fadeIn, a.fadeOut], [0, 61, 0, 960, SPF], ops);
    assert.deepEqual([b.i, b.out, b.at, b.fadeIn, b.fadeOut], [60, 120, 60, SPF, 960], ops);
    assert.deepEqual([a.gainFrom, b.gainFrom], [undefined, undefined]);
  }
  assert.deepEqual(items('add a 0-4; split 2; level all').map((x) => [x.fadeIn, x.fadeOut]), [[960, 0], [0, 960]]);
});

test('silent sources add nothing, music is laid under and ends with the timeline', () => {
  assert.deepEqual(items('add q 0-3; add a 0-1').map((x) => [x.pcm, x.at]), [['a', 90]]);
  const [, bed] = items('add a 0-4; music m vol=-18');
  assert.deepEqual(bed, { pcm: 'm', i: 0, out: 120, at: 0, gain: -18, gainFrom: undefined, fadeIn: 0, fadeOut: 0.4 * 48000 });
  const [, hit] = items('add a 0-4; music m 2-3 at=1 fade=0.25');
  assert.deepEqual([hit.i, hit.out, hit.at, hit.fadeIn, hit.fadeOut], [60, 90, 30, 960, 12000]);
  assert.equal(items('add a 0-4; music m at=9').length, 1);
  assert.equal(items('add a 0-4; music m; mute m1').length, 1);
});

test('music steps back while the clips speak and comes back afterwards', () => {
  const state = applyOps({ ...emptyState(), canvas: { w: 1920, h: 1080, fps: F, fit: 'cover' } }, 'add q 0-10; music m duck=12; music m duck=12 at=7', ctx).state;
  const list = soundItems(state, (id) => (id === 'm' ? flat : null), [[120, 180]]);
  assert.equal(list[1].dips, undefined, 'nobody speaks from 7 s on');
  const music = [{ ...list[0], fadeOut: 0 }];
  const m = mix(music, 300);
  const at = (frame) => m.L(frame * SPF);
  assert.deepEqual([at(100), at(120), at(150), at(186), at(211)], [10000, 2512, 2512, 2512, 10000]);
  // Down before the first word, up again more slowly after the last.
  assert.ok(Math.abs(at(114) - 6256) < 20 && Math.abs(at(198) - 6256) < 20, `${at(114)} ${at(198)}`);
  const part = mix(music, 60, 110);
  for (let i = 0; i < 60 * SPF; i++) if (part.L(i) !== m.L(i + 110 * SPF)) assert.fail(`sample ${i}`);
});

test('music can come in slowly', () => {
  assert.deepEqual(items('add q 0-5; music m fadein=1').map((x) => x.fadeIn), [48000]);
  assert.deepEqual(items('add q 0-5; music m').map((x) => x.fadeIn), [0]);
  // From the middle of a song a soft start hides the click; a beat right there may want none.
  assert.deepEqual(items('add q 0-5; music m 2-5; music m 2-5 fadein=0').map((x) => x.fadeIn), [960, 0]);
});
