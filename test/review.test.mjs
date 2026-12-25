// Faults that an outside review of 0.10.0 found, one test for each.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { check } from '../src/check.mjs';
import { edit } from '../src/edit.mjs';
import { formatIngest, formatShow } from '../src/format.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { parseOps } from '../src/ops.mjs';
import { openProject } from '../src/project.mjs';
import { renderFinal, renderPreview } from '../src/render.mjs';
import { captionsOf } from '../src/speech.mjs';
import { applyOps, emptyState, fromJson, toJson } from '../src/timeline.mjs';
import { ff, ingestAll, media, tempDir } from './helpers.mjs';

async function project(files, ops) {
  const dir = tempDir(files);
  await ingestAll(dir, files, ingestFile);
  if (ops) await edit(dir, ops);
  return openProject(dir);
}

// ---- without files

const F = 30;
const SOURCES = { a: { kind: 'video', audio: true, fps: 30, dur: 10 }, b: { kind: 'video', audio: true, fps: 30, dur: 10 } };
const ctx = { sourceIds: Object.keys(SOURCES), source: (id) => SOURCES[id] && { ...SOURCES[id], frames: (f) => Math.round(SOURCES[id].dur * f) }, checkFont() {} };
const start = { ...emptyState(), canvas: { w: 1920, h: 1080, fps: F, fit: 'cover' } };
// Every step goes by the file, as it does between two commands.
const steps = (...ops) => ops.reduce((state, op) => fromJson(JSON.parse(JSON.stringify(toJson(applyOps(state, op, ctx).state))), SOURCES), start);
const seconds = (state) => toJson(state).clips.map((c) => [c.in, c.out]);

test('a clip that gets its old speed back has its old edges, too', () => {
  assert.deepEqual(seconds(steps('add a 1-3', 'speed c1 8', 'speed c1 1')), [[1, 3]]);
  assert.deepEqual(seconds(steps('add a 7.4667-8.8', 'speed all 20', 'speed all 7', 'speed all 1')), [[7.4667, 8.8]]);
  assert.deepEqual(seconds(steps('add a 1-3 speed=8', 'speed c1 1')), [[1, 3]]);
  assert.deepEqual(seconds(steps('add a 0-10', 'speed c1 7', 'speed c1 1')), [[0, 10]], 'also where the source ends');
  // What was moved in between stays where it was put; the other edge comes back.
  assert.deepEqual(seconds(steps('add a 1-3', 'speed c1 8', 'trim c1 out=5', 'speed c1 1')), [[1, 5]]);
  const [[x, y], [z, w]] = seconds(steps('add a 1-5', 'speed c1 8', 'split 0.2', 'speed c1 c2 1'));
  assert.deepEqual([x, w, y], [1, 5, z]);
  assert.ok(Math.abs(y - 2.6) < 0.14, `${y}`);
  assert.equal(JSON.stringify(toJson(steps('add a 1-3', 'speed c1 2'))).includes('asked'), false, 'nothing is noted when nothing was lost');
});

test('a canvas that gets its old frame rate back has its old cuts, too', () => {
  const plain = 'add a 1.1-2.0333; add b 0.0333-0.7; add a 3-7.9 speed=2; add b 1.0667-5.3 speed=1.1; add b 9-10';
  for (const way of [[25], [24], [60], [50, 24], [24, 60, 25]]) {
    const back = steps(plain, ...way.map((f) => `canvas fps=${f}`), `canvas fps=${F}`);
    assert.deepEqual(seconds(back), seconds(steps(plain)), way.join(' '));
  }
  // An edge that was moved at the other rate stays where it was put.
  const moved = seconds(steps('add a 1.1-2.0333', 'canvas fps=25', 'trim c1 out=3', `canvas fps=${F}`));
  assert.deepEqual(moved, [[1.1, 3]]);
  // Nothing goes past the end of the source.
  for (const f of [24, 25, 50, 60]) { const [[, out]] = seconds(steps('add a 5-10', `canvas fps=${f}`)); assert.equal(out, 10); }
});

test('all clips can be made faster than they are, whatever their speed', () => {
  const state = steps('add a 0-8 speed=8', 'add b 0-2', 'add b 2-4 speed=0.5', 'speed all *1.1');
  assert.deepEqual(state.clips.map((c) => c.speed), [8.8, 1.1, 0.55]);
  assert.match(applyOps(start, 'add a 0-2; speed c1 *1.5', ctx).lines.at(-1), /^c1 plays at 1\.5x/);
  assert.match(applyOps(start, 'add a 0-2; add b 0-2; speed all *1.5', ctx).lines.at(-1), /^all clips play 1\.5 times as fast as before: the timeline 4\.00s -> 2\.67s/);
  for (const [ops, why] of [['speed c1 *0', /speed must be between/], ['speed c1 *', /bad speed/]]) assert.throws(() => parseOps(ops), why, ops);
  assert.throws(() => applyOps(start, 'add a 0-8 speed=80; speed all *2', ctx), /c1.*between 0\.1 and 100/);
});

test('a fade that cannot be seen is not listed as if it were', () => {
  const show = (state) => formatShow({ name: 'x', version: 1, sources: SOURCES, state }).filter((l) => /^ *c\d/.test(l));
  const joined = show(steps('add a 0-1 2-3', 'fade all 0.5', 'trim c1 out=2'));
  assert.match(joined[1], /fade=0\.5 \(not seen: c1 runs on into it\)/);
  assert.match(show(steps('add a 0-1', 'add b 0-1', 'fade c2 0.5', 'rm c1'))[0], /fade=0\.5 \(not seen: the first clip; fade start 0\.5 does that\)/);
  assert.match(show(steps('add a 0-1', 'add b 0-1', 'fade c2 0.5'))[1], /fade=0\.5$/);
});

// ---- with files

describe('review', { concurrency: 3 }, () => {
  test('like= looks at the same pictures of a clip, whatever its speed', async () => {
    const p = await project(['foto.jpg', 'karanlik.mp4']);
    const colour = async (ops) => { await edit(p.dir, `clear; ${ops}`); return openProject(p.dir).state.clips.map(({ light, contrast, saturation, warmth }) => [light, contrast, saturation, warmth]).find((c) => c.some((x) => x !== undefined)); };
    // Dark at first, sky from 1 s to 3 s, brown after that.
    for (const part of ['3.1-3.9', '1.1-2.9']) {
      const plain = await colour(`add foto 0-1; add karanlik ${part}; color c${openProject(p.dir).state.seq.c + 1} like=c${openProject(p.dir).state.seq.c + 2}`);
      const slow = await colour(`add foto 0-1; add karanlik ${part} speed=0.25; color c${openProject(p.dir).state.seq.c + 1} like=c${openProject(p.dir).state.seq.c + 2}`);
      assert.deepEqual(slow, plain, part);
    }
  });

  test('a beep with silence around it ends as loud as any other sound', async () => {
    const dir = tempDir();
    ff(['-f', 'lavfi', '-i', 'color=gray:s=320x180:r=30:d=5', '-f', 'lavfi', '-i', "aevalsrc='0.36*sin(2*PI*1000*t)*between(t,0.5,0.56)':s=48000:c=stereo:d=5", '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'pcm_s16le', join(dir, 'bip.mov')]);
    await ingestFile(dir, join(dir, 'bip.mov'));
    await edit(dir, 'add bip');
    const r = await renderFinal(openProject(dir), { encoder: 'x264' });
    assert.ok(Math.abs(r.level + 14) < 0.6, `${r.loudness} -> ${r.level} LUFS`);
  });

  test('sound that goes on after the picture is mentioned', async () => {
    const dir = tempDir(['uzunses.mp4', 'say.mp4']);
    const said = async (f) => { const r = await ingestFile(dir, join(dir, f)); return formatIngest(r, r.source).join('\n'); };
    assert.match(await said('uzunses.mp4'), /note: its sound goes on for 3\.0\ds after the picture; that part cannot be used unless you save the sound as a file of its own/);
    assert.doesNotMatch(await said('say.mp4'), /note/);
  });

  test('a video that gets another name keeps its words', async () => {
    const SRT = '1\n00:00:00,200 --> 00:00:01,800\nMerhaba dünya\n';
    for (const together of [false, true]) {
      const dir = tempDir(['say.mp4']);
      writeFileSync(join(dir, 'say.srt'), SRT);
      await ingestFile(dir, join(dir, 'say.mp4'));
      await edit(dir, 'add say 0-3; captions');
      const to = together ? join(dir, 'yeni') : dir;
      mkdirSync(to, { recursive: true });
      renameSync(join(dir, 'say.mp4'), join(to, 'yeni ad.mp4'));
      if (together) renameSync(join(dir, 'say.srt'), join(to, 'say.srt'));
      await ingestFile(dir, join(to, 'yeni ad.mp4'), { id: 'say' });
      assert.deepEqual(captionsOf(openProject(dir)).map((c) => c.text), ['Merhaba dünya'], together ? 'both moved' : 'only the video was renamed');
    }
  });

  test('check warns of a clip that lies past the end of a file that got shorter', async () => {
    const p = await project(['say.mp4'], 'canvas 640x360 fps=30; add say 0-1; add say 3-4; add say 0.5-1');
    ff(['-i', media('say.mp4'), '-t', '1.2', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', join(p.dir, 'kisa.mp4')]);
    rmSync(join(p.dir, 'say.mp4'));
    copyFileSync(join(p.dir, 'kisa.mp4'), join(p.dir, 'say.mp4'));
    await ingestFile(p.dir, join(p.dir, 'say.mp4'));
    const { lines, files } = await check(openProject(p.dir));
    assert.deepEqual(files, []);
    assert.ok(lines.some((l) => /^c2 lies past the end of "say", which is 1\.\d+s long; trim or remove it$/.test(l)), lines.join('\n'));
    assert.match(lines.at(-1), /^no pictures: c2 shows "say" from 3\.00 on, but that is only 1\.\d+s long; trim or remove it$/);
    await assert.rejects(renderPreview(openProject(p.dir)), /c2 shows "say" from 3\.00 on, but that is only 1\.\d+s long; trim or remove it/);
  });
});
