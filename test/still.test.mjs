// One frame with changes that are only tried, as the window shows it while a slider is pulled.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { edit } from '../src/edit.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { openProject, undo, withLock } from '../src/project.mjs';
import { renderPreview } from '../src/render.mjs';
import { still } from '../src/still.mjs';
import { shader } from '../src/shade.mjs';
import { grade } from '../src/tone.mjs';
import { ff, ingestAll, media, tempDir } from './helpers.mjs';

// A frame of a file as the page gets one: red, green, blue and how much of it is seen, row by row.
const frameOf = (file, n, { w, h }) => ff(['-i', file, '-map', '0:v:0', '-vf', `select='eq(n,${n})',scale=${w}:${h}:flags=bilinear+accurate_rnd+full_chroma_int:in_color_matrix=bt709:in_range=tv:out_range=pc,format=rgba`, '-frames:v', '1', '-f', 'rawvideo', '-']);
const off = (a, b) => { assert.equal(a.length, b.length); let sum = 0; for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]); return sum / a.length; };
const at = ({ data, w }, x, y) => [...data.subarray((y * w + x) * 4, (y * w + x) * 4 + 3)];
const near = (got, want, by, why) => assert.ok(got.every((v, i) => Math.abs(v - want[i]) <= by), `${why}: ${got}, not ${want.map(Math.round)}`);

async function project(files, ops) {
  const dir = tempDir(files);
  await ingestAll(dir, files, ingestFile);
  await edit(dir, ops);
  return dir;
}

describe('a frame of the timeline', { concurrency: 2 }, () => {
  test('it is the one the preview has when the change is made; nothing is kept of a try', async () => {
    const dir = await project(['sahne.mp4', 'foto.jpg', 'saydam.png'], "canvas 1280x720; add sahne 0-2; add foto 0-2; text 'Bir' 0.2-1.5 size=200");
    const before = readFileSync(join(dir, 'kurgu.json'), 'utf8');
    const TRIES = [
      ['', 10], ['color c1 light=40 warmth=30', 10], ['color c1 look=cinema blue.light=30', 40], ['color c1 blur=30 vignette=60', 20], ['fit c1 turn=90 straighten=5', 20], ['fit c2 zoom=1..2 x=20%', 100],
      ['area c1 25%,50% 20%,30% pixels=50', 12], ['over saydam 0-2 pos=topright size=30', 15], ['fade c2 1', 58], ['fade c2 1 black', 50], ['fade end 1', 110], ['speed c1 2', 20], ["text 'İki' 3-4 pos=top", 100], ['add foto 0-1 before c1', 5],
    ];
    for (const [ops, frame] of TRIES) {
      const got = await still(openProject(dir), { ops, frame });
      assert.equal(readFileSync(join(dir, 'kurgu.json'), 'utf8'), before, ops);
      assert.deepEqual([got.w, got.h, got.data.length, got.two], [960, 540, 960 * 540 * 4, false], ops);
      if (ops) await edit(dir, ops);
      const { file } = await renderPreview(openProject(dir));
      const by = off(got.data, frameOf(file, frame, got));
      assert.ok(by < 1.5, `${ops || 'as it is'}: ${by.toFixed(2)} off`);
      if (ops) await withLock(dir, 'project', () => undo(openProject(dir, { locked: true })));
    }
  });

  test('bare: the picture of one piece without its colours, and what lies over it beside that', async () => {
    const dir = await project(['foto.jpg', 'sahne.mp4'], "canvas 1280x720; add foto 0-2; add sahne 0-1; color c1 light=60 look=film blur=20; text 'Yazı' 0-1 size=300 pos=center color=white; fade c2 0.4; over sahne 0-0.5 at=1.2");
    const p = openProject(dir);
    const plain = [0x30, 0x60, 0xC0];
    const both = await still(p, { frame: 5, bare: 'c1' });
    assert.deepEqual([both.w, both.h, both.two, both.data.length], [960, 540, true, 960 * 1080 * 4]);
    const [own, whole] = [0, 1].map((i) => ({ w: 960, data: both.data.subarray(i * 960 * 540 * 4, (i + 1) * 960 * 540 * 4) }));
    near(at(own, 480, 100), plain, 3, 'without its light');
    near(at(whole, 480, 100), plain, 3, 'the same beside the words');
    assert.ok(off(own.data, whole.data) > 1, 'the words are on the second');
    const one = await still(p, { ops: 'rmtext t1', frame: 5, bare: 'c1' });
    assert.equal(one.two, false, 'nothing lies over it');
    const row = Array.from({ length: 900 }, (_, x) => at(one, x, 300)[0]);
    assert.ok(new Set(row).size > 2, `the grain of its look is there: ${[...new Set(row)]}`);
    const smooth = await still(p, { ops: 'rmtext t1; color c1 look=bw', frame: 5, bare: 'c1' });
    assert.equal(new Set(Array.from({ length: 90 }, (_, x) => at(smooth, 435 + x, 270)[0])).size, 1, 'this look has none');
    // Where the picture is not all its own it cannot be done.
    for (const [id, frame] of [['c1', 57], ['c2', 5], ['c1', 40], ['o1', 5]]) assert.equal(await still(p, { frame, bare: id }), null, `${id} at ${frame}`);
    near(at(await still(p, { frame: 40, bare: 'o1' }), 480, 270), [254, 0, 0], 4, 'a picture that hides the clip is one, too');
  });

  test('whole: all that a clip or a small picture has to show, before anything is cut off', async () => {
    const dir = await project(['sahne.mp4', 'yan.jpg'], 'canvas 1080x1920; add sahne 0-2; fit c1 crop=0%,0%,30%,30% zoom=2 x=1; color c1 light=30; over yan pos=topleft size=20; setover o1 crop=0%,50%,100%,50%; fit c1 turn=90');
    const p = openProject(dir);
    const clip = await still(p, { frame: 40, whole: 'c1' });
    assert.deepEqual([clip.w, clip.h, clip.two], [540, 960, false], 'turned, not cut');
    near(clip.part, [15, 7.5, 15, 15], 0.2, 'what the frame shows of it');
    for (const [x, y] of [[5, 5], [530, 950], [270, 480]]) near(at(clip, x, y), grade({ light: 30 })([0, 0, 1]).map((v) => v * 255), 6, `at ${x},${y}`);
    const small = await still(p, { frame: 40, whole: 'o1' });
    assert.deepEqual([small.w, small.h], [540, 720]);
    near(at(small, 270, 60), [255, 0, 0], 5, 'the part that is cut off');
    near(at(small, 270, 600), [0x30, 0x60, 0xC0], 5, 'the part that is left');
    assert.deepEqual(small.part, [0, 50, 100, 50]);
    // All of a picture that leaves bars, and the middle of one that is too wide.
    near((await still(p, { ops: 'fit c1 contain turn=0 crop=0', whole: 'c1' })).part, [0, 0, 100, 100], 0.01, 'all of it');
    near((await still(p, { ops: 'fit c1 cover turn=0 crop=0', whole: 'c1' })).part, [34.2, 0, 31.6, 100], 0.1, 'its middle');
    // Where the frame moves over the picture there is no one part.
    near((await still(p, { ops: 'fit c1 cover zoom=1..2 crop=10%,10%,50%,50%', whole: 'c1' })).part, [10, 10, 50, 50], 0.01, 'what is not cut off');
  });

  test('what cannot be is an error', async () => {
    const dir = await project(['foto.jpg'], 'add foto 0-1');
    const p = openProject(dir);
    await assert.rejects(still(p, { ops: 'color c9 light=5', frame: 0 }), /c9/);
    await assert.rejects(still(p, { ops: 'rm c1', frame: 0 }), /timeline is empty/);
    await assert.rejects(still(p, { frame: 0, whole: 'c7' }), /no clip "c7"/);
    const last = await still(p, { frame: 1e6 });
    assert.equal(last.w, 960, 'behind the end it is the last one');
  });
});

describe('a photo that is looked at', () => {
  test('as edited, bare, and whole', async () => {
    const dir = await project(['yan.jpg'], 'canvas 1920x1080; photo yan crop=0%,50%,100%,50% frame=10:white warmth=40');
    const p = openProject(dir);
    const blue = [0x30, 0x60, 0xC0];
    const lit = (tone) => grade(tone)(blue.map((v) => v / 255)).map((v) => v * 255);
    // 600x400 of it are left, with 40 on every side.
    const seen = await still(p, { photo: 'yan' });
    assert.deepEqual([seen.w, seen.h], [766, 540]);
    near(at(seen, 382, 270), lit({ warmth: 40 }), 3, 'as it is edited');
    near(at(seen, 10, 10), [255, 255, 255], 1, 'its frame');
    near(at(await still(p, { photo: 'yan', ops: 'photo yan warmth=0 light=50' }), 382, 270), lit({ light: 50 }), 3, 'with a change that is tried');
    const bare = await still(p, { photo: 'yan', bare: true });
    near(at(bare, 382, 270), blue, 3, 'without its colours');
    near(at(bare, 10, 10), [255, 255, 255], 1, 'with its frame');
    const { x, y, w, h } = bare.own;
    assert.ok(x > 40 && x < 60 && y > 40 && y < 60 && x * 2 + w === 766 && y * 2 + h === 540, `the picture inside the frame: ${JSON.stringify(bare.own)}`);
    const whole = await still(p, { photo: 'yan', whole: true });
    assert.deepEqual([whole.w, whole.h, whole.part], [540, 720, [0, 50, 100, 50]]);
    near(at(whole, 270, 60), grade({ warmth: 40 })([1, 0, 0]).map((v) => v * 255), 4, 'with what is cut off, and its colours');
    assert.equal(openProject(dir).version, 1);
  });
});

describe('colours on the page', () => {
  test('the page puts the same colours on the bare picture as ffmpeg does', async () => {
    const dir = tempDir();
    // All colours, softly from one to the next.
    ff(['-f', 'lavfi', '-i', "color=black:s=960x540:r=30:d=0.5,format=gbrp,geq=r='255*X/W':g='255*Y/H':b='127+127*sin(X/90+Y/70)'", '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '2', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', join(dir, 'renkler.mp4')]);
    await ingestFile(dir, join(dir, 'renkler.mp4'));
    await edit(dir, 'canvas 960x540; add renkler');
    const p = openProject(dir);
    const { data } = await still(p, { frame: 3, bare: 'c1' });
    const to = new Uint8ClampedArray(data.length);
    for (const [ops, tone] of [
      ['light=30 contrast=20 shadows=-20 warmth=30', { light: 30, contrast: 20, shadows: -20, warmth: 30 }], ['saturation=-100', { saturation: -100 }], ['look=cinema', { look: 'cinema' }],
      ['blue.hue=60 orange.light=-40 curve=25:15,75:85 light=-10', { 'blue.hue': 60, 'orange.light': -40, curve: '25:15,75:85', light: -10 }], ['vibrance=70 highlights=-60 blacks=40', { vibrance: 70, highlights: -60, blacks: 40 }],
    ]) {
      const { data: want } = await still(p, { ops: `color c1 ${ops}; color c1 vignette=0 grain=0`, frame: 3 });
      for (const steps of [17, 33]) {
        shader(tone, steps)(data, to);
        const by = off(to, want);
        assert.ok(by < 2.5, `${ops}: ${by.toFixed(2)} off`);
        assert.equal(to[3], 255);
      }
    }
    shader({})(data, to);
    assert.deepEqual(Buffer.from(to.buffer), data, 'no settings change nothing');
  });

  test('only the part they belong to, and nothing of what lies over the picture', () => {
    const [w, h] = [6, 4];
    const from = Uint8ClampedArray.from({ length: w * h * 4 }, (_, i) => (i % 4 === 3 ? 255 : 90 + (i % 4) * 20));
    const lit = grade({ light: 50 })([90, 110, 130].map((v) => v / 255)).map((v) => Math.round(v * 255));
    const to = new Uint8ClampedArray(from.length);
    const pixel = (x, y) => [...to.subarray((y * w + x) * 4, (y * w + x) * 4 + 4)];
    shader({ light: 50 }, 33)(from, to, { own: { x: 1, y: 1, w: 4, h: 2 }, across: w });
    near(pixel(1, 1), [...lit, 255], 1, 'inside');
    near(pixel(4, 2), [...lit, 255], 1, 'its last corner');
    for (const [x, y] of [[0, 0], [0, 1], [5, 2], [3, 3]]) assert.deepEqual(pixel(x, y), [90, 110, 130, 255], `${x},${y}`);
    const over = from.slice();
    over.set([255, 255, 255, 255], (1 * w + 2) * 4);
    shader({ light: 50 }, 33)(from, to, { over });
    assert.deepEqual(pixel(2, 1), [255, 255, 255, 255]);
    near(pixel(3, 1), [...lit, 255], 1, 'beside it');
  });
});
