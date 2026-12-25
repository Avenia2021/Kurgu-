// The best a film has been comes back whole: its timeline, its drawings, and the code of them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { drawings, make, write } from '../src/drawing.mjs';
import { edit } from '../src/edit.mjs';
import { findBrowser } from '../src/closed.mjs';
import { readProject } from '../src/project.mjs';
import { backToBest, bestOf, forgetBest, keepBest } from '../src/rewind.mjs';
import { readIn } from './house.mjs';
import { tempDir } from './helpers.mjs';

const code = (colour, seconds) => `export const film = { seconds: ${seconds}, size: [64, 64] };\nexport function draw(x, t, k) { x.fillStyle = "${colour}"; x.fillRect(0, 0, k.w, k.h); }`;
test('a drawing that was made anew and a timeline that was spoiled are what they were', { skip: !findBrowser() && 'no browser' }, async () => {
  const dir = tempDir(['say.mp4']);
  await readIn('say.mp4')(dir);
  await write(dir, 'top', code('red', 1));
  await make(dir, 'top');
  await edit(dir, 'add top 0-1; add say 0-2');
  assert.equal(await backToBest(dir), false);
  const film = join(dir, 'cizim', 'top.mp4');
  const was = readFileSync(film);
  await keepBest(dir, { word: 'ilk' });
  await write(dir, 'top', code('blue', 0.5));
  await make(dir, 'top');
  await edit(dir, 'rm c1 c2; add top 0-0.5');
  assert.notDeepEqual(readFileSync(film), was);

  assert.equal(await backToBest(dir), true);
  assert.deepEqual(readFileSync(film), was);
  assert.match(readFileSync(join(dir, 'cizim', 'top.js'), 'utf8'), /red/);
  const p = await readProject(dir);
  assert.deepEqual([p.state.clips.map((c) => c.src), Math.round(p.sources.top.dur * 10)], [['top', 'say'], 10]);
  assert.deepEqual(drawings(p).map((d) => d.state), ['made']); // it need not be drawn once more
  assert.equal((await bestOf(dir)).word, 'ilk');
  await forgetBest(dir);
  assert.equal(await bestOf(dir), null);
});
