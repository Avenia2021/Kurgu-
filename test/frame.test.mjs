// One picture of the finished video at full size, and which moments would make a good one.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { edit } from '../src/edit.mjs';
import { coverMoments, saveFrame } from '../src/frame.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { readProject } from '../src/project.mjs';
import { renderFinal } from '../src/render.mjs';
import { film } from './camera.mjs';
import { colours, ff, frameIds, probeJson, tempDir } from './helpers.mjs';

const lower = 'crop=iw:ih/4:0:0'; // the bars alone, without a title
const near = (a, b, d, what) => assert.ok(a.every((v, i) => v.every((x, k) => Math.abs(x - b[i][k]) <= d)), `${what}: ${JSON.stringify(a)} ${JSON.stringify(b)}`);

describe('frame', { concurrency: 2 }, () => {
  test('the frame that was asked for, at full size and with what is drawn on it, as in the finished video', async () => {
    const dir = tempDir(['say.mp4', 'dikine.mp4', 'foto.jpg']);
    for (const f of ['say.mp4', 'dikine.mp4', 'foto.jpg']) await ingestFile(dir, join(dir, f));
    await edit(dir, "add say 0-2; add foto 0-2; add dikine 1-3; fade c3 0.6; text 'KAPAK' 0-6 color=red size=60 pos=bottom; over foto 0.5-1.5 pos=bottomright size=20%; color c1 contrast=20; canvas 1280x720");
    const p = await readProject(dir);
    const full = await renderFinal(p, { encoder: 'x264', out: join(dir, 'tam.mp4') });
    for (const [at, id] of [['1', 30], ['4.5', undefined], ['3.9', undefined], ['119f', undefined]]) {
      const r = await saveFrame(p, at, { out: join(dir, `kare-${at}.png`) });
      const { streams: [v] } = probeJson(r.file, '-show_streams');
      assert.deepEqual([v.codec_name, v.width, v.height], ['png', 1280, 720]);
      if (id !== undefined) assert.deepEqual(frameIds(r.file, { vf: lower }), [id]);
      const f = at.endsWith('f') ? parseInt(at, 10) : Math.round(at * 30);
      near(colours(r.file, 16, 9), colours(full.file, 16, 9, `select=eq(n\\,${f})`), 6, at);
    }
  });

  test('it goes into the folder of finished films as a jpg with the time in its name, and never over what is not its own', async () => {
    const dir = tempDir(['say.mp4']);
    await ingestFile(dir, join(dir, 'say.mp4'));
    await edit(dir, 'add say 0-3');
    const p = await readProject(dir);
    const r = await saveFrame(p, '1.5');
    assert.equal(basename(dirname(r.file)), 'Bitenler');
    assert.match(basename(r.file), /_1\.50\.jpg$/);
    assert.equal(probeJson(r.file, '-show_streams').streams[0].codec_name, 'mjpeg');
    assert.deepEqual(frameIds(r.file), [45]);
    // Its small picture for who cannot open files lies where all pictures for looking at do.
    assert.match(r.lines.join('\n'), /1\.50 of the timeline.*\n.*look/s);
    assert.ok(existsSync(r.lines.at(-1)));
    assert.equal((await saveFrame(p, '1.5')).file, r.file);
    writeFileSync(join(dir, 'benim.jpg'), 'x');
    await assert.rejects(saveFrame(p, '1.5', { out: join(dir, 'benim.jpg') }), /was not made by kurgu/);
    await assert.rejects(saveFrame(p, '1.5', { out: join(dir, 'x.gif') }), /--out must end in \.jpg or \.png/);
    await assert.rejects(saveFrame(p, '9'), /3\.00s long; 9\.00 is past its end/);
    await assert.rejects(saveFrame(p, '1-2'), /one moment, e\.g\. kurgu frame 1\.00/);
    await edit(dir, 'clear');
    await assert.rejects(saveFrame(await readProject(dir), '1'), /the timeline is empty/);
  });

  test('best shows the sharp and calm moments, apart from each other, and saves none of them', async () => {
    const dir = tempDir();
    film(join(dir, 'gezi.mp4'), [{ seed: 1, seconds: 3 }, { seed: 2, seconds: 3, soft: () => 3 }, { seed: 3, seconds: 3 }]);
    await ingestFile(dir, join(dir, 'gezi.mp4'));
    await edit(dir, 'add gezi');
    const r = await coverMoments(await readProject(dir));
    assert.ok(existsSync(r.file) && /look/.test(r.file));
    assert.ok(r.moments.length >= 2 && r.moments.length <= 6, JSON.stringify(r.moments));
    const seconds = r.moments.map((m) => m.f / 30);
    assert.ok(seconds.every((t) => t < 3 || t > 6), JSON.stringify(seconds));
    assert.ok(seconds.some((t) => t < 3) && seconds.some((t) => t > 6), JSON.stringify(seconds));
    assert.match(r.lines.join('\n'), /keep one with: kurgu frame \d+\.\d\d/);
  });
});
