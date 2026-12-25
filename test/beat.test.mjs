// Cutting on the beat: finding it in the sound, and moving the cuts onto it.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beatsUnder, findBeats, hasBeat, strongest } from '../src/beat.mjs';
import { edit } from '../src/edit.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { parseOps } from '../src/ops.mjs';
import { applyOps, clipStarts, duration, emptyState } from '../src/timeline.mjs';
import { ingestAll, tempDir } from './helpers.mjs';
import { chatter, savePcm, song } from './song.mjs';

// ---- finding it

test('finds every beat of a song and where its bars begin', () => {
  const file = join(tempDir(), 'a.pcm');
  for (const c of [{ bpm: 100 }, { bpm: 128, kick: [0, 1, 2, 3] }, { bpm: 120, drift: 0.02 }, { bpm: 90, quiet: 8 }, { bpm: 105, noise: 0.05 }]) {
    const { x, beats } = song(c);
    const found = findBeats(savePcm(x, file));
    const name = JSON.stringify(c);
    assert.ok(hasBeat(found), `${name}: ${found.sure}`);
    assert.ok(Math.abs(found.bpm - c.bpm) < 2.5, `${name}: ${found.bpm}`);
    const near = (t, list) => Math.min(...list.map((b) => Math.abs(b - t)));
    for (const t of beats) assert.ok(near(t, found.beats) < 0.02, `${name}: nothing at ${t.toFixed(2)}`);
    assert.equal(found.parts.length, 1, `${name}: ${JSON.stringify(found.parts)}`);
    assert.ok(found.beats.length <= beats.length + 2, `${name}: ${found.beats.length} for ${beats.length}`);
    const first = strongest(found.accents, 4);
    const bars = found.beats.filter((t, i) => i % 4 === first && t < beats.at(-1));
    assert.ok(bars.every((t) => near(t, beats.filter((_, i) => i % 4 === 0)) < 0.02), `${name}: bars at ${bars.map((t) => t.toFixed(2))}`);
  }
});

test('follows a song that changes its tempo', () => {
  const file = join(tempDir(), 'a.pcm');
  for (const [from, to] of [[100, 140], [128, 92]]) {
    const [a, b] = [song({ bpm: from, dur: 30 }), song({ bpm: to, dur: 26 })];
    const x = new Float64Array(a.x.length + b.x.length);
    x.set(a.x);
    x.set(b.x, a.x.length);
    const found = findBeats(savePcm(x, file));
    assert.deepEqual(found.parts.map((p) => Math.round(p.bpm)), [from, to]);
    assert.ok(Math.abs(found.beats[found.parts[1].from] - 30.5) < 1.5, `changes at ${found.beats[found.parts[1].from]}`);
    const beats = [...a.beats, ...b.beats.map((t) => t + 30)];
    const near = (t, list) => Math.min(...list.map((v) => Math.abs(v - t)));
    for (const t of beats.filter((v) => Math.abs(v - 30) > 1.5)) assert.ok(near(t, found.beats) < 0.02, `${from} > ${to}: nothing at ${t.toFixed(2)}`);
    // The bars are counted anew behind the change.
    const bars = beatsUnder(found, { in: 0, out: 1e6, at: 0 }, 100, 4).map((f) => f / 100);
    const true4 = [...a.beats.filter((_, i) => i % 4 === 0), ...b.beats.filter((_, i) => i % 4 === 0).map((t) => t + 30)];
    for (const t of bars.filter((v) => Math.abs(v - 30) > 1.5)) assert.ok(near(t, true4) < 0.03, `${from} > ${to}: no bar at ${t}`);
  }
});

test('hears no beat in talk, noise, silence and a blink of sound', () => {
  const file = join(tempDir(), 'a.pcm');
  const { x: hiss } = song({ bpm: 100, first: 99, noise: 0.2 });
  for (const [name, x] of [['talk', chatter()], ['noise', hiss], ['silence', new Float64Array(48000 * 10)], ['short', new Float64Array(4000)], ['nothing', new Float64Array(0)]]) {
    const found = findBeats(savePcm(x, file));
    assert.equal(hasBeat(found), false, `${name}: ${found.sure}`);
  }
});

// ---- cutting on it

const F = 30;
const SOURCES = { a: { kind: 'video', audio: true, fps: 30, dur: 10 }, foto: { kind: 'image', audio: false, dur: 10 }, sarki: { kind: 'audio', audio: true, dur: 20 }, dalga: { kind: 'audio', audio: true, dur: 20 } };
// 100 a minute, from 0.5 on: 0.5 1.1 1.7 2.3 2.9 3.5 4.1 4.7 5.3 ... The strong ones are 0.5 2.9 5.3 7.7.
const BEATS = { sure: 0.6, bpm: 100, beats: Array.from({ length: 32 }, (_, i) => 0.5 + 0.6 * i), accents: Array.from({ length: 32 }, (_, i) => (i % 4 ? 1 : 3)) };
const ctx = {
  sourceIds: Object.keys(SOURCES),
  source: (id) => SOURCES[id] && { ...SOURCES[id], frames: (f) => Math.round(SOURCES[id].dur * f) },
  beats: (id) => (id === 'sarki' ? BEATS : { sure: 0.02, bpm: 117, beats: [1, 2], accents: [1, 1] }),
  scenes: (id) => (id === 'a' ? [3, 6] : []),
  checkFont() {},
};
const start = { ...emptyState(), canvas: { w: 1920, h: 1080, fps: F, fit: 'cover' } };
const run = (ops, from = start) => applyOps(from, ops, ctx);
const ends = (s) => { const at = clipStarts(s); return s.clips.map((c, i) => (at[i] + c.out - c.in) / F); };
const line = (r) => r.lines.at(-1);

test('every cut goes to the nearest beat, one after the other', () => {
  const photos = 'add foto 0-1.9; add foto 0-1.9; add foto 0-1.9; music sarki';
  const r = run(`${photos}; beat all`);
  assert.deepEqual(ends(r.state), [1.7, 3.5, 5.3]);
  assert.equal(line(r), '3 cuts moved to the beat of m1 (100.0 a minute), by 0.20s at most: the timeline 5.70s -> 5.30s');
  assert.deepEqual(ends(run(`${photos}; beat all every=4`).state), [2.9, 5.3, 7.7]);
  assert.match(line(run(`${photos}; beat all every=4`)), /m1 \(100\.0 a minute, every 4th\)/);
  assert.match(line(run('beat all', r.state)), /^all cuts lie on the beat of m1 \(100\.0 a minute\) already$/);
  assert.deepEqual(ends(run(`${photos}; beat c2`).state), [1.9, 3.5, 5.4].map((t) => Math.round(t * F) / F));
});

test('a clip shows no more than its scene and its file have', () => {
  assert.deepEqual(ends(run('add a 0.9-3; music sarki; beat all').state), [1.7], 'the scene ends at 3');
  assert.deepEqual(ends(run('add a 7.9-10; music sarki; beat all').state), [1.7], 'the file ends at 10');
  assert.deepEqual(ends(run('add a 3.2-5.3; music sarki; beat all').state), [2.3]);
  const slow = run('add a 0-3.8 speed=2; music sarki; beat all').state;
  assert.deepEqual([ends(slow), slow.clips[0].out], [[1.7], 51]);
});

test('what lies on the timeline moves along, and only named clips change', () => {
  const { state } = run("add a 0-1.9; add foto 0-1.9; text 'x' 2-3; music sarki; beat c1");
  assert.deepEqual(ends(state), [1.7, 3.6]);
  assert.deepEqual([state.texts[0].start, state.texts[0].end], [54, 84]);
  assert.equal(state.music[0].at, 0);
});

test('the music counts from where it lies', () => {
  assert.deepEqual(ends(run('add foto 0-1.9; music sarki 0.3-20; beat all').state), [2]);
  const late = run('add foto 0-3; add foto 0-1.9; music sarki at=3; beat c2').state;
  assert.deepEqual(ends(late), [3, 4.7]);
});

test('goes by the tempo of the place', () => {
  // 100 a minute up to 6 s, 150 from there on.
  const two = { sure: 0.6, bpm: 100, beats: [...Array.from({ length: 10 }, (_, i) => 0.5 + 0.6 * i), ...Array.from({ length: 30 }, (_, i) => 6.5 + 0.4 * i)], accents: Array(40).fill(1), parts: [{ from: 0, bpm: 100 }, { from: 10, bpm: 150 }] };
  const r = applyOps(start, 'add foto 0-2.8; add foto 0-4.3; music sarki; beat all', { ...ctx, beats: () => two });
  assert.deepEqual(ends(r.state), [2.9, 7.3].map((t) => Math.round(t * F) / F));
  assert.match(line(r), /the beat of m1 \(100\.0 a minute, from 6\.50 on 150\.0\)/);
});

test('says when there is nothing to go by', () => {
  assert.throws(() => run('add foto 0-2; beat all'), /no music whose beat the cuts could follow; lay it under the clips first: music <source>/);
  assert.throws(() => run('add foto 0-2; music dalga; beat all'), /"dalga" has no clear beat/);
  assert.throws(() => run('music sarki; beat all'), /timeline is empty|no clip/);
  assert.throws(() => run('add foto 0-2; music sarki; beat c9'), /no clip "c9"/);
  assert.throws(() => parseOps('beat'), /usage: beat <clip\|all> \.\.\. \[every=<n>\]/);
  assert.throws(() => parseOps('beat all every=0'), /every must be a whole number from 1 to 32/);
  // The first song has no beat, the second has.
  assert.deepEqual(ends(run('add foto 0-1.9; music dalga; music sarki; beat all').state), [1.7]);
  const r = run('add foto 0-1.9; add foto 0-3; music sarki 0-3; beat all');
  assert.deepEqual(ends(r.state), [1.7, 4.7]);
  assert.match(line(r), /; c2 stays, no beat is near its end/);
});

// ---- with files

const BIN = fileURLToPath(new URL('../bin/kurgu.mjs', import.meta.url));
const kurgu = (dir, ...args) => execFileSync(process.execPath, [BIN, ...args], { cwd: dir, encoding: 'utf8' });

describe('beat with files', { concurrency: 2 }, () => {
  test('photos change on the beat of a real file', async () => {
    const dir = tempDir(['foto.jpg', 'sarki.wav']);
    await ingestAll(dir, ['foto.jpg', 'sarki.wav'], ingestFile);
    const { p, lines } = await edit(dir, 'canvas 640x360 fps=30; add foto 0-1.9; add foto 0-1.9; add foto 0-1.9; music sarki; beat all');
    assert.ok(lines.some((l) => /^3 cuts moved to the beat of m1 \(100\.0 a minute\)/.test(l)), lines.join('\n'));
    for (const [i, t] of ends(p.state).entries()) assert.ok(Math.abs(t - [1.7, 3.5, 5.3][i]) < 0.04, `${t}`);
    assert.equal(duration(p.state), p.state.clips.reduce((n, c) => n + c.out - c.in, 0));

    // What was found once is kept.
    const file = p.at('src', 'sarki', 'beats.json');
    const { mtimeMs } = statSync(file);
    const told = kurgu(dir, 'info', 'sarki');
    assert.match(told, /beat: 100\.0 a minute; list it with --beats, cut on it with "beat all"/);
    assert.equal(statSync(file).mtimeMs, mtimeMs);
    assert.match(kurgu(dir, 'info', 'sarki', '--beats'), /beats \(\d+, \* = probably the first of 4\): 0\.5\d?\* 1\.1\d? 1\.7\d? 2\.3\d? 2\.9\d?\*/);
    await edit(dir, 'setmusic m1 0.5-20');
    assert.match(kurgu(dir, 'info', 'm1'), /m1: sarki 0\.50-\d+\.\d\d at 0\.00\nbeat: 100\.0 a minute\nbeats on the timeline \(\d+, \* = probably the first of 4\): 0\.\d\d\* 0\.6\d? 1\.2/);
    writeFileSync(file, 'kaputt');
    assert.match(kurgu(dir, 'info', 'sarki'), /beat: 100\.0 a minute/);
  });

  test('a recording without a beat is told apart', async () => {
    const dir = tempDir(['say.mp4', 'konusma.wav']);
    await ingestAll(dir, ['say.mp4', 'konusma.wav'], ingestFile);
    assert.match(kurgu(dir, 'info', 'konusma'), /no clear beat/);
    assert.doesNotMatch(kurgu(dir, 'info', 'say'), /beat/, 'of a video it is told only when asked for');
    assert.match(kurgu(dir, 'info', 'say', '--beats'), /beat/);
    await assert.rejects(edit(dir, 'add say 0-3; music konusma; beat all'), /"konusma" has no clear beat/);
  });
});
