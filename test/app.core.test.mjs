import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { runHere } from '../src/cli.mjs';
import { edit } from '../src/edit.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { readProject } from '../src/project.mjs';
import { renderFinal } from '../src/render.mjs';
import { tempDir } from './helpers.mjs';

// Shares of the work that is done: they only grow, there are some on the way, and the last one is all of it.
function grows(shares) {
  assert.ok(shares.length > 2, `only ${shares.length} steps`);
  assert.ok(shares.every((x, i) => x >= 0 && x <= 1 && (!i || x >= shares[i - 1])), shares.join(' '));
  assert.equal(shares.at(-1), 1);
  assert.ok(shares.some((x) => x > 0 && x < 1), shares.join(' '));
}

describe('what the app needs from the core', () => {
  test('reading in and finishing tell how far they are', async () => {
    const dir = tempDir(['uzun.mp4', 'say.mp4']);
    const read = [];
    await ingestFile(dir, join(dir, 'uzun.mp4'), { progress: (x) => read.push(x) });
    grows(read);
    await ingestFile(dir, join(dir, 'say.mp4'));
    await edit(dir, "add uzun 0-40; add say 0-2; text 'a' 1-2; fade c2 0.5");
    const made = [];
    await renderFinal(await readProject(dir), { encoder: 'x264', progress: (x) => made.push(x) });
    grows(made);
  });

  test('a command can be run without printing, with the lines it would print', async () => {
    const dir = tempDir(['sessiz.mp4']);
    const was = process.cwd();
    try {
      process.chdir(dir);
      const read = await runHere(['ingest', 'sessiz.mp4']);
      assert.equal(read.code, 0);
      assert.match(read.lines[0], /^sessiz {2}3\.00s/);
      const edited = await runHere(['do', 'add sessiz 0-2']);
      assert.deepEqual([edited.code, edited.lines[0]], [0, 'added c1 from sessiz at 0.00']);
      const wrong = await runHere(['do', 'rm c9']);
      assert.deepEqual(wrong, { code: 1, lines: ['error: op 1 "rm c9": no clip "c9" (clips: c1)'] });
      assert.match((await runHere(['nonsense'])).lines[0], /^error: unknown command/);
    } finally { process.chdir(was); }
  });

  test('run for one folder, a command reads nothing in from elsewhere', async () => {
    const [dir, other] = [tempDir(['sessiz.mp4']), tempDir(['foto.jpg'])];
    symlinkSync(other, join(dir, 'bag'), 'junction');
    const was = process.cwd();
    try {
      process.chdir(dir);
      for (const what of [join(other, 'foto.jpg'), 'bag', 'bag/*.jpg', `{${other.replace(/\\/g, '/')},x}/*.jpg`]) {
        const { code, lines } = await runHere(['ingest', what], { within: dir });
        assert.deepEqual([code, /foto\.jpg is not in the folder/.test(lines.join())], [1, true], `${what}: ${lines}`);
      }
      assert.equal((await runHere(['ingest', '*.mp4'], { within: dir })).code, 0);
      assert.deepEqual(Object.keys((await readProject(dir)).sources), ['sessiz']);
    } finally { process.chdir(was); }
  });
});
