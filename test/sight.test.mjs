import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { statSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { edit } from '../src/edit.mjs';
import { UserError } from '../src/errors.mjs';
import { readFrames } from '../src/ff.mjs';
import { ingestFile, readMeta } from '../src/ingest.mjs';
import { paced } from '../src/pace.mjs';
import { readProject } from '../src/project.mjs';
import { alike, measure, sightOf } from '../src/sight.mjs';
import { film } from './camera.mjs';
import { tempDir } from './helpers.mjs';

const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;
// The moments of a film from one second to another, without those at its edges.
const during = (seen, key, a, b) => Array.from(seen[key]).filter((_, k) => (k + 0.5) * seen.every > a + 0.3 && (k + 0.5) * seen.every < b - 0.3);
async function filmed(shots, opts) {
  const dir = tempDir();
  film(join(dir, 'cekim.mp4'), shots, opts);
  await ingestFile(dir, join(dir, 'cekim.mp4'));
  return { dir, p: await readProject(dir) };
}

test('pictures are handed over one by one, and whatever goes wrong with one ends the reading', async () => {
  const size = 64 * 36;
  const lights = [];
  await readFrames(['-f', 'lavfi', '-i', 'nullsrc=s=64x36:r=10:d=3', '-vf', 'format=gray,geq=lum=N*8'], { size, each: (frame) => lights.push(frame[100]) });
  assert.deepEqual(lights, Array.from({ length: 30 }, (_, i) => i * 8));
  // This one has no end.
  let seen = 0;
  await assert.rejects(readFrames(['-f', 'lavfi', '-i', 'nullsrc=s=64x36:r=10', '-vf', 'format=gray'], { size, each() { if (++seen === 3) throw new Error('enough'); } }), /^Error: enough$/);
  assert.equal(seen, 3);
  await assert.rejects(readFrames(['-i', 'yok.mp4'], { size, what: 'measuring', each() {} }), /^Error: measuring failed: .*yok\.mp4/);
});

describe('what there is to see in a film', { concurrency: 2 }, () => {
  test('is told apart: sharp, out of focus, dark, burnt out', async () => {
    const { p } = await filmed([{ seed: 1 }, { seed: 1, soft: () => 3 }, { seed: 2, light: () => 0.12 }, { seed: 3, light: () => 2.2 }]);
    const seen = await sightOf(p, 'cekim');
    assert.equal(seen.every, 0.25);
    assert.equal(seen.n, 32);
    const [sharp, soft] = [[0, 2], [2, 4]].map(([a, b]) => mean(during(seen, 'focus', a, b)));
    assert.ok(sharp > 0.75, `sharp ${sharp}`);
    assert.ok(soft < 0.45, `soft ${soft}`);
    const [plain, dark, bright] = [[0, 2], [4, 6], [6, 8]].map(([a, b]) => mean(during(seen, 'light', a, b)));
    assert.ok(dark < 0.1 && plain > 0.35 && plain < 0.65 && bright > 0.7, `${dark} ${plain} ${bright}`);
    assert.ok(mean(during(seen, 'burnt', 6, 8)) > 0.3);
    assert.ok(mean(during(seen, 'burnt', 0, 2)) < 0.02);
    assert.ok(mean(during(seen, 'black', 4, 6)) > 0.15);
    assert.ok(mean(during(seen, 'black', 0, 2)) < 0.02);
  });

  test('grain in the dark is not taken for sharpness, nor a flat picture for a blurred one', async () => {
    const { p } = await filmed([{ seed: 4, light: () => 0.5, soft: () => 4, noise: 14 }, { seed: 1, light: () => 0, noise: 6 }]);
    const seen = await sightOf(p, 'cekim');
    assert.ok(mean(during(seen, 'focus', 0, 2)) < 0.5, `${mean(during(seen, 'focus', 0, 2))}`);
    // Where there is no edge at all nobody can tell.
    assert.ok(during(seen, 'focus', 2, 4).every(Number.isNaN));
  });

  test('a hand that trembles is told from a tripod and from a camera that is turned calmly', async () => {
    const hand = (much) => (t) => [much * Math.sin(2 * Math.PI * 2.3 * t), much * Math.cos(2 * Math.PI * 3.1 * t)];
    const { p } = await filmed([{ seed: 5, seconds: 3 }, { seed: 6, seconds: 3, way: (t) => [6 * t, 0] }, { seed: 7, seconds: 3, way: hand(0.25) }, { seed: 8, seconds: 3, way: hand(1) }]);
    const seen = await sightOf(p, 'cekim');
    const [tripod, pan, hold, walk] = [0, 3, 6, 9].map((a) => mean(during(seen, 'shake', a, a + 3)));
    assert.ok(tripod < 0.03, `tripod ${tripod}`);
    assert.ok(pan < 0.06, `pan ${pan}`);
    assert.ok(hold > 0.15 && hold < 0.35, `hold ${hold}`);
    assert.ok(walk > 0.7 && walk < 1.3, `walk ${walk}`);
    // How far it was turned, in percent of the longer side: to the right.
    assert.ok(Math.abs(mean(during(seen, 'dx', 3, 6)) / seen.every - 6) < 0.6);
    assert.ok(Math.abs(mean(during(seen, 'dx', 0, 3))) < 0.02);
  });

  test('a camera that is swung about so fast that nothing can be followed is no calm one', async () => {
    const swung = (t) => [7 * Math.sin(2 * Math.PI * 2.3 * t), 5 * Math.cos(2 * Math.PI * 3.1 * t)];
    const { p } = await filmed([{ seed: 5, seconds: 3 }, { seed: 6, seconds: 3, way: swung }, { seed: 7, seconds: 0.2 }, { seed: 8, seconds: 2 }]);
    const seen = await sightOf(p, 'cekim');
    assert.ok(during(seen, 'shake', 3, 6).every((v) => v > 1), `${during(seen, 'shake', 3, 6)}`);
    // The camera did that, not what is in the picture.
    assert.ok(during(seen, 'change', 3, 6).every((v) => v < 0.05), `${during(seen, 'change', 3, 6)}`);
    assert.ok(during(seen, 'shake', 0, 3).every((v) => v < 0.03));
    // Of three pictures nobody can tell whether a hand trembled.
    const { p: short } = await filmed([{ seed: 7, seconds: 0.2, way: (t) => [40 * t * t, 0] }]);
    assert.ok(Number.isNaN((await sightOf(short, 'cekim')).shake[0]));
  });

  test('what moves by itself is told from what the camera does', async () => {
    const { p } = await filmed([{ seed: 5, way: (t) => [8 * t, 2 * t] }, { seed: 5, passer: (t) => 5 + 30 * t }, { seed: 5 }]);
    const seen = await sightOf(p, 'cekim');
    const [turned, passed, still] = [0, 2, 4].map((a) => mean(during(seen, 'change', a, a + 2)));
    assert.ok(turned < 0.01 && still < 0.002, `${turned} ${still}`);
    assert.ok(passed > 0.02, `${passed}`);
  });

  test('black bars around the picture do not make everything alike', () => {
    // A tall picture in a wide frame: five of the sixteen columns show something.
    const barred = (seed) => Uint8Array.from({ length: 16 * 9 * 3 }, (_, i) => { const c = Math.floor(i / 3) % 16; const k = Math.floor(i / 3); return i % 3 ? 128 : c < 5 || c > 9 ? 16 : 60 + ((k * k * seed * 31 + k * 17) % 140); });
    assert.ok(alike(barred(1), barred(2)) < 0.3, `${alike(barred(1), barred(2))}`);
    assert.ok(alike(barred(1), barred(1)) > 0.99);
    // Two black pictures are the same.
    assert.ok(alike(barred(1).map((v, i) => (i % 3 ? 128 : 16)), barred(2).map((v, i) => (i % 3 ? 128 : 17))) > 0.99);
  });

  test('two looks at one thing are alike, two things are not', async () => {
    const { p } = await filmed([{ seed: 1 }, { seed: 1, light: () => 0.7, way: () => [1.5, 1] }, { seed: 2 }]);
    const { print } = await sightOf(p, 'cekim');
    assert.ok(alike(print(2), print(10)) > 0.85, `${alike(print(2), print(10))}`);
    assert.ok(alike(print(2), print(20)) < 0.4, `${alike(print(2), print(20))}`);
  });

  test('is the same when several cores share a long one', async () => {
    const { p } = await filmed([{ seed: 1, seconds: 3.4, way: (t) => [3 * t + 0.3 * Math.sin(15 * t), 0] }, { seed: 2, seconds: 2.3, passer: (t) => 30 * t }, { seed: 3, seconds: 3, way: (t) => [0.4 * Math.sin(17 * t), t * t] }]);
    const [one, three] = await Promise.all([1, 3].map((cores) => measure(p, 'cekim', readMeta(p, 'cekim'), { cores })));
    assert.equal(one.length, 34);
    assert.equal(three.length, 34);
    for (const [k, m] of one.entries()) {
      assert.deepEqual([...three[k].print], [...m.print]);
      for (const key of ['light', 'black', 'burnt', 'focus', 'dx', 'dy', 'grow', 'shake', 'change']) assert.ok(Object.is(three[k][key], m[key]) || Math.abs(three[k][key] - m[key]) < 1e-6, `${key} of ${k}: ${three[k][key]} and ${m[key]}`);
    }
  });

  test('when one core fails, that is said in its own words', async () => {
    const { p } = await filmed([{ seed: 1, seconds: 3 }]);
    const meta = readMeta(p, 'cekim');
    writeFileSync(join(p.cache, 'src', 'cekim', 'proxy.mp4'), 'nothing');
    for (const cores of [1, 3]) await assert.rejects(measure(p, 'cekim', meta, { cores }), (e) => e instanceof UserError && /^measuring the picture failed: /.test(e.message));
  });

  test('is looked at once, and again only when the file has changed', async () => {
    const { dir, p } = await filmed([{ seed: 1, seconds: 1 }]);
    await sightOf(p, 'cekim');
    const file = join(dir, '.kurgu', 'src', 'cekim', 'sight.bin');
    utimesSync(file, 1000, 1000);
    await sightOf(p, 'cekim');
    assert.equal(statSync(file).mtimeMs, 1_000_000);
    film(join(dir, 'cekim.mp4'), [{ seed: 2, seconds: 2, light: () => 0.12 }]);
    const again = await sightOf(await readProject(dir), 'cekim');
    assert.equal(again.n, 8);
    assert.ok(mean(Array.from(again.light)) < 0.1);
  });

  test('a photo has one moment, as it was edited; a sound has none; a clip that plays faster those of its source', async () => {
    const dir = tempDir(['say.mp4', 'foto.jpg', 'sarki.wav']);
    for (const f of ['say.mp4', 'foto.jpg', 'sarki.wav']) await ingestFile(dir, join(dir, f));
    const one = await sightOf(await readProject(dir), 'foto');
    assert.equal(one.n, 1);
    await edit(dir, 'photo foto light=60; add say 0-4 speed=2');
    const p = await readProject(dir);
    assert.ok((await sightOf(p, 'foto')).light[0] > one.light[0] + 0.05);
    assert.equal(await sightOf(p, 'sarki'), null);
    const fast = paced(p);
    const id = fast.state.clips[0].src;
    assert.match(id, /@2$/);
    const seen = await sightOf(fast, id);
    // As long as it takes to play it.
    assert.deepEqual([seen.n, seen.every], [24, 0.125]);
  });
});
