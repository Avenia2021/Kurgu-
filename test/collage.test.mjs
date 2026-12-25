// Several photos in one picture.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { basename, join } from 'node:path';
import { saveCollage } from '../src/collage.mjs';
import { edit } from '../src/edit.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { readProject } from '../src/project.mjs';
import { colours, ff, tempDir } from './helpers.mjs';

// Photos of one colour each, so that it can be told which one lies where.
const PHOTOS = { kirmizi: ['red', '600x400'], yesil: ['lime', '400x600'], mavi: ['blue', '600x400'], beyaz: ['white', '500x500'] };
async function begun(names = Object.keys(PHOTOS)) {
  const dir = tempDir();
  for (const n of names) {
    const [c, s] = PHOTOS[n];
    ff(['-f', 'lavfi', '-i', `color=c=${c}:s=${s}`, '-frames:v', '1', join(dir, `${n}.png`)]);
    await ingestFile(dir, join(dir, `${n}.png`));
  }
  return dir;
}
const isA = ([r, g, b], [x, y, z]) => Math.abs(r - x) < 25 && Math.abs(g - y) < 25 && Math.abs(b - z) < 25;

describe('a collage', () => {
  test('holds every photo in its order, in the size that is asked for, with a gap of a colour', async () => {
    const dir = await begun();
    const { file, w, h, cells, seen, lines } = await saveCollage(await readProject(dir), ['all'], { size: '4:5', gap: 2, color: 'yellow' });
    assert.deepEqual([basename(file), w, h, cells.length], ['kolaj.jpg', 1080, 1350, 4]);
    assert.ok(existsSync(file) && existsSync(seen));
    assert.match(lines[0], /kolaj\.jpg$/);
    const px = colours(file, 108, 135);
    const at = (x, y) => px[Math.floor(y / 10) * 108 + Math.floor(x / 10)];
    const want = [[255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 255]];
    cells.forEach((c, i) => assert.ok(isA(at(c.x + c.w / 2, c.y + c.h / 2), want[i]), `${i}: ${at(c.x + c.w / 2, c.y + c.h / 2)}`));
    assert.ok(isA(at(8, 8), [255, 255, 0]), `${at(8, 8)}`);
  });

  test('takes the photos as they were edited, and only those that are named', async () => {
    const dir = await begun(['kirmizi', 'mavi', 'beyaz']);
    await edit(dir, 'photo kirmizi grey=red:100').catch(() => null);
    await edit(dir, 'photo mavi saturation=-100');
    const { file, cells } = await saveCollage(await readProject(dir), ['mavi', 'beyaz'], { size: '600x400', gap: 0, out: join(dir, 'iki.png') });
    assert.equal(basename(file), 'iki.png');
    assert.equal(cells.length, 2);
    const [r, g, b] = colours(file, 60, 40)[20 * 60 + 5];
    assert.ok(Math.abs(r - g) < 12 && Math.abs(g - b) < 12, `${[r, g, b]}`);
  });

  test('says what is wrong, and never writes over a file of the user', async () => {
    const dir = await begun(['kirmizi', 'mavi']);
    const p = await readProject(dir);
    await assert.rejects(saveCollage(p, ['kirmizi']), /at least two photos/);
    await assert.rejects(saveCollage(p, ['kirmizi', 'nerede']), /no photo "nerede"/);
    await assert.rejects(saveCollage(p, ['all'], { size: 'genis' }), /--size/);
    await assert.rejects(saveCollage(p, ['all'], { color: 'blurple' }), /color/);
    await assert.rejects(saveCollage(p, ['all'], { out: join(dir, 'mavi.png') }), /source file of "mavi"/);
    // The same photo twice is meant so; its own file it writes anew.
    const first = await saveCollage(p, ['kirmizi', 'mavi', 'kirmizi'], {});
    const again = await saveCollage(await readProject(dir), ['kirmizi', 'mavi'], {});
    assert.equal(first.cells.length, 3);
    assert.equal(first.file, again.file);
  });
});
