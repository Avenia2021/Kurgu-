import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { analysePcm, mixToWav, openSound } from '../src/audio.mjs';
import { edit } from '../src/edit.mjs';
import { formatShow } from '../src/format.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { paced } from '../src/pace.mjs';
import { readProject } from '../src/project.mjs';
import { removeSource } from '../src/remove.mjs';
import { timelineSound } from '../src/render.mjs';
import { said } from '../src/speech.mjs';
import { compare, sync } from '../src/sync.mjs';
import { duration } from '../src/timeline.mjs';
import { ff, tempDir } from './helpers.mjs';
import { random, RATE } from './speaker.mjs';
import { recorded, talk } from './talk.mjs';

const files = (dir, ...sounds) => sounds.map((x, i) => {
  const s = new Int16Array(2 * x.length);
  x.forEach((v, k) => { s[2 * k] = s[2 * k + 1] = Math.round(Math.max(-1, Math.min(1, v)) * 32767); });
  const file = join(dir, `${i}.pcm`);
  writeFileSync(file, Buffer.from(s.buffer));
  return file;
});
async function between(a, b) {
  const [x, y] = files(tempDir(), a, b);
  const levels = await Promise.all([x, y].map(async (f) => (await analysePcm(f)).levels));
  const sounds = [x, y].map(openSound);
  try { return compare(...sounds, levels); } finally { for (const s of sounds) s.close(); }
}

describe('two recordings of one moment', () => {
  const all = talk(50);
  test('where they lie, to a few thousandths of a second, however each microphone sounds', async () => {
    const camera = recorded(all, { from: 5, seconds: 30, noise: 0.03, dull: 0.8, gain: 0.3, echo: 0.5 });
    const phone = recorded(all, { from: 13.337, seconds: 25, seed: 5 });
    const { sure, by } = await between(camera, phone);
    assert.ok(sure && Math.abs(by + 8.337) < 0.004, `${sure} ${by}`);
    const back = await between(phone, camera);
    assert.ok(back.sure && Math.abs(back.by - 8.337) < 0.004, `${back.by}`);
  });
  test('a short piece in a long one', async () => {
    const { sure, by } = await between(recorded(all, { from: 0, seconds: 50 }), recorded(all, { from: 41.2, seconds: 6, noise: 0.01, seed: 9 }));
    assert.ok(sure && Math.abs(by + 41.2) < 0.004, `${sure} ${by}`);
  });
  test('two that have nothing in common are not taken for the same', async () => {
    const other = talk(20, 99);
    assert.equal((await between(recorded(all, { from: 0, seconds: 25 }), recorded(other, { from: 0, seconds: 20 }))).sure, false);
    // Nor are short ones, of which only a few seconds lie side by side.
    for (const seed of [77, 78, 79]) assert.equal((await between(recorded(talk(24, 31), { from: 4.5, seconds: 13, seed: 5 }), talk(9, seed))).sure, false, String(seed));
    // The same machine, but not the same moment: a hum.
    const hum = (seed) => { const n = random(seed); return Float64Array.from({ length: 12 * RATE }, (_, i) => 0.1 * Math.sin((2 * Math.PI * 50 * i) / RATE) + 0.02 * n()); };
    assert.equal((await between(hum(1), hum(2))).sure, false);
  });
  test('a clock that runs fast', async () => {
    const long = talk(90, 21);
    const { sure, by, drift } = await between(recorded(long, { from: 2, seconds: 84, noise: 0.004 }), recorded(long, { from: 4, seconds: 84, fast: 0.0001, seed: 8 }));
    for (const t of [10, 45, 80]) assert.ok(sure && Math.abs(t + by + drift * t - (t - 2) / 1.0001) < 0.005, `${t}: ${by} ${drift}`);
  });
});

describe('in a project', { concurrency: 2 }, () => {
  const all = talk(24, 31);
  const film = (dir, name, x, colour) => {
    const [file] = files(dir, x);
    ff(['-f', 'lavfi', '-i', `color=${colour}:s=320x180:r=30:d=${x.length / RATE}`, '-f', 's16le', '-ar', '48000', '-ac', '2', '-i', file, '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'pcm_s16le', join(dir, `${name}.mov`)]);
    return ingestFile(dir, join(dir, `${name}.mov`));
  };
  // The film camera, a phone that began later and stopped earlier, and one that was somewhere else.
  async function project() {
    const dir = tempDir();
    await film(dir, 'kamera', recorded(all, { from: 0, seconds: 20, noise: 0.01, dull: 0.7, gain: 0.4 }), 'gray');
    await film(dir, 'telefon', recorded(all, { from: 4.5, seconds: 13, seed: 5 }), 'red');
    await film(dir, 'baska', talk(9, 77), 'blue');
    return { dir, state: async () => (await readProject(dir)).state, do: (ops) => edit(dir, ops).then((r) => r.lines) };
  }
  test('what lies where, the other camera in the same moment, and its sound', async () => {
    const x = await project();
    const { lines } = await sync(await readProject(x.dir));
    assert.deepEqual(lines, ['telefon hears the same as kamera: all of it is 4.50-17.50 of kamera', 'nothing in common with the others: baska']);

    await x.do('add kamera 6-10 12-19');
    assert.deepEqual(await x.do('angle telefon 1-5'), ['telefon in the same moment: o1 1.00-4.00, o2 4.00-5.00']);
    let s = await x.state();
    assert.deepEqual(s.overs.map((o) => [o.start, o.end, o.in, o.mute]), [[30, 120, 75, true], [120, 150, 225, true]]);
    // It stopped before the camera did.
    assert.match((await x.do('angle telefon c2 pos=topright size=30%'))[0], /^telefon in the same moment: o3 4\.00-9\.50; telefon was not running at 9\.50-11\.00$/);
    await assert.rejects(x.do('angle baska 1-3'), /nothing is heard in both kamera \(c1\) and baska/);

    assert.deepEqual(await x.do('rmover all; hear c1 telefon').then((l) => l[1]), 'c1 with the sound of telefon');
    await assert.rejects(x.do('hear c2 telefon'), /telefon was not running during all of c2/);
    s = await x.state();
    assert.equal(s.clips[0].hear, 'telefon@-4.5');
    assert.match(formatShow(await readProject(x.dir)).join('\n'), /hear=telefon@-4\.5/);
    // The words, too, are those of the recording that is heard, at the moment where they are said.
    writeFileSync(join(x.dir, 'telefon.srt'), '1\n00:00:02,000 --> 00:00:03,000\nMerhaba\n');
    assert.deepEqual(said(await readProject(x.dir)).map((w) => [w.text, w.a, w.src]), [['Merhaba', 15, 'telefon']]);
  });

  test('its sound lies right under the picture, whatever else is done to the clip', async () => {
    const x = await project();
    const mixed = async () => {
      const p = paced(await readProject(x.dir));
      const out = join(x.dir, 'mix.wav');
      mixToWav({ fps: 30, frames: duration(p.state), items: await timelineSound(p), out });
      const s = new Int16Array(readFileSync(out).buffer.slice(44));
      return Float64Array.from({ length: s.length / 2 }, (_, i) => s[2 * i] / 32768);
    };
    // How alike the mix is to what was said, from a second of both on; 1 is the same.
    const like = (y, at, from, n = 1.5) => { let [p, q, r] = [0, 0, 0]; for (let i = 0; i < n * RATE; i++) { const [u, v] = [y[Math.round(at * RATE) + i], all[Math.round(from * RATE) + i]]; p += u * v; q += u * u; r += v * v; } return p / Math.sqrt(q * r); };
    await x.do('add kamera 6-10; hear all telefon');
    assert.ok(like(await mixed(), 1, 7) > 0.98, like(await mixed(), 1, 7));
    await x.do('trim c1 in=7.5; split 1; eq c2 treble=1; rm c1');
    assert.ok(like(await mixed(), 0.2, 8.7, 1.2) > 0.95, like(await mixed(), 0.2, 8.7, 1.2));
    // Faster, both go along; without the file the clip takes its own sound again.
    await x.do('speed all 2; speed all 1; hear all off');
    assert.equal((await x.state()).clips[0].hear, undefined);
    await x.do('hear all telefon; speed all 2');
    assert.ok((await mixed()).some((v) => Math.abs(v) > 0.05));
    await removeSource(x.dir, 'telefon');
    assert.deepEqual((await x.state()).clips.map((c) => [c.src, c.hear]), [['kamera', undefined]]);
  });
});
