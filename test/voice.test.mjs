import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cleanFile } from '../src/clean.mjs';
import { asksSources, edit } from '../src/edit.mjs';
import { formatShow } from '../src/format.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { readProject } from '../src/project.mjs';
import { renderPreview } from '../src/render.mjs';
import { profileOf } from '../src/voice.mjs';
import { ff, tempDir } from './helpers.mjs';
import { db, isS, isSpoken, level, PIECE, random, RATE, speech } from './speaker.mjs';

const dull = (x, hz) => { const k = 1 - Math.exp((-2 * Math.PI * hz) / RATE); let [u, v] = [0, 0]; return x.map((q) => { u += k * (q - u); v += k * (u - v); return v; }); };
// A room in which a sound is 60 dB down after t60 seconds, made of many echoes.
function room(x, t60, wet) {
  const next = random(8);
  const taps = [];
  for (let t = 0.004; t < t60; t += 0.0018 * (0.8 + next())) taps.push([Math.round(t * RATE), Math.sign(next()) * 10 ** ((-3 * t) / t60)]);
  const all = Math.sqrt(taps.reduce((s, [, a]) => s + a * a, 0));
  const y = Float64Array.from(x);
  for (const [at, a] of taps) { const g = (a / all) * wet; for (let i = at; i < y.length; i++) y[i] += x[i - at] * g; }
  return y;
}
// How much there is of a frequency and those near it, by a filter that is passed twice.
function near(x, hz, a, b, when) {
  const r = Math.exp((-Math.PI * hz * 0.4) / RATE);
  const [c, d] = [2 * r * Math.cos((2 * Math.PI * hz) / RATE), -r * r];
  const pass = (z) => { let [u, v, p, q] = [0, 0, 0, 0]; return z.map((w) => { const y = (w - q) * (1 - r) + c * u + d * v; [u, v, p, q] = [y, u, w, p]; return y; }); };
  return level(pass(pass(x)), a, b, when);
}

describe('a clearer voice', { concurrency: 2 }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'kurgu-voice-'));
  test.after(() => rmSync(dir, { recursive: true, force: true }));
  const save = (name, x) => { const file = join(dir, `${name}.pcm`); const s = new Int16Array(2 * x.length); x.forEach((v, i) => { s[2 * i] = s[2 * i + 1] = Math.max(-32768, Math.min(32767, Math.round(v * 32768))); }); writeFileSync(file, Buffer.from(s.buffer)); return file; };
  const clear = async (pcm, { from = 0, to, by = 100, clean, profile = profileOf(pcm) }) => {
    const out = `${pcm}.${from}.out`;
    await cleanFile({ pcm, from: from * RATE, to: to * RATE, by: clean, voice: { by, profile }, out });
    const s = new Int16Array(readFileSync(out).buffer);
    assert.equal(s.length, 2 * (to - from) * RATE);
    return Float64Array.from({ length: s.length / 2 }, (_, i) => s[2 * i] / 32768);
  };
  const spoken = (t) => isSpoken(t) && !isS(t);

  test('a dull voice becomes as bright as voices are, and no louder', async () => {
    const x = dull(speech(15), 900);
    const y = await clear(save('dull', x), { to: 15 });
    const bright = (z) => near(z, 3000, 3, 15, spoken) - near(z, 500, 3, 15, spoken);
    assert.ok(bright(y) - bright(x) > 7, `${bright(x).toFixed(1)} -> ${bright(y).toFixed(1)} dB`);
    assert.ok(Math.abs(level(y, 3, 15) - level(x, 3, 15)) < 3.5, `${level(x, 3, 15).toFixed(1)} -> ${level(y, 3, 15).toFixed(1)} dB`);
    // Half as much does about half of it.
    const half = await clear(join(dir, 'dull.pcm'), { to: 15, by: 50 });
    assert.ok(bright(half) - bright(x) > 0.3 * (bright(y) - bright(x)) && bright(half) - bright(x) < 0.75 * (bright(y) - bright(x)));
  });

  test('quiet words come up, loud ones down, and what lies between them stays quiet', async () => {
    // Nobody speaks from 8.8 to 12 and from 20.8 on.
    const x = speech(24, { gain: (t) => (t % 12 >= 9 ? 0 : t >= 12 ? 0.25 : 1), noise: 0.002 });
    const y = await clear(save('uneven', x), { to: 24 });
    const gap = (z) => level(z, 0, 9, spoken) - level(z, 12, 21, spoken);
    assert.ok(Math.abs(gap(x) - 12) < 1, `${gap(x)}`);
    assert.ok(gap(y) < 5 && gap(y) > -1, `${gap(y).toFixed(1)} dB are left`);
    const pause = (z) => level(z, 0, 24, (t) => t % 12 > 9.6 && t % 12 < 11.2);
    assert.ok(pause(y) - pause(x) < 1.5, `the pauses came up by ${(pause(y) - pause(x)).toFixed(1)} dB`);
  });

  test('a sharp s is softened, the vowels stay', async () => {
    const x = speech(12, { s: 9 });
    const pcm = save('sharp', x);
    // The voice as it is without that s.
    const y = await clear(pcm, { to: 12, profile: profileOf(save('mild', speech(12))) });
    const hiss = (z) => level(z, 3, 12, (t) => isSpoken(t) && isS(t));
    const vowel = (z) => level(z, 3, 12, spoken);
    const less = (hiss(x) - hiss(y)) - (vowel(x) - vowel(y));
    assert.ok(less > 3 && less < 14, `${less.toFixed(1)} dB softer`);
  });

  test('how long the room goes on is measured, and what it adds after the words goes down', async () => {
    const dry = speech(15);
    assert.ok(profileOf(save('dry', dry)).room < 0.3, `dry: ${profileOf(join(dir, 'dry.pcm')).room}`);
    const x = room(dry, 0.9, 0.9);
    const pcm = save('room', x);
    const { room: found } = profileOf(pcm);
    assert.ok(found > 0.5 && found < 1.4, `0.9 s, measured ${found}`);
    const y = await clear(pcm, { to: 15 });
    const after = (z) => level(z, 3, 15, spoken) - level(z, 3, 15, (t) => t % 3 > 2.35 && t % 3 < 2.6);
    assert.ok(after(y) - after(x) > 4, `after the words ${after(x).toFixed(1)} -> ${after(y).toFixed(1)} dB lower`);
    // Without a room nothing is taken away.
    const same = await clear(join(dir, 'dry.pcm'), { to: 15 });
    assert.ok(after(same) > 30, `${after(same)}`);
  });

  test('whichever part is asked for sounds the same, together with less noise too', async () => {
    const pcm = save('long', dull(speech(60, { noise: 0.003, gain: (t) => (t % 20 < 10 ? 1 : 0.4) }), 1500));
    for (const clean of [undefined, 12]) {
      const [all, part] = [await clear(pcm, { to: 60, clean }), await clear(pcm, { from: 31, to: 35, clean })];
      let off = 0;
      for (let i = 0; i < part.length; i++) off = Math.max(off, Math.abs(part[i] - all[31 * RATE + i]));
      assert.ok(off < 0.003, `${off}`);
    }
  });

  test('where nobody speaks there is nothing to measure', () => {
    assert.equal(profileOf(save('nothing', new Float64Array(5 * RATE))), null);
    assert.equal(profileOf(save('short', new Float64Array(100))), null);
  });
});

describe('in a project', { concurrency: 2 }, () => {
  test('clips, pictures over them and music ask for it, and it is heard in the preview', async () => {
    const dir = tempDir(['sarki.wav']);
    const x = dull(speech(9, { noise: 0.0002 }), 900);
    writeFileSync(join(dir, 'ses.pcm'), Buffer.from(Int16Array.from(x, (v) => Math.round(v * 32767)).buffer));
    ff(['-f', 'lavfi', '-i', 'color=gray:s=320x180:r=30:d=9', '-f', 's16le', '-ar', '48000', '-ac', '1', '-i', join(dir, 'ses.pcm'), '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'pcm_s16le', join(dir, 'anlat.mov')]);
    ff(['-f', 'lavfi', '-i', 'color=gray:s=320x180:r=30:d=2', '-c:v', 'libx264', '-preset', 'ultrafast', join(dir, 'sessiz.mp4')]);
    for (const f of ['anlat.mov', 'sessiz.mp4', 'sarki.wav']) await ingestFile(dir, join(dir, f));
    const heard = async (p) => {
      const { file } = await renderPreview(p);
      const s = new Int16Array(ff(['-i', file, '-f', 's16le', '-ac', '1', '-ar', '48000', '-']).buffer);
      return Float64Array.from(s, (v) => v / 32768);
    };
    const { p, lines } = await edit(dir, 'add anlat 0-3; add anlat 3-9 speed=1.5; voice all');
    assert.match(lines.join('\n'), /^voice of c1 c2 clearer, 70%$/m);
    const shown = formatShow(p).join('\n');
    assert.equal(shown.match(/voice=70/g).length, 2);
    const y = await heard(p);
    const { p: plain } = await edit(dir, 'voice all off');
    assert.doesNotMatch(formatShow(plain).join('\n'), /voice/);
    const z = await heard(plain);
    assert.equal(y.length, z.length);
    const bright = (s, a, b) => near(s, 3000, a, b) - near(s, 500, a, b);
    for (const [a, b] of [[0.5, 2.5], [3.5, 6.5]]) assert.ok(bright(y, a, b) - bright(z, a, b) > 3, `${a}: ${bright(z, a, b).toFixed(1)} -> ${bright(y, a, b).toFixed(1)}`);
    // It is kept beside a sound with less noise, and read back from the disk.
    await edit(dir, 'voice c1 40; denoise c1 6; music sarki; voice m1; over anlat 0-1 at=0; unmute o1; voice o1 100%');
    const q = await readProject(dir);
    assert.deepEqual([q.state.clips[0], q.state.overs[0], q.state.music[0]].map(({ voice, denoise }) => [voice, denoise]), [[40, 6], [100, undefined], [70, undefined]]);
    await heard(q);
    await assert.rejects(edit(dir, 'voice c1 0'), /voice/);
    await assert.rejects(edit(dir, 'voice c1 101'), /voice/);
    await assert.rejects(edit(dir, 'voice'), /usage: voice <clip\|overlay\|music\|all>/);
    await edit(dir, 'add sessiz');
    await assert.rejects(edit(dir, 'voice c3'), /c3 has no sound/);
  });

  test('a noise that would come up with the voice is told, and a sound without a voice', async () => {
    const dir = tempDir();
    const save = (name, x) => { writeFileSync(join(dir, 'ses.pcm'), Buffer.from(Int16Array.from(x, (v) => Math.round(v * 32767)).buffer)); ff(['-f', 's16le', '-ar', '48000', '-ac', '1', '-i', join(dir, 'ses.pcm'), join(dir, `${name}.wav`)]); };
    save('hisli', speech(9, { noise: 0.02 }));
    save('temiz', speech(9, { noise: 0.0002 }));
    save('bos', new Float64Array(9 * RATE));
    for (const f of ['hisli.wav', 'temiz.wav', 'bos.wav']) await ingestFile(dir, join(dir, f));
    ff(['-f', 'lavfi', '-i', 'color=gray:s=320x180:r=30:d=9', '-c:v', 'libx264', '-preset', 'ultrafast', join(dir, 'gri.mp4')]);
    await ingestFile(dir, join(dir, 'gri.mp4'));
    await edit(dir, 'add gri; music hisli; music temiz; music bos');
    const notes = async (ops) => (await edit(dir, ops)).lines.filter((l) => /^note: .*(voice)/.test(l) && !/music m\d plays/.test(l));
    assert.match((await notes('voice m1')).join(), /^note: the noise in hisli lies only \d+ dB under the voice, and quiet words bring it up; denoise m1 first takes it down$/);
    assert.deepEqual(await notes('voice m1 60'), [], 'told once');
    assert.deepEqual(await notes('voice m2'), []);
    assert.deepEqual(await notes('voice m3'), ['note: there is no voice to be heard in bos; voice leaves its sound as it is']);
    assert.deepEqual(await notes('voice m1 off; denoise m1; voice m1'), []);
  });

  test('a sound without a voice stays exactly as it is, the bass, too', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'kurgu-ses-'));
    try {
      ff(['-f', 'lavfi', '-i', 'color=gray:s=320x180:r=30:d=4', '-f', 'lavfi', '-i', "aevalsrc='0.2*sin(2*PI*45*t)+0.05*sin(2*PI*700*t)':s=48000:d=4", '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'pcm_s16le', join(dir, 'motor.mov')]);
      await ingestFile(dir, join(dir, 'motor.mov'));
      const heard = async () => { const { file } = await renderPreview(await readProject(dir)); const b = ff(['-i', file, '-map', '0:a', '-ac', '1', '-af', 'lowpass=f=80', '-f', 's16le', '-']); let sum = 0; for (let i = 48_000; i < 180_000; i += 2) sum += b.readInt16LE(i) ** 2; return db(sum); };
      await edit(dir, 'add motor');
      const before = await heard();
      const { lines } = await edit(dir, 'voice c1');
      assert.ok(lines.some((l) => /no voice to be heard in motor/.test(l)), lines.join('\n'));
      assert.ok(Math.abs(await heard() - before) < 0.3, `${await heard()} ${before}`);
      await edit(dir, 'speed c1 2');
      const quick = await heard();
      await edit(dir, 'voice c1 off');
      assert.ok(Math.abs(await heard() - quick) < 0.3, `${await heard()} ${quick}`);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  test('it can be asked for when the small copies are gone', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'kurgu-ses-'));
    try {
      ff(['-f', 'lavfi', '-i', 'color=gray:s=320x180:r=30:d=3', '-f', 'lavfi', '-i', "aevalsrc='0.2*sin(2*PI*300*t)':s=48000:d=3", '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', join(dir, 'bir.mp4')]);
      await ingestFile(dir, join(dir, 'bir.mp4'));
      await edit(dir, 'add bir 0-2');
      rmSync(join(dir, '.kurgu', 'src'), { recursive: true });
      assert.ok(asksSources('voice c1'), 'measuring the voice takes a while');
      const { lines } = await edit(dir, 'split 1; voice c2');
      assert.ok(lines.some((l) => /no voice to be heard in bir/.test(l)), lines.join('\n'));
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});
