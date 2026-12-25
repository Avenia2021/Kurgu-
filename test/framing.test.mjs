import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { check } from '../src/check.mjs';
import { edit } from '../src/edit.mjs';
import { shown } from '../src/framing.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { tempDir } from './helpers.mjs';

test('how much of a picture a frame shows', () => {
  const [wide, tall] = [{ w: 1920, h: 1080 }, { w: 1080, h: 1920 }];
  const part = (...a) => { const { side, part: n } = shown(...a); return [side, Math.round(n * 100)]; };
  assert.deepEqual(part(wide, tall, 'cover'), ['width', 32]);
  assert.deepEqual(part(tall, wide, 'cover'), ['height', 32]);
  assert.deepEqual(part({ w: 800, h: 600 }, wide, 'cover'), ['height', 75]);
  assert.equal(shown(tall, wide, 'contain').part, 1);
  assert.equal(shown(wide, wide, 'cover').part, 1);
});

test('clips that lose much of their picture are named once, until the frame is placed', async () => {
  const dir = tempDir(['say.mp4', 'dik.mp4', 'foto.jpg']);
  for (const f of ['say.mp4', 'dik.mp4', 'foto.jpg']) await ingestFile(dir, join(dir, f));
  const notes = (lines) => lines.filter((l) => /^note: .* of (its|their) (width|height)/.test(l));

  const first = await edit(dir, 'add say 0-1; add dik 0-1; add foto 0-2');
  assert.deepEqual(notes(first.lines), [
    'note: c2 shows 32% of its height, the middle; look if that is the right part, else e.g. fit c2 cover y=30% (30% down the picture) or, to show all of it, fit c2 blur',
    'note: c3 shows 75% of its height, the middle; look if that is the right part, else e.g. fit c3 cover y=30% (30% down the picture) or, to show all of it, fit c3 blur',
  ]);
  assert.deepEqual(notes((await check(first.p)).lines), notes(first.lines));
  assert.deepEqual(notes((await edit(dir, 'vol c1 -3')).lines), [], 'said once');

  const placed = await edit(dir, 'fit c2 cover y=30%; fit c3 blur');
  assert.deepEqual(notes([...placed.lines, ...(await check(placed.p)).lines]), []);

  const turned = await edit(dir, 'add say 1-2 2-3 3-4; canvas 9:16');
  assert.deepEqual(notes(turned.lines), ['note: c1 c4..c6 show 32% of their width, the middle; look if that is the right part, else e.g. fit c1 cover x=30% (30% across the picture) or, to show all of it, fit c1 blur']);
});
