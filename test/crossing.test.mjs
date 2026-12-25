// Transitions that kurgu draws itself, in the preview, in the final and as a single frame.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { edit } from '../src/edit.mjs';
import { UserError } from '../src/errors.mjs';
import { ffmpeg, through } from '../src/ff.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { openProject } from '../src/project.mjs';
import { renderFinal, renderPreview } from '../src/render.mjs';
import { still } from '../src/still.mjs';
import { colours, frameIds, ingestAll, oneScene, seq, tempDir } from './helpers.mjs';

async function project(files, ops) {
  const dir = tempDir(files);
  await ingestAll(dir, files, ingestFile);
  for (const f of files) if (f.endsWith('.mp4')) oneScene(dir, f.slice(0, -4));
  await edit(dir, ops);
  return dir;
}
const left = (dir) => ['.kurgu', '.kurgu/seg', '.kurgu/final'].flatMap((d) => { try { return readdirSync(join(dir, d)); } catch { return []; } }).filter((f) => /\.way\.|\.side|\.tmp|filters/.test(f));

describe('a transition with a formula', { concurrency: 2 }, () => {
  // The number of every frame is painted into it, so one can read which picture is seen where.
  test('each frame gets the two pictures that belong there, in the preview and in the final', async () => {
    const dir = await project(['say.mp4'], "add say 1-2 3-4; transition kesik 't < 0.5 ? a(x, y) : b(x, y)'; fade c2 0.5 kesik");
    const want = [...seq(30, 60), ...seq(90, 120)];
    const r = await renderPreview(openProject(dir));
    assert.deepEqual([r.frames, r.copied, r.encoded], [60, 2, 1]);
    assert.deepEqual(frameIds(r.file, { vf: 'crop=iw:ih/3:0:0' }), want);
    const f = await renderFinal(openProject(dir), { out: join(dir, 'son.mp4') });
    assert.deepEqual(frameIds(f.file, { vf: 'crop=iw:ih/3:0:0' }), want);
    assert.deepEqual(left(dir), []);
    // Another formula under the same name is drawn anew.
    await edit(dir, "transition kesik 't < 0.2 ? a(x, y) : b(x, y)'");
    const s = await renderPreview(openProject(dir));
    assert.deepEqual([s.copied, s.encoded], [2, 1]);
    assert.notDeepEqual(frameIds(s.file, { vf: 'crop=iw:ih/3:0:0' }), want);
  });

  test('one that comes along, with a title over it, looks the same as a single frame', async () => {
    const dir = await project(['foto.jpg', 'sahne.mp4'], "add foto 0-1; add sahne 0-1; fade c2 0.6 whipleft; text 'Yazı' 0-2 size=60 pos=center");
    const r = await renderPreview(openProject(dir));
    const one = await still(openProject(dir), { frame: 30 });
    const film = colours(r.file, 16, 9, "select='eq(n,30)'");
    const cell = (x, y) => { const [w, h] = [one.w / 16, one.h / 9]; const sum = [0, 0, 0]; let n = 0; for (let j = Math.ceil(y * h); j < (y + 1) * h; j++) for (let i = Math.ceil(x * w); i < (x + 1) * w; i++, n++) for (let c = 0; c < 3; c++) sum[c] += one.data[(j * one.w + i) * 4 + c]; return sum.map((v) => v / n); };
    for (const [x, y] of [[0, 0], [8, 2], [15, 8], [4, 6]]) cell(x, y).forEach((v, c) => assert.ok(Math.abs(v - film[y * 16 + x][c]) < 14, `${x},${y}: ${cell(x, y)} ${film[y * 16 + x]}`));
    assert.deepEqual(left(dir), []);
  });

  test('what lies over it has the same colours as before and after', async () => {
    const dir = await project(['duragan.mp4', 'say.mp4'], "add duragan 0-1; add say 0-1; fade c2 0.8 whipleft; text 'HHH' 0-2 size=120 color=#e02020 pos=center");
    const { file } = await renderPreview(openProject(dir));
    // The reddest places of a frame.
    const red = (n) => colours(file, 160, 90, `select='eq(n,${n})'`).sort((a, b) => (b[0] - b[1]) - (a[0] - a[1])).slice(0, 40).reduce((s, c) => s.map((v, k) => v + c[k] / 40), [0, 0, 0]);
    const [before, within, after] = [6, 30, 54].map(red);
    for (const x of [before, after]) x.forEach((v, k) => assert.ok(Math.abs(v - within[k]) < 5, JSON.stringify([before, within, after])));
  });

  test('two ffmpegs, one after the other: what fails is told, and by the right one', async () => {
    const from = ['-f', 'lavfi', '-i', 'color=gray:s=64x36:r=25:d=2', '-pix_fmt', 'gray'];
    const to = ['-f', 'rawvideo', '-pix_fmt', 'gray', '-video_size', '64x36', '-framerate', '25', '-i', '-', '-f', 'null', '-'];
    const set = { size: 64 * 36, what: 'a try', each: (f) => f };
    assert.equal(await through(from, to, set), 50);
    await assert.rejects(through(['-i', 'yok.mp4'], to, set), (e) => e instanceof UserError && /a try failed: .*yok\.mp4/.test(e.message));
    await assert.rejects(through(from, [...to.slice(0, -3), '-c:v', 'yok', '-f', 'null', '-'], set), (e) => e instanceof UserError && /a try failed: .*yok/.test(e.message));
    await assert.rejects(through(from, to, { ...set, each: () => { throw new Error('bozuk'); } }), /bozuk/);
    await ffmpeg(['-version']);
  });
});
