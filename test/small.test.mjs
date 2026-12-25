// A final that has to stay under a size, for mail and messengers.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { statSync } from 'node:fs';
import { join } from 'node:path';
import { edit } from '../src/edit.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { openProject } from '../src/project.mjs';
import { renderFinal } from '../src/render.mjs';
import { fitInto } from '../src/small.mjs';
import { frameIds, probeJson, seq, tempDir } from './helpers.mjs';

const MB = 1e6;
const wide = { w: 1920, h: 1080, fps: 30 };

test('the size is shared between picture and sound, and the picture gets smaller before it gets ugly', () => {
  const minute = fitInto({ bytes: 16 * MB, seconds: 60, canvas: wide, sound: true });
  assert.deepEqual([minute.w, minute.h, minute.audio], [1280, 720, 128]);
  // All of it together stays below the size.
  assert.ok((minute.video + minute.audio) * 1000 * 60 / 8 < 16 * MB && (minute.video + minute.audio) * 1000 * 60 / 8 > 15 * MB, `${minute.video}`);
  assert.deepEqual([fitInto({ bytes: 16 * MB, seconds: 15, canvas: wide, sound: true })].map(({ w, h }) => [w, h]), [[1920, 1080]]);
  const tall = fitInto({ bytes: 16 * MB, seconds: 180, canvas: { w: 1080, h: 1920, fps: 30 }, sound: true });
  assert.ok(tall.w < tall.h && tall.w % 2 === 0 && tall.h % 2 === 0 && tall.w <= 540, `${tall.w}x${tall.h}`);
  assert.equal(fitInto({ bytes: 16 * MB, seconds: 60, canvas: wide, sound: false }).audio, 0);
  // A small canvas is never blown up.
  assert.deepEqual([fitInto({ bytes: 16 * MB, seconds: 5, canvas: { w: 640, h: 360, fps: 30 }, sound: true })].map(({ w, h }) => [w, h]), [[640, 360]]);
  assert.throws(() => fitInto({ bytes: 5 * MB, seconds: 1800, canvas: wide, sound: true }), /a video of 30:00 cannot be made that small; it needs at least \d+ MB, or has to get shorter/);
});

describe('small final', { concurrency: 2 }, () => {
  async function project(ops) {
    const dir = tempDir(['zor.mp4']);
    await ingestFile(dir, join(dir, 'zor.mp4'));
    await edit(dir, ops);
    return openProject(dir);
  }

  test('it stays under the size, with every frame and the sound', async () => {
    const p = await project('add zor 0-4');
    const full = await renderFinal(p, { encoder: 'x264', out: join(p.dir, 'tam.mp4') });
    assert.ok(statSync(full.file).size > 0.6 * MB, `${statSync(full.file).size}`);
    assert.equal(full.small, undefined);
    const r = await renderFinal(p, { encoder: 'x264', max: 0.4, out: join(p.dir, 'kucuk.mp4') });
    const { size } = statSync(r.file);
    assert.ok(size <= 0.4 * MB && size > 0.3 * MB, `${size}`);
    const { streams: [v, a], format } = probeJson(r.file, '-show_streams', '-show_format');
    assert.deepEqual([v.codec_name, v.width, v.height, v.color_space, v.color_range, v.pix_fmt], ['h264', r.small.w, r.small.h, 'bt709', 'tv', 'yuv420p']);
    assert.equal(a.codec_name, 'aac');
    assert.ok(Math.abs(Number(format.duration) - 4) < 0.03, format.duration);
    assert.deepEqual(frameIds(r.file, { vf: 'crop=iw:ih/2:0:0' }), seq(0, 120));
    assert.ok(Math.abs(r.level + 14) < 1, `${r.level}`);
  });

  test('what is small enough already stays as it is, and too much to ask is said before the work', async () => {
    const p = await project('add zor 0-1');
    const r = await renderFinal(p, { encoder: 'x264', max: 50 });
    assert.equal(r.small, undefined);
    await assert.rejects(renderFinal(p, { encoder: 'x264', max: 0.001 }), /cannot be made that small; it needs at least/);
  });
});
