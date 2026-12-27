import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cleanFile } from '../src/clean.mjs';
import { average, cleaner, fft, readings, SIZE } from '../src/denoise.mjs';
import { check } from '../src/check.mjs';
import { edit } from '../src/edit.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { formatShow } from '../src/format.mjs';
import { openProject } from '../src/project.mjs';
import { renderFinal, renderPreview } from '../src/render.mjs';
import { ff, ingestAll, tempDir } from './helpers.mjs';

const RATE = 48_000;
const db = (x) => 10 * Math.log10(Math.max(1e-12, x));
// Mean power of a stereo sound between two seconds.
const level = (x, a, b) => { let s = 0; const [from, to] = [Math.round(a * RATE) * 2, Math.round(b * RATE) * 2]; for (let i = from; i < to; i++) s += x[i] * x[i]; return db(s / (to - from)); };
// The same noise every time.
const random = (seed) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32 - 0.5; };
const stereo = (seconds, f) => { const x = new Float64Array(2 * Math.round(seconds * RATE)); for (let i = 0; i < x.length; i++) x[i] = f((i >> 1) / RATE, i & 1); return x; };
const joined = (parts) => { const out = new Float64Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };
const through = (x, noise, by, step = 9973) => {
  const c = cleaner({ by });
  c.learn(noise);
  const parts = [];
  for (let i = 0; i < x.length; i += 2 * step) parts.push(c.give(x.subarray(i, i + 2 * step)));
  return joined([...parts, c.end()]);
};
// Speaks in the first half of every second.
const voice = (t) => (t % 1 < 0.5 ? 0.2 * (Math.sin(2 * Math.PI * 200 * t) + 0.5 * Math.sin(2 * Math.PI * 900 * t)) : 0);

test('the transform is the one from the books', () => {
  const next = random(1);
  const [x, y] = [Float64Array.from({ length: SIZE }, next), Float64Array.from({ length: SIZE }, next)];
  const [re, im] = [x.slice(), y.slice()];
  fft(re, im);
  for (const k of [0, 1, 17, SIZE / 2, SIZE - 3]) {
    let [a, b] = [0, 0];
    for (let i = 0; i < SIZE; i++) {
      const [c, s] = [Math.cos((2 * Math.PI * k * i) / SIZE), Math.sin((2 * Math.PI * k * i) / SIZE)];
      a += x[i] * c + y[i] * s;
      b += y[i] * c - x[i] * s;
    }
    assert.ok(Math.hypot(re[k] - a, im[k] - b) < 1e-8, `frequency ${k}`);
  }
});

test('sound without noise comes back as it was, sample for sample, left and right apart', () => {
  const x = stereo(1.3, (t, right) => Math.sin((Math.PI * t) / 1.3) * (right ? 0.3 * Math.sin(2 * Math.PI * 700 * t) : 0.2 * Math.sin(2 * Math.PI * 300 * t)));
  const y = through(x, new Float64Array(SIZE / 2 + 1), 20);
  assert.equal(y.length, x.length);
  let off = 0;
  for (let i = 0; i < x.length; i++) off = Math.max(off, Math.abs(x[i] - y[i]));
  assert.ok(off < 1e-3, `${off}`);
  assert.equal(through(x.subarray(0, 20), new Float64Array(SIZE / 2 + 1), 20).length, 20);
  assert.equal(through(new Float64Array(0), new Float64Array(SIZE / 2 + 1), 20).length, 0);
});

test('the noise goes down as far as asked, the voice stays', () => {
  const next = random(7);
  const hiss = stereo(6, () => 0.02 * next());
  const x = stereo(6, (t) => voice(t)).map((v, i) => v + hiss[i]);
  const noise = average(readings(hiss));
  for (const by of [6, 12, 20]) {
    const y = through(x, noise, by);
    const less = level(x, 2.65, 2.9) - level(y, 2.65, 2.9);
    assert.ok(Math.abs(less - by) < 2.5, `asked for ${by} dB, got ${less.toFixed(1)}`);
    assert.ok(Math.abs(level(x, 3.05, 3.45) - level(y, 3.05, 3.45)) < 0.3, 'the voice');
  }
});

describe('a recording', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kurgu-clean-'));
  test.after(() => rmSync(dir, { recursive: true, force: true }));
  const save = (name, x) => { const file = join(dir, name); writeFileSync(file, Buffer.from(Int16Array.from(x, (v) => Math.round(v * 32767)).buffer)); return file; };
  const clean = async (pcm, from, to, by = 12) => {
    const out = join(dir, 'out.pcm');
    await cleanFile({ pcm, from: from * RATE, to: to * RATE, by, out });
    const b = readFileSync(out);
    assert.equal(b.length, (to - from) * RATE * 4);
    return Float64Array.from(new Int16Array(b.buffer, b.byteOffset, b.length / 2), (v) => v / 32767);
  };

  test('its noise is learned from its own pauses, anew where it changes', async () => {
    // A quiet room, then a loud one from 45 s on; the first two seconds are cut out: no sound at all.
    const next = random(3);
    const pcm = save('iki.pcm', stereo(90, (t) => (t < 2 ? 0 : voice(t) + (t < 45 ? 0.004 : 0.03) * next())));
    const y = await clean(pcm, 0, 90);
    const x = Float64Array.from(new Int16Array(readFileSync(pcm).buffer), (v) => v / 32767);
    for (const at of [5.65, 20.65, 35.65, 55.65, 80.65]) {
      const less = level(x, at, at + 0.25) - level(y, at, at + 0.25);
      assert.ok(less > 9.5 && less < 15, `at ${at} s ${less.toFixed(1)} dB less`);
    }
    for (const at of [5.05, 60.05]) assert.ok(Math.abs(level(x, at, at + 0.4) - level(y, at, at + 0.4)) < 0.5, `the voice at ${at}`);
    // Whatever part of it is asked for sounds the same, also when it is long enough to be shared out.
    const part = await clean(pcm, 33, 37);
    let off = 0;
    for (let i = 0; i < part.length; i++) off = Math.max(off, Math.abs(part[i] - y[33 * RATE * 2 + i]));
    assert.ok(off < 0.002, `${off}`);
  });

  test('nothing jumps where one part of the work meets the next', async () => {
    const next = random(5);
    const y = await clean(save('ton.pcm', stereo(50, (t) => 0.2 * Math.sin(2 * Math.PI * 200 * t) * (t % 1 < 0.7) + 0.01 * next())), 0, 50);
    // A step shows as a second difference that a tone of 200 Hz cannot have.
    for (let s = 10; s < 50; s += 10) {
      for (let i = (s * RATE - 2000) * 2; i < (s * RATE + 2000) * 2; i += 2) assert.ok(Math.abs(y[i - 2] - 2 * y[i] + y[i + 2]) < 0.012, `${i / 2 / RATE} s`);
    }
  });

  test('beyond its end there is silence', async () => {
    const next = random(9);
    const y = await clean(save('kisa.pcm', stereo(3, (t) => voice(t) + 0.01 * next())), 1, 5);
    assert.ok(level(y, 0.05, 0.45) > -20);
    assert.equal(y.subarray(2.05 * RATE * 2).some((v) => v), false);
  });
});

// ---- on the timeline

async function project(files, ops) {
  const dir = tempDir(files);
  await ingestAll(dir, files, ingestFile);
  await edit(dir, ops);
  return openProject(dir);
}
const heard = (file) => {
  const raw = ff(['-i', file, '-map', '0:a', '-ac', '2', '-ar', String(RATE), '-f', 's16le', '-']);
  return Float64Array.from(new Int16Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length)), (v) => v / 32768);
};
// How far the noise between the words lies under them.
const depth = (file, at = 0) => { const x = heard(file); return level(x, at + 0.1, at + 0.9) - level(x, at + 1.15, at + 1.9); };

describe('denoise', { concurrency: 2 }, () => {
  test('is heard in the preview and in the final, and only where it was asked for', async () => {
    const p = await project(['fan.mp4'], 'canvas 640x360 fps=30; add fan 0-4 4-8; denoise c2');
    const file = (await renderPreview(p)).file;
    const [plain, clean] = [depth(file), depth(file, 4)];
    assert.ok(clean - plain > 9 && clean - plain < 16, `${plain.toFixed(1)} dB, then ${clean.toFixed(1)} dB`);
    const { file: whole } = await renderFinal(p, { encoder: 'x264' });
    assert.ok(Math.abs(depth(whole, 4) - clean) < 2.5 && Math.abs(depth(whole) - plain) < 2.5, `${depth(whole)}, ${depth(whole, 4)}`);
    assert.match(formatShow(p).join('\n'), /c2 .*denoise=12/);
  });

  test('works at another speed, on what lies over the clips and on music', async () => {
    const p = await project(['fan.mp4', 'sessiz.mp4'], `canvas 640x360 fps=30
      add fan 0-8 speed=2; add sessiz 0-3 0-3 0-2; over fan 0-4 at=4; unmute o1; music fan 0-4 at=8 fade=0`);
    const before = heard((await renderPreview(p)).file);
    await edit(p.dir, 'denoise c1 o1 m1 18');
    const after = heard((await renderPreview(openProject(p.dir))).file);
    for (const [what, voiced, a, b] of [['at twice the speed', 0.1, 0.6, 0.95], ['over the clips', 4.1, 5.15, 5.9], ['as music', 8.1, 9.15, 9.9]]) {
      const less = level(before, a, b) - level(after, a, b);
      assert.ok(less > 14, `${what}: ${less.toFixed(1)} dB less`);
      assert.ok(Math.abs(level(before, voiced, voiced + 0.35) - level(after, voiced, voiced + 0.35)) < 1.5, `${what}: the voice`);
    }
  });

  test('is made once: another cut in the same place needs nothing new', async () => {
    const p = await project(['fan.mp4'], 'canvas 640x360 fps=30; add fan 1-5; denoise all');
    await renderPreview(p);
    const dir = p.at('src/fan/pace');
    const files = readdirSync(dir);
    assert.equal(files.length, 1, files.join(' '));
    const { mtimeMs } = statSync(join(dir, files[0]));
    await edit(p.dir, 'trim c1 in=1.5 out=4; split 1; rm c1; add fan 0-1');
    await renderPreview(openProject(p.dir));
    assert.deepEqual(readdirSync(dir), files);
    assert.equal(statSync(join(dir, files[0])).mtimeMs, mtimeMs);
  });

  test('says what it did, and can be taken back', async () => {
    const p = await project(['fan.mp4', 'sessiz.mp4', 'ugultu.mp4'], 'canvas 640x360 fps=30; add fan 0-2 2-4; add sessiz 0-1');
    const say = async (ops) => (await edit(p.dir, ops)).lines.join('\n');
    assert.match(await say('denoise all'), /noise of c1 c2 12 dB down/);
    assert.match(await say('denoise c1 20dB'), /noise of c1 20 dB down/);
    assert.deepEqual(openProject(p.dir).state.clips.map((c) => c.denoise), [20, 12, undefined]);
    assert.match(await say('music ugultu; denoise m1'), /note: the sound of ugultu never gets quiet/);
    assert.doesNotMatch(await say('denoise m1 6'), /note/);
    assert.match(await say('denoise all off'), /as recorded/);
    assert.deepEqual(openProject(p.dir).state.clips.map((c) => c.denoise), [undefined, undefined, undefined]);
    for (const [ops, why] of [['denoise', /usage/], ['denoise 12', /usage/], ['denoise c1 99', /between 3 and 20/], ['denoise c1 1', /between 3 and 20/], ['denoise c3', /c3.*no sound/], ['denoise t1', /t1/]]) await assert.rejects(say(ops), why, ops);
  });
});

test('check tells of noise that is heard', async () => {
  const p = await project(['fan.mp4', 'say.mp4'], 'canvas 640x360 fps=30; add fan 0-4; add say 0-4; vol c2 -14');
  const said = async (ops) => { if (ops) await edit(p.dir, ops); return (await check(openProject(p.dir))).lines.filter((l) => /noise|loud/.test(l)); };
  const [noise, ...rest] = await said();
  assert.match(noise, /^note: the noise in fan lies only \d+ dB under the voice; denoise c1 /);
  assert.deepEqual(rest, []);
  // In a drawing nothing is heard but what was written: its wind is no noise.
  const p2 = openProject(p.dir);
  p2.sources.fan.path = 'cizim/fan.mp4';
  assert.deepEqual((await check(p2)).lines.filter((l) => /noise in/.test(l)), []);
  assert.deepEqual(await said('denoise c1'), []);
});
