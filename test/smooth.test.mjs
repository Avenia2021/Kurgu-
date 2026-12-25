// Slow motion with pictures drawn in between, and a plain colour as a clip.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { edit } from '../src/edit.mjs';
import { ingestFile } from '../src/ingest.mjs';
import { readProject, sourcePath } from '../src/project.mjs';
import { renderFinal } from '../src/render.mjs';
import { colours, ff, probeJson, tempDir } from './helpers.mjs';

const clips = async (dir) => (await readProject(dir)).state.clips;
const said = async (dir, ops) => (await edit(dir, ops)).lines.join('\n');

// A bright square that goes evenly to the right on a picture with some pattern: 4 dots a frame. Where it is in each frame.
const W = 320;
async function going(rate, seconds = 4) {
  const dir = tempDir();
  const file = join(dir, 'gider.mp4');
  ff(['-f', 'lavfi', '-i', `color=0x202830:s=${W}x180:r=${rate}:d=${seconds}`, '-f', 'lavfi', '-i', `color=0xf0f0f0:s=40x40:r=${rate}:d=${seconds}`, '-filter_complex', `[0][1]overlay=x='20+60*t':y=70:shortest=1`, '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '8', '-pix_fmt', 'yuv420p', file]);
  await ingestFile(dir, file);
  await edit(dir, `canvas ${W}x180 fps=30; add gider 1-2`);
  return dir;
}
function places(file) {
  const raw = ff(['-i', file, '-map', '0:v:0', '-vf', `crop=${W}:20:0:80,scale=${W}:1:flags=area,format=gray`, '-fps_mode', 'passthrough', '-f', 'rawvideo', '-']);
  return Array.from({ length: raw.length / W }, (_, f) => {
    let [sum, at] = [0, 0];
    for (let x = 0; x < W; x++) { const v = Math.max(0, raw[f * W + x] - 60); sum += v; at += v * x; }
    return at / sum;
  });
}
// The longest step from one frame to the next, and the shortest.
const steps = (list) => { const d = list.slice(1).map((v, i) => v - list[i]); return [Math.min(...d), Math.max(...d)]; };

describe('smooth slow motion', { concurrency: 2 }, () => {
  test('what moves goes on in every frame instead of every fourth', async () => {
    const dir = await going(30);
    await edit(dir, 'speed c1 0.25');
    const [least] = steps(places((await renderFinal(await readProject(dir))).file));
    assert.ok(Math.abs(least) < 0.1, 'a picture shows several times as it was filmed');
    assert.match(await said(dir, 'speed c1 0.25 smooth'), /c1 plays at 0\.25x.*in between are drawn/);
    const [c] = await clips(dir);
    assert.equal(c.out - c.in, 120);
    const at = places((await renderFinal(await readProject(dir), { force: true })).file);
    assert.equal(at.length, 120);
    const [slow, fast] = steps(at);
    assert.ok(slow > 0.1 && fast < 1, `steps ${slow} to ${fast} instead of 0.5`);
    // Also where one part of the work ends and the next begins.
    at.forEach((v, i) => assert.ok(Math.abs(v - (99.5 + i / 2)) < 0.7, `frame ${i}: at ${v} instead of ${99.5 + i / 2}`));
    // Another speed is a speed of what was filmed, not of what was made; a plain one plays the recording again.
    assert.match(await said(dir, 'speed c1 0.5 smooth'), /4\.00s -> 2\.00s/);
    assert.match(await said(dir, 'speed c1 1'), /2\.00s -> 1\.00s/);
    assert.deepEqual((await clips(dir)).map((x) => [x.src, x.in, x.out, x.speed]), [['gider', 30, 60, undefined]]);
  });
  test('a camera with enough pictures needs none, nor does what is not slower', async () => {
    const dir = await going(60);
    assert.match(await said(dir, 'speed c1 0.5 smooth'), /the camera took enough pictures/);
    assert.deepEqual((await clips(dir)).map((x) => [x.src, x.speed]), [['gider', 0.5]]);
    await assert.rejects(edit(dir, 'speed c1 2 smooth'), /slower/);
    await assert.rejects(edit(dir, 'speed c1 smooth'), /usage/);
  });
  test('a ramp can be smooth, too', async () => {
    const dir = await going(30);
    assert.match(await said(dir, 'ramp c1 1 0.3 1 smooth'), /in between are drawn/);
    const [slow] = steps(places((await renderFinal(await readProject(dir))).file));
    assert.ok(slow > 0.2, `the smallest step is ${slow}`);
  });
});

describe('a plain colour as a clip', () => {
  test('stands where it is put, as long as is said, with one colour or two', async () => {
    const dir = await going(30);
    assert.match(await said(dir, 'card #204060 1.5 before c1; card black 1 to=#a0a0a0'), /c2 .*#204060.*1\.50s/);
    const list = await clips(dir);
    assert.deepEqual(list.map((c) => c.id), ['c2', 'c1', 'c3']);
    const { file } = await renderFinal(await readProject(dir));
    const seen = (t) => colours(file, 4, 6, `select='eq(n,${t})'`);
    for (const c of seen(20)) c.forEach((v, k) => assert.ok(Math.abs(v - [0x20, 0x40, 0x60][k]) <= 4, String(c)));
    const last = seen(90);
    assert.ok(last[0][0] < 25 && last[23][0] > 130 && last[23][0] > last[12][0], JSON.stringify([last[0], last[12], last[23]]));
    await edit(dir, 'canvas 180x320');
    const p = await readProject(dir);
    await renderFinal(p, { force: true });
    const { streams: [s] } = probeJson(sourcePath(p, list[0].src), '-show_streams');
    assert.deepEqual([s.width, s.height], [180, 320]);
    await edit(dir, 'trim c2 out=9');
    for (const bad of ['card 3', 'card black', 'card nix 3', 'card black 0']) await assert.rejects(edit(dir, bad), /card|colou?r|long|usage/i, bad);
  });
});
