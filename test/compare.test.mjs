import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { compare } from '../src/compare.mjs';
import { edit } from '../src/edit.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { openProject, readProject, undo, withLock } from '../src/project.mjs';
import { colours, frameIds, ingestAll, tempDir } from './helpers.mjs';

async function project(files, ...steps) {
  const dir = tempDir(files);
  await ingestAll(dir, files, ingestFile);
  for (const ops of steps) await edit(dir, ops);
  return { dir, p: await readProject(dir) };
}
const compared = async (dir, options) => compare(await readProject(dir), options);
// What is seen in the cell in this column and row of a sheet, as the filter that cuts it out.
const cell = ({ cw, ch, bar }, col, row) => `crop=${cw}:${ch}:${4 + col * (cw + 4)}:${4 + bar + row * (ch + bar + 4)}`;

describe('compare', { concurrency: 2 }, () => {
  test('tells what a step changed, thing by thing, and shows what looks different', async () => {
    const { dir } = await project(['say.mp4', 'duragan.mp4'],
      'add say 0-2; add duragan 0-1.5; add say 4.5-6; text "Merhaba" 0.5-1.5',
      'color c2 light=40 contrast=10; trim c1 out=1.5; rm c3; settext t1 text="Selam"');
    const r = await compared(dir);
    assert.equal(r.lines[0], 'v1 -> v2 | 5.00s -> 3.00s | 3 -> 2 clips');
    assert.equal(r.lines[1], 'v2 did: color c2 light=40 contrast=10; trim c1 out=1.5; rm c3; settext t1 text="Selam"');
    assert.deepEqual(r.lines.slice(2, 6), [
      'c1  out 2.00 -> 1.50',
      'c2  +light=40 +contrast=10',
      'c3  gone: say 4.50-6.00',
      't1  "Merhaba" -> "Selam"',
    ]);
    assert.equal(r.lines[6], r.file);
    assert.match(r.lines[7], /^\d+x\d+ ~\d+ tokens \| above v1, below v2: c2 t1 c3$/);
    // Above as it was and below as it is, the same moment of the clip. What is gone is missing below.
    const light = (col, row) => colours(r.file, 1, 1, cell(r.layout, col, row))[0].reduce((a, b) => a + b);
    assert.ok(light(0, 1) > light(0, 0) + 60, `${light(0, 0)} ${light(0, 1)}`);
    const frame = (col, row) => frameIds(r.file, { vf: `${cell(r.layout, col, row)},crop=iw:ih/2:0:0` })[0];
    assert.deepEqual([frame(1, 0), frame(1, 1), frame(2, 0)], [30, 30, 157]);
    assert.ok(light(2, 1) < 120, `${light(2, 1)}`);
  });

  test('any two versions, in either order, also ones that were taken back', async () => {
    const { dir } = await project(['say.mp4'], 'add say 0-2', 'speed c1 2', 'mute c1', 'canvas 9:16');
    assert.equal((await compared(dir, { from: '1', to: 'v3' })).lines[0], 'v1 -> v3 | 2.00s -> 1.00s | 1 clip');
    const [head, did2, did3, line] = (await compared(dir, { from: 1, to: 3 })).lines;
    assert.deepEqual([did2, did3, line], ['v2 did: speed c1 2', 'v3 did: mute c1', 'c1  +speed=2 +mute']);
    assert.match(head, /^v1 -> v3/);
    // One number: that version and the way it is now.
    const now = (await compared(dir, { from: 3 })).lines;
    assert.equal(now[0], 'v3 -> v4 | 1.00s | 1 clip | 640x360 -> 1080x1920');
    // The other way round it is what is lost by going back.
    const back = (await compared(dir, { from: 3, to: 1 })).lines;
    assert.equal(back[0], 'v3 -> v1 | 1.00s -> 2.00s | 1 clip');
    assert.ok(back.includes('c1  -speed=2 -mute'), back.join('\n'));
    assert.ok(!back.some((l) => /did:/.test(l)), back.join('\n'));
    await withLock(dir, 'edit', async () => undo(await openProject(dir, { locked: true }), 2));
    assert.match((await compared(dir)).lines[0], /^v1 -> v2 /);
    assert.match((await compared(dir, { from: 4 })).lines[0], /^v4 -> v2 /);
  });

  test('what only moved along is said in one line, and what many clips have in common, too', async () => {
    const { dir } = await project(['say.mp4', 'muzik.mp3'],
      'add say 0-1 1-2 2-3 3-4 4-5; text "bir" 2.5-3; text "iki" 3.5-4; music muzik at=2',
      'rm c1', 'color all look=film', 'move c5 start');
    assert.deepEqual((await compared(dir, { from: 1, to: 2 })).lines.slice(2, 4), ['c1  gone: say 0.00-1.00', 't1 t2 m1  1.00s earlier']);
    assert.deepEqual((await compared(dir, { from: 2, to: 3 })).lines.slice(2, 3), ['c2 c3 c4 c5  +look=film']);
    assert.deepEqual((await compared(dir, { from: 3, to: 4 })).lines.slice(2, 3), ['c5  moved: 3.00 -> 0.00']);
  });

  test('another frame rate changes the numbers of the frames, but not the times', async () => {
    const { dir } = await project(['say.mp4', 'dikine.mp4', 'muzik.mp3'], 'add say 0-4; over dikine 1-2 at=0.5; music muzik 0-4 at=1', 'canvas fps=60');
    const { lines } = await compared(dir);
    assert.match(lines[0], /640x360@30 -> 640x360@60/);
    assert.deepEqual(lines.filter((l) => /^[com]\d/.test(l) || /nothing is different/.test(l)), [], lines.join('\n'));
  });

  test('places, pictures, music, captions, photos and the ends', async () => {
    const { dir } = await project(['say.mp4', 'foto.jpg', 'muzik.mp3'],
      'add say 0-3; area c1 50%,50% 20%,20% blur=50; over foto 0-1 at=1 pos=topleft size=30; music muzik vol=-10',
      'area c1 off; setover o1 size=60; setmusic m1 vol=-20 fade=1; photo foto light=30; fade start 0.5; fade end 1 white');
    const { lines, file, layout } = await compared(dir);
    assert.deepEqual(lines.slice(2, lines.indexOf(file)), [
      'c1  -area oval 50%,50% 20%,20% blur=50',
      'o1  size=30% -> 60%',
      'm1  vol=-10 -> -20 +fade=1',
      'photo foto  +light=30',
      'fade start  new: 0.50',
      'fade end  new: 1.00 to white',
    ]);
    assert.equal(layout.cols * layout.rows, 6);
    assert.match(lines.at(-1), /above v1, below v2: c1 o1 foto$/);
  });

  test('a transition of one\'s own that was written anew', async () => {
    const { dir } = await project(['say.mp4', 'sahne.mp4'],
      "add say 0-2; add sahne 0-2; add say 3-4; transition perde 'x < t ? b(x, y) : a(x, y)'; fade c2 0.4 perde; fade c3 0.4",
      "transition perde 'y < t ? b(x, y) : a(x, y)'");
    const r = await compared(dir);
    assert.equal(r.lines[2], 'c2  perde is drawn in another way');
    assert.match(r.lines.at(-1), /left v1, right v2: c2$/);
    // The middle of the transition: from the left before, from above now.
    const at = (col, x, y) => colours(r.file, 1, 1, `${cell(r.layout, col, 0)},crop=iw/8:ih/8:iw*${x}:ih*${y}`)[0];
    const far = (a, b) => a.reduce((n, v, k) => n + Math.abs(v - b[k]), 0);
    assert.ok(far(at(0, 0.1, 0.8), at(1, 0.1, 0.8)) > 30, 'lower left');
  });

  test('a photo that lies on no clip is shown by itself', async () => {
    const { dir } = await project(['say.mp4', 'foto.jpg'], 'add say 0-1', 'photo foto light=60');
    const r = await compared(dir);
    assert.deepEqual(r.lines.slice(2, 3), ['photo foto  +light=60']);
    assert.match(r.lines.at(-1), /left v1, right v2: foto$/);
    const light = (col) => colours(r.file, 1, 1, cell(r.layout, col, 0))[0].reduce((a, b) => a + b);
    assert.ok(light(1) > light(0) + 60, `${light(0)} ${light(1)}`);
  });

  test('what looks the same is not drawn, and what cannot be drawn any more is said', async () => {
    const { dir } = await project(['say.mp4', 'sessiz.mp4'], 'add say 0-2', 'mute c1; trim c1 out=1.5', 'add sessiz 0-1', 'rm c2');
    const quiet = await compared(dir, { from: 1, to: 2 });
    assert.equal(quiet.file, undefined);
    assert.deepEqual(quiet.lines.slice(2), ['c1  out 2.00 -> 1.50, +mute', 'no picture: nothing looks different; for the edges of clips: kurgu check']);
    // The working copy of a file that is gone can be made no more.
    rmSync(join(dir, 'sessiz.mp4'));
    rmSync(join(dir, '.kurgu', 'src', 'sessiz'), { recursive: true });
    const gone = await compared(dir, { from: 3, to: 4 });
    assert.equal(gone.lines[2], 'c2  gone: sessiz 0.00-1.00');
    assert.match(gone.lines[3], /^no picture: .*sessiz/);
  });

  test('what cannot be compared', async () => {
    const { dir } = await project(['say.mp4']);
    await assert.rejects(compared(dir), /nothing has been edited yet/);
    await edit(dir, 'add say 0-1');
    assert.deepEqual((await compared(dir)).lines.slice(0, 3), ['v0 -> v1 | 0.00s -> 1.00s | 0 -> 1 clip', 'v1 did: add say 0-1', 'c1  new: say 0.00-1.00']);
    await assert.rejects(compared(dir, { from: 7 }), /there is no v7; the versions are v0 to v1, see: kurgu log/);
    await assert.rejects(compared(dir, { from: 'dun' }), /"dun" is no version; e\.g\. kurgu compare 0 1/);
    await assert.rejects(compared(dir, { from: 1 }), /v1 is how it is now; compare it with an earlier one: kurgu compare 0/);
    await assert.rejects(compared(dir, { from: 0, to: 0 }), /v0 and v0 are the same version/);
  });

  test('of many changed places the most telling are drawn', async () => {
    const adds = Array.from({ length: 20 }, (_, i) => `add say ${(i * 0.25).toFixed(2)}-${(i * 0.25 + 0.2).toFixed(2)}`).join('; ');
    const { dir } = await project(['say.mp4'], adds, 'color all saturation=-100; text "x" 1-2');
    const r = await compared(dir);
    assert.deepEqual(r.lines.slice(2, 4), ['c1..c20  +saturation=-100', 't1  new: "x" 1.00-2.00 bottom']);
    assert.match(r.lines.at(-1), / \| above v1, below v2: (c\d+ ){7}t1; 8 of the 21 places$/);
    assert.equal(r.layout.cols * r.layout.rows, 16);
    assert.ok(r.w <= 1568 && existsSync(r.file));
  });
});
