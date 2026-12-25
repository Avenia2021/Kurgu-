// Lines that a wide lens bent, and pictures taken at a slant: made straight before anything else is done with them.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { edit } from '../src/edit.mjs';
import { mirrored, reshape, shapedPlace, shapedSize, turned, unshapedPlace } from '../src/geometry.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { savePhotos } from '../src/save.mjs';
import { openProject } from '../src/project.mjs';
import { ff, tempDir } from './helpers.mjs';

const near = (a, b, by, why) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) <= by, `${why}: ${a.map((x) => x.toFixed(4))} instead of ${b.map((x) => x.toFixed(4))}`));
const SIZE = { w: 1920, h: 1080 };
const ALL = [{ lens: 60 }, { lens: -50 }, { upright: '8,0' }, { upright: '-6,10' }, { upright: '10,20,80,5,95,90,4,97' }, { turn: 90, lens: 30, upright: '5,3', straighten: 3, crop: '10%,5%,80%,80%' }];

describe('places in it', () => {
  test('where something goes, there it comes from', () => {
    for (const shape of ALL) for (const at of [[0.5, 0.5], [0.3, 0.6], [0.7, 0.35]]) {
      const there = shapedPlace(SIZE, shape, [...at, 0.1, 0.1]);
      near(unshapedPlace(SIZE, shape, there), [...at, 0.1, 0.1], 0.004, JSON.stringify(shape));
    }
  });
  test('a square is still about as large as what was in it', () => {
    const [, , w, h] = shapedPlace(SIZE, { upright: '30,0' }, [0.5, 0.1, 0.1, 0.1]);
    assert.ok(w > 0.115, `what was far away comes nearer: ${w} ${h}`);
  });
  test('turned and mirrored as it is seen', () => {
    const cw = ([x, y, w, h]) => [1 - y, x, h, w];
    for (const shape of ALL) {
      const place = [0.45, 0.55, 0.05, 0.08];
      const seen = shapedPlace(SIZE, shape, place);
      const why = JSON.stringify(shape);
      near(shapedPlace(SIZE, turned(shape, 90), place), cw(seen), 0.004, `${why} by 90`);
      near(shapedPlace(SIZE, turned(shape, 180), place), cw(cw(seen)), 0.004, `${why} by 180`);
      const [x, y, w, h] = seen;
      near(shapedPlace(SIZE, mirrored(shape, 'h'), place), [1 - x, y, w, h], 0.004, `${why} left and right`);
      near(shapedPlace(SIZE, mirrored(shape, 'v'), place), [x, 1 - y, w, h], 0.004, `${why} top and bottom`);
    }
  });
  test('nothing beyond the edges is seen, in any form', () => {
    for (const [w, h] of [[1920, 1080], [1080, 1920], [1000, 1000], [4000, 900]]) for (const lens of [-100, -30, 25, 100]) {
      for (const at of [[0, 0], [1, 1], [0.5, 0], [0, 0.5], [0.2, 1]]) {
        const [x, y] = unshapedPlace({ w, h }, { lens }, [...at, 0, 0]);
        assert.ok(x > -0.002 && x < 1.002 && y > -0.002 && y < 1.002, `${w}x${h} lens ${lens}, corner ${at}: ${x} ${y}`);
      }
      const { w: sw, h: sh } = shapedSize({ w, h }, { lens });
      assert.ok(sw % 2 === 0 && sh % 2 === 0 && Math.abs(sw / sh / (w / h) - 1) < 0.01, `${sw}x${sh}`);
    }
    assert.match(reshape({ sw: 1920, sh: 1080 }, { lens: 40 }).filter, /lenscorrection/);
  });
});

// Dots on a grey ground, and where they are afterwards.
function spots(file, w, h) {
  const seen = [];
  const px = ff(['-i', file, '-vf', 'format=gray', '-f', 'rawvideo', '-']);
  const done = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) if (px[i] > 180 && !done[i]) {
    const heap = [i]; done[i] = 1; let [n, X, Y] = [0, 0, 0];
    while (heap.length) { const j = heap.pop(); const [x, y] = [j % w, Math.floor(j / w)]; n++; X += x; Y += y; for (const k of [j - 1, j + 1, j - w, j + w]) if (k >= 0 && k < w * h && px[k] > 180 && !done[k]) { done[k] = 1; heap.push(k); } }
    if (n > 12) seen.push([(X / n + 0.5) / w, (Y / n + 0.5) / h]);
  }
  return seen;
}

test('in the file things lie where the arithmetic says', { timeout: 120000 }, async () => {
  const dir = tempDir();
  const at = [[0.25, 0.25], [0.5, 0.3], [0.75, 0.25], [0.3, 0.7], [0.7, 0.72]];
  await ff(['-f', 'lavfi', '-i', `color=c=0x303030:s=800x500,format=rgb24,${at.map(([x, y]) => `drawbox=x=${x * 800 - 5}:y=${y * 500 - 5}:w=10:h=10:c=white:t=fill`).join(',')}`, '-frames:v', '1', join(dir, 'grid.png')]);
  await ingestFile(dir, join(dir, 'grid.png'));
  for (const [said, shape] of [['lens=80', { lens: 80 }], ['lens=-60', { lens: -60 }], ['upright=14,-6', { upright: '14,-6' }], ['upright=10%,8%,88%,12%,95%,93%,6%,88%', { upright: '10,8,88,12,95,93,6,88' }]]) {
    await edit(dir, `photo grid off; photo grid ${said}`);
    const { saved: [{ w, h, file }] } = await savePhotos(openProject(dir), ['grid'], { force: true });
    const found = spots(file, w, h);
    assert.equal(found.length, at.length, said);
    for (const [x, y] of at) {
      const [u, v] = shapedPlace({ w: 800, h: 500 }, shape, [x, y, 0, 0]);
      const best = Math.min(...found.map(([a, b]) => Math.hypot(a - u, b - v)));
      assert.ok(best < 0.005, `${said}: ${x},${y} should be at ${u.toFixed(3)},${v.toFixed(3)}; found ${JSON.stringify(found.map((q) => q.map((n) => Number(n.toFixed(3)))))}`);
    }
  }
});

test('what cannot be is said', async () => {
  const dir = tempDir();
  await ff(['-f', 'lavfi', '-i', 'color=c=gray:s=320x240', '-frames:v', '1', join(dir, 'a.png')]);
  await ingestFile(dir, join(dir, 'a.png'));
  await assert.rejects(edit(dir, 'photo a upright=90'), /upright/);
  await assert.rejects(edit(dir, 'photo a upright=10%,10%,5%,90%,90%,5%,90%,90%'), /corners/);
  await assert.rejects(edit(dir, 'photo a lens=200'), /lens/);
});
