import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ingestFile } from '../src/ingest.mjs';
import { readProject } from '../src/project.mjs';
import { shots } from '../src/shots.mjs';
import { film } from './camera.mjs';
import { colours, ff, media, probeJson, tempDir } from './helpers.mjs';

async function project(films, others = []) {
  const dir = tempDir(others);
  for (const [name, list, opts] of films) film(join(dir, `${name}.mp4`), list, opts);
  for (const f of [...films.map(([name]) => `${name}.mp4`), ...others]) await ingestFile(dir, join(dir, f));
  return { dir, p: await readProject(dir) };
}
const shake = (much) => (t) => [much * Math.sin(2 * Math.PI * 2.3 * t), much * Math.cos(2 * Math.PI * 3.1 * t)];
const size = (file) => { const [s] = probeJson(file, '-show_entries', 'stream=width,height').streams; return [s.width, s.height]; };

describe('shots', { concurrency: 2 }, () => {
  test('a table tells of every shot how it is, and a picture shows them', async () => {
    const { p } = await project([['cekim', [{ seed: 1, seconds: 3 }, { seed: 2, seconds: 2.5, soft: () => 3 }, { seed: 3, seconds: 3, way: shake(1) }, { seed: 4, seconds: 2, light: () => 0.25 }]]]);
    const r = await shots(p, {});
    assert.equal(r.lines[0], 'cekim 10.50s, 4 shots, no sound');
    assert.match(r.lines[1], /^ +# +from-to +long +sharp +steady +light +moves$/);
    const rows = r.lines.slice(2, 6).map((l) => l.trim().split(/ {2,}/));
    assert.deepEqual(rows.map((x) => x.slice(0, 3)), [['1', '0.00-3.00', '3.0s'], ['2', '3.00-5.50', '2.5s'], ['3', '5.50-8.50', '3.0s'], ['4', '8.50-10.50', '2.0s']]);
    const [sharp, steady, light] = [3, 4, 5].map((i) => rows.map((x) => Number(x[i])));
    assert.ok(sharp[0] > 85 && sharp[1] < 35 && sharp[2] > 70, `${sharp}`);
    assert.ok(steady[0] > 90 && steady[2] < 20, `${steady}`);
    assert.ok(light[0] > 30 && light[3] < 16, `${light}`);
    assert.deepEqual(rows.map((x) => x.slice(7).join(' ')), ['', 'blurred', 'shaky', 'dark']);
    // Four pictures, two by two.
    assert.match(r.lines[6], /cekim_0\.00-10\.50_shots\.jpg$/);
    assert.match(r.lines[7], /^\d+x\d+ .*the best moment of each shot$/);
    assert.equal(r.layout.cols * r.layout.rows, 4);
    assert.deepEqual(size(r.file), [r.layout.W, r.layout.H]);
  });

  // Measured on photos that were blurred step by step: from about 3.5 points of a Full HD picture on everybody sees it.
  test('a little softness is no fault, being out of focus is', async () => {
    const { p } = await project([['netlik', [0, 0.5, 1.5, 2].map((much, i) => ({ seed: i + 1, seconds: 1, soft: () => much })), { w: 960, h: 540 }]]);
    const rows = (await shots(p, {})).lines.slice(2, 6).map((l) => l.trim().split(/ {2,}/));
    assert.deepEqual(rows.map((x) => x[7] ?? ''), ['', '', 'blurred', 'blurred'], JSON.stringify(rows));
    const sharp = rows.map((x) => Number(x[3]));
    assert.ok(sharp[0] > 90 && sharp[1] > 50 && sharp[1] < sharp[0] && sharp[3] < 20, `${sharp}`);
  });

  test('a long take is divided where the camera has gone somewhere else, and a part that is bad is named by its times', async () => {
    // Turned from the left to the right between second 2 and 5, softly as a hand does it.
    const goes = (t) => { const k = Math.max(0, Math.min(1, (t - 2) / 3)); return [-28 + 56 * k * k * (3 - 2 * k), 0]; };
    const { p } = await project([['gezi', [{ seed: 6, seconds: 8, way: goes, soft: (t) => (t >= 5.5 && t < 6.75 ? 3 : 0) }]]]);
    const { lines } = await shots(p, { names: ['gezi'] });
    assert.match(lines[0], /^gezi 8\.00s, 2 shots, no sound$/);
    const [one, two] = lines.slice(2, 4).map((l) => l.trim().split(/ {2,}/));
    const [from, to] = one[1].split('-').map(Number);
    assert.ok(from === 0 && to > 2.5 && to < 5, one[1]);
    assert.equal(two[1], `${one[1].split('-')[1]}-8.00`);
    assert.match(`${one.slice(7)} ${two.slice(7)}`, /pans right/);
    const blur = /blurred (\d\.\d)-(\d\.\d)$/.exec(two.at(-1));
    assert.ok(blur && Math.abs(blur[1] - 5.5) <= 0.3 && Math.abs(blur[2] - 6.75) <= 0.3, two.at(-1));
    assert.doesNotMatch(lines.join('\n'), /shaky/);
  });

  test('a glance at something else at the beginning does not keep a long take in one piece', async () => {
    // One second of the ground, then three places in one go, and the same with bars at the sides.
    const places = [[0, 1, [0, 16]], [2, 5, [29, -16]], [6, 9, [-29, -16]], [10, 13, [0, 16]]];
    const way = (t) => {
      const i = places.findLastIndex(([from]) => t >= from);
      const [[, left, a], [come, , b] = [99, 99, places[i][2]]] = [places[i], places[i + 1]];
      return a.map((v, axis) => v + (b[axis] - v) * Math.max(0, (t - left) / (come - left)));
    };
    const { dir } = await project([['uzun', [{ seed: 12, seconds: 12.5, way }]]]);
    ff(['-i', join(dir, 'uzun.mp4'), '-vf', 'crop=200:360,pad=640:360:220:0', '-c:v', 'libx264', '-crf', '12', '-pix_fmt', 'yuv420p', join(dir, 'dar.mp4')]);
    await ingestFile(dir, join(dir, 'dar.mp4'));
    const p = await readProject(dir);
    for (const id of ['uzun', 'dar']) {
      const spans = (await shots(p, { names: [id] })).lines.filter((l) => /^ +\d+ +\d/.test(l)).map((l) => l.trim().split(/ {2,}/)[1].split('-').map(Number));
      assert.equal(spans.length, 3, `${id} ${JSON.stringify(spans)}`);
      assert.equal(spans[0][0], 0);
      assert.ok(Math.abs(spans[1][0] - 5.5) < 0.6 && Math.abs(spans[2][0] - 9.5) < 0.6, `${id} ${JSON.stringify(spans)}`);
    }
  });

  test('several files of any shape are told of at once, and every picture keeps its shape', async () => {
    const { p } = await project([['yatay', [{ seed: 1 }]], ['dikey', [{ seed: 2 }], { w: 180, h: 320 }]], ['foto.jpg', 'sarki.wav']);
    const r = await shots(p, { names: ['all'] });
    const text = r.lines.join('\n');
    assert.match(text, /^yatay 2\.00s, 1 shot, no sound$/m);
    assert.match(text, /^dikey 2\.00s, 1 shot, no sound$/m);
    assert.match(text, /^foto 800x600, a photo$/m);
    assert.doesNotMatch(text, /sarki/);
    // Numbered through, so that a picture belongs to one row.
    assert.match(text, /^ +1 .*\n(.*\n)+ +2 .*\n(.*\n)+ +3 /m);
    // The film in portrait stands in the middle of its cell, and beside it there is nothing.
    const { cw, ch, cols, bar } = r.layout;
    assert.ok(cw > ch, `${cw}x${ch}`);
    const across = colours(r.file, 8, 1, `crop=${cw}:${ch}:${4 + (1 % cols) * (cw + 4)}:${4 + Math.floor(1 / cols) * (ch + bar + 4) + bar}`).map(([a, b, c]) => a + b + c);
    assert.ok(across[0] < 120 && across[7] < 120 && across[3] > 200 && across[4] > 200, `${across}`);
  });

  test('what is said and heard in a shot stands beside it', async () => {
    const { dir, p } = await project([['konusan', [{ seed: 1, seconds: 3 }, { seed: 2, seconds: 3 }], { sound: "aevalsrc='0.3*sin(2*PI*440*t)*between(t,0.3,2.7)':s=48000:d=6" }]]);
    const heard = (await shots(p, {})).lines;
    assert.equal(heard[0], 'konusan 6.00s, 2 shots');
    assert.match(heard[2], /sound 80% -1\d dB$/);
    assert.match(heard[3], /quiet$/);
    writeFileSync(join(dir, 'konusan.srt'), '1\n00:00:00,300 --> 00:00:02,700\nMerhaba, bugün pazara gidiyoruz ve oradan da eve\n');
    assert.match((await shots(await readProject(dir), {})).lines[2], /"Merhaba, bugün pazara gidiyoruz\.\.\."$/);
  });

  test('a part of a file, and more shots than anybody wants to read at once', async () => {
    const dir = tempDir();
    ff(['-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=10:d=60', '-pix_fmt', 'yuv420p', join(dir, 'kolaj.mp4')]);
    await ingestFile(dir, join(dir, 'kolaj.mp4'));
    // Sixty shots of one second, and two that only flash up.
    const file = join(dir, '.kurgu', 'src', 'kolaj', 'meta.json');
    const meta = JSON.parse(readFileSync(file, 'utf8'));
    writeFileSync(file, JSON.stringify({ ...meta, scenes: [0.1, ...Array.from({ length: 59 }, (_, i) => i + 1), 59.9] }));
    const p = await readProject(dir);
    const all = await shots(p, {});
    assert.equal(all.lines[0], 'kolaj 60.00s, 60 shots, no sound');
    assert.match(all.lines.join('\n'), /^ +\.\.\. 20 more; go on with: kurgu shots kolaj 40\.00-end$/m);
    const part = await shots(p, { names: ['kolaj'], when: '10.5-12.5' });
    assert.equal(part.lines[0], 'kolaj 10.50-12.50, 3 shots, no sound');
    assert.deepEqual(part.lines.slice(2, 5).map((l) => l.trim().split(/ {2,}/)[1]), ['10.50-11.00', '11.00-12.00', '12.00-12.50']);
  });

  test('what cannot be done is said', async () => {
    const dir = tempDir();
    copyFileSync(media('sarki.wav'), join(dir, 'sarki.wav'));
    await ingestFile(dir, join(dir, 'sarki.wav'));
    const p = await readProject(dir);
    await assert.rejects(shots(p, {}), /nothing here has a picture/);
    await assert.rejects(shots(p, { names: ['sarki'] }), /"sarki" has no picture/);
    await assert.rejects(shots(p, { names: ['yok'] }), /no source "yok" \(sources: sarki\)/);
  });
});
