// The same video in several shapes, each as a file of its own; the timeline stays as it is.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { edit } from '../src/edit.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { look } from '../src/look.mjs';
import { markOf, readProject } from '../src/project.mjs';
import { inShape, renderShapes, shapesIn } from '../src/shapes.mjs';
import { frameIds, probeJson, seq, tempDir } from './helpers.mjs';

describe('several shapes', () => {
  async function project(ops) {
    const dir = tempDir(['dikine.mp4']);
    await ingestFile(dir, join(dir, 'dikine.mp4'));
    await edit(dir, ops);
    return dir;
  }

  test('what is asked for', () => {
    assert.deepEqual(shapesIn('9:16,1:1'), ['9:16', '1:1']);
    assert.deepEqual(shapesIn('9:16, 9:16 4:5'), ['9:16', '4:5']);
    for (const bad of ['', 'dik', '9:16,fps=60', '9:16;rm c1', "9:16 'x'"]) assert.throws(() => shapesIn(bad), /--as takes shapes such as 9:16,1:1/, bad);
  });

  test('each has its own file and size, and nothing on the timeline changes', async () => {
    const dir = await project("add dikine 0-2; fit c1 blur; text 'Merhaba' 0-1");
    const p = await readProject(dir);
    const mark = markOf(p);
    const r = await renderShapes(p, ['9:16', '1:1'], { encoder: 'x264' });
    assert.deepEqual(r.map((x) => basename(x.file).replace(/^.*(_\d+x\d+\.mp4)$/, '$1')), ['_9x16.mp4', '_1x1.mp4']);
    for (const { file, w, h } of r) {
      const { streams } = probeJson(file, '-show_streams');
      assert.deepEqual([streams[0].width, streams[0].height, streams.length], [w, h, 2]);
    }
    assert.ok(r[0].w < r[0].h && r[1].w === r[1].h, JSON.stringify(r.map(({ w, h }) => [w, h])));
    const { w, h } = r[1];
    const inner = Math.round((w * 9) / 16);
    assert.deepEqual(frameIds(r[1].file, { axis: 'y', vf: `crop=iw/2:${inner}:0:${Math.round((h - inner) / 2)}` }), seq(0, 60));
    assert.equal(markOf(await readProject(dir)), mark);
    // The same again takes the same names.
    assert.equal((await renderShapes(p, ['1:1'], { encoder: 'x264' }))[0].file, r[1].file);
    await assert.rejects(renderShapes(p, ['1:1'], { out: 'x.mp4' }), /every shape gets a name of its own; leave out --out/);
  });

  test('a ground and a mark are drawn anew for it, beside those of the timeline', async () => {
    const dir = await project('add dikine 0-1; card #204060 1; mark arrow 10%,85% 35%,45% 0-1');
    const p = await readProject(dir);
    await look(p, { target: 'tl', when: '0.5' });
    const made = Object.keys(p.sources).filter((id) => p.sources[id].made);
    assert.equal(made.length, 2);
    const mine = () => made.map((id) => { const { streams: [v] } = probeJson(p.at('src', id, 'proxy.mp4'), '-show_streams'); return `${v.width}x${v.height} ${statSync(p.at('src', id, 'meta.json')).mtimeMs}`; });
    const before = mine();
    const q = await inShape(p, '9:16');
    const tall = await look(q, { target: 'tl', when: '0-2', n: 4 });
    assert.ok(tall.file);
    assert.deepEqual(mine(), before);
    await renderShapes(p, ['9:16'], { encoder: 'x264' });
    assert.deepEqual(mine(), before);
  });

  test('how it will look in another shape can be seen before', async () => {
    const dir = await project('add dikine 0-2');
    const p = await readProject(dir);
    const [own, tall] = [await look(p, { target: 'tl', when: '1' }), await look(await inShape(p, '9:16'), { target: 'tl', when: '1' })];
    assert.notEqual(own.file, tall.file);
    assert.match(basename(tall.file), /9x16/);
    const { streams: [v] } = probeJson(tall.file, '-show_streams');
    assert.ok(v.height > v.width, `${v.width}x${v.height}`);
  });
});
